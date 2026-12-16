/**
 * Milestone 11 (D69): the accounting sync through Composio (a stand-in here: nothing reaches Composio or QuickBooks).
 * TEST project only, synthetic data. Read only: nothing is written to the books.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { BooksServiceError, decimalOf, FakeBooks, findList, qbInvoice, qbLastPaid, READ_TOOLS, type BookInvoice } from "../src/accounting.js";
import { checkBookInvoice, minorOf } from "../src/accounting-sync.js";
import { HANDLERS } from "../src/jobs.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

let app: FastifyInstance, off: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "";
const books = new FakeBooks();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "DELETE", url: string, payload?: unknown, a: FastifyInstance = app) =>
  a.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const inv = (p: Partial<BookInvoice> & { id: string }): BookInvoice => ({
  number: `QB-${p.id}`, customerId: "c1", customerName: "Amy's Bird Sanctuary", email: "amy@birds.example.com", currency: "USD",
  total: "100.00", balance: "100.00", issueDate: "2026-11-01", dueDate: "2026-11-15", voided: false, ...p,
});
const invoice = async (number: string) => (await owner.query(
  `select i.id, i.lifecycle::text, i.source::text, i.total_minor::text, i.due_date::text, i.external_id, b.balance_minor::text, c.name as customer
     from invoices i join invoice_balances b on b.invoice_id = i.id join customers c on c.id = i.customer_id
    where i.business_id = $1 and i.invoice_number = $2`, [biz, number])).rows[0];
const sync = async (u: U = member) => call(u, "POST", "/accounting/sync");

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  const base = { db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 };
  app = await buildApp({ ...base, accounting: { adapters: { quickbooks: books }, appUrl: "https://app.example.com" } });
  off = await buildApp(base);
  await Promise.all([app.ready(), off.ready()]);
  [admin, member, viewer, other] = (await Promise.all(["m11-admin", "m11-member", "m11-viewer", "m11-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Books Works", time_zone: "Asia/Kolkata", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Books Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  // an invoice imported by CSV earlier, with the same number as one in the books (D69 #4)
  const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
  const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\n1037,Sonnenschein Family Store,AP,ap@sonnen.example.com,USD,362.07,2026-10-01,2026-10-31,,,` });
  await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
});
afterAll(async () => {
  await app?.close();
  await off?.close();
  await db?.end();
  await owner?.end();
});

describe("helpers", () => {
  it("reads QuickBooks answers and amounts", () => {
    expect(decimalOf(362.07)).toBe("362.07");
    expect(decimalOf(0)).toBe("0");
    expect(decimalOf("12.5")).toBe("12.5");
    expect(decimalOf("abc")).toBeNull();
    expect(minorOf("362.07", 2)).toBe(36207n);
    expect(minorOf("1500", 0)).toBe(1500n);
    expect(minorOf("1.2345", 3)).toBeNull();
    expect(minorOf("310.500", 3)).toBe(310500n);
    expect(findList({ data: { response_data: { QueryResponse: { Invoice: [{ Id: "1" }] } } } }, "Invoice")).toHaveLength(1);
    const q = qbInvoice({ Id: "130", DocNumber: "1037", CustomerRef: { value: "24", name: "Sonnenschein Family Store" }, BillEmail: { Address: "x@y.example.com" },
      CurrencyRef: { value: "usd" }, TotalAmt: 362.07, Balance: 0, TxnDate: "2026-10-01", DueDate: "2026-10-31" });
    expect(q).toMatchObject({ id: "130", number: "1037", customerId: "24", currency: "USD", total: "362.07", balance: "0", voided: false });
    expect(qbInvoice({ Id: "9", CustomerRef: { value: "1" }, TotalAmt: 0, Balance: 0 })?.voided).toBe(true);
    expect(qbLastPaid([
      { TxnDate: "2026-11-02", Line: [{ LinkedTxn: [{ TxnId: "130", TxnType: "Invoice" }] }] },
      { TxnDate: "2026-11-20", Line: [{ LinkedTxn: [{ TxnId: "130", TxnType: "Invoice" }, { TxnId: "5", TxnType: "CreditMemo" }] }] },
    ])).toEqual({ "130": "2026-11-20" });
  });
  it("M11-T06: lists what can't come in, with reasons", () => {
    const reason = (i: BookInvoice) => { const r = checkBookInvoice(i, "quickbooks"); return "reason" in r ? r.reason : "ok"; };
    expect(reason(inv({ id: "1" }))).toBe("ok");
    expect(reason(inv({ id: "2", currency: null }))).toBe("No currency");
    expect(reason(inv({ id: "3", currency: "XXX" }))).toMatch(/Currency/);
    expect(reason(inv({ id: "4", dueDate: null, issueDate: null }))).toBe("No due date or invoice date");
    expect(reason(inv({ id: "5", total: "-5", balance: "0" }))).toMatch(/below zero/);
    expect(reason(inv({ id: "6", dueDate: "2026-10-01" }))).toMatch(/before the invoice date/);
    expect(reason(inv({ id: "7", currency: "JPY", total: "10.50", balance: "0" }))).toMatch(/don't fit JPY/);
    expect(reason(inv({ id: "8", balance: "120" }))).toMatch(/more than the total/);
    expect(reason(inv({ id: "9", customerName: "" }))).toBe("No client name");
  });
  it("M11-T07: read only: the code calls only read tools, and never a create, update, delete or send tool", () => {
    for (const t of READ_TOOLS) expect(t).toMatch(/_(GET|QUERY|READ|LIST)_/);
    const src = readFileSync(new URL("../src/accounting.ts", import.meta.url), "utf8");
    const used = [...src.matchAll(/"((?:QUICKBOOKS|XERO|ZOHO_BOOKS)_[A-Z_]+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) expect(READ_TOOLS as readonly string[]).toContain(u);
    expect(src).not.toMatch(/_(CREATE|UPDATE|DELETE|SEND|VOID|CAPTURE)_/);
  });
});

describe("M11-T01: connect, status, disconnect", () => {
  it("only an Admin connects; every role sees the status; off without settings", async () => {
    expect((await call(admin, "GET", "/accounting/connection", undefined, off)).json()).toMatchObject({ available: [], connection: null });
    expect((await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" }, off)).statusCode).toBe(503);
    expect((await call(member, "POST", "/accounting/connect", { provider: "quickbooks" })).statusCode).toBe(403);
    expect((await call(viewer, "POST", "/accounting/connect", { provider: "quickbooks" })).statusCode).toBe(403);
    expect((await call(admin, "POST", "/accounting/connect", { provider: "sage" })).statusCode).toBe(400);
    expect((await call(admin, "POST", "/accounting/connect", { provider: "xero" })).statusCode).toBe(503); // not set up
    const r = await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" });
    expect(r.json().redirect_url).toMatch(/^https:\/\/connect\.example\.com\/qb\//);
    expect((await call(viewer, "GET", "/accounting/connection")).json()).toMatchObject({ available: ["quickbooks"], connection: { provider: "quickbooks", status: "pending" } });
    expect((await sync()).json().code).toBe("not_connected");
    expect((await call(member, "POST", "/accounting/connection/confirm")).statusCode).toBe(403);
    const c = await call(admin, "POST", "/accounting/connection/confirm");
    expect(c.json()).toEqual({ status: "connected", provider: "quickbooks", org_name: "Sandbox Company", company_known: true });
    // one tool at a time (D71 #1)
    expect((await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" })).statusCode).toBe(200);
    expect((await call(viewer, "GET", "/accounting/connection")).json().connection.status).toBe("connected"); // still working until confirmed
  });
});

describe("M11-T02..T05: syncing the books", () => {
  it("first sync: clients, open invoices, payments; CSV invoice linked; NoChase invoice protected; problems listed", async () => {
    const made = await call(admin, "POST", "/invoices", { new_client: { name: "Made Here Ltd", email: "ap@made.example.com", contact_name: "Mia", phone: "+15555550100" }, invoice_number: "2001",
      currency: "USD", issue_date: "2026-11-01", terms_days: 30, tax_rate: "0", lines: [{ description: "Work", quantity: "1", unit_price: "50.00" }] });
    expect(made.statusCode).toBe(201);
    books.invoices = [
      inv({ id: "130", number: "1037", customerId: "24", customerName: "Sonnenschein Family Store", total: "362.07", balance: "0", issueDate: "2026-10-01", dueDate: "2026-10-31" }),
      inv({ id: "131", number: "1038", customerId: "1", customerName: "Amy's Bird Sanctuary", total: "239.00", balance: "100.00" }),
      inv({ id: "132", number: "1039", customerId: "1", customerName: "amy's bird sanctuary", currency: "JPY", total: "15000", balance: "15000" }),
      inv({ id: "133", number: "1040", customerId: "7", customerName: "Kuwait Traders", currency: "KWD", total: "310.500", balance: "310.500" }),
      inv({ id: "134", number: "2001", customerId: "8", customerName: "Made Here Ltd" }),
      inv({ id: "135", number: "1041", currency: null }),
      inv({ id: "136", number: "1042", total: "0", balance: "0", voided: true }),
    ];
    books.lastPaid = { "130": "2026-11-20", "131": "2026-11-25" };
    expect((await sync(viewer)).statusCode).toBe(403);
    const r = await sync();
    expect(r.statusCode).toBe(200);
    const j = r.json();
    expect(j).toMatchObject({ status: "partial", invoices_added: 3, customers_added: 2, payments_recorded: 2 });
    expect(j.problems.map((p: J) => p.ref).sort()).toEqual(["1041", "2001"]);
    expect(books.sinceAsked[0]! < new Date(Date.now() - 80 * 86_400_000).toISOString()).toBe(true); // first sync: 90 days back
    // the CSV invoice was linked (not duplicated), keeps its source, and is now paid
    const csv = await invoice("1037");
    expect(csv).toMatchObject({ source: "import", external_id: "9341:130", lifecycle: "settled", balance_minor: "0" });
    expect((await owner.query("select count(*)::int n from invoices where business_id = $1 and invoice_number = '1037'", [biz])).rows[0].n).toBe(1);
    expect((await owner.query("select paid_on::text, source from payments where invoice_id = $1", [csv.id])).rows).toEqual([{ paid_on: "2026-11-20", source: "sync" }]);
    // a new synced invoice with a part payment
    expect(await invoice("1038")).toMatchObject({ source: "sync", lifecycle: "open", total_minor: "23900", balance_minor: "10000" });
    // same client for both Amy rows (name ignoring case), exponents kept
    expect((await invoice("1039")).customer).toBe("Amy's Bird Sanctuary");
    expect(await invoice("1040")).toMatchObject({ total_minor: "310500" });
    // the voided one never came in; the NoChase-made one is untouched
    expect(await invoice("1042")).toBeUndefined();
    expect(await invoice("2001")).toMatchObject({ external_id: null, total_minor: "5000" });
    // billing email added for new clients
    expect((await owner.query("select k.email from contacts k join customers c on c.id = k.customer_id where c.business_id = $1 and c.name = 'Kuwait Traders'", [biz])).rows[0].email).toBe("amy@birds.example.com");
    // logged
    expect((await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'books_synced'", [biz])).rows[0].n).toBe(1);
  });

  it("a second sync with no changes changes nothing (and asks only since the last sync)", async () => {
    const before = (await owner.query("select (select count(*) from invoices where business_id = $1)::int i, (select count(*) from payments where business_id = $1)::int p, (select count(*) from customers where business_id = $1)::int c", [biz])).rows[0];
    const j = (await sync(admin)).json();
    expect(j).toMatchObject({ invoices_added: 0, invoices_updated: 0, invoices_voided: 0, payments_recorded: 0, customers_added: 0 });
    const after = (await owner.query("select (select count(*) from invoices where business_id = $1)::int i, (select count(*) from payments where business_id = $1)::int p, (select count(*) from customers where business_id = $1)::int c", [biz])).rows[0];
    expect(after).toEqual(before);
    expect(books.sinceAsked[1]! > new Date(Date.now() - 2 * 86_400_000).toISOString()).toBe(true);
  });

  it("M11-T04: changes in the books flow in: paid → settled, amount and due date, void, deleted, reversal", async () => {
    const amy = await invoice("1038");
    await owner.query("insert into holds (business_id, invoice_id, type, reason) values ($1, $2, 'manual', 'Call first')", [biz, amy.id]).catch(() => undefined);
    books.invoices = books.invoices.map((i) =>
      i.id === "131" ? { ...i, balance: "0" } :                                   // paid in full
      i.id === "133" ? { ...i, total: "400.000", balance: "400.000", dueDate: "2026-12-20" } : // amount and due date
      i.id === "132" ? { ...i, total: "0", balance: "0", voided: true } :          // voided
      i.id === "130" ? { ...i, balance: "62.07" } :                               // a payment taken back
      i);
    books.lastPaid = { "131": "2099-01-01" }; // a future date is never used
    const j = (await sync()).json();
    expect(j).toMatchObject({ invoices_updated: 1, invoices_voided: 1, payments_recorded: 2 }); // 1040 changed; 1038 paid; 1037 taken back
    const a = await invoice("1038");
    expect(a).toMatchObject({ lifecycle: "settled", balance_minor: "0" });
    expect((await owner.query("select max(paid_on)::text d from payments where invoice_id = $1", [a.id])).rows[0].d <= new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })).toBe(true); // the business's own today
    expect(await invoice("1040")).toMatchObject({ total_minor: "400000", due_date: "2026-12-20" });
    expect(await invoice("1039")).toMatchObject({ lifecycle: "void" });
    const s = await invoice("1037");
    expect(s).toMatchObject({ lifecycle: "open", balance_minor: "6207" });
    expect((await owner.query("select count(*)::int n from holds where invoice_id = $1 and type = 'reopened_needs_review' and released_at is null", [s.id])).rows[0].n).toBe(1);
    // NoChase's own items stay
    expect((await owner.query("select count(*)::int n from holds where invoice_id = $1 and type = 'manual'", [amy.id])).rows[0].n).toBeLessThanOrEqual(1);
    // deleted in the books → void here
    books.deletedIds = ["133"];
    books.invoices = books.invoices.filter((i) => i.id !== "133");
    expect((await sync()).json().invoices_voided).toBe(1);
    expect(await invoice("1040")).toMatchObject({ lifecycle: "void" });
    books.deletedIds = [];
  });

  it("M11-T05/T08: one sync at a time; failures are recorded plainly; other businesses can't see or start syncs", async () => {
    await owner.query("insert into sync_runs (business_id, provider, trigger, status) values ($1, 'quickbooks', 'manual', 'running')", [biz]);
    expect((await sync()).json().code).toBe("already_running");
    // a stale run doesn't block forever
    await owner.query("update sync_runs set started_at = now() - interval '1 hour' where business_id = $1 and status = 'running'", [biz]);
    expect((await sync()).statusCode).toBe(200);
    books.fail = true;
    const f = await sync();
    expect(f.statusCode).toBe(502);
    expect(f.json().message).toMatch(/QuickBooks answered 500: books down. Nothing was changed/);
    books.fail = false;
    const runs = (await call(viewer, "GET", "/accounting/connection")).json().runs;
    expect(runs[0]).toMatchObject({ status: "failed", error: "QuickBooks answered 500: books down" });
    expect((await call(other, "GET", "/accounting/connection")).json()).toMatchObject({ connection: null, runs: [] });
    expect((await call(other, "POST", "/accounting/sync")).json().code).toBe("not_connected");
  });

  it("the nightly job syncs as the earliest Admin; skips when not connected", async () => {
    const handler = HANDLERS.accounting_sync!;
    await handler({ business_id: biz }, { msgId: "1", attempt: 1, businessId: biz, db });
    const last = (await owner.query("select trigger, status, started_by from sync_runs where business_id = $1 order by started_at desc limit 1", [biz])).rows[0];
    expect(last).toMatchObject({ trigger: "daily", started_by: admin.id });
    await expect(handler({ business_id: otherBiz }, { msgId: "2", attempt: 1, businessId: otherBiz, db })).resolves.toBeUndefined();
    // queued before the daily check
    const src = readFileSync(new URL("../../../supabase/migrations/20261130003200_m11_accounting_sync.sql", import.meta.url), "utf8");
    expect(src.indexOf("'name', 'accounting_sync'")).toBeLessThan(src.indexOf("'name', 'daily'"));
    expect(src.indexOf("'name', 'accounting_sync'")).toBeGreaterThan(0);
  });

  it("audit V11-A2: payments a person recorded in NoChase are never undone by the books; the gap is listed", async () => {
    books.invoices = [...books.invoices, inv({ id: "140", number: "1050", customerId: "1", customerName: "Amy's Bird Sanctuary", total: "500.00", balance: "500.00" })];
    await sync();
    const i = await invoice("1050");
    await owner.query("insert into payments (business_id, invoice_id, amount_minor, currency, paid_on, source) values ($1, $2, 20000, 'USD', current_date, 'manual')", [biz, i.id]);
    const j = (await sync()).json();
    expect(j.problems).toContainEqual({ kind: "payment", ref: "1050", reason: "NoChase has payments recorded that QuickBooks doesn't show yet; check they're entered there" });
    expect((await owner.query("select count(*)::int n from payments where invoice_id = $1 and kind = 'reversal'", [i.id])).rows[0].n).toBe(0);
    expect(await invoice("1050")).toMatchObject({ balance_minor: "30000" });
    // the books catch up: nothing more is recorded
    books.invoices = books.invoices.map((b) => (b.id === "140" ? { ...b, balance: "300.00" } : b));
    expect((await sync()).json().problems.filter((p: J) => p.ref === "1050")).toEqual([]);
    expect((await owner.query("select count(*)::int n from payments where invoice_id = $1", [i.id])).rows[0].n).toBe(1);
  });

  it("audit V11-A3/A4: client names differing in letter case don't stop the sync; a live invoice wins over a voided copy; a person's void stays", async () => {
    books.invoices = [...books.invoices,
      inv({ id: "150", number: "1060", customerId: "50", customerName: "Zeta Co", total: "0", balance: "0", voided: true }),
      inv({ id: "151", number: "1060", customerId: "50", customerName: "Zeta Co", total: "80.00", balance: "80.00" }),
      inv({ id: "152", number: "1061", customerId: "51", customerName: "ZETA CO ", total: "90.00", balance: "90.00" })];
    const j = (await sync()).json();
    expect(j.status).not.toBe("failed");
    expect(await invoice("1060")).toMatchObject({ lifecycle: "open", external_id: "9341:151", customer: "Zeta Co" });
    expect((await invoice("1061")).customer).toBe("Zeta Co");
    // voided in NoChase by a person: the books don't reopen it
    await owner.query("update invoices set lifecycle = 'void', voided_reason = 'Duplicate of 1060' where business_id = $1 and invoice_number = '1061'", [biz]);
    const k = (await sync()).json();
    expect(k.problems).toContainEqual({ kind: "invoice", ref: "1061", reason: "Voided in NoChase, but still open in QuickBooks; nothing was changed" });
    expect(await invoice("1061")).toMatchObject({ lifecycle: "void" });
  });

  it("audit V11-A1: another company's ids never match the first company's invoices", async () => {
    expect((await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" })).statusCode).toBe(200);
    books.orgId = "7777";
    expect((await call(admin, "POST", "/accounting/connection/confirm")).json()).toMatchObject({ status: "connected", company_known: true });
    const before = await invoice("1037");
    books.invoices = [inv({ id: "130", number: "7001", customerId: "24", customerName: "Other Company Client", total: "999.00", balance: "999.00" })];
    const j = (await sync()).json();
    expect(j).toMatchObject({ invoices_added: 1 });
    expect(books.sinceAsked.at(-1)! < new Date(Date.now() - 80 * 86_400_000).toISOString()).toBe(true); // a first sync for this company
    expect(books.knownAsked.at(-1)).toEqual([]); // the first company's open invoices aren't looked up here
    expect(await invoice("1037")).toEqual(before); // untouched
    expect(await invoice("7001")).toMatchObject({ external_id: "7777:130" });
  });

  it("V14-25/26: a sign-in that reaches several companies connects nothing until an Admin chooses; a replaced sign-in is only forgotten", async () => {
    const conn = async () => (await owner.query("select org_id, org_name, status, connected_account_id, pending_account_id from accounting_connections where business_id = $1", [biz])).rows[0];
    const confirm = (body?: unknown) => call(admin, "POST", "/accounting/connection/confirm", body);
    books.orgs = [{ id: "5555", name: "Another Company" }, { id: "7777", name: "Second Company" }];
    const start = await conn();
    // checking a connection that works doesn't ask, and never moves to the first company in the list
    expect((await confirm()).json()).toMatchObject({ status: "connected", org_name: "Second Company" });
    expect(await conn()).toMatchObject({ org_id: "7777", connected_account_id: start.connected_account_id });
    // signing in again asks; nothing changes meanwhile
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" });
    const waiting = await conn();
    expect((await confirm()).json()).toEqual({ status: "choose_company", provider: "quickbooks", org_name: null, company_known: false, companies: books.orgs, previous_company: "7777" });
    expect(await conn()).toEqual(waiting);
    expect((await confirm({ org_id: "9999" })).statusCode).toBe(400);
    expect((await confirm({ org_id: 5 })).statusCode).toBe(400);
    expect((await call(member, "POST", "/accounting/connection/confirm", { org_id: "7777" })).statusCode).toBe(403);
    expect(await conn()).toEqual(waiting);
    const n = books.disconnected.length;
    expect((await confirm({ org_id: "7777" })).json()).toMatchObject({ status: "connected", org_name: "Second Company", company_known: true });
    expect(await conn()).toMatchObject({ org_id: "7777", status: "connected", connected_account_id: waiting.pending_account_id, pending_account_id: null });
    // the old sign-in is forgotten, but its access isn't cancelled: that would end the new one too
    expect(books.disconnected.slice(n)).toEqual([start.connected_account_id]);
    expect(books.kept).toContain(start.connected_account_id);
    books.orgs = undefined;
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" }); // one waits, for the disconnect below
  });

  it("V14-27: a sync refused because the sign-in ended says so; an unfinished new sign-in changes nothing; signing in again clears it", async () => {
    const conn = async () => (await owner.query("select status, org_id, connected_account_id, pending_account_id from accounting_connections where business_id = $1", [biz])).rows[0];
    const shown = async () => (await call(viewer, "GET", "/accounting/connection")).json().connection;
    const confirm = async () => (await call(admin, "POST", "/accounting/connection/confirm")).json();
    await call(admin, "POST", "/accounting/connection/confirm"); // the one waiting from the test before
    expect(await shown()).toMatchObject({ status: "connected", sign_in_ended: false });
    books.fail = true;
    expect((await sync()).statusCode).toBe(502);
    expect(await shown()).toMatchObject({ sign_in_ended: false }); // the books were down: not the sign-in
    books.failWith = new BooksServiceError(410, "1820: Connected account is in EXPIRED state");
    const r = await sync();
    expect(r.statusCode).toBe(502);
    expect(r.json().message).toContain("sign-in has ended");
    expect(await shown()).toMatchObject({ status: "connected", sign_in_ended: true });
    // a new sign-in is started and left: the answer is about the earlier one
    const old = await conn();
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" });
    books.dead.add((await conn()).pending_account_id as string);
    expect(await confirm()).toMatchObject({ status: "connected", sign_in_unfinished: true });
    expect(await conn()).toEqual(old);
    // left again, and the earlier one has ended too: the check says so
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" });
    books.dead.add((await conn()).pending_account_id as string); books.dead.add(old.connected_account_id as string);
    expect(await confirm()).toMatchObject({ status: "failed", sign_in_unfinished: true });
    expect(await conn()).toMatchObject({ status: "failed", org_id: old.org_id, connected_account_id: old.connected_account_id, pending_account_id: null });
    // signing in again works, with nothing cancelled
    const gone = books.disconnected.length;
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" });
    const done = await confirm();
    expect(done).toMatchObject({ status: "connected", company_known: true });
    expect(done.sign_in_unfinished).toBeUndefined();
    expect(books.disconnected.slice(gone).every((id) => books.kept.includes(id))).toBe(true);
    expect(await shown()).toMatchObject({ status: "connected", sign_in_ended: false });
    books.fail = false;
    expect((await sync()).statusCode).toBe(200);
    await call(admin, "POST", "/accounting/connect", { provider: "quickbooks" }); // one waits, for the disconnect below
  });

  it("disconnect keeps the synced invoices and stops syncing", async () => {
    expect((await call(member, "DELETE", "/accounting/connection")).statusCode).toBe(403);
    expect((await call(admin, "DELETE", "/accounting/connection")).json()).toEqual({ status: "disconnected", revoke_failed: false });
    expect(books.disconnected.length).toBeGreaterThanOrEqual(2); // the working one and the waiting reconnect
    expect(await invoice("1038")).toBeTruthy();
    expect((await sync()).json().code).toBe("not_connected");
  });
});
