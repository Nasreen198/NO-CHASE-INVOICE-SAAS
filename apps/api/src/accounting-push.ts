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
 * and for invoices made in NoChase (M14, D82; the rules are in invoice-push.ts):
 *   GET  /Invoices?InvoiceNumbers=, /Contacts?searchTerm=, /Contacts/{id}, /TaxRates, /Currencies
 *   PUT  /Invoices                                create ONE invoice, always Status DRAFT (with Idempotency-Key)
 *   PUT  /Contacts                                create ONE contact, when the approval said so (with Idempotency-Key)
 * Never: deleting or changing a payment, an invoice, a contact or anything else; never an approved (AUTHORISED) invoice.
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
import { ComposioXero, decimalOf, findListOrNull, xeroDay, type AccountingConfig, type BooksAdapter, type BooksConnectionStatus } from "./accounting.js";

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

// ---- M14: invoices made in NoChase ----
export interface XeroSalesInvoice { id: string; number: string; status: string; contactId: string; currency: string; total: string; date: string | null; dueDate: string | null }
export interface XeroContact { id: string; name: string; status: string; email: string | null; address: string | null }
export interface XeroSalesAccount { code: string; name: string }
export interface XeroTaxRate { type: string; name: string; rate: string }
export interface NewContact { name: string; email: string | null; address: string | null }
export interface NewInvoice {
  contactId: string; number: string; reference: string | null; date: string; dueDate: string; currency: string; exponent: number;
  lines: Array<{ description: string; quantity: string; unitPrice: string; accountCode: string; taxType: string }>;
}

export interface BooksWriter {
  /** live (not deleted or voided) sales invoices with exactly this number; strict: no list is "no_answer" */
  invoicesByNumber(cid: string, bid: string, tenant: string, number: string): Promise<XeroResult<XeroSalesInvoice[]>>;
  readSalesInvoice(cid: string, bid: string, tenant: string, invoiceId: string): Promise<XeroResult<XeroSalesInvoice>>;
  readContact(cid: string, bid: string, tenant: string, contactId: string): Promise<XeroResult<XeroContact>>;
  /** active contacts with this name (letter case and repeated spaces ignored); strict */
  contactsByName(cid: string, bid: string, tenant: string, name: string): Promise<XeroResult<XeroContact[]>>;
  listSalesAccounts(cid: string, bid: string, tenant: string): Promise<XeroResult<XeroSalesAccount[]>>;
  listTaxRates(cid: string, bid: string, tenant: string): Promise<XeroResult<XeroTaxRate[]>>;
  listCurrencies(cid: string, bid: string, tenant: string): Promise<XeroResult<string[]>>;
  createContact(cid: string, bid: string, tenant: string, c: NewContact, idempotencyKey: string): Promise<XeroResult<{ contactId: string }>>;
  /** always a DRAFT */
  createInvoice(cid: string, bid: string, tenant: string, i: NewInvoice, idempotencyKey: string): Promise<XeroResult<XeroSalesInvoice>>;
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
/** The validation errors Xero put on the one payment, invoice or contact a request was about (also with HTTP 200, E11, E12, E14). */
function itemErrors(body: unknown): string[] {
  const b = obj(body);
  for (const k of ["Payments", "Invoices", "Contacts"]) {
    const first = Array.isArray(b[k]) ? obj((b[k] as unknown[])[0]) : {};
    if (Array.isArray(first.ValidationErrors) && first.ValidationErrors.length) return first.ValidationErrors.map((e) => str(obj(e).Message)).filter(Boolean).concat("Xero refused it").slice(0, 3);
  }
  return [];
}
/** Xero's own short error text: { Message } or { Elements: [{ ValidationErrors: [{ Message }] }] } */
function xeroMessage(body: unknown): string {
  const b = obj(body);
  const el = Array.isArray(b.Elements) ? obj(b.Elements[0]) : {};
  const ve = Array.isArray(el.ValidationErrors) ? obj(el.ValidationErrors[0]) : {};
  return (str(ve.Message) || itemErrors(body)[0] || str(b.Message) || str(b.Detail) || str(b.message) || "Xero refused it").replace(/(idempotency.?key:?\s*)\S+/i, "$1(hidden)").slice(0, 280);
}
/** Xero answers a refused item with an all-zero id (E12): that is never a created one. */
const realId = (v: unknown) => { const s = str(v); return s && !/^[0-]+$/.test(s) ? s : ""; };
/** One name for comparing clients and contacts: letter case, outer and repeated spaces don't count (D82 #8). */
export const contactKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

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
    // the push sign-in is in Composio's EXPIRED state (V14-28): Composio stops the call, so Xero never sees it
    if (res.status === 410) return { kind: "auth" as const, status: 410, message: "The push sign-in has ended (sign in again)" };
    if (!res.ok) return { kind: "no_answer" as const, status: res.status, message: `The accounting service answered ${res.status}` };
    // Xero's own answer inside Composio's. Documented and seen on the Demo Company (next-steps.md §3 E3–E5, 2026-12-14):
    // { data: Xero's body, status: Xero's status, headers: Xero's headers }, with Composio's own status 200 even when
    // Xero says 4xx. That shape is read first, so a field inside Xero's body can never be taken for the status.
    const top = typeof j.status === "number" && "data" in j;
    const d = top ? j : obj(j.data ?? j);
    const xStatus = Number(top ? j.status : d.status ?? d.status_code ?? j.status ?? j.status_code);
    const xHeaders = obj(top ? j.headers : d.headers ?? j.headers);
    let xBody: unknown = top ? j.data : d.data ?? d.body ?? d.response ?? j.data;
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
      // a 200 whose payment, invoice or contact carries validation errors is a refusal, not a success
      if (itemErrors(body).length) return { kind: "refused", status, message: xeroMessage(body), limits };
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

  // ---- M14: invoices made in NoChase ----
  async invoicesByNumber(cid: string, bid: string, tenant: string, number: string) {
    const r = await this.raw(cid, bid, tenant, "GET", `/Invoices?InvoiceNumbers=${encodeURIComponent(number)}`);
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "Invoices"); // no list at all: unreadable, never "none"
      return list ? list.filter((i) => (str(i.Type) || "ACCREC") === "ACCREC").map(readXeroSales)
        .filter((i) => i.id && i.number.toLowerCase() === number.toLowerCase() && i.status !== "DELETED" && i.status !== "VOIDED") : null;
    });
  }
  async readSalesInvoice(cid: string, bid: string, tenant: string, invoiceId: string) {
    const r = await this.raw(cid, bid, tenant, "GET", `/Invoices/${encodeURIComponent(invoiceId)}`);
    return this.classify(r, (b) => { const i = (findListOrNull(b, "Invoices") ?? [])[0]; const x = i ? readXeroSales(i) : null; return x?.id ? x : null; });
  }
  async readContact(cid: string, bid: string, tenant: string, contactId: string) {
    const r = await this.raw(cid, bid, tenant, "GET", `/Contacts/${encodeURIComponent(contactId)}`);
    return this.classify(r, (b) => { const c = (findListOrNull(b, "Contacts") ?? [])[0]; const x = c ? readXeroContact(c) : null; return x?.id ? x : null; });
  }
  async contactsByName(cid: string, bid: string, tenant: string, name: string) {
    const r = await this.raw(cid, bid, tenant, "GET", `/Contacts?searchTerm=${encodeURIComponent(name.trim().replace(/\s+/g, " "))}&page=1&pageSize=1000`);
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "Contacts");
      return list ? list.map(readXeroContact).filter((c) => c.id && c.status === "ACTIVE" && contactKey(c.name) === contactKey(name)) : null;
    });
  }
  async listSalesAccounts(cid: string, bid: string, tenant: string) {
    const r = await this.raw(cid, bid, tenant, "GET", "/Accounts");
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "Accounts");
      return list ? list.filter((a) => str(a.Status).toUpperCase() !== "ARCHIVED" && str(a.Class).toUpperCase() === "REVENUE" && str(a.Code))
        .map((a) => ({ code: str(a.Code).slice(0, 50), name: str(a.Name).slice(0, 200) })) : null;
    });
  }
  async listTaxRates(cid: string, bid: string, tenant: string) {
    const r = await this.raw(cid, bid, tenant, "GET", "/TaxRates");
    return this.classify(r, (b) => {
      const list = findListOrNull(b, "TaxRates");
      return list ? list.filter((t) => (str(t.Status).toUpperCase() || "ACTIVE") === "ACTIVE" && t.CanApplyToRevenue !== false && str(t.TaxType))
        .map((t) => ({ type: str(t.TaxType).slice(0, 50), name: str(t.Name).slice(0, 100) || str(t.TaxType), rate: decimalOf(t.EffectiveRate) ?? "" })).filter((t) => t.rate) : null;
    });
  }
  async listCurrencies(cid: string, bid: string, tenant: string) {
    const r = await this.raw(cid, bid, tenant, "GET", "/Currencies");
    return this.classify(r, (b) => { const list = findListOrNull(b, "Currencies"); return list ? list.map((c) => str(c.Code).toUpperCase()).filter(Boolean) : null; });
  }
  async createContact(cid: string, bid: string, tenant: string, c: NewContact, idempotencyKey: string) {
    const body = { Contacts: [{ Name: c.name, ...(c.email ? { EmailAddress: c.email } : {}),
      ...(c.address ? { Addresses: [{ AddressType: "POBOX", AddressLine1: c.address.replace(/\s*\r?\n\s*/g, ", ").slice(0, 500) }] } : {}) }] };
    const r = await this.raw(cid, bid, tenant, "PUT", "/Contacts?SummarizeErrors=false", body, { "Idempotency-Key": idempotencyKey });
    return this.classify(r, (b) => { const id = realId((findListOrNull(b, "Contacts") ?? [])[0]?.ContactID); return id && !itemErrors(b).length ? { contactId: id } : null; });
  }
  async createInvoice(cid: string, bid: string, tenant: string, i: NewInvoice, idempotencyKey: string) {
    const body = { Invoices: [{
      Type: "ACCREC", Status: "DRAFT", Contact: { ContactID: i.contactId }, InvoiceNumber: i.number, ...(i.reference ? { Reference: i.reference } : {}),
      Date: i.date, DueDate: i.dueDate, CurrencyCode: i.currency, LineAmountTypes: "Exclusive",
      LineItems: i.lines.map((l) => ({ Description: l.description, Quantity: Number(l.quantity), UnitAmount: Number(l.unitPrice), AccountCode: l.accountCode, TaxType: l.taxType })),
    }] };
    // unitdp=4: prices with 3 decimals (KWD) aren't cut to 2
    const r = await this.raw(cid, bid, tenant, "PUT", `/Invoices?SummarizeErrors=false${i.exponent > 2 ? "&unitdp=4" : ""}`, body, { "Idempotency-Key": idempotencyKey });
    return this.classify(r, (b) => { const x = (findListOrNull(b, "Invoices") ?? [])[0]; const v = x ? readXeroSales(x) : null; return v?.id && !itemErrors(b).length ? v : null; });
  }
}
export function readXeroSales(i: Record<string, unknown>): XeroSalesInvoice {
  return {
    id: realId(i.InvoiceID), number: str(i.InvoiceNumber).trim(), status: str(i.Status).toUpperCase(), contactId: str(obj(i.Contact).ContactID),
    currency: str(i.CurrencyCode).toUpperCase(), total: decimalOf(i.Total) ?? "", date: xeroDay(i.DateString ?? i.Date), dueDate: xeroDay(i.DueDateString ?? i.DueDate),
  };
}
export function readXeroContact(c: Record<string, unknown>): XeroContact {
  const list = (Array.isArray(c.Addresses) ? c.Addresses : []).map(obj);
  const lines = (a: Record<string, unknown>) => ["AddressLine1", "AddressLine2", "AddressLine3", "AddressLine4", "City", "Region", "PostalCode", "Country"].map((k) => str(a[k]).trim()).filter(Boolean).join(", ");
  return { id: realId(c.ContactID), name: str(c.Name).trim(), status: str(c.ContactStatus).toUpperCase() || "ACTIVE", email: str(c.EmailAddress).trim() || null, address: list.map(lines).find(Boolean)?.slice(0, 300) ?? null };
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
  status: string; prepared_by: string; approved_by: string | null; approved_account_id: string | null; sends: number; last_send_at: string | null; next_attempt_at: string | null;
  idempotency_key: string | null; key_first_used_at: string | null; external_id: string | null; match_external_id: string | null; last_error: string | null;
}
const ROW_COLS = `id, business_id, org_id, code, payment_id, invoice_id, external_invoice_id, amount_minor::text, currency, currency_exponent, paid_on::text,
  reference, seen_amount_due_minor::text, seen_amount_paid_minor::text, seen_updated_utc, status, prepared_by, approved_by, approved_account_id, sends,
  to_char(last_send_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last_send_at, to_char(next_attempt_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as next_attempt_at, idempotency_key,
  to_char(key_first_used_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as key_first_used_at, external_id, match_external_id, last_error`;
export interface PushConn {
  provider: string; status: string; org_id: string | null; push_enabled: boolean; push_status: string; push_connected_account_id: string | null;
  push_pending_account_id: string | null; push_account_id: string | null; push_account_name: string | null; push_account_currency: string | null;
  invoice_push_enabled: boolean; sales_account_code: string | null; sales_account_name: string | null; // M14
}
export async function pushConnection(tx: Tx, businessId: string, lock = false): Promise<PushConn | null> {
  const { rows } = await tx.query<PushConn>(
    `select provider, status, org_id, push_enabled, push_status, push_connected_account_id, push_pending_account_id, push_account_id,
            push_account_name, push_account_currency, invoice_push_enabled, sales_account_code, sales_account_name from public.accounting_connections where business_id = $1 ${lock ? "for update" : ""}`, [businessId]);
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
  if (!row.seen_updated_utc || !x.updatedUtc) return { ok: false, status: "blocked", reason: "Xero's last-changed time couldn't be read, so a change there can't be ruled out" };
  if (x.updatedUtc !== row.seen_updated_utc) {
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

/**
 * NoChase's side, before Approve and again just before every send (plan 4.4; audit V12-A03): the invoice isn't void, is
 * still linked to the same Xero invoice, and the payments people recorded on it (less their reversals) still cover every
 * push on it. A payment reversed (bounced) after it was prepared or approved is never sent.
 */
export async function nochaseCheck(tx: Tx, row: Pick<PushRow, "id" | "invoice_id" | "org_id" | "external_invoice_id">): Promise<string | null> {
  const { rows } = await tx.query<{ lifecycle: string; external_provider: string | null; external_id: string | null; person_net: string; pushed: string }>(
    `select i.lifecycle::text, i.external_provider, i.external_id,
            coalesce((select sum(case p.kind when 'payment' then p.amount_minor when 'reversal' then -p.amount_minor else 0 end)
                        from public.payments p where p.invoice_id = i.id and p.source in ('manual', 'csv')), 0)::text as person_net,
            coalesce((select sum(x.amount_minor) from public.accounting_push_items x where x.invoice_id = i.id and x.status <> 'cancelled'), 0)::text as pushed
       from public.invoices i where i.id = $1`, [row.invoice_id]);
  const i = rows[0];
  if (!i) return "The invoice isn't in NoChase any more";
  if (i.lifecycle === "void") return "The invoice was voided in NoChase";
  if (i.external_provider !== "xero" || i.external_id !== `${row.org_id}:${row.external_invoice_id}`) return "The invoice isn't linked to this Xero invoice any more";
  if (BigInt(i.person_net) < BigInt(i.pushed)) return "A payment on this invoice was reversed in NoChase, so less is paid than is being pushed; check it first";
  return null;
}
/** The connection is ready to send for this row: both switches on, write access working, same organisation. */
const connReady = (c: PushConn | null, orgId?: string): c is PushConn => Boolean(c && c.status === "connected" && c.provider === "xero" && c.push_enabled
  && c.push_status === "connected" && c.push_connected_account_id && c.push_account_id && c.org_id && (orgId === undefined || c.org_id === orgId));
async function auditAfter(tx: Tx, row: PushRow, extra: Record<string, unknown> = {}) {
  const { rows } = await tx.query<{ n: string }>("select invoice_number as n from public.invoices where id = $1", [row.invoice_id]);
  return { invoice_id: row.invoice_id, invoice_number: rows[0]?.n ?? null, payment_id: row.payment_id, amount: toDecimal(row.amount_minor, row.currency_exponent),
    currency: row.currency, code: row.code, ...extra };
}

export interface PushRunSummary { processed: number; sent: number; waiting: number; failed: number; blocked: number }

/** One job run for a business: marks stale sends, then handles up to 5 due rows, then queues its own next run if needed. */
export async function runPushJob(cfg: ConfigWithPush, db: Db, businessId: string, now = () => Date.now()): Promise<PushRunSummary> {
  const out: PushRunSummary = { processed: 0, sent: 0, waiting: 0, failed: 0, blocked: 0 };
  const push = cfg.push;
  if (!push) return out; // the server switch is off: approved rows wait
  const { rows: a } = await db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [businessId]);
  const admin = a[0]?.actor;
  if (!admin) throw new Error("push job: the business has no Admin");
  const asAdmin = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: admin, role: "authenticated" }, fn);
  const t = push.timing;
  const scan = await asAdmin(async (tx) => {
    const conn = await pushConnection(tx, businessId);
    // a stopped worker left a row "sending": its call may have reached Xero (its claim ends here)
    const { rows: stale } = await tx.query<PushRow>(
      `update public.accounting_push_items set status = 'unknown', claim_token = null, next_attempt_at = now(), last_error = 'The sending stopped part-way; checking Xero before anything else'
        where business_id = $1 and status = 'sending' and updated_at < now() - make_interval(secs => $2) returning ${ROW_COLS}`, [businessId, t.staleSendingMs / 1000]);
    for (const r of stale) await writeAudit(tx, { businessId, actor: admin, entity: "accounting_push", entityId: r.id, action: "push_unknown", after: await auditAfter(tx, r, { reason: "the sending stopped part-way", by: "push job" }) });
    if (!connReady(conn)) {
      await tx.query(`update public.accounting_push_items set last_error = 'Push to Xero is switched off or not set up; it waits'
                       where business_id = $1 and status = 'approved'`, [businessId]);
      return { conn, due: [] as PushRow[], syncing: false, sentToday: 0 };
    }
    const { rowCount: syncing } = await tx.query("select 1 from public.sync_runs where business_id = $1 and status = 'running' and started_at > now() - interval '30 minutes'", [businessId]);
    // calls Xero answered "slow down" or "not signed in" made nothing and don't count
    const { rows: sent } = await tx.query<{ n: number }>(`select count(*)::int as n from public.accounting_push_attempts where business_id = $1 and step = 'send'
                                                            and outcome not in ('rate_limited', 'auth') and at > now() - interval '24 hours'`, [businessId]);
    const { rows: due } = await tx.query<PushRow>(
      `select ${ROW_COLS} from public.accounting_push_items where business_id = $1 and status in ('approved', 'unknown')
          and (next_attempt_at is null or next_attempt_at <= now()) order by approved_at nulls last, prepared_at limit 5`, [businessId]);
    return { conn, due, syncing: Boolean(syncing), sentToday: sent[0]?.n ?? 0 };
  });
  const conn0 = scan.conn;
  if (!connReady(conn0)) return out; // waits; a switch turned on or a reconnect queues the job again
  if (scan.syncing) { await later(db, admin, 60); return out; } // never alongside a pull (plan 4.1)
  let sentToday = scan.sentToday;
  for (const row of scan.due) {
    if (sentToday >= push.dailyCap) {
      await asAdmin((tx) => tx.query(`update public.accounting_push_items set last_error = $2 where business_id = $1 and status in ('approved', 'unknown')`,
        [businessId, `The daily limit of ${push.dailyCap} pushes is reached; it continues later`]));
      await later(db, admin, 3600);
      return out;
    }
    const r = await processRow(push, db, row, admin, now);
    if (r === "stop") break; // switched off or disconnected meanwhile: nothing more is sent in this run
    if (r === "skipped") continue;
    out.processed += 1;
    out[r.outcome] += 1;
    if (r.sentCall) sentToday += 1;
    if (r.outcome === "sent") await refreshSiblings(push, db, conn0, row, admin);
  }
  // the next run: soon if rows are still due, else when the next row waits until; nothing when push can't send
  const next = await asAdmin(async (tx) => {
    if (!connReady(await pushConnection(tx, businessId))) return null;
    const { rows } = await tx.query<{ due_now: number; secs: number | null }>(
      `select count(*) filter (where status <> 'sending' and (next_attempt_at is null or next_attempt_at <= now()))::int as due_now,
              extract(epoch from (least(min(next_attempt_at) filter (where next_attempt_at > now()), min(updated_at) filter (where status = 'sending') + make_interval(secs => $2)) - now()))::int as secs
         from public.accounting_push_items where business_id = $1 and status in ('approved', 'unknown', 'sending')`, [businessId, t.staleSendingMs / 1000 + 5]); // a stopped worker's row is looked at once it's stale (V14-02)
    const x = rows[0];
    return x?.due_now ? 30 : x?.secs ?? null;
  });
  if (next !== null) await later(db, admin, Math.max(30, next));
  return out;
}
/**
 * Our own push changes the invoice in Xero. Other pushes on the same invoice that wait for approval or sending take the
 * new picture only when the only change in Xero is this payment (amount paid up and amount due down by exactly it); any
 * other change stays visible, and the check blocks them for a person (audit V12-A05).
 */
async function refreshSiblings(push: PushConfig, db: Db, conn: PushConn, row: PushRow, actor: string) {
  const asActor = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: actor, role: "authenticated" }, fn);
  const { rowCount } = await asActor((tx) => tx.query(
    "select 1 from public.accounting_push_items where business_id = $1 and invoice_id = $2 and id <> $3 and status in ('waiting_approval', 'approved') and sends = 0",
    [row.business_id, row.invoice_id, row.id]));
  if (!rowCount) return;
  const r = await push.writer.readInvoice(conn.push_connected_account_id!, row.business_id, row.org_id, row.external_invoice_id);
  if (r.kind !== "ok" || !r.value.updatedUtc) return; // they stay as they were: the check blocks them and a person retries
  const due = minor(r.value.amountDue, row.currency_exponent);
  const paid = minor(r.value.amountPaid, row.currency_exponent);
  if (due === null || paid === null) return;
  await asActor((tx) => tx.query(
    `update public.accounting_push_items set seen_amount_due_minor = $4, seen_amount_paid_minor = $5, seen_updated_utc = $6
      where business_id = $1 and invoice_id = $2 and id <> $3 and status in ('waiting_approval', 'approved') and sends = 0
        and seen_amount_paid_minor = $5::bigint - $7::bigint and seen_amount_due_minor = $4::bigint + $7::bigint`,
    [row.business_id, row.invoice_id, row.id, due.toString(), paid.toString(), r.value.updatedUtc, row.amount_minor]));
}

async function later(db: Db, actor: string, seconds: number) {
  await withUser(db, { sub: actor, role: "authenticated" }, (tx) => tx.query("select private.job_enqueue_later('accounting_push', $1)", [Math.round(seconds)]));
}

type Outcome = "sent" | "waiting" | "failed" | "blocked";
type RowResult = { outcome: Outcome; sentCall: boolean } | "stop" | "skipped";
/**
 * One row: claim it (with a token only this run holds), check NoChase's side and the switches, decide (same key / wait /
 * reconcile / check), send at most once, record everything. Every later write needs the token, so a run that stalled
 * and lost its claim can't send or record (audit V12-A09).
 */
async function processRow(push: PushConfig, db: Db, row0: PushRow, actor: string, now: () => number): Promise<RowResult> {
  // the job acts as the business's job Admin (as the daily check); the audit names who approved it
  const asActor = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: actor, role: "authenticated" }, fn);
  const t = push.timing;
  const w = push.writer;
  const before = row0.status as "approved" | "unknown";
  // 1. claim, with the switches and NoChase's side checked in the same transaction
  type Claim = { stop: true } | { blocked: boolean } | { row: PushRow & { claim_token: string }; conn: PushConn } | { none: true };
  const claim: Claim = await asActor(async (tx): Promise<Claim> => {
    const conn = await pushConnection(tx, row0.business_id, true);
    if (!connReady(conn)) return { stop: true };
    const blockFor = async (reason: string) => {
      const { rowCount } = await tx.query(`update public.accounting_push_items set status = 'blocked', next_attempt_at = null, last_error = $2
          where id = $1 and status in ('approved', 'unknown')`, [row0.id, reason]);
      if (rowCount) await writeAudit(tx, { businessId: row0.business_id, actor, entity: "accounting_push", entityId: row0.id, action: "push_blocked", after: await auditAfter(tx, row0, { reason, by: "push job" }) });
      return { blocked: Boolean(rowCount) };
    };
    // Xero was reconnected to another organisation: never send there
    if (conn.org_id !== row0.org_id) return blockFor("Prepared for another Xero organisation than the one connected now");
    const reason = await nochaseCheck(tx, row0);
    if (reason) return blockFor(reason);
    const { rows } = await tx.query<PushRow & { claim_token: string }>(
      `update public.accounting_push_items set status = 'sending', claim_token = gen_random_uuid(), last_error = null where id = $1 and status in ('approved', 'unknown')
         and (next_attempt_at is null or next_attempt_at <= now()) returning ${ROW_COLS}, claim_token::text`, [row0.id]);
    return rows[0] ? { row: rows[0], conn } : { none: true };
  });
  if ("stop" in claim) return "stop";
  if ("blocked" in claim) return claim.blocked ? { outcome: "blocked", sentCall: false } : "skipped";
  if ("none" in claim) return "skipped"; // another run has it
  const row = claim.row;
  const conn = claim.conn;
  const token = row.claim_token;
  const cid = conn.push_connected_account_id!;
  let sentCall = false;
  const attempts: Attempt[] = [];
  const log = (step: "check" | "lookup", r: XeroResult<unknown>, detail?: string) => attempts.push({ step, r, detail });
  /** the row's next state, only while this run still holds the claim */
  const finish = async (status: string, set: Record<string, unknown>, audit?: { action: string; extra?: Record<string, unknown> }, c?: { pushFailed?: boolean }) =>
    asActor(async (tx) => {
      const cols = Object.keys(set);
      const { rowCount } = await tx.query(`update public.accounting_push_items set status = $2, claim_token = null${cols.map((c2, k) => `, ${c2} = $${k + 4}`).join("")}
                                            where id = $1 and status = 'sending' and claim_token = $3::uuid`, [row.id, status, token, ...cols.map((c2) => set[c2])]);
      if (!rowCount) return false; // the claim was lost (the run stalled): another run decides
      await saveAttempts(tx, row, attempts);
      if (c?.pushFailed) await tx.query("update public.accounting_connections set push_status = 'failed' where business_id = $1 and push_status = 'connected'", [row.business_id]);
      if (audit) await writeAudit(tx, { businessId: row.business_id, actor, entity: "accounting_push", entityId: row.id, action: audit.action, after: await auditAfter(tx, row, { approved_by: row.approved_by, by: "push job", ...audit.extra }) });
      return true;
    });
  const done = (o: Outcome) => (ok: boolean): RowResult => (ok ? { outcome: o, sentCall } : "skipped");
  const waitAgain = (reason: string, ms: number, auth = false) =>
    finish(row.sends > 0 ? "unknown" : "approved", { next_attempt_at: new Date(now() + ms).toISOString(), last_error: reason.slice(0, 300) }, undefined, { pushFailed: auth }).then(done("waiting"));
  const nowMs = now();
  const lastSend = row.last_send_at ? Date.parse(row.last_send_at) : null;
  const keyFirst = row.key_first_used_at ? Date.parse(row.key_first_used_at) : null;
  const adopt = (paymentId: string) => finish("sent", { external_id: paymentId, finished_at: new Date(now()).toISOString(), last_error: null, next_attempt_at: null },
    { action: "push_sent", extra: { xero_payment_id: paymentId, found_by: "marker" } }).then(done("sent"));

  // 2. decide
  if (row.sends > 0) {
    if (before === "unknown" && row.idempotency_key && keyFirst !== null && nowMs - keyFirst < t.sameKeyWindowMs) {
      return send(row.idempotency_key, false); // step 1: the same key; Xero replays its answer or makes the payment once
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
    if (live.length === 1) return adopt(live[0]!.id);
    if (live.length > 1) return failNow("More than one payment in Xero carries this push's marker; check Xero");
    if (marked.length) return failNow("Deleted in Xero after NoChase recorded it. An Admin's Retry checks Xero and asks for a new approval before sending again");
    // not found: is there a payment of exactly this amount without our marker since we looked? (ambiguous: a person decides)
    const inv = await w.readInvoice(cid, row.business_id, row.org_id, row.external_invoice_id);
    log("check", inv);
    if (inv.kind !== "ok") return inv.kind === "not_found" ? blockNow("The invoice isn't in Xero any more") : waitAgain("Xero couldn't be read; checking again later", 2 * 60_000, inv.kind === "auth");
    const paidNow = minor(inv.value.amountPaid, row.currency_exponent);
    if (paidNow !== null && row.seen_amount_paid_minor !== null && paidNow - BigInt(row.seen_amount_paid_minor) === BigInt(row.amount_minor)) {
      return blockNow("Xero shows this amount paid, but not with NoChase's marker; check Xero, then mark it or retry");
    }
    if (row.sends >= t.maxSends) return failNow("Xero didn't answer clearly several times. An Admin's Retry checks Xero and asks for a new approval");
  }
  // 4. checks before a new send
  const v = await checkAgainstXero(w, cid, row.business_id, row, conn, log);
  if (!v.ok) {
    if (v.status === "adopt") return adopt(v.paymentId);
    if (v.status === "blocked") return blockNow(v.reason, v.match);
    return waitAgain(v.reason, (v.retryAfter ?? 120) * 1000, v.auth);
  }
  return send(newIdempotencyKey(), true);

  async function send(k: string, fresh: boolean): Promise<RowResult> {
    // Just before the call, in one transaction: this run still holds the row, both switches are still on, the bank
    // account is the one approved, and NoChase's side still holds (audit V12-A02, A03, A06). The key and the attempt are
    // saved BEFORE the call, so a crash mid-call still shows "may exist in Xero".
    const prevSends = row.sends;
    const sends = prevSends + 1;
    const at = new Date(now()).toISOString();
    type Go = { lost: true } | { stop: string } | { block: string } | { account: string };
    const go: Go = await asActor(async (tx): Promise<Go> => {
      const c = await pushConnection(tx, row.business_id, true);
      if (!connReady(c, row.org_id)) return { stop: "Push to Xero was switched off or disconnected; it waits" };
      if (row.approved_account_id && c.push_account_id !== row.approved_account_id) return { block: "The bank account changed after this was approved. Retry to approve it again" };
      const reason = await nochaseCheck(tx, row);
      if (reason) return { block: reason };
      const { rowCount } = await tx.query(
        `update public.accounting_push_items set idempotency_key = $3, key_first_used_at = case when $4 then $5::timestamptz else key_first_used_at end,
                sends = $6, last_send_at = $5::timestamptz where id = $1 and status = 'sending' and claim_token = $2::uuid`, [row.id, token, k, fresh, at, sends]);
      return rowCount ? { account: c.push_account_id! } : { lost: true };
    });
    if ("lost" in go) return "skipped";
    if ("stop" in go) { await finish(prevSends > 0 ? "unknown" : "approved", { last_error: go.stop }); return "stop"; }
    if ("block" in go) return blockNow(go.block);
    row.sends = sends;
    sentCall = true;
    const r = await w.createPayment(cid, row.business_id, row.org_id, {
      invoiceId: row.external_invoice_id, accountId: go.account, date: row.paid_on,
      amount: toDecimal(row.amount_minor, row.currency_exponent), reference: referenceFor(row.code, row.reference),
    }, k);
    attempts.push({ step: "send", key: k, r });
    if (r.kind === "ok") {
      return finish("sent", { external_id: r.value.paymentId, finished_at: new Date(now()).toISOString(), last_error: null, next_attempt_at: null },
        { action: "push_sent", extra: { xero_payment_id: r.value.paymentId } }).then(done("sent"));
    }
    if (r.kind === "refused") {
      const mismatch = /idempotency key/i.test(r.message);
      const msg = mismatch ? `NoChase sent a retry that didn't match the first request (a bug; report it): ${r.message}` : `Xero refused it: ${r.message}`;
      // a clear refusal made nothing in Xero: this call doesn't count as one that may have (an earlier unclear one still does)
      return failNow(msg, mismatch ? undefined : prevSends);
    }
    if (r.kind === "not_found") return failNow("Xero couldn't find the invoice", prevSends);
    // not processed by Xero (rate limits and sign-in are checked before anything else): the state before this send stands,
    // and this call doesn't count as one that may have made a payment
    if (r.kind === "rate_limited") {
      return finish(prevSends > 0 ? "unknown" : "approved", { sends: prevSends, next_attempt_at: new Date(now() + r.retryAfter * 1000).toISOString(), last_error: r.problem === "day" ? "Xero's daily limit is reached; it continues later" : "Xero asked NoChase to slow down" })
        .then(done("waiting"));
    }
    if (r.kind === "auth") {
      return finish(prevSends > 0 ? "unknown" : "approved", { sends: prevSends, next_attempt_at: null, last_error: "Xero refused the push connection: an Admin reconnects it" }, undefined, { pushFailed: true })
        .then(done("waiting"));
    }
    // no answer: it may exist in Xero -> unknown; the same key soon, then wait out the key and look up
    const wait = t.backoffMs[Math.min(sends - 1, t.backoffMs.length - 1)] ?? 60_000;
    return finish("unknown", { next_attempt_at: new Date(now() + wait).toISOString(), last_error: `No clear answer from Xero (${r.message}); checking before anything else` }).then(done("waiting"));
  }
  function failNow(reason: string, sends?: number) {
    return finish("failed", { last_error: reason.slice(0, 300), next_attempt_at: null, finished_at: new Date(now()).toISOString(), ...(sends === undefined ? {} : { sends }) },
      { action: "push_failed", extra: { reason } }).then(done("failed"));
  }
  function blockNow(reason: string, match?: string) {
    return finish("blocked", { last_error: reason.slice(0, 300), next_attempt_at: null, match_external_id: match ?? null }, { action: "push_blocked", extra: { reason } }).then(done("blocked"));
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
  readPlan: string[] = [];   // for readInvoice: "ok" | "429" | "401" | "500" | "nodate" (no last-changed time)
  /** runs inside the next createPayment calls, before Xero "answers" (a person acting meanwhile) */
  duringSend: Array<() => Promise<void>> = [];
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
  expireKeys() { this.keys.clear(); this.saleKeys.clear(); }

  // ---- M14: invoices made in NoChase ----
  sales: XeroSalesInvoice[] = [];
  contacts: XeroContact[] = [];
  salesAccounts: XeroSalesAccount[] = [{ code: "200", name: "Sales" }];
  taxRates: XeroTaxRate[] = [{ type: "NONE", name: "Tax Exempt", rate: "0" }, { type: "OUTPUT", name: "Tax on Sales", rate: "8.25" }, { type: "OUTPUT18", name: "GST on Income", rate: "18" }];
  currencies = ["USD", "JPY", "KWD"];
  saleKeys = new Map<string, { at: number; body: string; result: XeroResult<unknown> }>();
  /** every invoice and contact asked for, as it was sent */
  saleBodies: NewInvoice[] = [];
  contactBodies: NewContact[] = [];
  /** the next createInvoice calls: "ok" | "lost" (made, answer lost) | "timeout" (not made) | "429" | "401" | "refused" */
  salePlan: string[] = [];
  contactPlan: string[] = []; // createContact: the same words
  numberPlan: string[] = [];  // invoicesByNumber: "ok" | "unreadable" | "401"
  duringSale: Array<() => Promise<void>> = [];
  addContact(name: string, opts: Partial<XeroContact> = {}) { const c = { id: randomUUID(), name, status: "ACTIVE", email: null, address: null, ...opts }; this.contacts.push(c); return c.id; }
  private plan<T>(p: string): XeroResult<T> | null {
    if (p === "429") return { kind: "rate_limited", status: 429, retryAfter: 30, problem: "minute", limits: this.lim };
    if (p === "401") return { kind: "auth", status: 401, message: "Xero refused the connection (reconnect it)" };
    if (p === "timeout") return { kind: "no_answer", status: null, message: "No answer in 25 s" };
    if (p === "unreadable") return { kind: "no_answer", status: 200, message: "Xero's answer couldn't be read" };
    if (p === "refused") return { kind: "refused", status: 200, message: "Account code '200' is not a valid code for this document.", limits: this.lim };
    return null;
  }
  private ok<T>(value: T): XeroResult<T> { return { kind: "ok", status: 200, limits: this.lim, value }; }
  async invoicesByNumber(_c: string, _b: string, _t: string, number: string): Promise<XeroResult<XeroSalesInvoice[]>> {
    this.calls.push({ op: "byNumber" });
    return this.plan<XeroSalesInvoice[]>(this.numberPlan.shift() ?? "ok")
      ?? this.ok(this.sales.filter((i) => i.number.toLowerCase() === number.toLowerCase() && !["DELETED", "VOIDED"].includes(i.status)).map((i) => ({ ...i })));
  }
  async readSalesInvoice(_c: string, _b: string, _t: string, id: string): Promise<XeroResult<XeroSalesInvoice>> {
    this.calls.push({ op: "readSale" });
    const i = this.sales.find((x) => x.id === id);
    return i ? this.ok({ ...i }) : { kind: "not_found", status: 404, limits: this.lim };
  }
  async readContact(_c: string, _b: string, _t: string, id: string): Promise<XeroResult<XeroContact>> {
    this.calls.push({ op: "readContact" });
    const c = this.contacts.find((x) => x.id === id);
    return c ? this.ok({ ...c }) : { kind: "not_found", status: 404, limits: this.lim };
  }
  async contactsByName(_c: string, _b: string, _t: string, name: string): Promise<XeroResult<XeroContact[]>> {
    this.calls.push({ op: "contactsByName" });
    return this.ok(this.contacts.filter((c) => c.status === "ACTIVE" && contactKey(c.name) === contactKey(name)).map((c) => ({ ...c })));
  }
  async listSalesAccounts(): Promise<XeroResult<XeroSalesAccount[]>> { this.calls.push({ op: "salesAccounts" }); return this.ok(this.salesAccounts); }
  async listTaxRates(): Promise<XeroResult<XeroTaxRate[]>> { this.calls.push({ op: "taxRates" }); return this.ok(this.taxRates); }
  async listCurrencies(): Promise<XeroResult<string[]>> { this.calls.push({ op: "currencies" }); return this.ok(this.currencies); }
  private async once<T>(key: string, body: unknown, plan: string, make: () => XeroResult<T>): Promise<XeroResult<T>> {
    const early = plan === "lost" ? null : this.plan<T>(plan);
    if (early) return early;
    const text = JSON.stringify(body);
    const cached = this.saleKeys.get(key);
    if (cached && this.clock() - cached.at < 6 * 60_000) {
      return cached.body === text ? cached.result as XeroResult<T> : { kind: "refused", status: 400, message: `Idempotency Key: ${key} is used with a different request.`, limits: this.lim };
    }
    const result = make();
    this.saleKeys.set(key, { at: this.clock(), body: text, result });
    return plan === "lost" ? { kind: "no_answer", status: null, message: "No answer in 25 s" } : result;
  }
  async createContact(_c: string, _b: string, _t: string, c: NewContact, key: string): Promise<XeroResult<{ contactId: string }>> {
    this.calls.push({ op: "createContact", key }); this.contactBodies.push(c);
    return this.once(key, c, this.contactPlan.shift() ?? "ok", () =>
      this.contacts.some((x) => x.status === "ACTIVE" && x.name.toLowerCase() === c.name.toLowerCase())
        ? { kind: "refused", status: 200, message: `The contact name ${c.name} is already assigned to another contact. The contact name must be unique across all active contacts.`, limits: this.lim }
        : this.ok({ contactId: this.addContact(c.name, { email: c.email, address: c.address }) }));
  }
  async createInvoice(_c: string, _b: string, _t: string, i: NewInvoice, key: string): Promise<XeroResult<XeroSalesInvoice>> {
    this.calls.push({ op: "createInvoice", key }); this.saleBodies.push(i);
    const during = this.duringSale.shift();
    if (during) await during();
    return this.once(key, i, this.salePlan.shift() ?? "ok", () => {
      if (this.sales.some((x) => x.number === i.number && !["DELETED", "VOIDED"].includes(x.status))) return { kind: "refused", status: 200, message: "Invoice # must be unique.", limits: this.lim };
      if (!this.currencies.includes(i.currency)) return { kind: "refused", status: 200, message: `Organisation is not subscribed to currency ${i.currency}`, limits: this.lim };
      // like Xero: every amount has 2 decimals, whatever the currency, and tax is rounded on every line (E13), then added up
      const f = 100;
      let total = 0;
      for (const l of i.lines) {
        const net = Math.round(Number(l.quantity) * Number(l.unitPrice) * f + 1e-6);
        total += net + Math.round((net * Number(this.taxRates.find((t) => t.type === l.taxType)?.rate ?? 0)) / 100 + 1e-9);
      }
      const inv: XeroSalesInvoice = { id: randomUUID(), number: i.number, status: "DRAFT", contactId: i.contactId, currency: i.currency, total: (total / f).toFixed(2), date: i.date, dueDate: i.dueDate };
      this.sales.push(inv);
      this.addInvoice(inv.id, total / f, { status: "DRAFT", currency: i.currency });
      return this.ok({ ...inv });
    });
  }
  /** the accountant approves the draft in Xero */
  approveSale(id: string) { this.sales.find((x) => x.id === id)!.status = "AUTHORISED"; const i = this.invoices.get(id)!; i.status = "AUTHORISED"; i.updated += 1; }
  private lim: Limits = { min: 55, day: 990 };
  async readInvoice(_c: string, _b: string, _t: string, id: string): Promise<XeroResult<XeroInvoiceNow>> {
    this.calls.push({ op: "readInvoice" });
    const plan = this.readPlan.shift() ?? "ok";
    if (plan === "429") return { kind: "rate_limited", status: 429, retryAfter: 30, problem: "minute", limits: this.lim };
    if (plan === "401") return { kind: "auth", status: 401, message: "Xero refused the connection (reconnect it)" };
    if (plan === "500") return { kind: "no_answer", status: 500, message: "Xero answered 500" };
    const i = this.invoices.get(id);
    if (!i) return { kind: "not_found", status: 404, limits: this.lim };
    return { kind: "ok", status: 200, limits: this.lim, value: { id, status: i.status, currency: i.currency, amountDue: i.due.toFixed(2), amountPaid: i.paid.toFixed(2), total: i.total.toFixed(2), updatedUtc: plan === "nodate" ? null : `/Date(${1765000000000 + i.updated})/` } };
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
    const during = this.duringSend.shift();
    if (during) await during();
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
  links = 0; active = true; orgId = "9341"; orgName = "Demo Company (Global)"; disconnected: string[] = []; kept: string[] = []; orgs: Array<{ id: string; name: string }> | undefined;
  async connectLink(businessId: string) { this.links += 1; return { redirectUrl: `https://connect.composio.dev/xero-write/${businessId}`, connectedAccountId: `xw_${businessId.slice(0, 8)}_${this.links}` }; }
  async connectionStatus(): Promise<BooksConnectionStatus> {
    if (this.active && this.orgs) return { active: true, orgName: null, orgId: null, orgs: this.orgs };
    return { active: this.active, orgName: this.active ? this.orgName : null, orgId: this.active ? this.orgId : null };
  }
  async disconnect(id: string, opts: { keepAccess?: boolean } = {}) { this.disconnected.push(id); if (opts.keepAccess) this.kept.push(id); }
  async snapshot(): Promise<never> { throw new Error("the push connection doesn't read the books"); }
}
