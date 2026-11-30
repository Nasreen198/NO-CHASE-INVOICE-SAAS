/**
 * Milestone 11 (D69): the business's accounting tool, read through Composio. READ ONLY: no call here creates,
 * changes or deletes anything in the books (M11-T07 checks every tool name used against READ_TOOLS).
 *
 * QuickBooks Online through Composio (toolkit "quickbooks", REST v3.1, as documented on 2026-11-30):
 *   QUICKBOOKS_GET_COMPANY_INFO       {}                         -> CompanyInfo.CompanyName
 *   QUICKBOOKS_QUERY_ENTITIES         { query }                  -> QueryResponse.{Invoice|Payment|Preferences}[]
 *   QUICKBOOKS_GET_CHANGED_ENTITIES   { entities, changedSince } -> deleted invoices (30-day look-back at most)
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
}
export interface BooksSnapshot {
  invoices: BookInvoice[];
  /** the books' invoice id -> the latest payment date seen for it (YYYY-MM-DD) */
  lastPaid: Record<string, string>;
  /** invoices deleted in the books since the last sync */
  deletedIds: string[];
}

export interface BooksAdapter {
  connectLink(businessId: string, callbackUrl: string): Promise<{ redirectUrl: string; connectedAccountId: string }>;
  connectionStatus(connectedAccountId: string, businessId: string): Promise<{ active: boolean; orgName: string | null }>;
  disconnect(connectedAccountId: string): Promise<void>;
  /** Open invoices, plus everything changed since `since` (ISO time; the first sync asks for the last 90 days). */
  snapshot(connectedAccountId: string, businessId: string, since: string): Promise<BooksSnapshot>;
}
export interface AccountingConfig { adapters: Partial<Record<BooksProvider, BooksAdapter>>; appUrl: string | null }

/** A refusal from Composio or the books: its HTTP status and its own short error text (never data). */
export class BooksServiceError extends Error {
  constructor(public status: number, public reason: string | null) { super(`accounting service answered ${status}`); }
}

/** Every Composio tool this file may call. All of them only read (M11-T07). */
export const READ_TOOLS = ["QUICKBOOKS_GET_COMPANY_INFO", "QUICKBOOKS_QUERY_ENTITIES", "QUICKBOOKS_GET_CHANGED_ENTITIES"] as const;
type ReadTool = (typeof READ_TOOLS)[number];

const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
/** A list called `key` somewhere in the first few levels of an answer. */
export function findList(v: unknown, key: string, depth = 5): Array<Record<string, unknown>> {
  if (depth < 0 || !v || typeof v !== "object") return [];
  const o = v as Record<string, unknown>;
  if (Array.isArray(o[key])) return (o[key] as unknown[]).filter((x) => x && typeof x === "object") as Array<Record<string, unknown>>;
  for (const k of Object.keys(o)) {
    const found = findList(o[k], key, depth - 1);
    if (found.length) return found;
  }
  return [];
}
function findValue(v: unknown, key: string, depth = 5): unknown {
  if (depth < 0 || !v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (key in o && o[key] !== null && typeof o[key] !== "object") return o[key];
  for (const k of Object.keys(o)) { const f = findValue(o[k], key, depth - 1); if (f !== undefined) return f; }
  return undefined;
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
  private async call(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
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
  private async tool(slug: ReadTool, connectedAccountId: string, businessId: string, args: Record<string, unknown>) {
    const r = await this.call("POST", `/tools/execute/${slug}`, { connected_account_id: connectedAccountId, user_id: businessId, arguments: args });
    if (r.successful === false || (r.error !== undefined && r.error !== null && r.error !== "")) {
      // the tool's own short message helps with set-up problems (no data is in it)
      const msg = str(obj(r).error) || str(obj(r.error).message);
      throw new BooksServiceError(502, msg ? msg.slice(0, 200) : "QuickBooks couldn't be read (reconnect it in Settings)");
    }
    return r.data ?? r;
  }
  private async query(cid: string, bid: string, entity: string, where: string): Promise<Array<Record<string, unknown>>> {
    const all: Array<Record<string, unknown>> = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const q = `SELECT * FROM ${entity}${where ? ` WHERE ${where}` : ""} STARTPOSITION ${page * PAGE + 1} MAXRESULTS ${PAGE}`;
      const list = findList(await this.tool("QUICKBOOKS_QUERY_ENTITIES", cid, bid, { query: q }), entity);
      all.push(...list);
      if (list.length < PAGE) break;
    }
    return all;
  }
  async connectLink(businessId: string, callbackUrl: string) {
    const r = await this.call("POST", "/connected_accounts/link", { auth_config_id: this.authConfigId, user_id: businessId, callback_url: callbackUrl });
    const redirectUrl = str(r.redirect_url);
    const connectedAccountId = str(r.connected_account_id);
    if (!redirectUrl.startsWith("https://") || !connectedAccountId) throw new Error("accounting service sent an unexpected answer");
    return { redirectUrl, connectedAccountId };
  }
  async connectionStatus(connectedAccountId: string, businessId: string) {
    const r = await this.call("GET", `/connected_accounts/${encodeURIComponent(connectedAccountId)}`);
    const active = str(r.status).toUpperCase() === "ACTIVE" && r.is_disabled !== true;
    if (!active) return { active: false, orgName: null };
    let orgName: string | null = null;
    try {
      const d = await this.tool("QUICKBOOKS_GET_COMPANY_INFO", connectedAccountId, businessId, {});
      orgName = str(findValue(d, "CompanyName")).slice(0, 200) || null;
    } catch { /* the name is shown when it can be read */ }
    return { active, orgName };
  }
  async disconnect(connectedAccountId: string) {
    await this.call("DELETE", `/connected_accounts/${encodeURIComponent(connectedAccountId)}?revoke_on_delete=true`);
  }
  async snapshot(cid: string, bid: string, since: string): Promise<BooksSnapshot> {
    const sinceQ = since.replace(/'/g, "");
    const open = await this.query(cid, bid, "Invoice", "Balance > '0'");
    const changed = await this.query(cid, bid, "Invoice", `MetaData.LastUpdatedTime >= '${sinceQ}'`);
    const byId = new Map<string, BookInvoice>();
    for (const raw of [...open, ...changed]) { const i = qbInvoice(raw); if (i) byId.set(i.id, i); }
    const payments = await this.query(cid, bid, "Payment", `TxnDate >= '${sinceQ.slice(0, 10)}'`);
    // invoices without a currency use the company's home currency
    if ([...byId.values()].some((i) => !i.currency)) {
      try {
        const prefs = findList(await this.tool("QUICKBOOKS_QUERY_ENTITIES", cid, bid, { query: "SELECT * FROM Preferences" }), "Preferences")[0];
        const home = str(obj(obj(obj(prefs).CurrencyPrefs).HomeCurrency).value).toUpperCase();
        if (home) for (const i of byId.values()) if (!i.currency) i.currency = home;
      } catch { /* listed as a problem per invoice */ }
    }
    // deleted invoices (QuickBooks looks back 30 days at most)
    const deletedIds: string[] = [];
    if (Date.now() - Date.parse(since) <= 29 * 86_400_000) {
      try {
        const d = await this.tool("QUICKBOOKS_GET_CHANGED_ENTITIES", cid, bid, { entities: "Invoice", changedSince: since });
        for (const i of findList(d, "Invoice")) if (str(i.status).toLowerCase() === "deleted" && str(i.Id)) deletedIds.push(str(i.Id));
      } catch { /* deletions are picked up on a later sync */ }
    }
    return { invoices: [...byId.values()], lastPaid: qbLastPaid(payments), deletedIds };
  }
}

export function accountingConfigFromEnv(get: (k: string) => string | undefined): AccountingConfig {
  const key = get("COMPOSIO_API_KEY")?.trim();
  const qb = get("COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID")?.trim();
  return {
    adapters: key && qb ? { quickbooks: new ComposioQuickBooks(key, qb) } : {},
    appUrl: get("WEB_APP_URL")?.trim() || null,
  };
}

/** Stand-in for tests: books in memory. */
export class FakeBooks implements BooksAdapter {
  links = 0;
  active = true;
  orgName = "Sandbox Company";
  invoices: BookInvoice[] = [];
  lastPaid: Record<string, string> = {};
  deletedIds: string[] = [];
  fail = false;
  sinceAsked: string[] = [];
  disconnected: string[] = [];
  async connectLink(businessId: string) { this.links += 1; return { redirectUrl: `https://connect.example.com/qb/${businessId}`, connectedAccountId: `qb_${businessId.slice(0, 8)}_${this.links}` }; }
  async connectionStatus() { return { active: this.active, orgName: this.active ? this.orgName : null }; }
  async disconnect(id: string) { this.disconnected.push(id); }
  async snapshot(_c: string, _b: string, since: string) {
    if (this.fail) throw new BooksServiceError(500, "books down");
    this.sinceAsked.push(since);
    return { invoices: this.invoices.map((i) => ({ ...i })), lastPaid: { ...this.lastPaid }, deletedIds: [...this.deletedIds] };
  }
}
