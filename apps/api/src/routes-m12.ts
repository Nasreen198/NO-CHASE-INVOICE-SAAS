/**
 * Milestone 12 routes (D79, Nasreen 2026-12-10; Razeen to confirm): push approved payments to Xero.
 * Admin = A, Accounts team = M, Viewer = V.
 *   GET    /accounting/push                      A M V  the pushes (newest first) with every call to Xero
 *   GET    /accounting/push/candidates           A M V  payments a person recorded that could be pushed
 *   POST   /accounting/push                      A M    prepare: { payment_ids } -> waiting for approval
 *   POST   /accounting/push/:id/approve          A      checks Xero live, then approved (the job sends it)
 *   POST   /accounting/push/:id/cancel           A, or who prepared it (never once a send was attempted)
 *   POST   /accounting/push/:id/retry            A      failed or blocked -> back to approval, with a new picture of Xero
 *   POST   /accounting/push/:id/mark-in-xero     A      blocked as "Xero may already have this payment": link that one
 *   POST   /accounting/push/connect              A      the write-enabled Xero sign-in (its own Composio auth config)
 *   POST   /accounting/push/connect/confirm      A      after that sign-in: same organisation as the read connection, or refused
 *   DELETE /accounting/push/connection           A      removes the write access and switches push off
 *   GET    /accounting/xero/accounts             A      bank accounts that can take payments
 *   PUT    /accounting/push/settings             A      { enabled?, account_id? }
 *   GET    /accounting/imported/invoices|contacts A M V read only: what came in from the accounting tool
 * Everything that reaches Xero answers 503 "push_off" unless the server flag ACCOUNTING_PUSH_ENABLED=true is set.
 * No Composio call runs while a database connection is held (as M10's V10-A1).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError, conflict, notFound } from "./errors.js";
import { writeAudit } from "./audit.js";
import { enqueueJob } from "./jobs.js";
import { toDecimal } from "./money.js";
import { minorOf } from "./accounting-sync.js";
import { BooksServiceError, type BooksConnectionStatus } from "./accounting.js";
import {
  checkAgainstXero, newCode, nochaseCheck, pushConnection, pushOff, ROW_SELECT, xeroTrouble,
  type ConfigWithPush, type PushRow, type XeroResult,
} from "./accounting-push.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M12Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  accounting: ConfigWithPush;
}

const WRITE_LIMIT = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const idParam = (req: FastifyRequest) => {
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) throw bad("Push id: please check this value.", "id");
  return id;
};
const setupError = (what: string, e: unknown) =>
  e instanceof BooksServiceError
    ? new ApiError(502, "accounting_unavailable", `The accounting service ${what} (${e.status}${e.reason ? `: ${e.reason}` : ""}).`)
    : new ApiError(502, "accounting_unavailable", "The accounting service couldn't be reached right now. Try again.");

/** The public shape of a push row (no idempotency key, no Composio ids). */
function view(r: PushRow & { invoice_number?: string; customer_name?: string; prepared_by_email?: string | null; approved_by_email?: string | null }) {
  return {
    id: r.id, status: r.status, code: r.code, marker: `NoChase P-${r.code}`, invoice_id: r.invoice_id, invoice_number: r.invoice_number ?? null,
    customer_name: r.customer_name ?? null, payment_id: r.payment_id, amount: toDecimal(r.amount_minor, r.currency_exponent), currency: r.currency,
    paid_on: r.paid_on, reference: r.reference,
    xero_seen: r.seen_amount_due_minor === null ? null : { amount_due: toDecimal(r.seen_amount_due_minor, r.currency_exponent) },
    prepared_by: r.prepared_by, approved_by: r.approved_by, sends: r.sends, next_attempt_at: r.next_attempt_at,
    xero_payment_id: r.external_id, possible_match_in_xero: r.match_external_id, last_error: r.last_error,
  };
}

export function registerM12(app: FastifyInstance, h: M12Helpers) {
  const { asUser, requireRole, accounting } = h;
  const push = () => { if (!accounting.push) throw pushOff(); return accounting.push; };

  /** The connection, ready for push (or a plain reason why not). */
  async function ready(tx: Tx, businessId: string, needEnabled = false) {
    const c = await pushConnection(tx, businessId);
    if (!c || c.status !== "connected" || c.provider !== "xero" || !c.org_id) throw conflict("not_connected", "Connect Xero first.");
    if (c.push_status !== "connected" || !c.push_connected_account_id) throw conflict("push_not_set_up", "Set up push first: an Admin signs in to Xero for push on the Xero page.");
    if (needEnabled && (!c.push_enabled || !c.push_account_id)) throw conflict("push_switched_off", "Push to Xero is switched off for this business. An Admin switches it on and chooses the bank account.");
    return c;
  }
  async function rowById(tx: Tx, businessId: string, id: string, lock = false): Promise<PushRow> {
    const { rows } = await tx.query<PushRow>(`select ${ROW_SELECT} from public.accounting_push_items where id = $1 and business_id = $2 ${lock ? "for update" : ""}`, [id, businessId]);
    if (!rows[0]) throw notFound("Push not found");
    return rows[0];
  }
  const audit = (tx: Tx, businessId: string, actor: string, action: string, row: PushRow | null, after: Record<string, unknown>) =>
    writeAudit(tx, { businessId, actor, entity: "accounting_push", entityId: row?.id ?? businessId, action,
      after: row ? { invoice_id: row.invoice_id, payment_id: row.payment_id, amount: toDecimal(row.amount_minor, row.currency_exponent), currency: row.currency, code: row.code, ...after } : after });

  // ---- lists (every role) ----
  app.get("/accounting/push", async (req) =>
    asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<PushRow & { invoice_number: string; customer_name: string; prepared_at: Date }>(
        `select p.*, i.invoice_number, c.name as customer_name
           from (select ${ROW_SELECT}, prepared_at from public.accounting_push_items where business_id = $1 order by prepared_at desc limit 100) p
           join public.invoices i on i.id = p.invoice_id join public.customers c on c.id = i.customer_id
          order by p.prepared_at desc`, [mm.businessId]);
      const ids = rows.map((r) => r.id);
      const { rows: att } = await tx.query<{ item_id: string; at: string; step: string; http_status: number | null; outcome: string; detail: string | null }>(
        `select item_id, at::text, step, http_status, outcome, detail from public.accounting_push_attempts
          where business_id = $1 and item_id = any($2::uuid[]) order by at desc`, [mm.businessId, ids]);
      const counts: Record<string, number> = {};
      for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
      return {
        available: Boolean(accounting.push), counts,
        items: rows.map((r) => ({ ...view(r), prepared_at: r.prepared_at, calls: att.filter((a) => a.item_id === r.id).slice(0, 10).map(({ item_id: _x, ...a }) => a) })),
      };
    }));

  app.get("/accounting/push/candidates", async (req) =>
    asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const c = await pushConnection(tx, mm.businessId);
      if (!c || c.status !== "connected" || c.provider !== "xero" || !c.org_id) return { candidates: [] };
      const { rows } = await tx.query(
        `select p.id as payment_id, p.amount_minor::text, p.currency, i.currency_exponent, p.paid_on::text, p.reference, p.source,
                i.id as invoice_id, i.invoice_number, cu.name as customer_name, b.balance_minor::text
           from public.payments p join public.invoices i on i.id = p.invoice_id join public.customers cu on cu.id = i.customer_id
           join public.invoice_balances b on b.invoice_id = i.id
          where p.business_id = $1 and p.kind = 'payment' and p.source in ('manual', 'csv')
            and i.external_provider = 'xero' and left(i.external_id, length($2)) = $2 and i.lifecycle <> 'void'
            and not exists (select 1 from public.accounting_push_items x where x.business_id = $1 and x.payment_id = p.id and x.status <> 'cancelled')
            and (select coalesce(sum(case q.kind when 'payment' then q.amount_minor when 'reversal' then -q.amount_minor else 0 end), 0)
                   from public.payments q where q.invoice_id = i.id and q.source in ('manual', 'csv'))
                >= p.amount_minor + (select coalesce(sum(x.amount_minor), 0) from public.accounting_push_items x where x.invoice_id = i.id and x.status <> 'cancelled')
          order by p.paid_on desc, p.created_at desc limit 200`, [mm.businessId, `${c.org_id}:`]);
      return {
        candidates: rows.map((r: Record<string, string | number>) => ({
          payment_id: r.payment_id, invoice_id: r.invoice_id, invoice_number: r.invoice_number, customer_name: r.customer_name,
          amount: toDecimal(String(r.amount_minor), Number(r.currency_exponent)), currency: r.currency, paid_on: r.paid_on,
          reference: r.reference, source: r.source, balance: toDecimal(String(r.balance_minor), Number(r.currency_exponent)),
        })),
      };
    }));

  // ---- prepare (Admin, Accounts team): reads each invoice in Xero once, then saves the picture ----
  app.post("/accounting/push", WRITE_LIMIT, async (req, reply) => {
    const cfg = push();
    const b = (req.body ?? {}) as { payment_ids?: unknown };
    const ids = Array.isArray(b.payment_ids) ? [...new Set(b.payment_ids)] : [];
    if (!ids.length || ids.length > 20 || !ids.every((x) => typeof x === "string" && UUID.test(x))) throw bad("Choose 1 to 20 payments.", "payment_ids");
    const { mm, conn, pays } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const conn = await ready(tx, mm.businessId);
      const { rows: pays } = await tx.query<{ id: string; invoice_id: string; invoice_number: string; external_id: string; amount_minor: string; currency: string;
        currency_exponent: number; paid_on: string; reference: string | null; ok: boolean; why: string | null }>(
        `select p.id, i.id as invoice_id, i.invoice_number, i.external_id, p.amount_minor::text, p.currency, i.currency_exponent, p.paid_on::text, p.reference,
                (p.kind = 'payment' and p.source in ('manual', 'csv') and i.external_provider = 'xero' and left(i.external_id, length($3)) = $3 and i.lifecycle <> 'void') as ok,
                case when p.kind <> 'payment' then 'only payments are pushed (not credit notes or reversals)'
                     when p.source = 'sync' then 'it came from Xero'
                     when i.external_provider is distinct from 'xero' or left(i.external_id, length($3)) <> $3 then 'its invoice isn''t linked to the connected Xero organisation'
                     when i.lifecycle = 'void' then 'its invoice is void' end as why
           from public.payments p join public.invoices i on i.id = p.invoice_id
          where p.business_id = $1 and p.id = any($2::uuid[])`, [mm.businessId, ids, `${conn.org_id}:`]);
      if (pays.length !== ids.length) throw notFound("Payment not found");
      const badOne = pays.find((p) => !p.ok);
      if (badOne) throw conflict("not_pushable", `The payment on ${badOne.invoice_number} can't be pushed: ${badOne.why ?? "it isn't a payment a person recorded"}.`);
      return { mm, conn, pays };
    });
    // read each invoice in Xero (no database connection held)
    const seen = new Map<string, { due: bigint; paid: bigint; updated: string | null }>();
    for (const extFull of new Set(pays.map((p) => p.external_id))) {
      const ext = extFull.slice(conn.org_id!.length + 1);
      const p = pays.find((x) => x.external_id === extFull)!;
      const r = await cfg.writer.readInvoice(conn.push_connected_account_id!, mm.businessId, conn.org_id!, ext);
      if (r.kind !== "ok") throw xeroTrouble(r, `read invoice ${p.invoice_number}`);
      const x = r.value;
      if (x.status !== "AUTHORISED") throw conflict("not_pushable", `Invoice ${p.invoice_number} is ${x.status.toLowerCase() || "not open"} in Xero; nothing to push.`);
      const due = minorOf(x.amountDue, p.currency_exponent as 0 | 2 | 3);
      const paid = minorOf(x.amountPaid || "0", p.currency_exponent as 0 | 2 | 3);
      if (due === null || paid === null) throw new ApiError(502, "accounting_unavailable", `Xero's amounts for ${p.invoice_number} couldn't be read.`);
      seen.set(extFull, { due, paid, updated: x.updatedUtc });
    }
    const out = await asUser(req, async (tx, user) => {
      const made: string[] = [];
      for (const p of pays) {
        const s = seen.get(p.external_id)!;
        const { rows } = await tx.query<{ id: string }>(
          `insert into public.accounting_push_items (business_id, provider, org_id, code, payment_id, invoice_id, external_invoice_id, amount_minor, currency,
                                                     currency_exponent, paid_on, reference, seen_amount_due_minor, seen_amount_paid_minor, seen_updated_utc, prepared_by)
           values ($1, 'xero', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           on conflict (business_id, payment_id) where status <> 'cancelled' do nothing returning id`,
          [mm.businessId, conn.org_id, newCode(), p.id, p.invoice_id, p.external_id.slice(conn.org_id!.length + 1), p.amount_minor, p.currency, p.currency_exponent,
           p.paid_on, p.reference?.slice(0, 200) ?? null, s.due.toString(), s.paid.toString(), s.updated, user.id]);
        if (rows[0]) {
          const why = await nochaseCheck(tx, { id: rows[0].id, invoice_id: p.invoice_id, org_id: conn.org_id!, external_invoice_id: p.external_id.slice(conn.org_id!.length + 1) });
          if (why) throw conflict("not_pushable", `The payment on ${p.invoice_number} can't be pushed: ${why}.`);
          made.push(rows[0].id);
          await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting_push", entityId: rows[0].id, action: "push_prepared",
            after: { invoice_id: p.invoice_id, invoice_number: p.invoice_number, payment_id: p.id, amount: toDecimal(p.amount_minor, p.currency_exponent), currency: p.currency } });
        }
      }
      // running it twice gives the same rows (one per payment)
      const { rows } = await tx.query<PushRow>(`select ${ROW_SELECT} from public.accounting_push_items where business_id = $1 and payment_id = any($2::uuid[]) and status <> 'cancelled'`,
        [mm.businessId, ids]);
      return { created: made.length, items: rows.map(view) };
    });
    reply.status(out.created ? 201 : 200);
    return out;
  });

  // ---- approve (Admin): Xero is read live; only an invoice still as the person saw it is approved ----
  app.post("/accounting/push/:id/approve", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      const conn = await ready(tx, mm.businessId, true);
      const row = await rowById(tx, mm.businessId, id);
      if (row.status !== "waiting_approval") throw conflict("not_waiting", `This push is ${row.status.replace("_", " ")}, not waiting for approval.`);
      if (row.org_id !== conn.org_id) throw conflict("other_organisation", "This push was prepared for another Xero organisation. Cancel it.");
      return { mm, conn, row };
    });
    const calls: Array<{ step: string; r: XeroResult<unknown> }> = [];
    const v = await checkAgainstXero(cfg.writer, conn.push_connected_account_id!, mm.businessId, row, conn, (step, r) => calls.push({ step, r }));
    if (!v.ok && v.status === "wait") throw new ApiError(v.retryAfter ? 429 : 502, "accounting_unavailable", `${v.reason}. Nothing was approved; try again.`);
    const out = await asUser(req, async (tx, user) => {
      const now = await pushConnection(tx, mm.businessId, true);
      const nochase = await nochaseCheck(tx, row);
      for (const c of calls) {
        const r = c.r;
        await tx.query(`insert into public.accounting_push_attempts (business_id, item_id, step, http_status, outcome, detail) values ($1, $2, $3, $4, $5, $6)`,
          [mm.businessId, row.id, c.step, "status" in r ? r.status : null, r.kind, r.kind === "refused" || r.kind === "no_answer" ? r.message.slice(0, 300) : null]);
      }
      if (!now?.push_account_id || now.push_account_id !== conn.push_account_id) throw conflict("account_changed", "The bank account for pushes changed meanwhile. Reload and approve again.");
      if (!v.ok || nochase) {
        // "adopt" at approval would mean the marker is already in Xero: never send, a person looks
        const reason = nochase ?? (v.ok ? "" : v.status === "blocked" ? v.reason : "Xero already has a payment with this push's marker");
        const { rowCount } = await tx.query(`update public.accounting_push_items set status = 'blocked', last_error = $2, match_external_id = $3
                                              where id = $1 and status = 'waiting_approval'`, [row.id, reason.slice(0, 300), nochase ? null : !v.ok && v.status === "blocked" ? v.match ?? null : !v.ok && v.status === "adopt" ? v.paymentId : null]);
        if (!rowCount) throw conflict("not_waiting", "This push changed meanwhile. Reload.");
        await audit(tx, mm.businessId, user.id, "push_blocked", row, { reason });
        return { blocked: reason }; // saved first: an error thrown here would undo the record
      }
      const { rowCount } = await tx.query(`update public.accounting_push_items set status = 'approved', approved_by = $2, approved_at = now(), approved_account_id = $3,
                                                   next_attempt_at = null, last_error = null
                                            where id = $1 and status = 'waiting_approval'`, [row.id, user.id, now.push_account_id]);
      if (!rowCount) throw conflict("not_waiting", "This push was approved or changed meanwhile. Reload.");
      await audit(tx, mm.businessId, user.id, "push_approved", row, { xero_amount_due: v.ok ? v.invoice.amountDue : null, account: now.push_account_name });
      await enqueueJob(tx, "accounting_push");
      return { item: view(await rowById(tx, mm.businessId, row.id)) };
    });
    if ("blocked" in out) throw new ApiError(409, "push_blocked", `Not approved: ${out.blocked}.`, { id: row.id });
    return out.item;
  });

  // ---- cancel (Admin, or who prepared it): never once a send was attempted ----
  app.post("/accounting/push/:id/cancel", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const row = await rowById(tx, mm.businessId, idParam(req), true);
      if (mm.role !== "admin" && row.prepared_by !== user.id) throw new ApiError(403, "forbidden", "Only an Admin or the person who prepared it can cancel a push.");
      if (row.sends > 0) throw conflict("may_exist_in_xero", "This push was sent (or may have been), so it can't be cancelled. Check Xero; an Admin can retry or mark it.");
      if (!["waiting_approval", "approved", "blocked", "failed"].includes(row.status)) throw conflict("not_cancellable", `A push that is ${row.status} can't be cancelled.`);
      await tx.query("update public.accounting_push_items set status = 'cancelled', finished_at = now(), next_attempt_at = null where id = $1", [row.id]);
      await audit(tx, mm.businessId, user.id, "push_cancelled", row, { was: row.status });
      return { id: row.id, status: "cancelled" };
    }));

  // ---- retry (Admin): back to approval, with a new picture of the invoice in Xero ----
  app.post("/accounting/push/:id/retry", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      const conn = await ready(tx, mm.businessId);
      const row = await rowById(tx, mm.businessId, id);
      if (!["failed", "blocked"].includes(row.status)) throw conflict("not_retryable", "Only a failed or blocked push can be retried.");
      return { mm, conn, row };
    });
    let fresh = false;
    if (row.sends > 0) {
      const since = row.last_send_at ? Date.now() - Date.parse(row.last_send_at) : Infinity;
      if (since < cfg.timing.waitOutMs) throw conflict("too_soon", "NoChase sent this a few minutes ago. Wait until Xero's retry window has passed (about 7 minutes), then retry.");
      const pays = await cfg.writer.paymentsForInvoice(conn.push_connected_account_id!, mm.businessId, row.org_id, row.external_invoice_id);
      if (pays.kind !== "ok") throw xeroTrouble(pays, "read the invoice's payments");
      fresh = !pays.value.some((x) => x.reference.includes(`NoChase P-${row.code}`) && x.status !== "DELETED");
    }
    const r = await cfg.writer.readInvoice(conn.push_connected_account_id!, mm.businessId, row.org_id, row.external_invoice_id);
    if (r.kind !== "ok") throw xeroTrouble(r, "read the invoice");
    const due = minorOf(r.value.amountDue, row.currency_exponent as 0 | 2 | 3);
    const paid = minorOf(r.value.amountPaid || "0", row.currency_exponent as 0 | 2 | 3);
    return asUser(req, async (tx, user) => {
      const { rowCount } = await tx.query(
        `update public.accounting_push_items set status = 'waiting_approval', approved_by = null, approved_at = null, approved_account_id = null, last_error = null,
                match_external_id = null, next_attempt_at = null, seen_amount_due_minor = $2, seen_amount_paid_minor = $3, seen_updated_utc = $4,
                sends = case when $5 then 0 else sends end, idempotency_key = case when $5 then null else idempotency_key end,
                key_first_used_at = case when $5 then null else key_first_used_at end
          where id = $1 and status in ('failed', 'blocked') and sends = $6`, [row.id, due?.toString() ?? null, paid?.toString() ?? null, r.value.updatedUtc, fresh, row.sends]);
      if (!rowCount) throw conflict("not_retryable", "This push changed meanwhile. Reload.");
      await audit(tx, mm.businessId, user.id, "push_retried", row, { was: row.status, sends_so_far: row.sends, ...(fresh ? { checked_xero: "no payment with this push's marker; it can be sent afresh" } : {}) });
      return view(await rowById(tx, mm.businessId, row.id));
    });
  });

  // ---- mark as already in Xero (Admin): link the Xero payment that is this one, send nothing ----
  app.post("/accounting/push/:id/mark-in-xero", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const row = await rowById(tx, mm.businessId, idParam(req), true);
      if (row.status !== "blocked" || !row.match_external_id) throw conflict("nothing_to_mark", "Only a push blocked as \"Xero may already have this payment\" can be marked.");
      await tx.query("update public.accounting_push_items set status = 'sent', external_id = match_external_id, finished_at = now(), last_error = null where id = $1", [row.id]);
      await audit(tx, mm.businessId, user.id, "push_marked_in_xero", row, { xero_payment_id: row.match_external_id });
      return view(await rowById(tx, mm.businessId, row.id));
    }));

  // ---- set-up (Admin): the write-enabled sign-in, the bank account, the switch ----
  app.post("/accounting/push/connect", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const mm = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      const c = await pushConnection(tx, mm.businessId);
      if (!c || c.status !== "connected" || c.provider !== "xero") throw conflict("not_connected", "Connect Xero first.");
      return mm;
    });
    if (!accounting.appUrl) throw pushOff();
    let link: { redirectUrl: string; connectedAccountId: string };
    try { link = await cfg.connector.connectLink(mm.businessId, `${accounting.appUrl.replace(/\/$/, "")}/integrations/xero?push=back`); }
    catch (e) { throw setupError("refused to start the push sign-in", e); }
    return asUser(req, async (tx, user) => {
      const c = await pushConnection(tx, mm.businessId, true);
      await tx.query(`update public.accounting_connections set push_pending_account_id = $2,
                        push_status = case when push_status = 'connected' then push_status else 'pending' end where business_id = $1`, [mm.businessId, link.connectedAccountId]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "push_connect_started", after: { had: c?.push_status ?? "none" } });
      return { redirect_url: link.redirectUrl };
    });
  });

  app.post("/accounting/push/connect/confirm", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const { mm, c } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await pushConnection(tx, mm.businessId) };
    });
    if (!c || c.status !== "connected") throw conflict("not_connected", "Connect Xero first.");
    const target = c.push_pending_account_id ?? c.push_connected_account_id;
    if (!target) throw conflict("not_started", "Start with \"Set up push\".");
    let s: BooksConnectionStatus;
    try { s = await cfg.connector.connectionStatus(target, mm.businessId); } catch (e) { throw setupError("couldn't confirm the push sign-in", e); }
    // the write access must be for the same Xero organisation as the read connection, never another one
    // (it may reach several; every call names the connected one, V14-25)
    const reached = s.orgs ?? (s.orgId ? [{ id: s.orgId, name: s.orgName ?? "" }] : []);
    const found = reached.find((o) => o.id === c.org_id);
    const sameOrg = s.active && Boolean(found);
    const orgName = found?.name || s.orgName || reached.map((o) => o.name).join(", ").slice(0, 200) || null;
    const toRevoke: string[] = [];
    const result = await asUser(req, async (tx, user) => {
      const now = await pushConnection(tx, mm.businessId, true);
      if (!now) throw conflict("not_connected", "Connect Xero first.");
      if (now.push_pending_account_id === target) {
        if (sameOrg) {
          if (now.push_connected_account_id && now.push_connected_account_id !== target) toRevoke.push(now.push_connected_account_id);
          await tx.query(`update public.accounting_connections set push_connected_account_id = push_pending_account_id, push_pending_account_id = null, push_status = 'connected'
                           where business_id = $1`, [mm.businessId]);
          await enqueueJob(tx, "accounting_push"); // signed in again: what waited for it continues (V14-01)
        } else {
          toRevoke.push(target);
          await tx.query(`update public.accounting_connections set push_pending_account_id = null,
                            push_status = case when push_connected_account_id is null then 'failed' else push_status end where business_id = $1`, [mm.businessId]);
        }
      } else {
        await tx.query("update public.accounting_connections set push_status = $2 where business_id = $1", [mm.businessId, sameOrg ? "connected" : "failed"]);
        if (sameOrg) await enqueueJob(tx, "accounting_push"); // reconnected: approved pushes waiting on it continue
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: sameOrg ? "push_connected" : "push_connect_failed",
        after: { org_name: orgName, same_organisation: sameOrg } });
      return { push_status: sameOrg ? "connected" : "failed", org_name: orgName,
        message: sameOrg ? "Push access to Xero is set up." : s.active ? "That sign-in was for another Xero organisation; it was removed. Sign in to the same organisation." : "The push sign-in didn't finish. Try again." };
    });
    for (const id of toRevoke) { try { await cfg.connector.disconnect(id, { keepAccess: true }); } catch { /* listed nowhere: the access is unused */ } }
    return result;
  });

  app.delete("/accounting/push/connection", WRITE_LIMIT, async (req) => {
    const { mm, c } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await pushConnection(tx, mm.businessId) };
    });
    let revokeFailed = false;
    if (accounting.push) {
      for (const id of [c?.push_connected_account_id, c?.push_pending_account_id].filter((x): x is string => Boolean(x))) {
        try { await accounting.push.connector.disconnect(id); } catch { revokeFailed = true; }
      }
    } else if (c?.push_connected_account_id) revokeFailed = true;
    return asUser(req, async (tx, user) => {
      await tx.query(`update public.accounting_connections set push_enabled = false, push_connected_account_id = null, push_pending_account_id = null, push_status = 'none'
                       where business_id = $1`, [mm.businessId]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "push_disconnected", after: { revoke_failed: revokeFailed } });
      return { push_status: "none", revoke_failed: revokeFailed };
    });
  });

  app.get("/accounting/xero/accounts", async (req) => {
    const cfg = push();
    const { mm, conn } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, conn: await ready(tx, mm.businessId) };
    });
    const r = await cfg.writer.listAccounts(conn.push_connected_account_id!, mm.businessId, conn.org_id!);
    if (r.kind !== "ok") throw xeroTrouble(r, "list the bank accounts");
    return { accounts: r.value };
  });

  app.put("/accounting/push/settings", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const b = (req.body ?? {}) as { enabled?: unknown; account_id?: unknown };
    if (b.enabled !== undefined && typeof b.enabled !== "boolean") throw bad("enabled: true or false.", "enabled");
    if (b.account_id !== undefined && (typeof b.account_id !== "string" || !b.account_id || b.account_id.length > 100)) throw bad("Choose a bank account.", "account_id");
    const { mm, conn } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, conn: await ready(tx, mm.businessId) };
    });
    let account: { id: string; name: string; currency: string | null } | null = null;
    if (typeof b.account_id === "string") {
      const r = await cfg.writer.listAccounts(conn.push_connected_account_id!, mm.businessId, conn.org_id!);
      if (r.kind !== "ok") throw xeroTrouble(r, "list the bank accounts");
      const a = r.value.find((x) => x.id === b.account_id);
      if (!a) throw bad("That account can't take payments in Xero. Choose a bank account from the list.", "account_id");
      account = { id: a.id, name: a.name, currency: a.currency };
    }
    return asUser(req, async (tx, user) => {
      const c = await pushConnection(tx, mm.businessId, true);
      const enabled = typeof b.enabled === "boolean" ? b.enabled : Boolean(c?.push_enabled);
      const accountId = account?.id ?? c?.push_account_id ?? null;
      if (enabled && (!accountId || c?.push_status !== "connected")) throw conflict("push_not_ready", "Choose the Xero bank account first (and set up push).");
      await tx.query(`update public.accounting_connections set push_enabled = $2, push_account_id = $3, push_account_name = $4, push_account_currency = $5,
                        push_enabled_by = case when $2 and not push_enabled then $6 else push_enabled_by end,
                        push_enabled_at = case when $2 and not push_enabled then now() else push_enabled_at end
                      where business_id = $1`,
        [mm.businessId, enabled, accountId, account?.name ?? c?.push_account_name ?? null, account ? account.currency : c?.push_account_currency ?? null, user.id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "push_settings_changed",
        before: { enabled: c?.push_enabled ?? false, account: c?.push_account_name ?? null }, after: { enabled, account: account?.name ?? c?.push_account_name ?? null } });
      if (enabled) await enqueueJob(tx, "accounting_push"); // approved pushes waiting for the switch continue
      return { push_enabled: enabled, account_name: account?.name ?? c?.push_account_name ?? null, account_currency: account ? account.currency : c?.push_account_currency ?? null };
    });
  });

  // ---- read only: what came in from the accounting tool (no D79 needed; every role) ----
  app.get("/accounting/imported/invoices", async (req) =>
    asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<{ id: string; invoice_number: string; customer_name: string; currency: string; currency_exponent: number; total_minor: string;
        balance_minor: string; issue_date: string | null; due_date: string; lifecycle: string; provider: string }>(
        `select i.id, i.invoice_number, c.name as customer_name, i.currency, i.currency_exponent, i.total_minor::text, b.balance_minor::text, i.issue_date::text,
                i.due_date::text, i.lifecycle::text, i.external_provider as provider
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id join public.customers c on c.id = i.customer_id
          where i.business_id = $1 and i.external_provider is not null order by i.due_date desc, i.invoice_number limit 200`, [mm.businessId]);
      return { invoices: rows.map((r) => ({ id: r.id, invoice_number: r.invoice_number, customer_name: r.customer_name, currency: r.currency,
        total: toDecimal(r.total_minor, r.currency_exponent), balance: toDecimal(r.balance_minor, r.currency_exponent), issue_date: r.issue_date,
        due_date: r.due_date, status: r.lifecycle, provider: r.provider })) };
    }));

  app.get("/accounting/imported/contacts", async (req) =>
    asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(
        `select c.id, c.name, c.external_provider as provider,
                (select ct.email from public.contacts ct where ct.customer_id = c.id and ct.is_billing order by ct.created_at limit 1) as billing_email,
                (select count(*)::int from public.invoices i where i.customer_id = c.id and i.external_provider is not null) as invoices
           from public.customers c where c.business_id = $1 and c.external_provider is not null order by c.name limit 200`, [mm.businessId]);
      return { contacts: rows };
    }));
}
