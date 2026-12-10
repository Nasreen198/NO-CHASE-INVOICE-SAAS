/**
 * Milestone 12 (D79, Nasreen 2026-12-10; Razeen to confirm): push APPROVED payments to Xero.
 * Plan: docs/implementation/milestone-12-xero-two-way-sync/milestone.md (sections 4 and 5).
 *
 * Nothing here runs on its own: a person prepares a push, an Admin approves it, and only then the job sends it.
 * Two switches, both off by default: the server flag ACCOUNTING_PUSH_ENABLED=true (without it there is no writer at all)
 * and the business's own "Push to Xero" switch (accounting_connections.push_enabled).
 *
 * The writer talks to Xero through Composio's raw-request route ("proxy"), because only that route carries Xero's
 * Idempotency-Key header and returns Xero's rate-limit headers. Calls it may make (checked by m12-readonly-guard.test.ts):
 *   GET  /Invoices/{id}                           the invoice now (status, amount due, last change)
 *   GET  /Payments?where=Invoice.InvoiceID==guid  every payment on that invoice, deleted ones included
 *   GET  /Accounts                                bank accounts that can take payments
 *   PUT  /Payments                                create ONE payment (with Idempotency-Key)
 * Never: deleting or changing a payment, changing an invoice, contact or anything else.
 *
 * Guards against paying twice (plan 4.4 and 4.6): one row per NoChase payment; one send at a time per row; Xero's
 * Idempotency-Key (kept 6 minutes by Xero, reused here for 5); the "NoChase P-<code>" marker at the start of the payment's
 * Reference, looked up before any send with a new key; no cancel once a send was attempted; and the pull's
 * "possible duplicate" check (accounting-sync.ts).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { withUser, type Db, type Tx } from "./db.js";
import type { JobHandler } from "./jobs.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { toDecimal } from "./money.js";
import { minorOf } from "./accounting-sync.js";
import { ComposioXero, decimalOf, findListOrNull, xeroDay, type AccountingConfig, type BooksAdapter } from "./accounting.js";

const BASE = "https://backend.composio.dev/api/v3.1";
const XERO = "https://api.xero.com/api.xro/2.0";

// ---------------------------------------------------------------------------------------------------------------
// The writer: what NoChase may ask of Xero for a push
// ---------------------------------------------------------------------------------------------------------------
export interface Limits { min: number | null; day: number | null }
export interface XeroInvoiceNow {
  id: string; status: string; currency: string; amountDue: string; amountPaid: string; total: string; updatedUtc: string | null;
}
export interface XeroPaymentSeen { id: string; status: string; amount: string; date: string | null; reference: string }
export interface XeroAccount { id: string; name: string; code: string | null; currency: string | null }
export interface NewPayment { invoiceId: string; accountId: string; date: string; amount: string; reference: string }
/** What one call to Xero came to. Anything that isn't a clear answer from Xero is "no_answer" (it may have happened). */
export type XeroResult<T> =
  | { kind: "ok"; value: T; status: number; limits: Limits }
  | { kind: "refused"; status: number; message: string; limits: Limits }
  | { kind: "not_found"; status: number; limits: Limits }
  | { kind: "rate_limited"; status: number; retryAfter: number; problem: string | null; limits: Limits }
  | { kind: "auth"; status: number; message: string }
  | { kind: "no_answer"; status: number | null; message: string };

export interface BooksWriter {
  readInvoice(cid: string, bid: string, tenant: string, invoiceId: string): Promise<XeroResult<XeroInvoiceNow>>;
  /** strict: an answer without a Payments list is "no_answer", never "none" */
  paymentsForInvoice(cid: string, bid: string, tenant: string, invoiceId: string): Promise<XeroResult<XeroPaymentSeen[]>>;
  listAccounts(cid: string, bid: string, tenant: string): Promise<XeroResult<XeroAccount[]>>;
  createPayment(cid: string, bid: string, tenant: string, p: NewPayment, idempotencyKey: string): Promise<XeroResult<{ paymentId: string }>>;
}

export interface PushTiming {
  sameKeyWindowMs: number; // reuse the same Idempotency-Key only this long after its first use (Xero keeps it 6 minutes)
  waitOutMs: number;       // after that, no send until this long after the last send (key expired, any request finished)
  staleSendingMs: number;  // a row "sending" longer than this: the worker stopped mid-call -> unknown
  backoffMs: number[];     // waits after an unanswered send
  maxSends: number;        // create calls per row, then "failed" for a person
}
export const PUSH_TIMING: PushTiming = {
  sameKeyWindowMs: 5 * 60_000, waitOutMs: 7 * 60_000, staleSendingMs: 10 * 60_000,
  backoffMs: [60_000, 2 * 60_000, 4 * 60_000, 8 * 60_000], maxSends: 5,
};
export interface PushConfig {
  /** ACCOUNTING_PUSH_ENABLED=true and a write auth config: without both, nothing can be pushed */
  writer: BooksWriter;
  /** the write-enabled Composio connection (its own auth config, D79 #12): link, status, revoke */
  connector: BooksAdapter;
  timing: PushTiming;
  /** create calls per business per day (Xero's free plan allows 1,000 API calls a day per organisation) */
  dailyCap: number;
}
export type ConfigWithPush = AccountingConfig & { push?: PushConfig };

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const headerOf = (h: Record<string, unknown>, name: string) => {
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  const v = k === undefined ? undefined : h[k];
  return Array.isArray(v) ? str(v[0]) : str(v);
};
const intOrNull = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
/** Xero's own short error text: { Message } or { Elements: [{ ValidationErrors: [{ Message }] }] } */
function xeroMessage(body: unknown): string {
  const b = obj(body);
  const el = Array.isArray(b.Elements) ? obj(b.Elements[0]) : {};
  const ve = Array.isArray(el.ValidationErrors) ? obj(el.ValidationErrors[0]) : {};
  const pay = Array.isArray(b.Payments) ? obj(b.Payments[0]) : {};
  const pve = Array.isArray(pay.ValidationErrors) ? obj(pay.ValidationErrors[0]) : {};
  return (str(ve.Message) || str(pve.Message) || str(b.Message) || str(b.Detail) || str(b.message) || "Xero refused it").slice(0, 280);
}

/**
 * Xero through Composio's raw-request route. The answer's wrapping isn't fully documented (plan, next-steps.md §3
 * E3–E6 check it on the Demo Company): Xero's status, headers and body are looked for a few likely places; anything
 * that can't be read as Xero's own answer counts as "no answer".
 */
export class ComposioXeroWriter implements BooksWriter {
  constructor(private key: string, private fetchImpl: typeof fetch = fetch) {}
  private async raw(cid: string, bid: string, tenant: string, method: "GET" | "PUT", path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    const parameters = Object.entries({ "Xero-tenant-id": tenant, Accept: "application/json", ...extraHeaders })
      .map(([name, value]) => ({ name, value, type: "header", in: "header" }));
    let res: Response;
    try {
      res = await this.fetchImpl(`${BASE}/tools/execute/proxy`, {
        method: "POST", signal: AbortSignal.timeout(25_000),
        headers: { "x-api-key": this.key, accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ connected_account_id: cid, user_id: bid, endpoint: `${XERO}${path}`, method, parameters, ...(body === undefined ? {} : { body }) }),
      });
    } catch (e) {
      return { kind: "no_answer" as const, status: null, message: e instanceof Error && e.name === "TimeoutError" ? "No answer in 25 s" : "Couldn't reach the accounting service" };
    }
    const text = await res.text().catch(() => "");
    let j: Record<string, unknown> = {};
    try { j = text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { /* not JSON */ }
    if (res.status === 401 || res.status === 403) return { kind: "auth" as const, status: res.status, message: "The accounting service refused NoChase's key" };
    if (!res.ok) return { kind: "no_answer" as const, status: res.status, message: `The accounting service answered ${res.status}` };
    // Xero's own answer inside Composio's
    const d = obj(j.data ?? j);
    const xStatus = Number(d.status ?? d.status_code ?? j.status ?? j.status_code);
    const xHeaders = obj(d.headers ?? j.headers);
    let xBody: unknown = d.data ?? d.body ?? d.response ?? j.data;
    if (typeof xBody === "string") { try { xBody = JSON.parse(xBody); } catch { /* keep text */ } }
    if (!Number.isInteger(xStatus) || xStatus < 100) return { kind: "no_answer" as const, status: null, message: "The answer couldn't be read" };
    const limits: Limits = { min: intOrNull(headerOf(xHeaders, "X-MinLimit-Remaining")), day: intOrNull(headerOf(xHeaders, "X-DayLimit-Remaining")) };
    return { kind: "answer" as const, status: xStatus, headers: xHeaders, body: xBody, limits };
  }
  private classify<T>(r: Awaited<ReturnType<ComposioXeroWriter["raw"]>>, read: (body: unknown) => T | null): XeroResult<T> {
    if (r.kind !== "answer") return r;
    const { status, limits, body, headers } = r;
    if (status === 429) {
      const after = Number(headerOf(headers, "Retry-After"));
      return { kind: "rate_limited", status, retryAfter: Number.isFinite(after) && after > 0 ? after : 60, problem: headerOf(headers, "X-Rate-Limit-Problem") || null, limits };
    }
    if (status === 401 || status === 403) return { kind: "auth", status, message: "Xero refused the connection (reconnect it)" };
    if (status === 404) return { kind: "not_found", status, limits };
    if (status >= 500) return { kind: "no_answer", status, message: `Xero answered ${status}` };
    if (status >= 400) return { kind: "refused", status, message: xeroMessage(body), limits };
    const v = read(body);
    if (v === null) {
      // a 200 whose payment carries validation errors is a refusal, not a success
      const pay = Array.isArray(obj(body).Payments) ? obj((obj(body).Payments as unknown[])[0]) : {};
      if (Array.isArray(pay.ValidationErrors) && pay.ValidationErrors.length) return { kind: "refused", status, message: xeroMessage(body), limits };
      return { kind: "no_answer", status, message: "Xero's answer couldn't be read" };
    }
    return { kind: "ok", value: v, status, limits };
  }
  async readInvoice(cid: string, bid: string, tenant: string, invoiceId: string) {
    const r = await this.raw(cid, bid, tenant, "GET", `/Invoices/${encodeURIComponent(invoiceId)}`);
    return this.classify(r, (b) => {
      const i = (findListOrNull(b, "Invoices") ?? [])[0];
      return i ? readXeroInvoice(i) : null;
    });
  }
  async paymentsForInvoice(cid: string, bid: string, tenant: string, invoiceId: string) {
    const where = encodeURIComponent(`Invoice.InvoiceID==guid("${invoiceId.replace(/[^0-9a-f-]/gi, "")}")`);
    const r = await this.raw(cid, bid, tenant, "GET", `/Payments?where=${where}&page=1&pageSize=1000`);
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "Payments");
      return list ? list.map(readXeroPayment) : null; // no list at all: unreadable, never "none" (plan 4.6 step 3)
    });
  }
  async listAccounts(cid: string, bid: string, tenant: string) {
    const r = await this.raw(cid, bid, tenant, "GET", "/Accounts");
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "Accounts");
      if (!list) return null;
      return list.filter((a) => str(a.Status).toUpperCase() !== "ARCHIVED" && (str(a.Type).toUpperCase() === "BANK" || a.EnablePaymentsToAccount === true))
        .map((a) => ({ id: str(a.AccountID), name: str(a.Name).slice(0, 200), code: str(a.Code) || null, currency: str(a.CurrencyCode).toUpperCase() || null }))
        .filter((a) => a.id);
    });
  }
  async createPayment(cid: string, bid: string, tenant: string, p: NewPayment, idempotencyKey: string) {
    const body = { Payments: [{ Invoice: { InvoiceID: p.invoiceId }, Account: { AccountID: p.accountId }, Date: p.date, Amount: Number(p.amount), Reference: p.reference }] };
    const r = await this.raw(cid, bid, tenant, "PUT", "/Payments?SummarizeErrors=false", body, { "Idempotency-Key": idempotencyKey });
    return this.classify(r, (b) => {
      const pay = (findListOrNull(b, "Payments") ?? [])[0];
      const id = pay ? str(pay.PaymentID) : "";
      return id && !(Array.isArray(pay!.ValidationErrors) && pay!.ValidationErrors.length) ? { paymentId: id } : null;
    });
  }
}
export function readXeroInvoice(i: Record<string, unknown>): XeroInvoiceNow {
  return {
    id: str(i.InvoiceID), status: str(i.Status).toUpperCase(), currency: str(i.CurrencyCode).toUpperCase(),
    amountDue: decimalOf(i.AmountDue) ?? "", amountPaid: decimalOf(i.AmountPaid) ?? "", total: decimalOf(i.Total) ?? "",
    updatedUtc: str(i.UpdatedDateUTC) || null,
  };
}
export function readXeroPayment(p: Record<string, unknown>): XeroPaymentSeen {
  return { id: str(p.PaymentID), status: str(p.Status).toUpperCase(), amount: decimalOf(p.Amount) ?? "", date: xeroDay(p.Date), reference: str(p.Reference) };
}

/** Settings from the environment; null (no push at all) unless ACCOUNTING_PUSH_ENABLED=true and a write auth config is set. */
export function pushConfigFromEnv(get: (k: string) => string | undefined): PushConfig | undefined {
  const key = get("COMPOSIO_API_KEY")?.trim();
  const writeConfig = get("COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID")?.trim();
  if (get("ACCOUNTING_PUSH_ENABLED")?.trim() !== "true" || !key || !writeConfig) return undefined;
  const cap = Number(get("ACCOUNTING_PUSH_DAILY_CAP") ?? 100);
  return { writer: new ComposioXeroWriter(key), connector: new ComposioXero(key, writeConfig), timing: PUSH_TIMING, dailyCap: Number.isInteger(cap) && cap > 0 && cap <= 500 ? cap : 100 };
}
export function withPushFromEnv(cfg: AccountingConfig, get: (k: string) => string | undefined): ConfigWithPush {
  const push = pushConfigFromEnv(get);
  return push ? { ...cfg, push } : cfg;
}

// ---------------------------------------------------------------------------------------------------------------
// Rows and the rules shared by Approve and the job
// ---------------------------------------------------------------------------------------------------------------
export interface PushRow {
  id: string; business_id: string; org_id: string; code: string; payment_id: string; invoice_id: string; external_invoice_id: string;
  amount_minor: string; currency: string; currency_exponent: number; paid_on: string; reference: string | null;
  seen_amount_due_minor: string | null; seen_amount_paid_minor: string | null; seen_updated_utc: string | null;
  status: string; prepared_by: string; approved_by: string | null; sends: number; last_send_at: string | null; next_attempt_at: string | null;
  idempotency_key: string | null; key_first_used_at: string | null; external_id: string | null; match_external_id: string | null; last_error: string | null;
}
const ROW_COLS = `id, business_id, org_id, code, payment_id, invoice_id, external_invoice_id, amount_minor::text, currency, currency_exponent, paid_on::text,
  reference, seen_amount_due_minor::text, seen_amount_paid_minor::text, seen_updated_utc, status, prepared_by, approved_by, sends,
  to_char(last_send_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last_send_at, to_char(next_attempt_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as next_attempt_at, idempotency_key,
  to_char(key_first_used_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as key_first_used_at, external_id, match_external_id, last_error`;
export interface PushConn {
  provider: string; status: string; org_id: string | null; push_enabled: boolean; push_status: string; push_connected_account_id: string | null;
  push_pending_account_id: string | null; push_account_id: string | null; push_account_name: string | null; push_account_currency: string | null;
}
export async function pushConnection(tx: Tx, businessId: string, lock = false): Promise<PushConn | null> {
  const { rows } = await tx.query<PushConn>(
    `select provider, status, org_id, push_enabled, push_status, push_connected_account_id, push_pending_account_id, push_account_id,
            push_account_name, push_account_currency from public.accounting_connections where business_id = $1 ${lock ? "for update" : ""}`, [businessId]);
  return rows[0] ?? null;
}

export const markerOf = (code: string) => `NoChase P-${code}`;
/** The marker goes first, so Xero can't cut it off; the person's own reference follows. */
export const referenceFor = (code: string, own: string | null) => `${markerOf(code)}${own ? ` · ${own}` : ""}`.slice(0, 255);
const hasMarker = (ref: string, code: string) => ref.includes(markerOf(code));
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newCode(): string {
  const b = randomBytes(8);
  return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}
/** Four UUIDs without dashes (Xero's advice), 128 characters: Xero's maximum. */
export const newIdempotencyKey = () => [randomUUID(), randomUUID(), randomUUID(), randomUUID()].join("").replace(/-/g, "");
const minor = (dec: string, exponent: number) => (dec ? minorOf(dec, exponent as 0 | 2 | 3) : null);

export type Verdict =
  | { ok: true; invoice: XeroInvoiceNow }
  | { ok: false; status: "blocked"; reason: string; match?: string }
  | { ok: false; status: "adopt"; paymentId: string }
  | { ok: false; status: "wait"; reason: string; retryAfter?: number; auth?: boolean };

/**
 * The checks before Approve and again before a new send (plan 4.4): the invoice in Xero is still as the person saw it
 * (approved, same currency, unchanged since prepared, owing at least this much), the bank account's currency fits, and no
 * payment in Xero is already this one (marker) or may be (same amount and date, no marker).
 */
export async function checkAgainstXero(w: BooksWriter, cid: string, bid: string, row: PushRow, conn: PushConn,
  log: (step: "check" | "lookup", r: XeroResult<unknown>, detail?: string) => void): Promise<Verdict> {
  const tenant = row.org_id;
  const inv = await w.readInvoice(cid, bid, tenant, row.external_invoice_id);
  log("check", inv);
  if (inv.kind === "not_found") return { ok: false, status: "blocked", reason: "The invoice isn't in Xero any more" };
  if (inv.kind === "refused") return { ok: false, status: "blocked", reason: `Xero: ${inv.message}` };
  if (inv.kind !== "ok") return waitFor(inv);
  const x = inv.value;
  const amount = BigInt(row.amount_minor);
  if (x.status !== "AUTHORISED") return { ok: false, status: "blocked", reason: `The invoice is ${x.status.toLowerCase() || "not open"} in Xero` };
  if (x.currency && x.currency !== row.currency) return { ok: false, status: "blocked", reason: `The currency differs (${row.currency} here, ${x.currency} in Xero)` };
  if (conn.push_account_currency && conn.push_account_currency !== row.currency) {
    return { ok: false, status: "blocked", reason: `The chosen bank account is in ${conn.push_account_currency}; this invoice is in ${row.currency}` };
  }
  if (row.seen_updated_utc && x.updatedUtc && x.updatedUtc !== row.seen_updated_utc) {
    return { ok: false, status: "blocked", reason: "Changed in Xero since this was prepared. Sync, then retry to check it again" };
  }
  const due = minor(x.amountDue, row.currency_exponent);
  if (due === null) return { ok: false, status: "blocked", reason: "Xero's amount due couldn't be read" };
  if (due < amount) return { ok: false, status: "blocked", reason: "Xero shows less owing than this payment (it would overpay)" };
  const pays = await w.paymentsForInvoice(cid, bid, tenant, row.external_invoice_id);
  log("lookup", pays);
  if (pays.kind !== "ok") return pays.kind === "refused" || pays.kind === "not_found" ? { ok: false, status: "wait", reason: "Xero's payments couldn't be read" } : waitFor(pays);
  const mine = pays.value.filter((p) => hasMarker(p.reference, row.code) && p.status !== "DELETED");
  if (mine.length === 1) return { ok: false, status: "adopt", paymentId: mine[0]!.id };
  if (mine.length > 1) return { ok: false, status: "blocked", reason: "More than one payment in Xero carries this push's marker" };
  const same = pays.value.find((p) => p.status !== "DELETED" && minor(p.amount, row.currency_exponent) === amount && p.date === row.paid_on && !p.reference.includes("NoChase P-"));
  if (same) return { ok: false, status: "blocked", reason: "Xero may already have this payment (same amount and date)", match: same.id };
  return { ok: true, invoice: x };
}
function waitFor(r: XeroResult<unknown>): Verdict {
  if (r.kind === "rate_limited") return { ok: false, status: "wait", reason: r.problem === "day" ? "Xero's daily limit is reached; it continues later" : "Xero asked NoChase to slow down", retryAfter: r.retryAfter };
  if (r.kind === "auth") return { ok: false, status: "wait", reason: "Xero refused the push connection: an Admin reconnects it", auth: true };
  return { ok: false, status: "wait", reason: r.kind === "no_answer" ? r.message : "Xero couldn't be read" };
}

// ---------------------------------------------------------------------------------------------------------------
// The job: sends approved pushes, one at a time, with the reconcile rules for uncertain outcomes (plan 4.6, 5)
// ---------------------------------------------------------------------------------------------------------------
type Attempt = { step: "check" | "lookup" | "send"; key?: string | null; r: XeroResult<unknown>; detail?: string };
const outcomeOf = (r: XeroResult<unknown>) => (r.kind === "ok" ? "ok" : r.kind);
function attemptRow(a: Attempt) {
  const r = a.r;
  const status = "status" in r ? r.status : null;
  const detail = (a.detail ?? (r.kind === "refused" || r.kind === "no_answer" || r.kind === "auth" ? r.message : r.kind === "rate_limited" ? `retry after ${r.retryAfter} s${r.problem ? ` (${r.problem} limit)` : ""}` : null))?.slice(0, 300) ?? null;
  const limits = "limits" in r ? r.limits : { min: null, day: null };
  return { step: a.step, key: a.key ?? null, status, outcome: a.detail === "duplicate_found" ? "duplicate_found" : outcomeOf(r), detail, min: limits.min, day: limits.day };
}
async function saveAttempts(tx: Tx, row: PushRow, attempts: Attempt[]) {
  for (const a of attempts) {
    const x = attemptRow(a);
    await tx.query(`insert into public.accounting_push_attempts (business_id, item_id, step, idempotency_key, http_status, outcome, detail, min_remaining, day_remaining)
                    values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [row.business_id, row.id, x.step, x.key, x.status, x.outcome, x.detail, x.min, x.day]);
  }
}
const auditAfter = (row: PushRow, extra: Record<string, unknown> = {}) => ({
  invoice_id: row.invoice_id, payment_id: row.payment_id, amount: toDecimal(row.amount_minor, row.currency_exponent), currency: row.currency,
  code: row.code, ...extra,
});

export interface PushRunSummary { processed: number; sent: number; waiting: number; failed: number; blocked: number }

/** One job run for a business: marks stale sends, then handles up to 5 due rows, then queues its own next run if needed. */
export async function runPushJob(cfg: ConfigWithPush, db: Db, businessId: string, now = () => Date.now()): Promise<PushRunSummary> {
  const out: PushRunSummary = { processed: 0, sent: 0, waiting: 0, failed: 0, blocked: 0 };
  const push = cfg.push;
  if (!push) return out; // the server switch is off: approved rows wait
  const { rows: a } = await db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [businessId]);
  const admin = a[0]?.actor;
  if (!admin) throw new Error("push job: the business has no Admin");
  const t = push.timing;
  const scan = await withUser(db, { sub: admin, role: "authenticated" }, async (tx) => {
    const conn = await pushConnection(tx, businessId);
    // a stopped worker left a row "sending": its call may have reached Xero
    await tx.query(`update public.accounting_push_items set status = 'unknown', next_attempt_at = now(), last_error = 'The sending stopped part-way; checking Xero before anything else'
                     where business_id = $1 and status = 'sending' and updated_at < now() - make_interval(secs => $2)`, [businessId, t.staleSendingMs / 1000]);
    const ready = conn && conn.status === "connected" && conn.provider === "xero" && conn.push_enabled && conn.push_status === "connected" && conn.push_connected_account_id && conn.push_account_id && conn.org_id;
    if (!ready) {
      await tx.query(`update public.accounting_push_items set last_error = 'Push to Xero is switched off or not set up; it waits'
                       where business_id = $1 and status = 'approved'`, [businessId]);
      return { conn, due: [] as PushRow[], syncing: false, capped: false };
    }
    const { rowCount: syncing } = await tx.query("select 1 from public.sync_runs where business_id = $1 and status = 'running' and started_at > now() - interval '30 minutes'", [businessId]);
    const { rows: sent } = await tx.query<{ n: number }>("select count(*)::int as n from public.accounting_push_attempts where business_id = $1 and step = 'send' and at > now() - interval '24 hours'", [businessId]);
    const { rows: due } = await tx.query<PushRow>(
      `select ${ROW_COLS} from public.accounting_push_items where business_id = $1 and status in ('approved', 'unknown')
          and (next_attempt_at is null or next_attempt_at <= now()) order by approved_at nulls last, prepared_at limit 5`, [businessId]);
    return { conn, due, syncing: Boolean(syncing), capped: (sent[0]?.n ?? 0) >= push.dailyCap };
  });
  if (scan.syncing) { await later(db, admin, 60); return out; } // never alongside a pull (plan 4.1)
  if (scan.capped) {
    await withUser(db, { sub: admin, role: "authenticated" }, (tx) => tx.query(
      `update public.accounting_push_items set last_error = $2 where business_id = $1 and status in ('approved', 'unknown')`,
      [businessId, `The daily limit of ${push.dailyCap} pushes is reached; it continues later`]));
    await later(db, admin, 3600);
    return out;
  }
  for (const row of scan.due) {
    out.processed += 1;
    if (row.org_id !== scan.conn!.org_id) { // Xero was reconnected to another organisation: never send there
      await withUser(db, { sub: admin, role: "authenticated" }, (tx) => tx.query(
        `update public.accounting_push_items set status = 'blocked', last_error = 'Prepared for another Xero organisation than the one connected now'
          where id = $1 and status in ('approved', 'unknown')`, [row.id]));
      out.blocked += 1;
      continue;
    }
    const r = await processRow(push, db, scan.conn!, row, admin, now);
    out[r] += 1;
    if (r === "sent") await refreshSiblings(push, db, scan.conn!, row, admin);
  }
  // the next try, if any row waits for a time
  const next = await withUser(db, { sub: admin, role: "authenticated" }, async (tx) => (await tx.query<{ secs: number | null }>(
    `select extract(epoch from (min(coalesce(next_attempt_at, now())) - now()))::int as secs from public.accounting_push_items
      where business_id = $1 and status in ('approved', 'unknown')`, [businessId])).rows[0]?.secs ?? null);
  if (next !== null && scan.conn?.push_enabled) await later(db, admin, Math.max(30, next));
  return out;
}
/**
 * Our own push changes the invoice in Xero. Other pushes on the same invoice that wait for approval or sending take the
 * new picture, so they aren't blocked as "changed in Xero" by NoChase's own payment. One extra read, only when they exist.
 */
async function refreshSiblings(push: PushConfig, db: Db, conn: PushConn, row: PushRow, actor: string) {
  const asActor = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: actor, role: "authenticated" }, fn);
  const { rowCount } = await asActor((tx) => tx.query(
    "select 1 from public.accounting_push_items where business_id = $1 and invoice_id = $2 and id <> $3 and status in ('waiting_approval', 'approved') and sends = 0",
    [row.business_id, row.invoice_id, row.id]));
  if (!rowCount) return;
  const r = await push.writer.readInvoice(conn.push_connected_account_id!, row.business_id, row.org_id, row.external_invoice_id);
  if (r.kind !== "ok") return; // they stay as they were: the check blocks them and a person retries
  const due = minor(r.value.amountDue, row.currency_exponent);
  const paid = minor(r.value.amountPaid, row.currency_exponent);
  await asActor((tx) => tx.query(
    `update public.accounting_push_items set seen_amount_due_minor = $4, seen_amount_paid_minor = $5, seen_updated_utc = $6
      where business_id = $1 and invoice_id = $2 and id <> $3 and status in ('waiting_approval', 'approved') and sends = 0`,
    [row.business_id, row.invoice_id, row.id, due?.toString() ?? null, paid?.toString() ?? null, r.value.updatedUtc]));
}

async function later(db: Db, actor: string, seconds: number) {
  await withUser(db, { sub: actor, role: "authenticated" }, (tx) => tx.query("select private.job_enqueue_later('accounting_push', $1)", [Math.round(seconds)]));
}

type Outcome = "sent" | "waiting" | "failed" | "blocked";
/** One row: claim it, decide (same key / wait / reconcile / check), send at most once, record everything. */
async function processRow(push: PushConfig, db: Db, conn: PushConn, row0: PushRow, actor: string, now: () => number): Promise<Outcome> {
  // the job acts as the business's job Admin (as the daily check); the audit names who approved it
  const asActor = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: actor, role: "authenticated" }, fn);
  const t = push.timing;
  const w = push.writer;
  const cid = conn.push_connected_account_id!;
  const before = row0.status as "approved" | "unknown";
  // 1. claim (one send at a time per row: a repeated or overlapping job finds nothing)
  const claimed = await asActor(async (tx) => (await tx.query<PushRow>(
    `update public.accounting_push_items set status = 'sending', last_error = null where id = $1 and status in ('approved', 'unknown')
       and (next_attempt_at is null or next_attempt_at <= now()) returning ${ROW_COLS}`, [row0.id])).rows[0]);
  if (!claimed) return "waiting";
  const row = claimed;
  const attempts: Attempt[] = [];
  const log = (step: "check" | "lookup", r: XeroResult<unknown>, detail?: string) => attempts.push({ step, r, detail });
  const finish = async (status: string, set: Record<string, unknown>, audit?: { action: string; extra?: Record<string, unknown> }, conn?: { pushFailed?: boolean }) => {
    await asActor(async (tx) => {
      const cols = Object.keys(set);
      await tx.query(`update public.accounting_push_items set status = $2${cols.map((c, k) => `, ${c} = $${k + 3}`).join("")} where id = $1`,
        [row.id, status, ...cols.map((c) => set[c])]);
      await saveAttempts(tx, row, attempts);
      if (conn?.pushFailed) await tx.query("update public.accounting_connections set push_status = 'failed' where business_id = $1 and push_status = 'connected'", [row.business_id]);
      if (audit) await writeAudit(tx, { businessId: row.business_id, actor, entity: "accounting_push", entityId: row.id, action: audit.action, after: auditAfter(row, { approved_by: row.approved_by, by: "push job", ...audit.extra }) });
    });
  };
  const waitAgain = (reason: string, ms: number, auth = false) =>
    finish(row.sends > 0 ? "unknown" : "approved", { next_attempt_at: new Date(now() + ms).toISOString(), last_error: reason.slice(0, 300) }, undefined, { pushFailed: auth }).then(() => "waiting" as const);
  const nowMs = now();
  const lastSend = row.last_send_at ? Date.parse(row.last_send_at) : null;
  const keyFirst = row.key_first_used_at ? Date.parse(row.key_first_used_at) : null;

  // 2. decide
  let key: string;
  if (row.sends > 0) {
    if (before === "unknown" && row.idempotency_key && keyFirst !== null && nowMs - keyFirst < t.sameKeyWindowMs) {
      key = row.idempotency_key; // step 1: the same key; Xero replays its answer or makes the payment once
      return send(key, false);
    }
    if (lastSend !== null && nowMs - lastSend < t.waitOutMs) {
      return waitAgain("Waiting until Xero's retry window has passed, then checking Xero", lastSend + t.waitOutMs - nowMs); // step 2
    }
    // step 3: look up strictly, deleted payments included
    const pays = await w.paymentsForInvoice(cid, row.business_id, row.org_id, row.external_invoice_id);
    log("lookup", pays);
    if (pays.kind !== "ok") {
      if (pays.kind === "auth") return waitAgain("Xero refused the push connection: an Admin reconnects it", 0, true);
      return waitAgain("Xero's payments couldn't be read; checking again later", pays.kind === "rate_limited" ? pays.retryAfter * 1000 : 2 * 60_000);
    }
    const marked = pays.value.filter((p) => hasMarker(p.reference, row.code));
    const live = marked.filter((p) => p.status !== "DELETED");
    if (live.length === 1) {
      return finish("sent", { external_id: live[0]!.id, finished_at: new Date(nowMs).toISOString(), last_error: null }, { action: "push_sent", extra: { xero_payment_id: live[0]!.id, found_by: "marker" } }).then(() => "sent" as const);
    }
    if (live.length > 1) return failNow("More than one payment in Xero carries this push's marker; check Xero");
    if (marked.length) return failNow("Deleted in Xero after NoChase recorded it; decide before sending again");
    // not found: is there a payment of exactly this amount without our marker since we looked? (ambiguous: a person decides)
    const inv = await w.readInvoice(cid, row.business_id, row.org_id, row.external_invoice_id);
    log("check", inv);
    if (inv.kind !== "ok") return inv.kind === "not_found" ? blockNow("The invoice isn't in Xero any more") : waitAgain("Xero couldn't be read; checking again later", 2 * 60_000, inv.kind === "auth");
    const paidNow = minor(inv.value.amountPaid, row.currency_exponent);
    if (paidNow !== null && row.seen_amount_paid_minor !== null && paidNow - BigInt(row.seen_amount_paid_minor) === BigInt(row.amount_minor)) {
      return blockNow("Xero shows this amount paid, but not with NoChase's marker; check Xero, then mark it or retry");
    }
    if (row.sends >= t.maxSends) return failNow("Xero didn't answer; check Xero, then retry");
  }
  // 4. checks before a new send
  const v = await checkAgainstXero(w, cid, row.business_id, row, conn, log);
  if (!v.ok) {
    if (v.status === "adopt") {
      return finish("sent", { external_id: v.paymentId, finished_at: new Date(nowMs).toISOString(), last_error: null }, { action: "push_sent", extra: { xero_payment_id: v.paymentId, found_by: "marker" } }).then(() => "sent" as const);
    }
    if (v.status === "blocked") return blockNow(v.reason, v.match);
    return waitAgain(v.reason, (v.retryAfter ?? 120) * 1000, v.auth);
  }
  key = newIdempotencyKey();
  return send(key, true);

  async function send(k: string, fresh: boolean): Promise<Outcome> {
    // the key and the attempt are saved BEFORE the call: a crash mid-call still shows "may exist in Xero"
    const prevSends = row.sends;
    const sends = prevSends + 1;
    const at = new Date(now()).toISOString();
    await asActor((tx) => tx.query(
      `update public.accounting_push_items set idempotency_key = $2, key_first_used_at = case when $3 then $4::timestamptz else key_first_used_at end,
              sends = $5, last_send_at = $4::timestamptz where id = $1 and status = 'sending'`, [row.id, k, fresh, at, sends]));
    row.sends = sends;
    const r = await w.createPayment(cid, row.business_id, row.org_id, {
      invoiceId: row.external_invoice_id, accountId: conn.push_account_id!, date: row.paid_on,
      amount: toDecimal(row.amount_minor, row.currency_exponent), reference: referenceFor(row.code, row.reference),
    }, k);
    attempts.push({ step: "send", key: k, r });
    if (r.kind === "ok") {
      return finish("sent", { external_id: r.value.paymentId, finished_at: new Date(now()).toISOString(), last_error: null, next_attempt_at: null },
        { action: "push_sent", extra: { xero_payment_id: r.value.paymentId } }).then(() => "sent" as const);
    }
    if (r.kind === "refused") {
      const msg = /idempotency key/i.test(r.message) ? `NoChase sent a retry that didn't match the first request (a bug; report it): ${r.message}` : `Xero refused it: ${r.message}`;
      // a clear refusal made nothing in Xero: this call doesn't count as one that may have (an earlier unclear one still does)
      return failNow(msg, /idempotency key/i.test(msg) ? undefined : prevSends);
    }
    if (r.kind === "not_found") return failNow("Xero couldn't find the invoice", prevSends);
    // not processed by Xero (rate limits and sign-in are checked before anything else): the state before this send stands,
    // and this call doesn't count as one that may have made a payment
    if (r.kind === "rate_limited") {
      await finish(prevSends > 0 ? "unknown" : "approved", { sends: prevSends, next_attempt_at: new Date(now() + r.retryAfter * 1000).toISOString(), last_error: r.problem === "day" ? "Xero's daily limit is reached; it continues later" : "Xero asked NoChase to slow down" });
      return "waiting";
    }
    if (r.kind === "auth") {
      await finish(prevSends > 0 ? "unknown" : "approved", { sends: prevSends, next_attempt_at: null, last_error: "Xero refused the push connection: an Admin reconnects it" }, undefined, { pushFailed: true });
      return "waiting";
    }
    // no answer: it may exist in Xero -> unknown; the same key soon, then wait out the key and look up
    const wait = t.backoffMs[Math.min(sends - 1, t.backoffMs.length - 1)] ?? 60_000;
    await finish("unknown", { next_attempt_at: new Date(now() + wait).toISOString(), last_error: `No clear answer from Xero (${r.message}); checking before anything else` });
    return "waiting";
  }
  function failNow(reason: string, sends?: number) {
    return finish("failed", { last_error: reason.slice(0, 300), next_attempt_at: null, finished_at: new Date(now()).toISOString(), ...(sends === undefined ? {} : { sends }) },
      { action: "push_failed", extra: { reason } }).then(() => "failed" as const);
  }
  function blockNow(reason: string, match?: string) {
    return finish("blocked", { last_error: reason.slice(0, 300), next_attempt_at: null, match_external_id: match ?? null }, { action: "push_blocked", extra: { reason } }).then(() => "blocked" as const);
  }
}

export function makeAccountingPushJob(cfg: ConfigWithPush): JobHandler {
  return async (_payload, ctx) => {
    if (!ctx.businessId) throw new Error("push job without a business");
    await runPushJob(cfg, ctx.db, ctx.businessId);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// For the routes
// ---------------------------------------------------------------------------------------------------------------
export const ROW_SELECT = ROW_COLS;
export function pushOff(): ApiError {
  return new ApiError(503, "push_off", "Push to Xero is switched off for NoChase. Nothing is sent; everything else works as usual.");
}
export function xeroTrouble(r: XeroResult<unknown>, what: string): ApiError {
  if (r.kind === "rate_limited") return new ApiError(429, "xero_rate_limited", `Xero asked NoChase to slow down. Try again in ${r.retryAfter} seconds.`);
  if (r.kind === "auth") return conflict("push_reconnect", "Xero refused the push connection. An Admin reconnects it on the Xero page.");
  if (r.kind === "refused") return new ApiError(502, "xero_refused", `Xero refused to ${what}: ${r.message}`);
  if (r.kind === "not_found") return new ApiError(404, "not_found", "Xero couldn't find it.");
  return new ApiError(502, "accounting_unavailable", `Xero couldn't be reached to ${what}. Nothing was changed; try again.`);
}

/** Stand-in for tests: Xero in memory, with its 6-minute idempotency cache and failures on request. */
export class FakeXeroWriter implements BooksWriter {
  clock = () => Date.now();
  invoices = new Map<string, { status: string; currency: string; total: number; due: number; paid: number; updated: number }>();
  payments: Array<{ id: string; invoiceId: string; amount: number; date: string; reference: string; status: string }> = [];
  accounts: XeroAccount[] = [{ id: "acc-bank-1", name: "Business Bank Account", code: "090", currency: null }];
  keys = new Map<string, { at: number; body: string; result: XeroResult<{ paymentId: string }> }>();
  calls: Array<{ op: string; key?: string }> = [];
  /** what the next createPayment calls do: "ok" | "lost" (made in Xero, answer lost) | "timeout" (not made) | "429" | "429day" | "401" | "500" */
  sendPlan: string[] = [];
  readPlan: string[] = [];   // for readInvoice: "ok" | "429" | "401" | "500"
  lookupPlan: string[] = []; // for paymentsForInvoice: "ok" | "unreadable"
  addInvoice(id: string, total: number, opts: Partial<{ status: string; currency: string; paid: number }> = {}) {
    const paid = opts.paid ?? 0;
    this.invoices.set(id, { status: opts.status ?? "AUTHORISED", currency: opts.currency ?? "USD", total, due: total - paid, paid, updated: 1 });
  }
  /** a change made in Xero by a person */
  touch(id: string) { const i = this.invoices.get(id)!; i.updated += 1; }
  addPayment(invoiceId: string, amount: number, date: string, reference = "", status = "AUTHORISED") {
    const i = this.invoices.get(invoiceId)!;
    const id = randomUUID();
    this.payments.push({ id, invoiceId, amount, date, reference, status });
    if (status !== "DELETED") { i.due = Math.round((i.due - amount) * 100) / 100; i.paid = Math.round((i.paid + amount) * 100) / 100; if (i.due === 0) i.status = "PAID"; }
    i.updated += 1;
    return id;
  }
  deletePayment(id: string) {
    const p = this.payments.find((x) => x.id === id)!;
    const i = this.invoices.get(p.invoiceId)!;
    p.status = "DELETED"; i.due = Math.round((i.due + p.amount) * 100) / 100; i.paid = Math.round((i.paid - p.amount) * 100) / 100; i.status = "AUTHORISED"; i.updated += 1;
  }
  expireKeys() { this.keys.clear(); }
  private lim: Limits = { min: 55, day: 990 };
  async readInvoice(_c: string, _b: string, _t: string, id: string): Promise<XeroResult<XeroInvoiceNow>> {
    this.calls.push({ op: "readInvoice" });
    const plan = this.readPlan.shift() ?? "ok";
    if (plan === "429") return { kind: "rate_limited", status: 429, retryAfter: 30, problem: "minute", limits: this.lim };
    if (plan === "401") return { kind: "auth", status: 401, message: "Xero refused the connection (reconnect it)" };
    if (plan === "500") return { kind: "no_answer", status: 500, message: "Xero answered 500" };
    const i = this.invoices.get(id);
    if (!i) return { kind: "not_found", status: 404, limits: this.lim };
    return { kind: "ok", status: 200, limits: this.lim, value: { id, status: i.status, currency: i.currency, amountDue: i.due.toFixed(2), amountPaid: i.paid.toFixed(2), total: i.total.toFixed(2), updatedUtc: `/Date(${1765000000000 + i.updated})/` } };
  }
  async paymentsForInvoice(_c: string, _b: string, _t: string, id: string): Promise<XeroResult<XeroPaymentSeen[]>> {
    this.calls.push({ op: "lookup" });
    if ((this.lookupPlan.shift() ?? "ok") === "unreadable") return { kind: "no_answer", status: 200, message: "Xero's answer couldn't be read" };
    return { kind: "ok", status: 200, limits: this.lim, value: this.payments.filter((p) => p.invoiceId === id).map((p) => ({ id: p.id, status: p.status, amount: p.amount.toFixed(2), date: p.date, reference: p.reference })) };
  }
  async listAccounts(): Promise<XeroResult<XeroAccount[]>> {
    this.calls.push({ op: "accounts" });
    return { kind: "ok", status: 200, limits: this.lim, value: this.accounts };
  }
  async createPayment(_c: string, _b: string, _t: string, p: NewPayment, key: string): Promise<XeroResult<{ paymentId: string }>> {
    this.calls.push({ op: "create", key });
    const plan = this.sendPlan.shift() ?? "ok";
    if (plan === "429") return { kind: "rate_limited", status: 429, retryAfter: 30, problem: "minute", limits: this.lim };
    if (plan === "429day") return { kind: "rate_limited", status: 429, retryAfter: 3600, problem: "day", limits: this.lim };
    if (plan === "401") return { kind: "auth", status: 401, message: "Xero refused the connection (reconnect it)" };
    if (plan === "timeout") return { kind: "no_answer", status: null, message: "No answer in 25 s" };
    if (plan === "500") return { kind: "no_answer", status: 500, message: "Xero answered 500" };
    if (plan === "400lock") return { kind: "refused", status: 400, message: "The document date cannot be before the period lock date", limits: this.lim };
    const body = JSON.stringify(p);
    const cached = this.keys.get(key);
    if (cached && this.clock() - cached.at < 6 * 60_000) {
      if (cached.body !== body) return { kind: "refused", status: 400, message: `Idempotency Key: ${key} is used with a different request.`, limits: this.lim };
      return cached.result;
    }
    const i = this.invoices.get(p.invoiceId);
    let result: XeroResult<{ paymentId: string }>;
    if (!i) result = { kind: "refused", status: 400, message: "Invoice could not be found", limits: this.lim };
    else if (i.status !== "AUTHORISED") result = { kind: "refused", status: 400, message: "Payments can only be made against Authorised documents", limits: this.lim };
    else if (Number(p.amount) > i.due + 1e-9) result = { kind: "refused", status: 400, message: "The payment amount exceeds the amount outstanding on this document", limits: this.lim };
    else result = { kind: "ok", status: 200, limits: this.lim, value: { paymentId: this.addPayment(p.invoiceId, Number(p.amount), p.date, p.reference) } };
    this.keys.set(key, { at: this.clock(), body, result });
    if (plan === "lost") return { kind: "no_answer", status: null, message: "No answer in 25 s" };
    return result;
  }
}

/** Stand-in for the write-enabled Composio connection (link, status, revoke). */
export class FakePushConnector implements BooksAdapter {
  links = 0; active = true; orgId = "9341"; orgName = "Demo Company (Global)"; disconnected: string[] = [];
  async connectLink(businessId: string) { this.links += 1; return { redirectUrl: `https://connect.composio.dev/xero-write/${businessId}`, connectedAccountId: `xw_${businessId.slice(0, 8)}_${this.links}` }; }
  async connectionStatus() { return { active: this.active, orgName: this.active ? this.orgName : null, orgId: this.active ? this.orgId : null }; }
  async disconnect(id: string) { this.disconnected.push(id); }
  async snapshot(): Promise<never> { throw new Error("the push connection doesn't read the books"); }
}
