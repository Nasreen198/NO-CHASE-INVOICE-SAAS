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
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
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
    // 1. Role and input, in that order.
    const v = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const b = obj(req, ["customer_id", "invoice_ids", "category", "received_on", "note", "promise_date", "promise_amount", "until", "dispute_reason"]);
      const customerId = typeof b.customer_id === "string" && UUID.test(b.customer_id) ? b.customer_id : null;
      if (!customerId) throw bad("Pick the client.", "customer_id");
      const category = CATEGORIES.find((c) => c === b.category);
      if (!category) throw bad("Pick what the client said.", "category");
      const ids = Array.isArray(b.invoice_ids) ? b.invoice_ids : [];
      if (!ids.every((x) => typeof x === "string" && UUID.test(x)) || ids.length > 50) throw bad("Invoices: please check this value.", "invoice_ids");
      if (NEEDS_INVOICES.includes(category) && !ids.length) throw bad("Pick the invoice(s) the reply is about.", "invoice_ids");
      const ctx = await businessContext(tx, mm.businessId);
      const receivedOn = str(b.received_on, "received_on", 10) ?? ctx.today;
      if (!ISO.test(receivedOn) || receivedOn > ctx.today) throw bad("The reply date can't be in the future.", "received_on");
      const { rows: cust } = await tx.query<{ id: string }>("select id from public.customers where id = $1 and business_id = $2", [customerId, mm.businessId]);
      if (!cust[0]) await notFoundLogged(tx, "customer_business", customerId, mm.businessId, _user.id);
      const { rows: inv } = await tx.query<{ id: string }>(
        "select id from public.invoices where business_id = $1 and customer_id = $2 and id = any($3::uuid[])", [mm.businessId, customerId, ids]);
      if (inv.length !== new Set(ids).size) throw bad("Every invoice must belong to this client.", "invoice_ids");
      const { rows: k } = await tx.query<{ id: string }>("select id from public.contacts where business_id = $1 and customer_id = $2 and is_billing", [mm.businessId, customerId]);
      return {
        customerId, category, ids: [...new Set(ids as string[])], receivedOn, contactId: k[0]?.id ?? null,
        note: str(b.note, "note", 1000), promiseDate: str(b.promise_date, "promise_date", 10), promiseAmount: str(b.promise_amount, "promise_amount", 30),
        until: str(b.until, "until", 10), disputeReason: str(b.dispute_reason, "dispute_reason", 30),
      };
    });
    if (v.category === "dispute" && (!v.disputeReason || !(v.disputeReason in DISPUTE_REASONS))) throw bad("Pick the dispute reason.", "dispute_reason");
    if (v.category === "more_time" && (!v.until || !ISO.test(v.until))) throw bad("Until when? (YYYY-MM-DD)", "until");
    if (v.category === "promise" && (!v.promiseDate || !ISO.test(v.promiseDate))) throw bad("The promised date (YYYY-MM-DD).", "promise_date");
    if (v.category === "opt_out" && !v.contactId) throw bad("This client has no billing contact to opt out.", "customer_id");

    // 2. The next step, through the same actions as the invoice page (same rules, checks and audit).
    const fwd = (method: "POST" | "PATCH", url: string, payload: Record<string, unknown>) => app.inject({
      method, url, payload,
      headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["content-length", "host", "connection", "transfer-encoding"].includes(k))) as Record<string, string>,
    });
    const actions: Array<{ invoice_id?: string; action: string; ok: boolean; message?: string }> = [];
    const run = async (label: string, method: "POST" | "PATCH", url: string, payload: Record<string, unknown>, invoiceId?: string) => {
      const r = await fwd(method, url, payload);
      const ok = r.statusCode < 300;
      actions.push({ invoice_id: invoiceId, action: label, ok, message: ok ? undefined : (r.json() as { message?: string }).message });
    };
    for (const id of NEEDS_INVOICES.includes(v.category) ? v.ids : []) {
      if (v.category === "payment_claimed") await run("client says paid: checking", "POST", `/invoices/${id}/holds`, { type: "claimed_paid", claimed_on: v.receivedOn, ...(v.note ? { reference: v.note.slice(0, 200) } : {}) }, id);
      if (v.category === "promise") await run("promise recorded", "POST", `/invoices/${id}/promises`, { date: v.promiseDate, ...(v.promiseAmount ? { amount: v.promiseAmount } : {}), channel: "email" }, id);
      if (v.category === "more_time") await run("on hold (more time)", "POST", `/invoices/${id}/holds`, { type: "manual", until: v.until, reason: `More time asked${v.note ? `: ${v.note.slice(0, 200)}` : ""}` }, id);
      if (v.category === "dispute") await run("dispute opened", "POST", `/invoices/${id}/disputes`, { reason: v.disputeReason, ...(v.note ? { note: v.note.slice(0, 500) } : {}) }, id);
      if (v.category === "missing_po") await run("waiting for PO", "POST", `/invoices/${id}/holds`, { type: "missing_po" }, id);
    }
    if (v.category === "opt_out") await run("contact opted out", "PATCH", `/contacts/${v.contactId}`, { opted_out: true, reason: v.note?.slice(0, 300) ?? "Asked to stop reminders" });

    // 3. The reply itself (and a task for a person when it needs an answer).
    const saved = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.customer_responses (business_id, customer_id, invoice_ids, received_on, category, note, actions, created_by, confirmed_by, confirmed_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $8, now()) returning id`,
        [mm.businessId, v.customerId, v.ids, v.receivedOn, v.category, v.note ?? null, JSON.stringify(actions), user.id]);
      if (v.category === "question" || v.category === "other") {
        await tx.query(
          `insert into public.followup_tasks (business_id, customer_id, kind, note, due_date) values ($1, $2, 'answer_reply', $3, $4)
           on conflict (business_id, customer_id, kind) where done_at is null and customer_id is not null do nothing`,
          [mm.businessId, v.customerId, `Reply to the client${v.note ? `: ${v.note.slice(0, 300)}` : ""}`, v.receivedOn]);
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "customer", entityId: v.customerId, action: "reply_recorded",
        after: { category: v.category, invoices: v.ids.length, actions: actions.map((a) => `${a.action}: ${a.ok ? "ok" : "failed"}`) } });
      return rows[0]!.id;
    });
    reply.status(201);
    return { id: saved, category: v.category, actions };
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

  // =============================================================== audit log (FR-20)
  const AUDIT_SQL = `
    select a.id::text, a.at::text, a.actor, a.entity, a.entity_id, a.action, a.reason, a.before, a.after
      from public.audit_events a
     where a.business_id = $1
       and ($2::text is null or a.entity = $2)
       and ($3::text is null or a.entity_id = $3 or a.after->>'invoice_id' = $3)
       and ($4::uuid is null or a.actor = $4)
       and ($5::date is null or a.at >= $5::date)
       and ($6::date is null or a.at < $6::date + 1)
       and ($7::text is null or a.action ilike $7)`;
  const auditParams = (req: FastifyRequest, businessId: string) => {
    const q = qp(req);
    const date = (k: string) => (q[k] && ISO.test(q[k]!) ? q[k] : null);
    return [businessId, q.entity || null, q.entity_id || null, q.actor && UUID.test(q.actor) ? q.actor : null, date("from"), date("to"),
      q.action ? `%${q.action.replace(/[\\%_]/g, (c) => `\\${c}`).slice(0, 60)}%` : null];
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
      const { rows } = await tx.query<{ actor: string | null }>(`${AUDIT_SQL} order by a.at desc, a.id desc limit $8 offset $9`, [...auditParams(req, mm.businessId), limit, offset]);
      const names = await actorNames(tx);
      return { events: rows.map((r) => ({ ...r, actor_label: r.actor ? names.get(r.actor) ?? "Former member" : "System" })), limit, offset };
    }),
  );

  app.get("/audit/export.csv", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      const { rows } = await tx.query<Record<string, unknown>>(`${AUDIT_SQL} order by a.at, a.id limit 20000`, auditParams(req, mm.businessId));
      const names = await actorNames(tx);
      const head = ["at", "who", "entity", "entity_id", "action", "reason", "before", "after"];
      const lines = rows.map((r) => [r.at, r.actor ? names.get(r.actor as string) ?? "Former member" : "System", r.entity, r.entity_id, r.action, r.reason, r.before, r.after].map(csvCell).join(","));
      reply.header("Content-Type", "text/csv; charset=utf-8");
      reply.header("Content-Disposition", 'attachment; filename="nochase-audit-log.csv"');
      return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
    }),
  );

  // =============================================================== team page (FR-01 / D18)
  const teamError = (e: unknown): never => {
    const code = (e as { code?: string }).code;
    const msg = (e as Error).message;
    if (code === "42501") throw new ApiError(403, "forbidden", "Only an Admin can manage the team.");
    if (code === "P0002") throw new ApiError(404, "not_found", msg.startsWith("No NoChase sign-in") ? "No NoChase sign-in exists for this email yet. Ask the NoChase operator to create it first." : "Not a member of this business.");
    if (code === "23505") throw new ApiError(409, "already_member", "This person already belongs to a business (one business per person).");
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
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_added", after: { role: b.role } });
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
      await tx.query("select private.team_set_role($1, $2)", [uid, b.role]).catch(teamError);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_role_changed", after: { role: b.role } });
      return { user_id: uid, role: b.role };
    }),
  );
  app.post("/team/:userId/remove", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const uid = (req.params as Record<string, string>).userId ?? "";
      if (!UUID.test(uid)) throw bad("Id: please check this value.", "userId");
      obj(req, []);
      await tx.query("select private.team_remove($1)", [uid]).catch(teamError);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "membership", entityId: uid, action: "member_removed" });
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
      return { week: week[0], paid_after_reminder: paid[0], open_tasks: tasks[0]!.n, last_daily_run: last[0] ?? null };
    }),
  );

  // =============================================================== staff health screen (D37 option A)
  app.get("/ops/health", async (req) =>
    asUser(req, async (tx) => {
      const { rows: s } = await tx.query<{ ok: boolean }>("select private.is_staff() as ok");
      if (!s[0]?.ok) throw new ApiError(403, "forbidden", "NoChase staff only.");
      const { rows } = await tx.query("select * from private.ops_summary()");
      return { businesses: rows, generated_at: new Date().toISOString() };
    }),
  );
}
