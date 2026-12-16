/**
 * Milestone 6 routes: client replies (FR-17), daily job (FR-19), follow-up tasks, audit log (FR-20), team page
 * (FR-01/D18), dashboard activity (FR-21 / D39) and the staff health screen (D37 option A).
 * Roles are checked before any input is read.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { runDaily } from "./daily.js";
import { notFoundLogged } from "./routes-m2.js";
import { addHold, openDispute, optOutContact, recordPromise } from "./routes-m3.js";
import { isIsoDate } from "./imports.js";
import { businessContext } from "./status.js";
import { DISPUTE_REASONS } from "./rules.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M6Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const WRITE = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
const CATEGORIES = ["payment_claimed", "promise", "more_time", "dispute", "missing_po", "opt_out", "question", "other"] as const;
type Category = (typeof CATEGORIES)[number];
/**
 * Gap report A6: what the AI suggested for this reply, as the person saw it, kept with the reply next to what the person
 * actually chose (the AI never saves anything itself). Only known fields, cut to size; anything else is dropped.
 */
export function aiRecord(v: unknown, saved: string): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const s = (k: string, max: number) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).slice(0, max) : null);
  const category = CATEGORIES.find((c) => c === o.category) ?? null;
  return JSON.stringify({
    category, possible_opt_out: o.possible_opt_out === true, quote: s("quote", 300), summary: s("summary", 200),
    promise_date: s("promise_date", 10), promise_amount: s("promise_amount", 30), until: s("until", 10), dispute_reason: s("dispute_reason", 30),
    date_sure: o.date_sure === true, saved_category: saved, followed: category === saved,
  });
}
const NEEDS_INVOICES: Category[] = ["payment_claimed", "promise", "more_time", "dispute", "missing_po"];

function obj(req: FastifyRequest, allowed: string[]): Record<string, unknown> {
  const b = req.body as unknown;
  if (b !== undefined && b !== null && (typeof b !== "object" || Array.isArray(b))) throw bad("The request body must be a JSON object.");
  const o = (b ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw bad(`Unknown field: ${k}.`, k);
  return o;
}
const str = (v: unknown, field: string, max = 1000): string | undefined => {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw bad(`${field}: please check this value.`, field);
  if (v.length > max) throw bad(`${field} is too long (max ${max} characters).`, field);
  return v.trim();
};
const qp = (req: FastifyRequest) => Object.fromEntries(Object.entries(req.query as Record<string, string | string[] | undefined>)
  .map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
/** CSV cell, formula-neutralised (as the invoice export, FR-03). */
const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v);
  if (/^[\s]*[=+\-@|\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function registerM6(app: FastifyInstance, h: M6Helpers) {
  const { asUser, requireRole } = h;

  // =============================================================== daily job (FR-19, REQ-OPS-002)
  app.post("/jobs/daily/run", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      obj(req, []);
      return runDaily(tx, mm.businessId, user.id, "manual");
    }),
  );

  app.get("/jobs/daily/last", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(
        `select id, trigger, run_on::text, started_at::text, finished_at::text, summary from public.job_runs
          where business_id = $1 and kind = 'daily' order by started_at desc limit 5`, [mm.businessId]);
      return { runs: rows };
    }),
  );

  // =============================================================== follow-up tasks (escalation etc.)
  app.get("/tasks", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(
        `select t.id, t.kind, t.note, t.due_date::text, t.created_at::text, t.customer_id, c.name as customer_name, t.invoice_id, i.invoice_number
           from public.followup_tasks t left join public.customers c on c.id = t.customer_id and c.business_id = t.business_id
           left join public.invoices i on i.id = t.invoice_id and i.business_id = t.business_id
          where t.business_id = $1 and t.done_at is null order by t.due_date nulls last, t.created_at`, [mm.businessId]);
      return { tasks: rows };
    }),
  );

  app.post("/tasks/:id/done", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = (req.params as Record<string, string>).id ?? "";
      if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
      const b = obj(req, ["note"]);
      const note = str(b.note, "note", 500);
      if (!note || note.length < 3) throw bad("Say what was done (3 to 500 characters).", "note");
      const { rows } = await tx.query<{ kind: string }>(
        "update public.followup_tasks set done_at = now(), done_by = $3, note = coalesce(note, '') || $4 where id = $1 and business_id = $2 and done_at is null returning kind",
        [id, mm.businessId, user.id, `\nDone: ${note}`]);
      if (!rows[0]) throw new ApiError(404, "not_found", "Not found");
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "task", entityId: id, action: "task_done", reason: note, after: { kind: rows[0].kind } });
      return { id, done: true };
    }),
  );

  // =============================================================== client replies (FR-17, D12)
  app.post("/responses", WRITE, async (req, reply) => {
    // One transaction: the reply and every next step (hold, promise, dispute, opt-out, task) are saved together or not
    // at all (audit V6-01/02). The steps use the same code as the invoice page, so the same rules and audit apply.
    const out = await asUser(req, async (tx, user, m) => {
      // 1. Role first, then input.
      const mm = requireRole(m, ["admin", "member"]);
      const b = obj(req, ["customer_id", "invoice_ids", "category", "received_on", "note", "promise_date", "promise_amount", "until", "dispute_reason", "ai_suggestion"]);
      const customerId = typeof b.customer_id === "string" && UUID.test(b.customer_id) ? b.customer_id : null;
      if (!customerId) throw bad("Pick the client.", "customer_id");
      const category = CATEGORIES.find((c) => c === b.category);
      if (!category) throw bad("Pick what the client said.", "category");
      const raw = Array.isArray(b.invoice_ids) ? b.invoice_ids : [];
      if (!raw.every((x) => typeof x === "string" && UUID.test(x)) || raw.length > 50) throw bad("Invoices: please check this value.", "invoice_ids");
      const needs = NEEDS_INVOICES.includes(category);
      const ids = needs ? [...new Set(raw as string[])].sort() : [];
      if (needs && !ids.length) throw bad("Pick the invoice(s) the reply is about.", "invoice_ids");
      const ctx = await businessContext(tx, mm.businessId);
      const receivedOn = str(b.received_on, "received_on", 10) ?? ctx.today;
      if (!isIsoDate(receivedOn) || receivedOn > ctx.today) throw bad("The reply date must be a real date, not in the future.", "received_on");
      const note = str(b.note, "note", 1000);
      const promiseDate = str(b.promise_date, "promise_date", 10);
      const promiseAmount = str(b.promise_amount, "promise_amount", 30);
      const until = str(b.until, "until", 10);
      const disputeReason = str(b.dispute_reason, "dispute_reason", 30);
      if (category === "promise" && (!promiseDate || !isIsoDate(promiseDate))) throw bad("The promised date (YYYY-MM-DD).", "promise_date");
      if (category === "promise" && promiseAmount && ids.length > 1) {
        throw bad("An amount can only be given for one invoice. Leave it empty (the full balance of each), or record one invoice at a time.", "promise_amount");
      }
      if (category === "more_time" && (!until || !isIsoDate(until))) throw bad("Until when? (YYYY-MM-DD)", "until");
      if (category === "dispute" && (!disputeReason || !(disputeReason in DISPUTE_REASONS))) throw bad("Pick the dispute reason.", "dispute_reason");

      const { rows: cust } = await tx.query<{ id: string }>("select id from public.customers where id = $1 and business_id = $2", [customerId, mm.businessId]);
      if (!cust[0]) await notFoundLogged(tx, "customer_business", customerId, mm.businessId, user.id);
      const { rows: inv } = await tx.query<{ id: string; invoice_number: string }>(
        "select id, invoice_number from public.invoices where business_id = $1 and customer_id = $2 and id = any($3::uuid[])", [mm.businessId, customerId, ids]);
      if (inv.length !== ids.length) throw bad("Every invoice must belong to this client.", "invoice_ids");
      const number = new Map(inv.map((i) => [i.id, i.invoice_number]));
      const { rows: k } = await tx.query<{ id: string }>("select id from public.contacts where business_id = $1 and customer_id = $2 and is_billing", [mm.businessId, customerId]);
      if (category === "opt_out" && !k[0]) throw bad("This client has no billing contact to opt out.", "customer_id");

      // The same reply saved twice within 2 minutes (double click, retry) is refused, not repeated.
      const { rows: dup } = await tx.query(
        `select 1 from public.customer_responses where business_id = $1 and customer_id = $2 and category = $3 and received_on = $4
            and invoice_ids = $5::uuid[] and coalesce(note, '') = coalesce($6, '') and created_at > now() - interval '2 minutes'`,
        [mm.businessId, customerId, category, receivedOn, ids, note ?? null]);
      if (dup.length) throw new ApiError(409, "already_recorded", "This reply was just recorded. Refresh the page to see it.");

      // 2. The next step for each invoice. Any refusal undoes everything (nothing half-saved) and names the invoice.
      const actions: Array<{ invoice_id?: string; action: string; ok: boolean }> = [];
      const step = async (label: string, invoiceId: string | undefined, fn: () => Promise<Record<string, unknown>>) => {
        try {
          const r = await fn();
          actions.push({ invoice_id: invoiceId, action: r.no_op ? "already paid: nothing to do" : label, ok: true });
        } catch (e) {
          if (e instanceof ApiError) {
            throw new ApiError(e.statusCode, e.code, invoiceId ? `${number.get(invoiceId)}: ${e.message} Nothing was saved.` : `${e.message} Nothing was saved.`,
              { ...(invoiceId ? { invoice_id: invoiceId } : {}), step: label });
          }
          throw e;
        }
      };
      for (const id of [...ids].sort((x, y) => number.get(x)!.localeCompare(number.get(y)!))) {
        if (category === "payment_claimed") {
          await step("client says paid: on hold while you check", id, () => addHold(tx, mm, user, id, { type: "claimed_paid", claimed_on: receivedOn, ...(note ? { reference: note.slice(0, 200) } : {}) }));
        }
        if (category === "promise") {
          await step("promise recorded", id, () => recordPromise(tx, mm, user, id, { date: promiseDate, ...(promiseAmount ? { amount: promiseAmount } : {}), channel: "email" }));
        }
        if (category === "more_time") {
          await step(`paused until ${until}`, id, () => addHold(tx, mm, user, id, { type: "manual", until, reason: `More time asked${note ? `: ${note.slice(0, 200)}` : ""}` }));
        }
        if (category === "dispute") {
          await step("dispute opened", id, () => openDispute(tx, mm, user, id, { reason: disputeReason, ...(note ? { note } : {}) }));
        }
        if (category === "missing_po") await step("waiting for the PO number", id, () => addHold(tx, mm, user, id, { type: "missing_po" }));
      }
      if (category === "opt_out") {
        await step("billing contact opted out", undefined, () => optOutContact(tx, mm, user, k[0]!.id, { opted_out: true, reason: note?.slice(0, 300) ?? "Asked to stop reminders" }));
      }

      // 3. A task for a person when the reply needs an answer (a second question joins the open task), then the reply.
      let task: "created" | "added_to_open_task" | null = null;
      if (category === "question" || category === "other") {
        const text = `Reply to the client${note ? `: ${note.slice(0, 300)}` : ""}`;
        const { rows: open } = await tx.query<{ id: string }>(
          "select id from public.followup_tasks where business_id = $1 and customer_id = $2 and kind = 'answer_reply' and done_at is null for update", [mm.businessId, customerId]);
        if (open[0]) {
          await tx.query("update public.followup_tasks set note = left(coalesce(note, '') || chr(10) || $2, 2000) where id = $1", [open[0].id, text]);
          task = "added_to_open_task";
        } else {
          await tx.query("insert into public.followup_tasks (business_id, customer_id, kind, note, due_date) values ($1, $2, 'answer_reply', $3, $4)",
            [mm.businessId, customerId, text, receivedOn]);
          task = "created";
        }
        actions.push({ action: task === "created" ? "task for a person created" : "added to the open task for a person", ok: true });
      }
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.customer_responses (business_id, customer_id, invoice_ids, received_on, category, note, actions, created_by, confirmed_by, confirmed_at, ai_suggestion)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $8, now(), $9) returning id`,
        [mm.businessId, customerId, ids, receivedOn, category, note ?? null, JSON.stringify(actions), user.id, aiRecord(b.ai_suggestion, category)]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "customer", entityId: customerId, action: "reply_recorded",
        after: { category, invoices: ids.map((i) => number.get(i)), steps: actions.map((a) => a.action), task } });
      return { id: rows[0]!.id, category, actions };
    });
    reply.status(201);
    return out;
  });

  app.get("/responses", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const q = qp(req);
      const limit = Math.min(Math.max(Number.parseInt(q.limit ?? "20", 10) || 20, 1), 100);
      const customer = q.customer_id && UUID.test(q.customer_id) ? q.customer_id : null;
      const { rows } = await tx.query(
        `select r.id, r.customer_id, c.name as customer_name, r.category, r.received_on::text, r.note, r.actions, r.created_at::text,
                k.email as contact_email,
                (select coalesce(array_agg(i.invoice_number order by i.invoice_number), '{}') from public.invoices i where i.id = any(r.invoice_ids) and i.business_id = r.business_id) as invoice_numbers
           from public.customer_responses r join public.customers c on c.id = r.customer_id and c.business_id = r.business_id
           left join public.contacts k on k.customer_id = r.customer_id and k.business_id = r.business_id and k.is_billing
          where r.business_id = $1 and ($2::uuid is null or r.customer_id = $2) order by r.created_at desc limit $3`,
        [mm.businessId, customer, limit]);
      return { responses: rows };
    }),
  );

  // Every client of the business, with its billing email and open invoices (the reply form's client picker).
  app.get("/clients", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(
        `select c.id, c.name, k.email,
                coalesce((select json_agg(json_build_object('id', i.id, 'number', i.invoice_number) order by i.invoice_number)
                            from public.invoices i where i.business_id = c.business_id and i.customer_id = c.id and i.lifecycle = 'open'), '[]'::json) as invoices
           from public.customers c
           left join public.contacts k on k.customer_id = c.id and k.business_id = c.business_id and k.is_billing
          where c.business_id = $1 order by lower(c.name), c.id limit 5000`, [mm.businessId]);
      return { clients: rows };
    }),
  );

  // =============================================================== audit log (FR-20)
  const AUDIT_SQL = `
    select a.id::text, a.at::text, a.actor, a.entity, a.entity_id, a.action, a.reason, a.before, a.after
      from public.audit_events a
     where a.business_id = $1
       and ($2::text is null or a.entity = $2)
       and ($3::text is null or a.entity_id = $3::text or a.after->>'invoice_id' = $3::text)
       and ($4::uuid is null or a.actor = $4)
       and ($5::date is null or (a.at at time zone (select b.time_zone from public.businesses b where b.id = $1))::date >= $5::date)
       and ($6::date is null or (a.at at time zone (select b.time_zone from public.businesses b where b.id = $1))::date <= $6::date)
       and ($7::text is null or a.action ilike $7)
       and ($8::uuid is null or a.entity_id = $8::uuid::text
            or a.after->>'customer_id' = $8::uuid::text
            or a.entity_id in (select i.id::text from public.invoices i where i.business_id = $1 and i.customer_id = $8)
            or a.after->>'invoice_id' in (select i.id::text from public.invoices i where i.business_id = $1 and i.customer_id = $8)
            or a.entity_id in (select r.id::text from public.reminders r where r.business_id = $1 and r.customer_id = $8))`;
  const auditParams = (req: FastifyRequest, businessId: string) => {
    const q = qp(req);
    const date = (k: string) => (q[k] && ISO.test(q[k]!) ? q[k] : null);
    return [businessId, q.entity || null, q.entity_id || null, q.actor && UUID.test(q.actor) ? q.actor : null, date("from"), date("to"),
      q.action ? `%${q.action.replace(/[\\%_]/g, (c) => `\\${c}`).slice(0, 60)}%` : null,
      q.customer && UUID.test(q.customer) ? q.customer : null];
  };
  const actorNames = async (tx: Tx) => {
    const { rows } = await tx.query<{ user_id: string; email: string }>("select user_id, email from private.team_members()");
    return new Map(rows.map((r) => [r.user_id, r.email]));
  };

  app.get("/audit", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const q = qp(req);
      const limit = Math.min(Math.max(Number.parseInt(q.limit ?? "100", 10) || 100, 1), 500);
      const offset = Math.max(Number.parseInt(q.offset ?? "0", 10) || 0, 0);
      const { rows } = await tx.query<{ actor: string | null }>(`${AUDIT_SQL} order by a.at desc, a.id desc limit $9 offset $10`, [...auditParams(req, mm.businessId), limit, offset]);
      const names = await actorNames(tx);
      return { events: rows.map((r) => ({ ...r, actor_label: r.actor ? names.get(r.actor) ?? "Former member" : "System" })), limit, offset };
    }),
  );

  app.get("/audit/export.csv", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      const { rows } = await tx.query<Record<string, unknown>>(`${AUDIT_SQL} order by a.at, a.id limit 20001`, auditParams(req, mm.businessId));
      const cut = rows.length > 20000;
      if (cut) rows.length = 20000;
      const names = await actorNames(tx);
      const head = ["at", "who", "entity", "entity_id", "action", "reason", "before", "after"];
      const lines = rows.map((r) => [r.at, r.actor ? names.get(r.actor as string) ?? "Former member" : "System", r.entity, r.entity_id, r.action, r.reason, r.before, r.after].map(csvCell).join(","));
      reply.header("Content-Type", "text/csv; charset=utf-8");
      reply.header("Content-Disposition", 'attachment; filename="nochase-audit-log.csv"');
      // Cut at 20,000 rows: the last line says so (narrow the dates to get the rest).
      if (cut) lines.push(csvCell("Only the first 20,000 entries are in this file. Choose a shorter date range for the rest."));
      return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
    }),
  );

  // =============================================================== team page (FR-01 / D18)
  const teamError = (e: unknown): never => {
    const code = (e as { code?: string }).code;
    const msg = (e as Error).message;
    if (code === "42501") throw new ApiError(403, "forbidden", "Only an Admin can manage the team.");
    // "No sign-in" and "already in another business" get the same answer, so the page can't be used to find out who
    // uses NoChase (audit V6-04).
    if ((code === "P0002" && msg.startsWith("No NoChase sign-in")) || code === "23505") {
      throw new ApiError(404, "cannot_add", "This email can't be added. It needs a NoChase sign-in that isn't part of any business yet: ask the NoChase operator.");
    }
    if (code === "P0002") throw new ApiError(404, "not_found", "Not a member of this business.");
    if (code === "23514") throw new ApiError(409, "last_admin", msg.includes("removed") ? "The last Admin can't be removed." : "The last Admin must stay an Admin.");
    throw e;
  };
  app.get("/team", async (req) =>
    asUser(req, async (tx, _user, m) => {
      requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query("select user_id, email, role, created_at::text from private.team_members()");
      return { members: rows };
    }),
  );
  app.post("/team", WRITE, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const b = obj(req, ["email", "role"]);
      const email = str(b.email, "email", 254);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("Enter the person's email.", "email");
      if (!["admin", "member", "viewer"].includes(String(b.role))) throw bad("Pick a role.", "role");
      const uid = await tx.query<{ id: string }>("select private.team_add($1, $2) as id", [email, b.role]).then((r) => r.rows[0]!.id, teamError);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_added", after: { role: b.role, email } });
      reply.status(201);
      return { user_id: uid, role: b.role };
    }),
  );
  app.patch("/team/:userId", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const uid = (req.params as Record<string, string>).userId ?? "";
      if (!UUID.test(uid)) throw bad("Id: please check this value.", "userId");
      const b = obj(req, ["role"]);
      if (!["admin", "member", "viewer"].includes(String(b.role))) throw bad("Pick a role.", "role");
      const { rows: cur } = await tx.query<{ role: string }>("select role from private.team_members() where user_id = $1", [uid]);
      await tx.query("select private.team_set_role($1, $2)", [uid, b.role]).catch(teamError);
      if (cur[0] && cur[0].role !== b.role) {
        await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_role_changed", before: { role: cur[0].role }, after: { role: b.role } });
      }
      return { user_id: uid, role: b.role };
    }),
  );
  app.post("/team/:userId/remove", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const uid = (req.params as Record<string, string>).userId ?? "";
      if (!UUID.test(uid)) throw bad("Id: please check this value.", "userId");
      obj(req, []);
      const { rows: cur } = await tx.query<{ role: string }>("select role from private.team_members() where user_id = $1", [uid]);
      if (!cur[0]) throw new ApiError(404, "not_found", "Not a member of this business.");
      // Audited first: an Admin removing themselves can't write to this business's log afterwards (V6-11).
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_removed", before: { role: cur[0].role } });
      await tx.query("select private.team_remove($1)", [uid]).catch(teamError);
      return { user_id: uid, removed: true };
    }),
  );

  // =============================================================== dashboard activity (FR-21 / D39)
  app.get("/dashboard/activity", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows: week } = await tx.query<{ sent: number; blocked: number; replies: number }>(
        `select (select count(*)::int from public.deliveries d where d.business_id = $1 and d.result::text = 'sent' and d.attempted_at > now() - interval '7 days') as sent,
                (select count(*)::int from public.audit_events a where a.business_id = $1 and a.action = 'send_blocked' and a.at > now() - interval '7 days') as blocked,
                (select count(*)::int from public.customer_responses r where r.business_id = $1 and r.created_at > now() - interval '7 days') as replies`,
        [mm.businessId]);
      // Paid after reminder: invoices that got a reminder in the last 30 days, and how many of them are now paid.
      const { rows: paid } = await tx.query<{ reminded: number; paid: number }>(
        `with reminded as (
           select distinct ri.invoice_id from public.deliveries d join public.reminder_invoices ri on ri.reminder_id = d.reminder_id and ri.business_id = d.business_id
            where d.business_id = $1 and d.result::text = 'sent' and d.attempted_at > now() - interval '30 days')
         select count(*)::int as reminded, count(*) filter (where i.lifecycle = 'settled')::int as paid
           from reminded r join public.invoices i on i.id = r.invoice_id`, [mm.businessId]);
      const { rows: tasks } = await tx.query<{ n: number }>("select count(*)::int as n from public.followup_tasks where business_id = $1 and done_at is null", [mm.businessId]);
      const { rows: last } = await tx.query("select started_at::text, trigger, summary from public.job_runs where business_id = $1 order by started_at desc limit 1", [mm.businessId]);
      const { rows: latest } = await tx.query(
        `select c.name as customer_name, k.email as contact_email,
                (select coalesce(array_agg(i.invoice_number order by i.invoice_number), '{}') from public.invoices i where i.id = any(r.invoice_ids) and i.business_id = r.business_id) as invoice_numbers
           from public.customer_responses r join public.customers c on c.id = r.customer_id and c.business_id = r.business_id
           left join public.contacts k on k.customer_id = r.customer_id and k.business_id = r.business_id and k.is_billing
          where r.business_id = $1 order by r.created_at desc limit 1`, [mm.businessId]);
      return { week: week[0], paid_after_reminder: paid[0], open_tasks: tasks[0]!.n, last_daily_run: last[0] ?? null, latest_reply: latest[0] ?? null };
    }),
  );

  // =============================================================== staff health screen (D37 option A)
  app.get("/ops/health", async (req) =>
    asUser(req, async (tx) => {
      const { rows: s } = await tx.query<{ ok: boolean }>("select private.is_staff() as ok");
      if (!s[0]?.ok) throw new ApiError(403, "forbidden", "NoChase staff only.");
      const { rows } = await tx.query("select * from private.ops_summary()");
      // The exchange-rates job belongs to no business, so it has its own line (audit V8-A1).
      const { rows: fx } = await tx.query("select last_day::text, last_fetched_at, currencies, failures_7d, last_failure_at from private.fx_status()");
      return { businesses: rows, fx: fx[0] ?? null, generated_at: new Date().toISOString() };
    }),
  );
}
