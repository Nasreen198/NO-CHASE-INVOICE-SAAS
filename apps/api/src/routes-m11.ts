/**
 * Milestone 11 routes (D69): one accounting tool per business, read through Composio. NoChase never writes to the books.
 * - Connect / confirm / disconnect: Admin. Status and recent syncs: every role.
 * - Sync now: Admin and the Accounts team. The daily job syncs every connected business before the daily check.
 * Calls to Composio never run while a database connection is held (as M10's V10-A1).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { BooksServiceError, PROVIDER_NAMES, syncErrorSignInEnded, type AccountingConfig, type BooksConnectionStatus, type BooksProvider } from "./accounting.js";
import { runSync } from "./accounting-sync.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M11Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  accounting: AccountingConfig;
}

const WRITE_LIMIT = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const SYNC_LIMIT = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
// Zoho Books was dropped (D78, gap report A9); the database value stays so nothing old breaks
const PROVIDERS: BooksProvider[] = ["quickbooks", "xero"];
const off = (p?: BooksProvider) => new ApiError(503, "accounting_off", `${p ? PROVIDER_NAMES[p] : "Accounting sync"} isn't set up for NoChase yet. Everything else works as usual.`);
const setupError = (what: string, e: unknown) =>
  e instanceof BooksServiceError
    ? new ApiError(502, "accounting_unavailable", `The accounting service ${what} (${e.status}${e.reason ? `: ${e.reason}` : ""}).`, { provider_status: e.status })
    : new ApiError(502, "accounting_unavailable", "The accounting service couldn't be reached right now. Try again.");

interface Conn { provider: BooksProvider; connected_account_id: string; pending_account_id: string | null; org_name: string | null; org_id: string | null; status: string; connected_at: string | null }
async function connection(tx: Tx, businessId: string, lock = false): Promise<Conn | null> {
  const { rows } = await tx.query<Conn>(
    `select provider, connected_account_id, pending_account_id, org_name, org_id, status, connected_at::text
       from public.accounting_connections where business_id = $1 ${lock ? "for update" : ""}`, [businessId]);
  return rows[0] ?? null;
}

export function registerM11(app: FastifyInstance, h: M11Helpers) {
  const { asUser, requireRole, accounting } = h;

  // ---- status and recent syncs (every role) ----
  app.get("/accounting/connection", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const c = await connection(tx, mm.businessId);
      const { rows: runs } = await tx.query(
        `select id, provider, trigger, status, started_at::text, finished_at::text, customers_added, invoices_added, invoices_updated,
                invoices_voided, payments_recorded, problems, error
           from public.sync_runs where business_id = $1 order by started_at desc limit 5`, [mm.businessId]);
      // M12 (D79): push to Xero; "available" is false unless the server flag ACCOUNTING_PUSH_ENABLED=true is set
      const { rows: pu } = await tx.query<{ push_enabled: boolean; push_status: string; push_account_name: string | null; push_account_currency: string | null; invoice_push_enabled: boolean }>(
        "select push_enabled, push_status, push_account_name, push_account_currency, invoice_push_enabled from public.accounting_connections where business_id = $1", [mm.businessId]);
      const p = pu[0];
      const { rows: en } = await tx.query<{ error: string | null }>(
        `select r.error from public.sync_runs r join public.accounting_connections a on a.business_id = r.business_id
          where r.business_id = $1 and r.provider = a.provider and r.status <> 'running' and (a.connected_at is null or r.started_at > a.connected_at)
          order by r.started_at desc limit 1`, [mm.businessId]);
      const ended = syncErrorSignInEnded(en[0]?.error ?? null);
      return {
        available: PROVIDERS.filter((p) => accounting.adapters[p]),
        // sign_in_ended: the newest sync since the last sign-in failed because Xero or Composio refused it (V14-27)
        connection: c ? { provider: c.provider, org_name: c.org_name, status: c.status, connected_at: c.connected_at, sign_in_ended: c.status === "connected" && ended } : null,
        runs,
        push: {
          available: Boolean((accounting as { push?: unknown }).push), enabled: Boolean(p?.push_enabled), status: p?.push_status ?? "none",
          account_name: p?.push_account_name ?? null, account_currency: p?.push_account_currency ?? null,
          invoices_enabled: Boolean(p?.invoice_push_enabled), // M14 (D82 #13): its own switch
        },
      };
    }),
  );

  // ---- connect (Admin). A working connection keeps working until the new sign-in is confirmed. ----
  app.post("/accounting/connect", WRITE_LIMIT, async (req) => {
    const mm = await asUser(req, async (_tx, _user, m) => requireRole(m, ["admin"]));
    const body = (req.body ?? {}) as { provider?: unknown };
    const provider = body.provider as BooksProvider;
    if (!PROVIDERS.includes(provider)) throw new ApiError(400, "validation_failed", "Choose QuickBooks or Xero.", { field: "provider" });
    const adapter = accounting.adapters[provider];
    if (!adapter || !accounting.appUrl) throw off(provider);
    const current = await asUser(req, (tx) => connection(tx, mm.businessId));
    if (current && current.status === "connected" && current.provider !== provider) {
      throw conflict("other_tool_connected", `${PROVIDER_NAMES[current.provider]} is connected. Disconnect it first (one accounting tool at a time).`);
    }
    let link: { redirectUrl: string; connectedAccountId: string };
    try { link = await adapter.connectLink(mm.businessId, `${accounting.appUrl.replace(/\/$/, "")}/settings/integrations?accounting=back`); }
    catch (e) { throw setupError("refused to start the connection", e); }
    return asUser(req, async (tx, user) => {
      const c = await connection(tx, mm.businessId, true);
      if (c && c.status === "connected") {
        await tx.query("update public.accounting_connections set pending_account_id = $2 where business_id = $1", [mm.businessId, link.connectedAccountId]);
      } else {
        await tx.query(
          `insert into public.accounting_connections (business_id, provider, connected_account_id, status, connected_by)
           values ($1, $2, $3, 'pending', $4)
           on conflict (business_id) do update set provider = excluded.provider, connected_account_id = excluded.connected_account_id,
             pending_account_id = null, org_name = null, status = 'pending', connected_by = excluded.connected_by, connected_at = null`,
          [mm.businessId, provider, link.connectedAccountId, user.id]);
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "books_connect_started", after: { provider } });
      return { redirect_url: link.redirectUrl };
    });
  });

  // ---- confirm after the sign-in, or check the connection (Admin) ----
  app.post("/accounting/connection/confirm", WRITE_LIMIT, async (req) => {
    const { mm, c } = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await connection(tx, mm.businessId) };
    });
    if (!c || c.status === "disconnected") throw conflict("not_started", "Start with Connect.");
    const adapter = accounting.adapters[c.provider];
    if (!adapter) throw off(c.provider);
    const asked = (req.body ?? {}) as { org_id?: unknown };
    if (asked.org_id !== undefined && (typeof asked.org_id !== "string" || !asked.org_id || asked.org_id.length > 100)) throw new ApiError(400, "validation_failed", "Choose a company from the list.", { field: "org_id" });
    let target = c.pending_account_id ?? c.connected_account_id;
    let s: BooksConnectionStatus;
    let unfinished = false;
    try {
      s = await adapter.connectionStatus(target, mm.businessId);
      if (c.pending_account_id && !s.active) {
        // the new sign-in wasn't finished: the answer is about the earlier one, checked too (V14-27)
        unfinished = true;
        await asUser(req, (tx) => tx.query("update public.accounting_connections set pending_account_id = null where business_id = $1 and pending_account_id = $2", [mm.businessId, c.pending_account_id]));
        c.pending_account_id = null;
        target = c.connected_account_id;
        s = await adapter.connectionStatus(target, mm.businessId);
      }
    } catch (e) { throw setupError("couldn't confirm the connection", e); }
    // One sign-in can reach several companies (Xero lists all that person ever connected): a person says which (V14-25).
    if (s.active && s.orgs) {
      // only checking a connection that works: it stays with its own company
      const keep = c.status === "connected" && !c.pending_account_id ? s.orgs.find((o) => o.id === c.org_id) : undefined;
      const picked = asked.org_id ? s.orgs.find((o) => o.id === asked.org_id) : keep;
      if (asked.org_id && !picked) throw new ApiError(400, "validation_failed", "That company isn't in this sign-in. Choose one from the list.", { field: "org_id" });
      if (!picked) return { status: "choose_company", provider: c.provider, org_name: null, company_known: false, companies: s.orgs, previous_company: s.orgs.find((o) => o.id === c.org_id)?.id ?? null };
      s = { active: true, orgId: picked.id, orgName: picked.name };
    } else if (asked.org_id && s.orgId !== asked.org_id) throw new ApiError(400, "validation_failed", "That company isn't in this sign-in any more. Sign in again.", { field: "org_id" });
    let oldToRevoke: string | null = null;
    const result = await asUser(req, async (tx, user) => {
      const now = await connection(tx, mm.businessId, true);
      if (!now) throw conflict("not_started", "Start with Connect.");
      if (c.pending_account_id && now.pending_account_id === c.pending_account_id) {
        // (it works: one that wasn't finished is dropped above)
        oldToRevoke = now.connected_account_id;
        await tx.query(`update public.accounting_connections set connected_account_id = pending_account_id, pending_account_id = null, status = 'connected',
                          org_name = $2, org_id = $4, connected_at = now(), connected_by = $3 where business_id = $1`, [mm.businessId, s.orgName, user.id, s.orgId]);
      } else {
        const status = s.active ? "connected" : "failed";
        await tx.query(`update public.accounting_connections set status = $2, org_name = coalesce($3, org_name), org_id = coalesce($4, org_id),
                          connected_at = case when $2 = 'connected' and status <> 'connected' then now() else connected_at end where business_id = $1`,
          [mm.businessId, status, s.orgName, s.orgId]);
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: s.active ? "books_connected" : "books_connect_failed", after: { provider: c.provider, org_name: s.orgName, org_id: s.orgId, company_changed: Boolean(c.org_id && s.orgId && c.org_id !== s.orgId) } });
      const after = await connection(tx, mm.businessId);
      return { status: after?.status ?? "failed", provider: c.provider, org_name: after?.org_name ?? null, company_known: Boolean(after?.org_id), ...(unfinished ? { sign_in_unfinished: true } : {}) };
    });
    if (oldToRevoke && oldToRevoke !== target) { try { await adapter.disconnect(oldToRevoke, { keepAccess: true }); } catch { /* the new one works */ } }
    return result;
  });

  // ---- disconnect (Admin). Synced invoices stay; they just stop updating. ----
  app.delete("/accounting/connection", WRITE_LIMIT, async (req) => {
    const { mm, c } = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await connection(tx, mm.businessId) };
    });
    if (!c || c.status === "disconnected") return { status: "disconnected" };
    let revokeFailed = false;
    const adapter = accounting.adapters[c.provider];
    if (adapter) {
      for (const id of [c.connected_account_id, c.pending_account_id].filter((x): x is string => Boolean(x))) {
        try { await adapter.disconnect(id); } catch { revokeFailed = true; }
      }
    }
    // M12: disconnecting Xero also removes the push (write) access and switches push off
    const { rows: pw } = await asUser(req, (tx) => tx.query<{ a: string | null; b: string | null }>(
      "select push_connected_account_id as a, push_pending_account_id as b from public.accounting_connections where business_id = $1", [mm.businessId]));
    const pushIds = [pw[0]?.a, pw[0]?.b].filter((x): x is string => Boolean(x));
    const writer = (accounting as { push?: { connector: { disconnect(id: string): Promise<void> } } }).push?.connector;
    for (const id of pushIds) {
      if (!writer) { revokeFailed = true; break; }
      try { await writer.disconnect(id); } catch { revokeFailed = true; }
    }
    return asUser(req, async (tx, user) => {
      await tx.query(`update public.accounting_connections set status = 'disconnected', pending_account_id = null, push_enabled = false,
                        push_connected_account_id = null, push_pending_account_id = null, push_status = 'none' where business_id = $1`, [mm.businessId]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "books_disconnected", before: { provider: c.provider, org_name: c.org_name }, after: { revoke_failed: revokeFailed } });
      return { status: "disconnected", revoke_failed: revokeFailed };
    });
  });

  // ---- Sync now (Admin, Accounts team) ----
  app.post("/accounting/sync", SYNC_LIMIT, async (req) => {
    const { mm, userId } = await asUser(req, async (_tx, user, m) => ({ mm: requireRole(m, ["admin", "member"]), userId: user.id }));
    return runSync(accounting, (fn) => asUser(req, (tx) => fn(tx)), mm.businessId, userId, "manual");
  });
}
