/**
 * M13 routes: the WhatsApp webhook (signed by Meta, no signed-in user), the review actions for what clients replied,
 * the contact controls (opt-in, opt-out, "Remind by") and the status tile (never a secret).
 * Roles are checked before any input is read.
 */
import { Buffer } from "node:buffer"; // not a global on the Supabase runtime (M13-42)
import { timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db, Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { recheckDrafts } from "./reminders.js";
import { notFoundLogged } from "./routes-m2.js";
import { approveItem, handleInbound, handleStatus, listItems, rejectItem, resolveItem, resumeItem, type FlowEnv } from "./whatsapp-flow.js";
import { m13Debug, parseWebhook, verifySignature, type WhatsAppConfig } from "./whatsapp.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M13Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  db: Db;
  whatsapp: WhatsAppConfig;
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

export const OPT_IN_SOURCES = ["form", "email", "verbal_noted", "other"] as const;

export function registerM13(app: FastifyInstance, h: M13Helpers) {
  const { asUser, requireRole, db, whatsapp } = h;
  const env: FlowEnv = { db, wa: whatsapp, dailyLimit: h.dailyLimit };

  // ---- the webhook: signed by Meta. Its own scope keeps the raw body for the signature without changing other routes. ----
  app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 256 * 1024 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, body ? JSON.parse(body as string) : {}); } catch { done(null, {}); }
    });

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

    scope.post("/webhooks/whatsapp", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? "";
      if (!verifySignature(raw, req.headers["x-hub-signature-256"] as string | undefined, whatsapp.appSecret)) {
        reply.status(401);
        return { code: "unauthorized", message: "Not signed.", details: null };
      }
      const { statuses, messages } = parseWebhook(req.body);
      let failed = 0;
      for (const s of statuses.slice(0, 100)) {
        try { await handleStatus(env, s); } catch (e) { failed++; req.log.warn({ err: (e as Error).message }, "whatsapp status not stored"); if (m13Debug()) console.error("[m13 status]", e); }
      }
      for (const m of messages.slice(0, 100)) {
        try { await handleInbound(env, m); } catch (e) { failed++; req.log.warn({ err: (e as Error).message }, "whatsapp message not handled"); if (m13Debug()) console.error("[m13 message]", e); }
      }
      // Anything that failed for a passing reason makes Meta retry the whole call; messages already handled are skipped (duplicate protection).
      if (failed) { reply.status(500); return { code: "retry", message: "Try again.", details: null }; }
      return { ok: true, statuses: statuses.length, messages: messages.length };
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
      const b = readBody(req, { action: "string", source: "string", wording: "string", channel: "string" });
      const action = b.action;
      if (action !== "opt_in" && action !== "withdraw" && action !== "remind_by") throw bad("Action must be opt_in, withdraw or remind_by.", "action");
      const { rows } = await tx.query<{ customer_id: string; phone_e164: string | null; preferred_channel: string; opted_in: boolean; opted_out: boolean; out_source: string | null }>(
        `select customer_id, phone_e164, preferred_channel::text as preferred_channel, whatsapp_opt_in_at is not null as opted_in,
                whatsapp_opted_out_at is not null as opted_out, whatsapp_opted_out_source as out_source
           from public.contacts where id = $1 and business_id = $2 for update`, [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "contact_business", id, mm.businessId, user.id);
      const c = rows[0]!;

      if (action === "opt_in") {
        if (!c.phone_e164) throw conflict("no_phone", "This contact has no phone number. Add one first.");
        if (c.opted_out) throw conflict("opted_out", c.out_source === "customer_stop"
          ? "This contact sent STOP on WhatsApp. WhatsApp can't be switched on again by a person."
          : "WhatsApp was withdrawn for this contact. A new opt-in needs the client's fresh agreement; ask an Admin.");
        const source = typeof b.source === "string" && (OPT_IN_SOURCES as readonly string[]).includes(b.source) ? b.source : null;
        if (!source) throw bad(`Where did the client agree? One of: ${OPT_IN_SOURCES.join(", ")}.`, "source");
        const wording = text(b.wording, "wording", 500);
        if (!wording || wording.length < 3) throw bad("Write what the client agreed to (the wording they saw or said).", "wording");
        await tx.query(
          `update public.contacts set whatsapp_opt_in_at = coalesce(whatsapp_opt_in_at, now()), whatsapp_opt_in_source = $2, whatsapp_opt_in_wording = $3, whatsapp_opt_in_by = $4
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

  // ---- the status tile: what is set up, never a secret ----
  app.get("/whatsapp/status", async (req) => {
    const out = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<{ sending_enabled: boolean; auto: boolean }>("select sending_enabled, whatsapp_auto_replies as auto from public.businesses where id = $1", [mm.businessId]);
      const { rows: hl } = await tx.query<{ h: { last_error_code: number | null; last_error_title: string | null; last_error_at: string | null; last_ok_at: string | null } | null }>(
        "select private.whatsapp_health_get() as h");
      const { rows: n } = await tx.query<{ n: number }>("select private.messages_sent_today() as n");
      const err = hl[0]?.h;
      return { sending_enabled: !!rows[0]?.sending_enabled, auto_replies: rows[0]?.auto !== false, health: err ?? null, sent_today: n[0]?.n ?? 0, role: mm.role };
    });
    return {
      provider: whatsapp.provider ? whatsapp.provider.name : null,
      display_number: whatsapp.displayNumber,
      allowlist_count: whatsapp.allowlist.length,
      webhook_ready: !!(whatsapp.appSecret && whatsapp.verifyToken),
      template_set: !!whatsapp.template,
      daily_limit: h.dailyLimit(),
      sending_enabled: out.sending_enabled,
      auto_replies: out.auto_replies,
      sent_today: out.sent_today,
      last_error: out.health?.last_error_code ? { code: out.health.last_error_code, title: out.health.last_error_title, at: out.health.last_error_at } : null,
      last_ok_at: out.health?.last_ok_at ?? null,
    };
  });
}

