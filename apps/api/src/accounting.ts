/**
 * Milestone 11 (D69): the business's accounting tool, read through Composio. READ ONLY: no call here creates,
 * changes or deletes anything in the books (M11-T07 checks every tool name used against READ_TOOLS).
 *
 * QuickBooks Online through Composio (toolkit "quickbooks", REST v3.1, as documented on 2026-11-30):
 *   QUICKBOOKS_GET_COMPANY_INFO       {}                         -> CompanyInfo.{Id, CompanyName}
 *   QUICKBOOKS_QUERY_ENTITIES         { query }                  -> QueryResponse.{Invoice|Payment|Preferences}[]
 * Deletions: every invoice NoChase still has open is looked up by id; one the books no longer have was deleted
 * (audit V11-A5: no 30-day look-back limit, and a failed look-up fails the sync instead of being skipped).
 * Answers are read defensively (the wrapping around QueryResponse isn't documented): the readers look for the
 * entity list a few levels down. Amounts arrive as JSON numbers in the invoice's currency.
 */
const BASE = "https://backend.composio.dev/api/v3.1";

export type BooksProvider = "quickbooks" | "xero" | "zoho_books";
export const PROVIDER_NAMES: Record<BooksProvider, string> = { quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" };

/** One sales invoice as the books have it (amounts as decimal strings in the invoice's currency). */
export interface BookInvoice {
  id: string;
  number: string | null;
  customerId: string;
  customerName: string;
  email: string | null;
  currency: string | null;
  total: string;
  balance: string;
  issueDate: string | null;
  dueDate: string | null;
  voided: boolean;
  /** Source detail retained for invoice PDFs when the books provide it. */
  subtotal?: string | null;
  taxTotal?: string | null;
  taxRate?: string | null;
  lines?: Array<{ description: string; quantity: string; unitPrice: string; lineTotal: string; taxAmount: string | null }>;
  /** Xero: a draft that was deleted (an approved invoice can only be voided) */
  deleted?: boolean;
}
export interface BooksSnapshot {
  invoices: BookInvoice[];
  /** the books' invoice id -> the latest payment date seen for it (YYYY-MM-DD) */
  lastPaid: Record<string, string>;
  /** invoices NoChase had open that the books no longer have (deleted) */
  deletedIds: string[];
  /** true when the books had more invoices than one sync reads (the rest come next time) */
  truncated: boolean;
}

/** orgs: only when one sign-in reaches several companies; then orgId is null and a person chooses (V14-25). */
export interface BooksConnectionStatus { active: boolean; orgName: string | null; orgId: string | null; orgs?: Array<{ id: string; name: string }> }
export interface BooksAdapter {
  connectLink(businessId: string, callbackUrl: string): Promise<{ redirectUrl: string; connectedAccountId: string }>;
  /** orgId: the company's own id in the tool (QuickBooks "realm"), so links never mix companies (V11-A1). */
  connectionStatus(connectedAccountId: string, businessId: string): Promise<BooksConnectionStatus>;
  /**
   * keepAccess: only forget this sign-in, without cancelling the access in the tool. For a sign-in that is replaced or
   * refused: Xero's cancelling ends ALL of the person's connections to the app, the one that replaced it too (V14-26).
   */
  disconnect(connectedAccountId: string, opts?: { keepAccess?: boolean }): Promise<void>;
  /**
   * Open invoices, plus everything changed since `since` (ISO time; the first sync asks for the last 90 days), plus
   * the invoices in `knownOpen` (the tool's ids NoChase still has open): those the books no longer have are deleted.
   */
  snapshot(connectedAccountId: string, businessId: string, since: string, knownOpen: string[], orgId?: string): Promise<BooksSnapshot>;
}
export interface AccountingConfig { adapters: Partial<Record<BooksProvider, BooksAdapter>>; appUrl: string | null }

/** A refusal from Composio or the books: its HTTP status and its own short error text (never data). */
export class BooksServiceError extends Error {
  constructor(public status: number, public reason: string | null) { super(`accounting service answered ${status}`); }
}
/**
 * The person's sign-in has ended, so only signing in again helps (V14-27): Composio's "EXPIRED state" (410), or the
 * tool refusing the token. A bare 401 is Composio refusing NoChase's own key: signing in again wouldn't help.
 */
export const signInEnded = (status: number, reason: string | null) =>
  status === 410 || (status !== 401 && /token.{0,20}expired|expired state|unauthori[sz]ed|invalid_grant|revoked|AuthenticationUnsuccessful/i.test(reason ?? ""));
/** The same, from the reason a failed sync keeps ("Xero answered 410: …"). */
export function syncErrorSignInEnded(error: string | null): boolean {
  const m = / answered (\d{3})(?:: ([\s\S]*))?$/.exec(error ?? "");
  return Boolean(m && signInEnded(Number(m[1]), m[2] ?? null));
}

/** Every Composio tool this file may call. All of them only read (M11-T07). */
export const READ_TOOLS = ["QUICKBOOKS_GET_COMPANY_INFO", "QUICKBOOKS_QUERY_ENTITIES",
  "XERO_GET_CONNECTIONS", "XERO_LIST_INVOICES", "XERO_LIST_PAYMENTS"] as const;
type ReadTool = (typeof READ_TOOLS)[number];

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
/** Composio sometimes sends (parts of) an answer as JSON text: read such text as JSON; anything else as it is. */
function parsed(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (!t.startsWith("{") && !t.startsWith("[")) return v;
  try { return JSON.parse(t) as unknown; } catch { return v; }
}
/** The key in `o` called `key`, else one spelled the same in another letter case ("invoices" for "Invoices"). */
const keyOf = (o: Record<string, unknown>, key: string) => (key in o ? key : Object.keys(o).find((k) => k.toLowerCase() === key.toLowerCase()));
/**
 * A list called `key` somewhere in the first few levels of an answer; null when the answer has no such list at all
 * (so "nothing there" and "couldn't be read" stay apart). An empty list is returned only when no level has rows.
 */
export function findListOrNull(v: unknown, key: string, depth = 5): Array<Record<string, unknown>> | null {
  v = parsed(v);
  if (depth < 0 || !v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const k = Array.isArray(o) ? undefined : keyOf(o, key);
  const here = k === undefined ? undefined : parsed(o[k]);
  if (Array.isArray(here)) return here.filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Array<Record<string, unknown>>;
  let empty: Array<Record<string, unknown>> | null = null;
  for (const x of Object.keys(o)) {
    const found = findListOrNull(o[x], key, depth - 1);
    if (found?.length) return found;
    if (found) empty = found;
  }
  return empty;
}
/** A list called `key` somewhere in the first few levels of an answer ([] when there is none). */
export function findList(v: unknown, key: string, depth = 5): Array<Record<string, unknown>> {
  return findListOrNull(v, key, depth) ?? [];
}
export function findObject(v: unknown, key: string, depth = 5): Record<string, unknown> | undefined {
  v = parsed(v);
  if (depth < 0 || !v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const k = Array.isArray(o) ? undefined : keyOf(o, key);
  const here = k === undefined ? undefined : parsed(o[k]);
  if (here && typeof here === "object" && !Array.isArray(here)) return here as Record<string, unknown>;
  for (const x of Object.keys(o)) { const f = findObject(o[x], key, depth - 1); if (f) return f; }
  return undefined;
}
function findValue(v: unknown, key: string, depth = 5): unknown {
  v = parsed(v);
  if (depth < 0 || !v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (key in o && o[key] !== null && typeof o[key] !== "object") return o[key];
  for (const k of Object.keys(o)) { const f = findValue(o[k], key, depth - 1); if (f !== undefined) return f; }
  return undefined;
}
/** The first list of rows (found a few levels down) whose rows pass `test`: for answers whose list name isn't documented. */
function findRows(v: unknown, test: (row: Record<string, unknown>) => boolean, depth = 5): Array<Record<string, unknown>> {
  v = parsed(v);
  if (depth < 0 || !v || typeof v !== "object") return [];
  if (Array.isArray(v)) {
    const rows = v.map(parsed).filter((x) => x && typeof x === "object" && !Array.isArray(x)) as Array<Record<string, unknown>>;
    if (rows.some(test)) return rows;
  }
  for (const x of Object.keys(v as object)) { const f = findRows((v as Record<string, unknown>)[x], test, depth - 1); if (f.length) return f; }
  return [];
}
const isoDay = (v: unknown) => { const s = str(v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
/** QuickBooks numbers to a plain decimal string ("362.07", "0"); null when unreadable. */
export function decimalOf(v: unknown): string | null {
  const s = typeof v === "number" ? (Number.isFinite(v) ? v.toFixed(6).replace(/\.?0+$/, "") : "") : str(v).trim();
  return /^-?\d+(\.\d+)?$/.test(s) ? s : null;
}

/** QuickBooks entities -> BookInvoice (exported for tests). */
export function qbInvoice(i: Record<string, unknown>): BookInvoice | null {
  const id = str(i.Id);
  const cust = obj(i.CustomerRef);
  if (!id || !str(cust.value)) return null;
  const total = decimalOf(i.TotalAmt) ?? "";
  const balance = decimalOf(i.Balance) ?? "";
  return {
    id,
    number: str(i.DocNumber).trim() || null,
    customerId: str(cust.value),
    customerName: str(cust.name).trim(),
    email: str(obj(i.BillEmail).Address).trim() || null,
    currency: str(obj(i.CurrencyRef).value).trim().toUpperCase() || null,
    total, balance,
    issueDate: isoDay(i.TxnDate),
    dueDate: isoDay(i.DueDate),
    // QuickBooks keeps a voided invoice with a zero total ("Voided" in its note)
    voided: total !== "" && Number(total) === 0,
  };
}
/** Latest payment date per invoice id, from QuickBooks Payment entities. */
export function qbLastPaid(payments: Array<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of payments) {
    const day = isoDay(p.TxnDate);
    if (!day) continue;
    for (const line of Array.isArray(p.Line) ? p.Line as unknown[] : []) {
      for (const t of Array.isArray(obj(line).LinkedTxn) ? obj(line).LinkedTxn as unknown[] : []) {
        const lt = obj(t);
        if (str(lt.TxnType) !== "Invoice" || !str(lt.TxnId)) continue;
        const k = str(lt.TxnId);
        if (!out[k] || out[k]! < day) out[k] = day;
      }
    }
  }
  return out;
}

const PAGE = 500;
const MAX_PAGES = 20; // up to 10,000 invoices per sync

export class ComposioQuickBooks implements BooksAdapter {
  constructor(private key: string, private authConfigId: string) {}
  protected label = "QuickBooks";
  protected async call(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${BASE}${path}`, {
      method, signal: AbortSignal.timeout(20_000),
      headers: { "x-api-key": this.key, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      let reason: string | null = null;
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        const e = obj(j.error && typeof j.error === "object" ? j.error : j);
        reason = [str(e.code ?? e.slug ?? e.error_code), str(e.message ?? j.message)].filter(Boolean).join(": ").slice(0, 200) || null;
      } catch { /* not JSON */ }
      throw new BooksServiceError(res.status, reason);
    }
    try { return text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { throw new Error("accounting service sent an unexpected answer"); }
  }
  protected async tool(slug: ReadTool, connectedAccountId: string, businessId: string, args: Record<string, unknown>) {
    const r = await this.call("POST", `/tools/execute/${slug}`, { connected_account_id: connectedAccountId, user_id: businessId, arguments: args });
    if (r.successful === false || (r.error !== undefined && r.error !== null && r.error !== "")) {
      // the tool's own short message helps with set-up problems (no data is in it)
      const msg = str(obj(r).error) || str(obj(r.error).message);
      throw new BooksServiceError(502, msg ? msg.slice(0, 200) : `${this.label} couldn't be read (reconnect it in Settings)`);
    }
    // some tools send their answer as a JSON string
    if (typeof r.data === "string") { try { return JSON.parse(r.data) as unknown; } catch { return r.data; } }
    return r.data ?? r;
  }
  /** Pages in a fixed order (V11-A7); `full` is false when more rows exist than one sync reads. */
  private async query(cid: string, bid: string, entity: string, where: string): Promise<{ rows: Array<Record<string, unknown>>; full: boolean }> {
    const rows: Array<Record<string, unknown>> = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = `SELECT * FROM ${entity}${where ? ` WHERE ${where}` : ""} ORDERBY Id STARTPOSITION ${page * PAGE + 1} MAXRESULTS ${PAGE}`;
      const list = findList(await this.tool("QUICKBOOKS_QUERY_ENTITIES", cid, bid, { query: q }), entity);
      rows.push(...list);
      if (list.length < PAGE) return { rows, full: true };
    }
    return { rows, full: false };
  }
  async connectLink(businessId: string, callbackUrl: string) {
    const r = await this.call("POST", "/connected_accounts/link", { auth_config_id: this.authConfigId, user_id: businessId, callback_url: callbackUrl });
    const redirectUrl = str(r.redirect_url);
    const connectedAccountId = str(r.connected_account_id);
    if (!redirectUrl.startsWith("https://") || !connectedAccountId) throw new Error("accounting service sent an unexpected answer");
    return { redirectUrl, connectedAccountId };
  }
  async connectionStatus(connectedAccountId: string, businessId: string): Promise<BooksConnectionStatus> {
    const r = await this.call("GET", `/connected_accounts/${encodeURIComponent(connectedAccountId)}`);
    const active = str(r.status).toUpperCase() === "ACTIVE" && r.is_disabled !== true;
    if (!active) return { active: false, orgName: null, orgId: null };
    let orgName: string | null = null;
    let orgId: string | null = null;
    try {
      const d = await this.tool("QUICKBOOKS_GET_COMPANY_INFO", connectedAccountId, businessId, {});
      const info = findObject(d, "CompanyInfo") ?? {};
      orgName = str(info.CompanyName ?? findValue(d, "CompanyName")).slice(0, 200) || null;
      orgId = str(info.Id).slice(0, 100) || null;
    } catch (e) {
      if (e instanceof BooksServiceError && signInEnded(e.status, e.reason)) return { active: false, orgName: null, orgId: null };
      /* else checked below: without the company id the connection isn't used */
    }
    // the realm id is also on Composio's connection record on some versions
    if (!orgId) orgId = str(findValue(r, "realmId") ?? findValue(r, "realm_id")).slice(0, 100) || null;
    return { active, orgName, orgId };
  }
  async disconnect(connectedAccountId: string, opts: { keepAccess?: boolean } = {}) {
    await this.call("DELETE", `/connected_accounts/${encodeURIComponent(connectedAccountId)}${opts.keepAccess ? "" : "?revoke_on_delete=true"}`);
  }
  async snapshot(cid: string, bid: string, since: string, knownOpen: string[]): Promise<BooksSnapshot> {
    const sinceQ = since.replace(/[^0-9TZ:.-]/g, "");
    const open = await this.query(cid, bid, "Invoice", "Balance > '0'");
    const changed = await this.query(cid, bid, "Invoice", `MetaData.LastUpdatedTime >= '${sinceQ}'`);
    const byId = new Map<string, BookInvoice>();
    for (const raw of [...open.rows, ...changed.rows]) { const i = qbInvoice(raw); if (i) byId.set(i.id, i); }
    // invoices NoChase still has open but this read didn't bring: paid long ago, or deleted (V11-A5)
    const missing = knownOpen.filter((id) => /^\d{1,20}$/.test(id) && !byId.has(id));
    const found = new Set<string>();
    for (let k = 0; k < missing.length; k += 100) {
      const ids = missing.slice(k, k + 100).map((id) => `'${id}'`).join(", ");
      for (const raw of (await this.query(cid, bid, "Invoice", `Id IN (${ids})`)).rows) {
        const i = qbInvoice(raw);
        if (i) { byId.set(i.id, i); found.add(i.id); }
      }
    }
    const deletedIds = missing.filter((id) => !found.has(id));
    const payments = (await this.query(cid, bid, "Payment", `TxnDate >= '${sinceQ.slice(0, 10)}'`)).rows;
    // invoices without a currency use the company's home currency
    if ([...byId.values()].some((i) => !i.currency)) {
      try {
        const prefs = findList(await this.tool("QUICKBOOKS_QUERY_ENTITIES", cid, bid, { query: "SELECT * FROM Preferences" }), "Preferences")[0];
        const home = str(obj(obj(obj(prefs).CurrencyPrefs).HomeCurrency).value).toUpperCase();
        if (home) for (const i of byId.values()) if (!i.currency) i.currency = home;
      } catch { /* listed as a problem per invoice */ }
    }
    return { invoices: [...byId.values()], lastPaid: qbLastPaid(payments), deletedIds, truncated: !open.full || !changed.full };
  }
}

/**
 * Xero dates arrive as "/Date(1700000000000+0000)/" (milliseconds since 1970 in UTC, then the organisation's offset
 * from UTC) or as ISO text; YYYY-MM-DD (the calendar day at that offset) or null.
 */
export function xeroDay(v: unknown): string | null {
  const s = str(v).trim();
  const ms = /^\/Date\((-?\d+)(?:([+-])(\d{2})(\d{2}))?\)\/$/.exec(s);
  if (ms) {
    const offset = ms[2] ? (ms[2] === "-" ? -1 : 1) * (Number(ms[3]) * 60 + Number(ms[4])) * 60_000 : 0;
    const d = new Date(Number(ms[1]) + offset);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  return isoDay(s);
}
/** One Xero sales invoice (ACCREC) -> BookInvoice; null for bills, drafts and anything unreadable (D71 #2). */
export function xeroInvoice(i: Record<string, unknown>): BookInvoice | null {
  if (str(i.Type) && str(i.Type) !== "ACCREC") return null;
  const status = str(i.Status).toUpperCase();
  if (status === "DRAFT" || status === "SUBMITTED") return null; // not approved yet
  const id = str(i.InvoiceID);
  const c = obj(i.Contact);
  if (!id || !str(c.ContactID)) return null;
  const voided = status === "VOIDED" || status === "DELETED";
  const total = decimalOf(i.Total) ?? "";
  const rawLines = Array.isArray(i.LineItems) ? i.LineItems as Array<Record<string, unknown>> : [];
  const parsedLines = rawLines.map((line) => ({
    description: str(line.Description).trim(), quantity: decimalOf(line.Quantity) ?? "", unitPrice: decimalOf(line.UnitAmount) ?? "",
    lineTotal: decimalOf(line.LineAmount) ?? "", taxAmount: decimalOf(line.TaxAmount),
  }));
  const rates = [...new Set(rawLines.map((line) => decimalOf(line.TaxRate)).filter((rate): rate is string => rate !== null))];
  return {
    id, number: str(i.InvoiceNumber).trim() || null,
    customerId: str(c.ContactID), customerName: str(c.Name).trim(),
    email: str(c.EmailAddress).trim() || null,
    currency: str(i.CurrencyCode).trim().toUpperCase() || null,
    total: voided ? "0" : total,
    balance: voided ? "0" : decimalOf(i.AmountDue) ?? "",
    issueDate: xeroDay(i.DateString ?? i.Date), dueDate: xeroDay(i.DueDateString ?? i.DueDate),
    subtotal: decimalOf(i.SubTotal), taxTotal: decimalOf(i.TotalTax), taxRate: rates.length === 1 ? rates[0]! : null,
    ...(parsedLines.length ? { lines: parsedLines } : {}),
    voided, ...(status === "DELETED" ? { deleted: true } : {}),
  };
}
/** Latest payment date per Xero invoice id. */
export function xeroLastPaid(payments: Array<Record<string, unknown>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of payments) {
    if (str(p.Status).toUpperCase() === "DELETED") continue;
    const id = str(obj(p.Invoice).InvoiceID);
    const day = xeroDay(p.Date);
    if (id && day && (!out[id] || out[id]! < day)) out[id] = day;
  }
  return out;
}

/**
 * Xero through Composio (D69; built 2026-12-01 after Nasreen chose Xero for testing). READ ONLY.
 * Composio has no managed Xero app: the business's Composio auth config uses our own (free, instant) Xero developer app.
 *   XERO_GET_CONNECTIONS {}                                   -> [{ tenantId, tenantName }]  (the organisation)
 *   XERO_LIST_INVOICES  { tenantId, where, Statuses, InvoiceIDs, page, If-Modified-Since } -> Invoices[]
 *   XERO_LIST_PAYMENTS  { tenant_id, page, If-Modified-Since } -> Payments[]
 * Every call names the organisation (tenant) explicitly, so a business never reads another Xero organisation.
 */
export class ComposioXero extends ComposioQuickBooks {
  protected override label = "Xero";
  private async tenants(cid: string, bid: string) {
    // the list's name isn't documented (a bare list, "connections", "data", "items"…): take the list that has tenant ids
    const d = await this.tool("XERO_GET_CONNECTIONS", cid, bid, {});
    const list = findRows(d, (t) => Boolean(str(t.tenantId ?? t.tenant_id)));
    return list.map((t) => ({ id: str(t.tenantId ?? t.tenant_id), name: str(t.tenantName ?? t.tenant_name), type: str(t.tenantType ?? t.tenant_type) }))
      .filter((t) => t.id && (!t.type || t.type.toUpperCase() === "ORGANISATION"));
  }
  /**
   * Reads page after page until the last one: Xero's own page count when it sends one, else a page shorter than its
   * page size (100 unless Xero says otherwise). `full` is false when the cap is reached or the same page comes back
   * twice (the page number was ignored), so the sync lists that not everything was read. `strict`: an answer without
   * the list at all fails the read instead of counting as "none" (used where "none" means deleted).
   */
  private async pages(cid: string, bid: string, slug: "XERO_LIST_INVOICES" | "XERO_LIST_PAYMENTS", key: "Invoices" | "Payments", args: Record<string, unknown>, strict = false) {
    const rows: Array<Record<string, unknown>> = [];
    const idKey = key === "Invoices" ? "InvoiceID" : "PaymentID";
    let previous = "";
    for (let page = 1; page <= MAX_PAGES * 5; page++) {
      const d = await this.tool(slug, cid, bid, { ...args, page });
      const list = findListOrNull(d, key);
      if (!list && strict) throw new BooksServiceError(502, `Xero's answer couldn't be read (no ${key} list)`);
      if (!list?.length) return { rows, full: true };
      const ids = list.map((r) => str(r[idKey])).join(",");
      if (ids && ids === previous) return { rows, full: false };
      previous = ids;
      rows.push(...list);
      const p = findObject(d, "pagination") ?? {};
      const pageCount = Number(p.pageCount ?? p.page_count);
      if (Number.isInteger(pageCount) && pageCount > 0) { if (page >= pageCount) return { rows, full: true }; continue; }
      const size = Number(p.pageSize ?? p.page_size);
      if (list.length < (Number.isInteger(size) && size > 0 ? size : 100)) return { rows, full: true };
    }
    return { rows, full: false };
  }
  override async connectionStatus(connectedAccountId: string, businessId: string): Promise<BooksConnectionStatus> {
    const r = await this.call("GET", `/connected_accounts/${encodeURIComponent(connectedAccountId)}`);
    const active = str(r.status).toUpperCase() === "ACTIVE" && r.is_disabled !== true;
    if (!active) return { active: false, orgName: null, orgId: null };
    try {
      // Xero lists every company this person ever connected to the app, not only the one just chosen: never guess
      const all = [...new Map((await this.tenants(connectedAccountId, businessId)).map((t) => [t.id, t])).values()];
      if (all.length > 1) return { active, orgName: null, orgId: null, orgs: all.map((t) => ({ id: t.id.slice(0, 100), name: t.name.slice(0, 200) || "Company without a name" })) };
      const t = all[0];
      return { active, orgName: t?.name.slice(0, 200) || null, orgId: t?.id.slice(0, 100) || null };
    } catch (e) {
      // Composio can still say ACTIVE while Xero refuses the token (V14-27). Anything else isn't known: the caller changes nothing
      if (e instanceof BooksServiceError && signInEnded(e.status, e.reason)) return { active: false, orgName: null, orgId: null };
      throw e;
    }
  }
  override async snapshot(cid: string, bid: string, since: string, knownOpen: string[], orgId?: string): Promise<BooksSnapshot> {
    let tenantId = orgId;
    if (!tenantId) { const all = await this.tenants(cid, bid); if (all.length === 1) tenantId = all[0]!.id; }
    if (!tenantId) throw new BooksServiceError(409, "No Xero organisation is connected");
    const sales = 'Type=="ACCREC"';
    const open = await this.pages(cid, bid, "XERO_LIST_INVOICES", "Invoices", { tenantId, where: sales, Statuses: "AUTHORISED" });
    const changed = await this.pages(cid, bid, "XERO_LIST_INVOICES", "Invoices", { tenantId, where: sales, "If-Modified-Since": since });
    const byId = new Map<string, BookInvoice>();
    for (const raw of [...open.rows, ...changed.rows]) { const i = xeroInvoice(raw); if (i) byId.set(i.id, i); }
    // invoices NoChase still has open but this read didn't bring: paid long ago, voided or deleted (V11-A5)
    const missing = knownOpen.filter((id) => /^[0-9a-f-]{36}$/i.test(id) && !byId.has(id));
    const found = new Set<string>();
    for (let k = 0; k < missing.length; k += 40) {
      // strict: an unreadable answer here would make every asked invoice look deleted (and void it)
      const r = await this.pages(cid, bid, "XERO_LIST_INVOICES", "Invoices", { tenantId, InvoiceIDs: missing.slice(k, k + 40).join(","), includeArchived: true }, true);
      for (const raw of r.rows) {
        const id = str(raw.InvoiceID);
        if (!id) continue;
        found.add(id);
        const i = xeroInvoice({ ...raw, Type: raw.Type ?? "ACCREC" });
        if (i) byId.set(i.id, i);
      }
    }
    const payments = (await this.pages(cid, bid, "XERO_LIST_PAYMENTS", "Payments", { tenant_id: tenantId, "If-Modified-Since": since })).rows;
    return { invoices: [...byId.values()], lastPaid: xeroLastPaid(payments), deletedIds: missing.filter((id) => !found.has(id)), truncated: !open.full || !changed.full };
  }
}

export function accountingConfigFromEnv(get: (k: string) => string | undefined): AccountingConfig {
  const key = get("COMPOSIO_API_KEY")?.trim();
  const qb = get("COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID")?.trim();
  const xero = get("COMPOSIO_XERO_AUTH_CONFIG_ID")?.trim();
  return {
    adapters: {
      ...(key && qb ? { quickbooks: new ComposioQuickBooks(key, qb) } : {}),
      ...(key && xero ? { xero: new ComposioXero(key, xero) } : {}),
    },
    appUrl: get("WEB_APP_URL")?.trim() || null,
  };
}

/** Stand-in for tests: books in memory. */
export class FakeBooks implements BooksAdapter {
  links = 0;
  active = true;
  orgName = "Sandbox Company";
  orgId = "9341";
  truncated = false;
  knownAsked: string[][] = [];
  invoices: BookInvoice[] = [];
  lastPaid: Record<string, string> = {};
  deletedIds: string[] = [];
  fail = false;
  sinceAsked: string[] = [];
  disconnected: string[] = [];
  kept: string[] = [];
  orgs: Array<{ id: string; name: string }> | undefined;
  /** sign-ins that were never finished, or have ended */
  dead = new Set<string>();
  failWith = new BooksServiceError(500, "books down");
  async connectLink(businessId: string) { this.links += 1; return { redirectUrl: `https://connect.example.com/qb/${businessId}`, connectedAccountId: `qb_${businessId.slice(0, 8)}_${this.links}` }; }
  async connectionStatus(id?: string): Promise<BooksConnectionStatus> {
    if (id && this.dead.has(id)) return { active: false, orgName: null, orgId: null };
    if (this.active && this.orgs) return { active: true, orgName: null, orgId: null, orgs: this.orgs };
    return { active: this.active, orgName: this.active ? this.orgName : null, orgId: this.active ? this.orgId : null };
  }
  async disconnect(id: string, opts: { keepAccess?: boolean } = {}) { this.disconnected.push(id); if (opts.keepAccess) this.kept.push(id); }
  async snapshot(_c: string, _b: string, since: string, knownOpen: string[]) {
    if (this.fail) throw this.failWith;
    this.sinceAsked.push(since);
    this.knownAsked.push(knownOpen);
    const have = new Set(this.invoices.map((i) => i.id));
    // like QuickBooks: an id NoChase asks about that the books don't have any more is deleted
    const deletedIds = [...new Set([...this.deletedIds, ...knownOpen.filter((id) => !have.has(id))])];
    return { invoices: this.invoices.map((i) => ({ ...i })), lastPaid: { ...this.lastPaid }, deletedIds, truncated: this.truncated };
  }
}
