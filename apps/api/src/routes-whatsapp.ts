/**
 * M13 routes: the WhatsApp webhook (signed by Meta, no signed-in user), the review actions for what clients replied,
 * the contact controls (opt-in, opt-out, "Remind by") and the status tile (never a secret).
 * Roles are checked before any input is read.
 */
import { Buffer } from "node:buffer"; // not a global on the Supabase runtime (M13-42)
import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Db, Tx } from "./db.js";
import type { EmailConfig } from "./email.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { recheckDrafts } from "./reminders.js";
import { notFoundLogged } from "./routes-m2.js";
import { approveItem, handleHeld, handleInbound, handleSimulated, handleStatus, listItems, rejectItem, resolveItem, resumeItem, type FlowEnv, type HeldTarget } from "./whatsapp-flow.js";
import { canHearReplies, cleanText, m13Debug, parseKapsoWebhook, parseWebhook, verifyKapsoSignature, verifySignature, type WhatsAppConfig } from "./whatsapp.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M13Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  db: Db;
  whatsapp: WhatsAppConfig;
  email?: EmailConfig;
  /** the ONE daily limit shared by email and WhatsApp (read each time) */
  dailyLimit: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const conflict = (code: string, message: string) => new ApiError(409, code, message);
const WRITE = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}
/** A JSON object with only the allowed fields; strings are trimmed. */
function readBody(req: FastifyRequest, allowed: Record<string, "string" | "boolean" | "array">): Record<string, unknown> {
  const b = req.body as Record<string, unknown> | null | undefined;
  if (b !== undefined && b !== null && (typeof b !== "object" || Array.isArray(b))) throw bad("The request body must be a JSON object.");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b ?? {})) {
    if (!(k in allowed)) throw bad(`Unknown field: ${k}.`, k);
    if (v === null || v === undefined) continue;
    const want = allowed[k];
    if (want === "array" ? !Array.isArray(v) : typeof v !== want) throw bad(`${k}: please check this value.`, k);
    out[k] = typeof v === "string" ? v.trim() : v;
  }
  return out;
}
const text = (v: unknown, field: string, max: number): string | undefined => {
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string" || v.length > max) throw bad(`${field}: up to ${max} characters.`, field);
  return v;
};
const safeEqual = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function staffOnly(tx: Tx) {
  const { rows } = await tx.query<{ ok: boolean }>("select private.is_staff() as ok");
  if (!rows[0]?.ok) throw new ApiError(403, "forbidden", "NoChase staff only.");
}

export const OPT_IN_SOURCES = ["form", "email", "verbal_noted", "other"] as const;

export function registerM13(app: FastifyInstance, h: M13Helpers) {
  const { asUser, requireRole, db, whatsapp } = h;
  const env: FlowEnv = { db, wa: whatsapp, email: h.email, dailyLimit: h.dailyLimit };

  // ---- the webhook: signed by Meta. Its own scope keeps the raw body for the signature without changing other routes. ----
  app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 3 * 1024 * 1024 }, (_req, body, done) => done(null, body)); // Meta's largest call is 3 MB; it is read only after the signature is checked

    // Meta's one-time handshake when the webhook address is saved in the app dashboard.
    scope.get("/webhooks/whatsapp", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) => {
      const q = req.query as Record<string, string | undefined>;
      const token = q["hub.verify_token"] ?? "";
      const challenge = q["hub.challenge"] ?? "";
      if (!whatsapp.verifyToken || q["hub.mode"] !== "subscribe" || !safeEqual(token, whatsapp.verifyToken) || !/^[\w.-]{1,200}$/.test(challenge)) {
        reply.status(403);
        return { code: "forbidden", message: "Not verified.", details: null };
      }
      reply.type("text/plain");
      return challenge;
    });

    /** A call whose signature was checked: store each report and message, and ask for a repeat if any of them failed. */
    const handleCall = async (req: FastifyRequest, reply: FastifyReply, raw: string, parse: (body: unknown) => ReturnType<typeof parseWebhook>) => {
      let body: unknown = {};
      try { body = JSON.parse(raw); } catch { /* signed, but not JSON: nothing to do */ }
      const { statuses, messages, unplaced } = parse(body);
      // no ids in the log: WhatsApp's message ids contain the phone number
      if (unplaced) req.log.warn({ count: unplaced }, "whatsapp: a client message without a phone number could not be placed (it may be a STOP: look in the provider's inbox)");
      let failed = 0;
      for (const s of statuses) {
        try { await handleStatus(env, s); } catch (e) { failed++; req.log.warn({ err: (e as Error).message }, "whatsapp status not stored"); if (m13Debug()) console.error("[m13 status]", e); }
      }
      for (const m of messages) {
        try { await handleInbound(env, m); } catch (e) { failed++; req.log.warn({ err: (e as Error).message }, "whatsapp message not handled"); if (m13Debug()) console.error("[m13 message]", e); }
      }
      // Anything that failed for a passing reason makes Meta retry the whole call; messages already handled are skipped (duplicate protection).
      if (failed) { reply.status(500); return { code: "retry", message: "Try again.", details: null }; }
      return { ok: true, statuses: statuses.length, messages: messages.length };
    };

    scope.post("/webhooks/whatsapp", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
      const raw = typeof req.body === "string" ? req.body : "";
      if (!verifySignature(raw, req.headers["x-hub-signature-256"] as string | undefined, whatsapp.appSecret)) {
        reply.status(401);
        return { code: "unauthorized", message: "Not signed.", details: null };
      }
      return handleCall(req, reply, raw, (b) => parseWebhook(b, whatsapp.phoneNumberId ?? null));
    });

    // Kapso's sandbox (D88). Its own address and its own secret: a call signed for one service is never accepted by the other.
    scope.post("/webhooks/whatsapp/kapso", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
      const raw = typeof req.body === "string" ? req.body : "";
      const k = whatsapp.kapso;
      if (!k || !verifyKapsoSignature(raw, req.headers["x-webhook-signature"] as string | undefined, k.webhookSecret)) {
        reply.status(401);
        return { code: "unauthorized", message: "Not signed.", details: null };
      }
      return handleCall(req, reply, raw, (b) => parseKapsoWebhook(b, k.phoneNumberId));
    });
  });

  // ---- what clients replied: review actions (a person decides; nothing here changes by itself) ----
  app.get("/whatsapp/items", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      return { items: await listItems(tx, mm) };
    }),
  );

  app.post("/whatsapp/items/:id/approve", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { date: "string", note: "string", invoice_ids: "array" });
      const ids = Array.isArray(b.invoice_ids) ? b.invoice_ids : undefined;
      if (ids && (ids.length > 50 || !ids.every((x) => typeof x === "string" && UUID.test(x)))) throw bad("Invoices: please check this value.", "invoice_ids");
      return approveItem(tx, mm, user, id, { date: text(b.date, "date", 10), note: text(b.note, "note", 500), invoice_ids: ids as string[] | undefined });
    }),
  );

  app.post("/whatsapp/items/:id/reject", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { note: "string" });
      return rejectItem(tx, mm, user, id, text(b.note, "note", 500));
    }),
  );

  app.post("/whatsapp/items/:id/resolve", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { note: "string", resume: "boolean" });
      return resolveItem(tx, mm, user, id, { note: text(b.note, "note", 300), resume: b.resume === true });
    }),
  );

  app.post("/whatsapp/items/:id/resume", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { note: "string" });
      return resumeItem(tx, mm, user, id, text(b.note, "note", 300));
    }),
  );

  // ---- the contact's WhatsApp controls ----
  app.patch("/contacts/:id/whatsapp", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { action: "string", source: "string", wording: "string", channel: "string", phone: "string" });
      const action = b.action;
      if (action !== "opt_in" && action !== "withdraw" && action !== "remind_by" && action !== "set_phone") throw bad("Action must be set_phone, opt_in, withdraw or remind_by.", "action");
      const { rows } = await tx.query<{ customer_id: string; phone_e164: string | null; preferred_channel: string; opted_in: boolean; opted_out: boolean; out_source: string | null; sim_stop: boolean }>(
        `select customer_id, phone_e164, preferred_channel::text as preferred_channel, whatsapp_opt_in_at is not null as opted_in,
                whatsapp_opted_out_at is not null as opted_out, whatsapp_opted_out_source as out_source,
                coalesce(whatsapp_opt_out_message_id, '') like 'sim.%' as sim_stop
           from public.contacts where id = $1 and business_id = $2 for update`, [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "contact_business", id, mm.businessId, user.id);
      const c = rows[0]!;

      if (action === "set_phone") {
        const phone = typeof b.phone === "string" ? b.phone.replace(/[\s().-]/g, "") : "";
        if (!/^\+[1-9][0-9]{6,14}$/.test(phone)) throw bad("Write the number with its country code, for example +91 98765 43210.", "phone");
        if (phone !== c.phone_e164) {
          // The client agreed for one number. Another number needs their agreement again; until then reminders go by email.
          await tx.query(
            `update public.contacts set phone_e164 = $2, whatsapp_opt_in_at = null, whatsapp_opt_in_source = null, whatsapp_opt_in_wording = null, whatsapp_opt_in_by = null,
                    preferred_channel = 'email' where id = $1`, [id, phone]);
          await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "contact", entityId: id, action: "contact_phone_changed",
            before: { phone_end: c.phone_e164?.slice(-4) ?? null, whatsapp_opt_in: c.opted_in }, after: { phone_end: phone.slice(-4), customer_id: c.customer_id } });
        }
      } else if (action === "opt_in") {
        if (!c.phone_e164) throw conflict("no_phone", "This contact has no phone number. Add one first.");
        const { rows: sp } = await tx.query<{ s: boolean }>("select private.whatsapp_phone_suppressed($1) as s", [c.phone_e164]);
        // a STOP pressed in the simulator was a test: a new opt-in undoes it. A real STOP is never undone.
        if ((c.opted_out && !c.sim_stop) || sp[0]?.s) throw conflict("opted_out", sp[0]?.s || c.out_source === "customer_stop"
          ? "This contact sent STOP on WhatsApp. WhatsApp can't be switched on again by a person."
          : "WhatsApp was withdrawn for this contact. A new opt-in needs the client's fresh agreement; ask an Admin.");
        const source = typeof b.source === "string" && (OPT_IN_SOURCES as readonly string[]).includes(b.source) ? b.source : null;
        if (!source) throw bad(`Where did the client agree? One of: ${OPT_IN_SOURCES.join(", ")}.`, "source");
        const wording = text(b.wording, "wording", 500);
        if (!wording || wording.length < 3) throw bad("Write what the client agreed to (the wording they saw or said).", "wording");
        await tx.query(
          `update public.contacts set whatsapp_opt_in_at = case when whatsapp_opted_out_at is null then coalesce(whatsapp_opt_in_at, now()) else now() end, whatsapp_opt_in_source = $2, whatsapp_opt_in_wording = $3, whatsapp_opt_in_by = $4,
                  whatsapp_opted_out_at = null, whatsapp_opted_out_source = null, whatsapp_opt_out_message_id = null
            where id = $1`, [id, source, wording, user.id]);
        await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "contact", entityId: id, action: "whatsapp_opt_in_recorded",
          after: { source, wording: wording.slice(0, 200), customer_id: c.customer_id } });
      } else if (action === "withdraw") {
        if (!c.opted_in) throw conflict("not_opted_in", "This contact has not agreed to WhatsApp.");
        await tx.query(
          `update public.contacts set whatsapp_opted_out_at = coalesce(whatsapp_opted_out_at, now()), whatsapp_opted_out_source = coalesce(whatsapp_opted_out_source, 'business'),
                  preferred_channel = 'email' where id = $1`, [id]);
        await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "contact", entityId: id, action: "whatsapp_opted_out",
          after: { source: "business", customer_id: c.customer_id } });
      } else {
        const channel = b.channel;
        if (channel !== "email" && channel !== "whatsapp") throw bad("Channel must be email or whatsapp.", "channel");
        if (channel === "whatsapp") {
          if (!c.phone_e164) throw conflict("no_phone", "This contact has no phone number. Add one first.");
          if (!c.opted_in) throw conflict("no_opt_in", "No WhatsApp opt-in is recorded for this contact. Record it first.");
          if (c.opted_out) throw conflict("opted_out", "WhatsApp is switched off for this contact.");
        }
        await tx.query("update public.contacts set preferred_channel = $2::public.channel where id = $1", [id, channel]);
        await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "contact", entityId: id, action: "remind_by_changed",
          before: { channel: c.preferred_channel }, after: { channel, customer_id: c.customer_id } });
      }
      // Drafts are rebuilt for the right channel (an approved one must be approved again, as for any change of recipient).
      await recheckDrafts(tx, mm.businessId, user.id, { customerIds: [c.customer_id] });
      return { contact_id: id, ok: true };
    }),
  );

  // ---- simulation mode: the on-screen phone. Testing and demo only; nothing here can reach Meta. ----
  app.get("/whatsapp/simulator", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows: b } = await tx.query<{ sim: boolean }>("select whatsapp_simulation as sim from public.businesses where id = $1", [mm.businessId]);
      const { rows: phones } = await tx.query<{ contact_id: string; contact_name: string | null; customer_id: string; customer_name: string; phone: string; opted_out: boolean }>(
        `select c.id as contact_id, c.name as contact_name, c.customer_id, k.name as customer_name, c.phone_e164 as phone, c.whatsapp_opted_out_at is not null as opted_out
           from public.contacts c join public.customers k on k.id = c.customer_id and k.business_id = c.business_id
          where c.business_id = $1 and c.phone_e164 is not null and c.whatsapp_opt_in_at is not null
          order by k.name, c.name limit 200`, [mm.businessId]);
      const { rows: msgs } = await tx.query<{ id: string; customer_id: string; phone: string; direction: string; body: string; options: Array<{ id: string; title: string }>; at: string }>(
        `select id, customer_id, phone, direction, body, options, created_at as at from public.whatsapp_simulated_messages
          where business_id = $1 order by created_at desc, id limit 500`, [mm.businessId]);
      msgs.reverse();
      return {
        simulation: b[0]?.sim === true,
        phones: phones.map((p) => ({ ...p, messages: msgs.filter((x) => x.phone === p.phone && x.customer_id === p.customer_id)
          .map(({ id, direction, body, options, at }) => ({ id, direction, body, options, at })) })),
      };
    }),
  );

  app.post("/whatsapp/simulator/messages", WRITE, async (req) => {
    const go = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const b = readBody(req, { contact_id: "string", text: "string", option: "string" });
      if (typeof b.contact_id !== "string" || !UUID.test(b.contact_id)) throw bad("Contact: please check this value.", "contact_id");
      const words = text(b.text, "text", 1000);
      const option = text(b.option, "option", 256);
      if (!words === !option) throw bad("Send either a text or one of the options.", "text");
      const { rows: bz } = await tx.query<{ sim: boolean }>("select whatsapp_simulation as sim from public.businesses where id = $1", [mm.businessId]);
      if (!bz[0]?.sim) throw conflict("simulation_off", "Simulation mode is off. An Admin can switch it on in Settings, Sending.");
      const { rows } = await tx.query<{ customer_id: string; phone: string | null; opted_in: boolean }>(
        "select customer_id, phone_e164 as phone, whatsapp_opt_in_at is not null as opted_in from public.contacts where id = $1 and business_id = $2", [b.contact_id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "contact_business", b.contact_id, mm.businessId, user.id);
      const c = rows[0]!;
      if (!c.phone || !c.opted_in) throw conflict("not_on_whatsapp", "This contact has no phone number or has not agreed to WhatsApp.");
      let title: string | null = null;
      if (option) {
        // only a button that is really on this phone's screen can be pressed
        const { rows: o } = await tx.query<{ title: string }>(
          `select x ->> 'title' as title from public.whatsapp_simulated_messages s, jsonb_array_elements(s.options) x
            where s.business_id = $1 and s.phone = $2 and s.customer_id = $3 and x ->> 'id' = $4 limit 1`, [mm.businessId, c.phone, c.customer_id, option]);
        if (!o[0]) throw bad("This option is not on the phone's screen.", "option");
        title = o[0].title;
      }
      const clean = words ? cleanText(words).trim() : null;
      if (words && !clean) throw bad("Write a message first.", "text");
      // as for a real message: the reminder the tap belongs to, or else the latest one this phone received
      const { rows: rem } = await tx.query<{ id: string }>(
        `select r.id from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id
          where d.business_id = $1 and d.provider = 'simulation' and d.recipient = $2 and r.customer_id = $3 and d.result::text = 'sent'
          order by (r.id::text = $4) desc, d.attempted_at desc limit 1`, [mm.businessId, c.phone, c.customer_id, option?.split(".")[2] ?? ""]);
      return { at: { businessId: mm.businessId, customerId: c.customer_id, contactId: b.contact_id, reminderId: rem[0]?.id ?? null, actor: user.id },
        m: { phone: c.phone, text: title ?? clean, option: option ?? null } };
    });
    const { result } = await handleSimulated(env, go.at, go.m);
    return { ok: true, result };
  });

  // ---- D83: messages that could be for more than one business. NoChase staff only; a business can never read this list. ----
  app.get("/ops/whatsapp-held", async (req) =>
    asUser(req, async (tx) => {
      await staffOnly(tx);
      const { rows } = await tx.query<{ l: unknown[] }>("select private.whatsapp_held_list() as l");
      return { messages: rows[0]?.l ?? [] };
    }),
  );
  app.post("/ops/whatsapp-held/:id", WRITE, async (req) => {
    const go = await asUser(req, async (tx) => {
      await staffOnly(tx);
      const id = idParam(req);
      const b = readBody(req, { action: "string", business_id: "string" });
      if (b.action === "dismiss") {
        const { rows } = await tx.query<{ ok: boolean }>("select private.whatsapp_held_close($1, null) as ok", [id]);
        if (!rows[0]?.ok) throw conflict("already_handled", "This message was already handled.");
        return { id, held: null, business: null };
      }
      if (b.action !== "assign") throw bad("Action must be assign or dismiss.", "action");
      if (typeof b.business_id !== "string" || !UUID.test(b.business_id)) throw bad("Business: please check this value.", "business_id");
      const { rows } = await tx.query<{ h: ({ message_id: string; phone: string; kind: "text" | "tap" | "other"; body: string | null; at: number; route: HeldTarget; not_a_candidate?: boolean }) | null }>(
        "select private.whatsapp_held_open($1, $2) as h", [id, b.business_id]);
      const held = rows[0]?.h;
      if (!held) throw conflict("already_handled", "This message was already handled.");
      if (held.not_a_candidate) throw bad("This number has no connection with that business.", "business_id");
      return { id, held, business: b.business_id };
    });
    if (!go.held) return { ok: true, result: "dismissed" };
    // first the message is saved in the business (a repeat is recognised there), then it leaves the list
    const { result } = await handleHeld(env, go.held.route, go.held);
    await asUser(req, async (tx) => { await tx.query("select private.whatsapp_held_close($1, $2)", [go.id, go.business]); });
    return { ok: true, result };
  });

  // ---- the status tile: what is set up, never a secret ----
  app.get("/whatsapp/status", async (req) => {
    const out = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<{ sending_enabled: boolean; auto: boolean; sim: boolean }>("select sending_enabled, whatsapp_auto_replies as auto, whatsapp_simulation as sim from public.businesses where id = $1", [mm.businessId]);
      // D86: a business sees only its OWN failures and its own count; the count for the whole platform is for NoChase staff.
      const { rows: own } = await tx.query<{ error: string | null; code: number | null; at: string | null; ok_at: string | null; sent: number; platform: number | null }>(
        `with m as (
           select result::text as result, error, coalesce(completed_at, attempted_at) as at from public.deliveries
            where business_id = $1 and channel = 'whatsapp' and provider <> 'simulation'
           union all
           select result, case when delivery_status = 'failed' or result = 'failed' then error end, coalesce(completed_at, created_at) from public.whatsapp_outbound
            where business_id = $1 and provider <> 'simulation' and result <> 'skipped'),
         bad as (select error, at from m where error is not null and at is not null and result in ('failed', 'sent') order by at desc limit 1)
         select (select error from bad) as error, (select at::text from bad) as at,
                (select substring(error from '[0-9]{3,6}')::int from bad) as code,
                (select max(at)::text from m where result = 'sent' and error is null) as ok_at,
                (select count(*)::int from public.deliveries where business_id = $1 and provider <> 'simulation' and result::text in ('sent', 'pending', 'unknown')
                    and attempted_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc')
              + (select count(*)::int from public.whatsapp_outbound where business_id = $1 and provider <> 'simulation' and result in ('sent', 'pending', 'unknown')
                    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc') as sent,
                case when private.is_staff() then private.messages_sent_today() end as platform`, [mm.businessId]);
      const o = own[0]!;
      return { sending_enabled: !!rows[0]?.sending_enabled, auto_replies: rows[0]?.auto === true, simulation: rows[0]?.sim === true, own: o };
    });
    return {
      provider: whatsapp.provider ? whatsapp.provider.name : null,
      display_number: whatsapp.displayNumber,
      allowlist_count: whatsapp.allowlist.length,
      webhook_ready: canHearReplies(whatsapp) && (whatsapp.provider?.name === "kapso" || !!whatsapp.verifyToken),
      template_set: !!whatsapp.template,
      daily_limit: h.dailyLimit(),
      sending_enabled: out.sending_enabled,
      auto_replies: out.auto_replies,
      simulation: out.simulation,
      sent_today: out.own.sent,
      ...(out.own.platform !== null ? { platform_sent_today: out.own.platform } : {}),
      last_error: out.own.error ? { code: out.own.code ?? 0, title: out.own.error.replace(/^WhatsApp\s+\d+:\s*/, "").slice(0, 200) || null, at: out.own.at } : null,
      last_ok_at: out.own.ok_at,
    };
  });
}

