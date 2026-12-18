/**
 * Milestone 4 routes: priority list (FR-11) and reminder drafts (FR-12, FR-13).
 * Roles are checked before the body is read. Approval and sending come in Milestone 5.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { rank, type PriorityClient } from "./priority.js";
import { checkDraft, contentHash, draftStaleness, generateDraft, recheckDrafts } from "./reminders.js";
import { businessContext, evaluateInvoices } from "./status.js";
import { TEMPLATE_LABEL, type FactsSnapshot } from "./templates.js";
import { notFoundLogged } from "./routes-m2.js";
import { refuseIfSending, revokeApprovalForEdit } from "./sending.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
interface AuthUser { id: string }
export interface M4Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: AuthUser, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const WRITE_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}
function body(req: FastifyRequest, allowed: string[]): Record<string, string> {
  const b = req.body as Record<string, unknown> | null | undefined;
  if (b !== undefined && b !== null && (typeof b !== "object" || Array.isArray(b))) throw bad("The request body must be a JSON object.");
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(b ?? {})) {
    if (!allowed.includes(k)) throw bad(`Unknown field: ${k}.`, k);
    if (v === null || v === undefined) continue;
    if (typeof v !== "string") throw bad(`${k}: please check this value.`, k);
    out[k] = v;
  }
  return out;
}

interface DraftRow {
  id: string; customer_id: string; customer_name: string; recipient: string; subject: string; body: string; template_name: string;
  facts_snapshot: FactsSnapshot; status: string; block_reason: string | null; checks: { ok: boolean; problems: string[]; warnings?: string[] } | null;
  created_at: string; updated_at: string; content_hash: string; sent_at: string | null; approval_expires_at: string | null;
  delivery_status: "sent" | "delivered" | "read" | "failed" | null;
  channel: "email" | "whatsapp";
}
const DRAFT_SQL = `
  select r.id, r.customer_id, c.name as customer_name, r.channel::text as channel, r.recipient, r.subject, r.body, r.template_name, r.facts_snapshot,
         r.status::text, r.block_reason, r.checks, r.created_at::text, r.updated_at::text, r.content_hash, r.sent_at::text,
         (select d.delivery_status from public.deliveries d where d.reminder_id = r.id and d.business_id = r.business_id
           and d.channel = r.channel order by d.attempted_at desc limit 1) as delivery_status,
         (select a.expires_at::text from public.approvals a where a.reminder_id = r.id and a.invalidated_at is null) as approval_expires_at
    from public.reminders r join public.customers c on c.id = r.customer_id and c.business_id = r.business_id`;
const draftJson = (d: DraftRow) => ({ ...d, template_label: TEMPLATE_LABEL[d.template_name as keyof typeof TEMPLATE_LABEL] ?? d.template_name });

export function registerM4(app: FastifyInstance, h: M4Helpers) {
  const { asUser, requireRole } = h;

  // ---- priority list (FR-11): clients with ready invoices, ranked, each with its reason ----
  app.get("/priority", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);
      const readyIds = [...ev.entries()].filter(([, e]) => e.chase.allowed).map(([id]) => id);
      if (!readyIds.length) return { today: ctx.today, clients: [] };
      const { rows } = await tx.query<{
        id: string; customer_id: string; customer_name: string; invoice_number: string; currency: string; currency_exponent: number;
        balance_minor: string; due_date: string; reminder_count: number; promise_date: string | null; draft_id: string | null;
      }>(
        `select i.id, i.customer_id, c.name as customer_name, i.invoice_number, i.currency::text, i.currency_exponent, b.balance_minor::text,
                i.due_date::text, i.reminder_count,
                (select p.promised_date::text from (select q.promised_date, q.status from public.promises q where q.invoice_id = i.id
                   order by (q.status = 'open') desc, q.created_at desc limit 1) p where p.status in ('open', 'broken')) as promise_date,
                (select r.id from public.reminders r where r.business_id = i.business_id and r.customer_id = i.customer_id and r.status in ('draft', 'blocked', 'approved', 'queued', 'failed')
                   order by r.created_at desc limit 1) as draft_id
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
          where i.business_id = $1 and i.id = any($2::uuid[]) order by c.name, i.due_date`, [mm.businessId, readyIds]);
      const byCustomer = new Map<string, PriorityClient & { draft_id: string | null }>();
      for (const r of rows) {
        const e = ev.get(r.id)!;
        const c = byCustomer.get(r.customer_id) ?? { customer_id: r.customer_id, customer_name: r.customer_name, invoices: [], draft_id: r.draft_id };
        c.invoices.push({
          id: r.id, number: r.invoice_number, currency: r.currency, exponent: r.currency_exponent, balance_minor: r.balance_minor,
          due_date: r.due_date, days_late: e.daysLate, reminder_count: r.reminder_count,
          broken_promise_date: e.status.code === "broken_promise" ? r.promise_date : null,
        });
        byCustomer.set(r.customer_id, c);
      }
      const drafts = new Map([...byCustomer.values()].map((c) => [c.customer_id, c.draft_id]));
      return { today: ctx.today, clients: rank([...byCustomer.values()]).map((c) => ({ ...c, draft_id: drafts.get(c.customer_id) ?? null })) };
    }),
  );

  // ---- make a draft for one client (FR-12) ----
  app.post("/reminders/generate", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const b = body(req, ["customer_id"]);
      if (!b.customer_id || !UUID.test(b.customer_id)) throw bad("Choose a client.", "customer_id");
      const { rows } = await tx.query("select 1 from public.customers where id = $1 and business_id = $2", [b.customer_id, mm.businessId]);
      if (!rows.length) await notFoundLogged(tx, "customer_business", b.customer_id, mm.businessId, user.id);
      const id = await generateDraft(tx, mm.businessId, user.id, b.customer_id);
      const { rows: d } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.id = $1`, [id]);
      reply.status(201);
      return draftJson(d[0]!);
    }),
  );

  // ---- drafts list: open ones first, then the last 20 closed ----
  app.get("/reminders", async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      void user;
      // Reads never change data (audit V4-08): drafts are re-checked whenever their facts change, and at approval.
      const { rows: open } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.business_id = $1 and r.status in ('draft', 'blocked', 'approved', 'queued', 'failed') order by r.created_at desc`, [mm.businessId]);
      const { rows: closed } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.business_id = $1 and r.status in ('sent', 'cancelled') order by r.updated_at desc limit 20`, [mm.businessId]);
      return { open: open.map(draftJson), recent: closed.map(draftJson) };
    }),
  );

  app.get("/reminders/:id", async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = idParam(req);
      const { rows: one } = await tx.query<{ customer_id: string; status: string }>(
        "select customer_id, status::text from public.reminders where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!one[0]) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      const { rows } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.id = $1`, [id]);
      const d = draftJson(rows[0]!);
      // Read-only: say if today's facts would give a different draft (e.g. a day passed and payment data went stale).
      // also for approved ones: the screen then warns that sending will be blocked or rebuilt (V5-09)
      const stale = ["draft", "blocked", "approved", "queued", "failed"].includes(d.status) ? await draftStaleness(tx, mm.businessId, d.customer_id, d.facts_snapshot) : null;
      // If the re-check replaced it, point to the new draft.
      const { rows: next } = await tx.query<{ id: string }>(
        "select id from public.reminders where customer_id = $1 and business_id = $2 and status in ('draft', 'blocked') and id <> $3", [d.customer_id, mm.businessId, id]);
      return { ...d, replaced_by: d.status === "cancelled" ? next[0]?.id ?? null : null, facts_changed: stale };
    }),
  );

  // ---- edit a draft's text; the checks run again (FR-12) ----
  app.patch("/reminders/:id", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = body(req, ["subject", "body"]);
      if (b.subject === undefined && b.body === undefined) throw bad("Send a subject or a body.");
      if (b.subject !== undefined && (b.subject.trim() === "" || b.subject.length > 200)) throw bad("Subject must be 1 to 200 characters.", "subject");
      if (b.subject !== undefined && /[\r\n]/.test(b.subject)) throw bad("The subject must be one line.", "subject");
      if (b.body !== undefined && (b.body.trim() === "" || b.body.length > 5000)) throw bad("Message must be 1 to 5,000 characters.", "body");
      const { rows } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.id = $1 and r.business_id = $2 for update of r`, [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      const d = rows[0]!;
      // M13: a WhatsApp reminder must match the approved template word for word, so its wording is not edited.
      if (d.channel === "whatsapp") throw new ApiError(409, "whatsapp_fixed_wording", "A WhatsApp reminder uses fixed wording and can't be edited. Change the channel to email to write your own text.");
      if (!["draft", "blocked", "approved", "queued", "failed"].includes(d.status)) throw new ApiError(409, "not_editable", "Only an open draft can be edited.");
      // FR-14 AC1: editing after approval sends it back to draft (the approval no longer counts).
      // Called for every status: a draft can also have an earlier send whose outcome is unknown (a paused or
      // expired approval), and new text would then risk a second email (M12 review).
      await revokeApprovalForEdit(tx, id);
      // The facts must still be current before an edit is accepted.
      await recheckDrafts(tx, mm.businessId, user.id, { customerIds: [d.customer_id] });
      const { rows: still } = await tx.query<{ status: string }>("select status::text from public.reminders where id = $1", [id]);
      if (still[0]!.status === "cancelled") throw new ApiError(409, "facts_changed", "The invoices changed since this draft was made. A new draft was prepared; edit that one.");
      const subject = b.subject ?? d.subject;
      const text = (b.body ?? d.body).replace(/\r\n/g, "\n");
      const checks = await checkDraft(tx, mm.businessId, d.facts_snapshot, subject, text);
      const prev = d.checks?.warnings ?? [];
      await tx.query(
        `update public.reminders set subject = $2, body = $3, content_hash = $4, status = $5, block_reason = $6, checks = $7, source = 'template', updated_at = now()
          where id = $1`,
        [id, subject, text, contentHash(d.recipient, subject, text, d.facts_snapshot), checks.ok ? "draft" : "blocked", checks.ok ? null : checks.problems[0],
         JSON.stringify({ ...checks, warnings: prev })]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "reminder", entityId: id, action: "draft_edited",
        before: { content_hash: d.content_hash }, after: { checks_ok: checks.ok, problems: checks.problems } });
      const { rows: out } = await tx.query<DraftRow>(`${DRAFT_SQL} where r.id = $1`, [id]);
      return draftJson(out[0]!);
    }),
  );

  // ---- discard a draft ----
  app.post("/reminders/:id/discard", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      body(req, []);
      const { rows } = await tx.query<{ status: string }>("select status::text from public.reminders where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      if (!["draft", "blocked", "approved", "queued", "failed"].includes(rows[0]!.status)) throw new ApiError(409, "not_open", "This draft is no longer open.");
      await refuseIfSending(tx, id);
      await tx.query("update public.approvals set invalidated_at = now(), invalidated_reason = 'Discarded' where reminder_id = $1 and invalidated_at is null", [id]);
      await tx.query("update public.reminders set status = 'cancelled', block_reason = 'Discarded', updated_at = now() where id = $1", [id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "reminder", entityId: id, action: "draft_discarded" });
      return { id, status: "cancelled" };
    }),
  );
}
