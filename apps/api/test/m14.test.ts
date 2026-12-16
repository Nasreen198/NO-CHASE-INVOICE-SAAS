/**
 * Milestone 14 (D82): create invoices made in NoChase in Xero, as DRAFTs. Plan: milestone-14-xero-invoice-push §6, M14-T01 to T14.
 * TEST project only, synthetic data. Xero is a stand-in (FakeXeroWriter: one key = one answer for 6 minutes, a number and
 * a contact name are unique, tax rounded per line, as seen on the Demo Company in E10-E15). Nothing reaches Composio or Xero.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeBooks, type BookInvoice } from "../src/accounting.js";
import { ComposioXeroWriter, FakePushConnector, FakeXeroWriter, PUSH_TIMING, type ConfigWithPush } from "../src/accounting-push.js";
import { makePushJob, runInvoicePushJob } from "../src/invoice-push.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

// The deployed TEST server works the same queue: a push job queued here waits an hour, so it never sees it (as m12.test.ts).
vi.mock("../src/jobs.js", async (original) => {
  const real = await original<typeof import("../src/jobs.js")>();
  const enqueueJob: typeof real.enqueueJob = async (tx, name, payload) => {
    if (name !== "accounting_push") return real.enqueueJob(tx, name, payload);
    await tx.query("savepoint queued");
    await real.enqueueJob(tx, name, payload);
    const { rows } = await tx.query<{ biz: string }>("select private.my_business_id() as biz");
    await tx.query("rollback to savepoint queued");
    const m = { name, business_id: rows[0]!.biz, payload: { business_id: rows[0]!.biz } };
    return String((await owner.query("select pgmq.send('nochase_jobs', $1::jsonb, 3600) as id", [JSON.stringify(m)])).rows[0].id);
  };
  return { ...real, enqueueJob };
});
const holdJobs = () => owner.query("update pgmq.q_nochase_jobs set vt = now() + interval '1 hour' where message->>'name' = 'accounting_push' and message->>'business_id' = any($1)", [[biz, otherBiz]]);

const ORG = "c0ffee00-0000-4000-8000-0000000014a1";
let app: FastifyInstance, off: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "";
const books = new FakeBooks(); books.orgId = ORG; books.orgName = "Demo Company (Global)";
const w = new FakeXeroWriter();
const pc = new FakePushConnector(); pc.orgId = ORG;
const cfg: ConfigWithPush = { adapters: { xero: books }, appUrl: "https://app.example.com", push: { writer: w, connector: pc, timing: PUSH_TIMING, dailyCap: 100 } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown, a: FastifyInstance = app) =>
  a.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const clients = new Map<string, string>();
const client = async (name: string, address: string | null = null) => {
  if (!clients.has(name)) {
    const id = (await owner.query("insert into customers (business_id, name, address) values ($1, $2, $3) returning id", [biz, name, address])).rows[0].id;
    await owner.query("insert into contacts (business_id, customer_id, email, is_billing) values ($1, $2, $3, true)", [biz, id, `ap@${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.example.com`]);
    clients.set(name, id);
  }
  return clients.get(name)!;
};
type Opts = { client?: string; currency?: string; rate?: string; lines?: Array<[string, string, string]>; po?: string; draft?: boolean };
const make = async (o: Opts = {}) => {
  const r = await call(member, "POST", "/invoices", {
    customer_id: await client(o.client ?? "Harbour Labs"), currency: o.currency ?? "USD", issue_date: "2026-12-01", due_date: "2026-12-31", tax_rate: o.rate ?? "0", ...(o.po ? { po_number: o.po } : {}),
    lines: (o.lines ?? [["Consulting", "1", o.currency === "JPY" ? "1000" : "100.00"]]).map(([description, quantity, unit_price]) => ({ description, quantity, unit_price })),
  });
  expect(r.statusCode, r.body).toBe(201);
  const { id, invoice_number: number } = r.json();
  if (!o.draft) expect((await call(member, "POST", `/invoices/${id}/issue`)).statusCode).toBe(200);
  return { id: id as string, number: number as string };
};
const prepare = (invoiceId: string, u: U = member) => call(u, "POST", "/accounting/push/invoices", { invoice_id: invoiceId });
const prepared = async (invoiceId: string) => { const r = await prepare(invoiceId); expect(r.statusCode, r.body).toBe(201); return r.json() as J; };
const act = (id: string, what: string, u: U = admin) => call(u, "POST", `/accounting/push/invoices/${id}/${what}`);
const approved = async (invoiceId: string) => { const p = await prepared(invoiceId); const r = await act(p.id, "approve"); expect(r.statusCode, r.body).toBe(200); return p.id as string; };
const job = async () => { const r = await runInvoicePushJob(cfg, db, biz); await holdJobs(); return r; };
const row = async (id: string) => (await owner.query("select * from accounting_invoice_pushes where id = $1", [id])).rows[0];
const inv = async (id: string) => (await owner.query("select lifecycle::text, external_provider, external_id, total_minor::text, subtotal_minor::text, tax_minor::text, customer_id, due_date::text from invoices where id = $1", [id])).rows[0];
const creates = () => w.calls.filter((c) => c.op === "createInvoice").length;
const contactCreates = () => w.calls.filter((c) => c.op === "createContact").length;
const ago = (id: string, minutes: number) => owner.query(`update accounting_invoice_pushes set key_first_used_at = key_first_used_at - make_interval(mins => $2), last_send_at = last_send_at - make_interval(mins => $2),
  next_attempt_at = now() - interval '1 second' where id = $1`, [id, minutes]);
/** sends one invoice all the way; returns its push and Xero ids */
const sent = async (o: Opts = {}) => { const i = await make(o); const id = await approved(i.id); await job(); const r = await row(id); expect(r.status, r.last_error).toBe("sent"); return { ...i, push: id, xero: r.external_id as string }; };
const book = (x: string, over: Partial<BookInvoice> = {}): BookInvoice => {
  const s = w.sales.find((i) => i.id === x)!;
  return { id: x, number: s.number, customerId: s.contactId, customerName: w.contacts.find((c) => c.id === s.contactId)!.name, email: null, currency: s.currency, total: s.total, balance: s.total, issueDate: s.date, dueDate: s.dueDate, voided: false, ...over };
};
const sync = async () => { const r = await call(admin, "POST", "/accounting/sync"); expect(r.statusCode, r.body).toBe(200); return r.json() as J; };
const settings = (b: object, u: U = admin, a: FastifyInstance = app) => call(u, "PUT", "/accounting/push/invoice-settings", b, a);

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  const base = { db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 };
  app = await buildApp({ ...base, accounting: cfg });
  off = await buildApp({ ...base, accounting: { adapters: { xero: books }, appUrl: "https://app.example.com" } });
  await Promise.all([app.ready(), off.ready()]);
  [admin, member, viewer, other] = (await Promise.all(["m14-admin", "m14-member", "m14-viewer", "m14-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Invoice Push Works", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Invoice Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  expect((await call(admin, "POST", "/accounting/connect", { provider: "xero" })).statusCode).toBe(200);
  expect((await call(admin, "POST", "/accounting/connection/confirm")).json()).toMatchObject({ status: "connected" });
});
afterAll(async () => {
  await owner?.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = any($1)", [[biz, otherBiz]]).catch(() => undefined);
  await app?.close(); await off?.close(); await db?.end(); await owner?.end();
});
beforeEach(async () => {
  await owner.query("update accounting_invoice_pushes set next_attempt_at = now() + interval '1 day' where business_id = $1 and status in ('approved', 'unknown', 'sending')", [biz]);
  w.salePlan = []; w.contactPlan = []; w.numberPlan = []; w.duringSale = []; books.deletedIds = [];
});

describe("settings and switches (T06, D82 #9 and #13)", () => {
  it("off without the server flag; an Admin sets it up step by step", async () => {
    for (const [m, u, b] of [["POST", "/accounting/push/invoices", { invoice_id: biz }], ["PUT", "/accounting/push/invoice-settings", { enabled: true }], ["GET", "/accounting/push/invoice-settings/options", undefined]] as const) {
      const r = await call(admin, m, u, b, off); expect(r.statusCode, u).toBe(503); expect(r.json().code).toBe("push_off");
    }
    const i = await make();
    expect((await prepare(i.id)).json().code).toBe("push_not_set_up");
    await call(admin, "POST", "/accounting/push/connect");
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json()).toMatchObject({ push_status: "connected" });
    expect((await prepare(i.id)).json().code).toBe("invoice_push_off");
    expect((await settings({ enabled: true })).json().code).toBe("push_not_ready"); // no sales account yet
    expect((await settings({ sales_account_code: "200" }, member)).statusCode).toBe(403);
    expect((await call(member, "GET", "/accounting/push/invoice-settings/options")).statusCode).toBe(403);
    expect((await call(admin, "GET", "/accounting/push/invoice-settings/options")).json()).toMatchObject({ accounts: [{ code: "200", name: "Sales" }] });
    expect((await settings({ sales_account_code: "999" })).statusCode).toBe(400);
    const wrong = await settings({ tax_map: [{ rate: "18", tax_type: "OUTPUT" }] });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json().message).toContain("8.25% in Xero, not 18%");
    expect((await settings({ sales_account_code: "200", tax_map: [{ rate: "0", tax_type: "NONE" }, { rate: "8.25", tax_type: "OUTPUT" }] })).json())
      .toMatchObject({ enabled: false, sales_account: { code: "200", name: "Sales" }, tax_map: [{ rate: "0", tax_name: "Tax Exempt" }, { rate: "8.25" }], rates_in_use: ["0"] });
    // the sign-in can't work with contacts and invoices yet: it can't be switched on
    w.numberPlan = ["401"];
    const perm = await settings({ enabled: true });
    expect(perm.statusCode).toBe(409); expect(perm.json().code).toBe("push_permissions");
    expect((await settings({ enabled: true })).json()).toMatchObject({ enabled: true });
    expect((await call(viewer, "GET", "/accounting/push/invoice-settings")).json()).toMatchObject({ enabled: true });
    // payments have their own switch, still off (D82 #13)
    expect((await call(admin, "GET", "/accounting/connection")).json().push).toMatchObject({ enabled: false, status: "connected" });
  });

  it("switched off after approving: nothing is sent and the row waits; switched on, it goes", async () => {
    const i = await make(); const id = await approved(i.id);
    await settings({ enabled: false });
    const n = w.calls.length;
    expect(await job()).toMatchObject({ processed: 0 });
    expect(w.calls.length).toBe(n);
    expect(await row(id)).toMatchObject({ status: "approved", last_error: expect.stringContaining("switched off") });
    expect((await runInvoicePushJob({ ...cfg, push: undefined }, db, biz)).processed).toBe(0);
    await settings({ enabled: true });
    expect(await job()).toMatchObject({ sent: 1 });
  });
});

describe("a send job that was lost (V14-24, found in M14-L01)", () => {
  const queued = async () => Number((await owner.query("select count(*) as n from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz])).rows[0].n);
  it("a server without the push settings doesn't finish the job; a sync queues it again only when something waits", async () => {
    const i = await make(); const id = await approved(i.id);
    await expect(makePushJob({ ...cfg, push: undefined })({}, { msgId: "1", attempt: 1, businessId: biz, db })).rejects.toThrow(/off on this server/);
    expect(await row(id)).toMatchObject({ status: "approved", sends: 0 });
    await owner.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]); // lost
    await settings({ enabled: false }); await owner.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]);
    await sync(); expect(await queued()).toBe(0); // the switch is off: it waits
    await owner.query("update public.accounting_connections set invoice_push_enabled = true where business_id = $1", [biz]);
    await sync(); expect(await queued()).toBe(1);
    expect(await job()).toMatchObject({ sent: 1 });
    await owner.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]);
    await sync(); expect(await queued()).toBe(0); // nothing waits
  });
});

describe("prepare and approve (T01 to T05)", () => {
  it("T01: shows exactly what will go to Xero, sends it as a draft, and links the invoice and the client", async () => {
    const i = await make({ client: "Cedar & Co", rate: "8.25", po: "PO-77", lines: [["Design", "2.5", "40.00"], ["Hosting", "1", "12.10"]] });
    await owner.query("update customers set address = $2 where id = $1", [await client("Cedar & Co"), "1 Quay St\nLeeds"]);
    const p = await prepared(i.id);
    expect(p).toMatchObject({ status: "waiting_approval", invoice_number: i.number, contact_mode: "create", currency: "USD", total: "121.35", sends: 0,
      content: { reference: "PO-77", tax_rate: "8.25", tax_type: "OUTPUT", account_code: "200", lines: [{ quantity: "2.5", unit_price: "40.00", line_total: "100.00" }, { line_total: "12.10" }], contact: { name: "Cedar & Co" } } });
    expect(JSON.stringify(p)).not.toContain("idempotency");
    expect(creates()).toBe(w.saleBodies.length);
    const before = creates();
    expect((await act(p.id, "approve")).json()).toMatchObject({ status: "approved", approved_by: admin.id });
    expect(creates()).toBe(before); // the job sends, not the approval
    expect(await job()).toMatchObject({ sent: 1 });
    expect(w.saleBodies.at(-1)).toEqual({ contactId: expect.any(String), number: i.number, reference: "PO-77", date: "2026-12-01", dueDate: "2026-12-31", currency: "USD", exponent: 2,
      lines: [{ description: "Design", quantity: "2.5", unitPrice: "40.00", accountCode: "200", taxType: "OUTPUT" }, { description: "Hosting", quantity: "1", unitPrice: "12.10", accountCode: "200", taxType: "OUTPUT" }] });
    expect(w.contactBodies.at(-1)).toMatchObject({ name: "Cedar & Co", email: "ap@cedar-co.example.com", address: "1 Quay St\nLeeds" });
    const r = await row(p.id);
    expect(r).toMatchObject({ status: "sent", xero_status: "DRAFT", sends: 1 });
    expect(await inv(i.id)).toMatchObject({ external_provider: "xero", external_id: `${ORG}:${r.external_id}`, lifecycle: "open" });
    expect((await owner.query("select external_id from customers where id = $1", [await client("Cedar & Co")])).rows[0].external_id).toBe(`${ORG}:${r.contact_external_id}`);
    const list = (await call(viewer, "GET", `/accounting/push/invoices?invoice_id=${i.id}`)).json();
    expect(list.items).toHaveLength(1);
    expect(list.items[0].calls.map((c: J) => c.step)).toContain("send");
    const acts = (await owner.query("select action from audit_events where business_id = $1 and entity_id = $2 order by id", [biz, p.id])).rows.map((x) => x.action);
    expect(acts).toEqual(["invoice_push_prepared", "invoice_push_approved", "invoice_push_sent"]);
    // the next invoice for this client uses the contact it now has
    const p2 = await prepared((await make({ client: "Cedar & Co" })).id);
    expect(p2.contact_mode).toBe("existing");
  });

  it("T01: one contact in Xero with the same name (other letter case, extra spaces) is used, and shown with its own email", async () => {
    w.addContact("northwind  TRADERS", { email: "billing@northwind.example.com" });
    const p = await prepared((await make({ client: "Northwind Traders" })).id);
    expect(p).toMatchObject({ contact_mode: "existing", content: { contact: { name: "northwind  TRADERS", email: "billing@northwind.example.com" } } });
  });

  it("T02: each block has its own reason, and nothing is sent", async () => {
    const n = creates();
    const why = async (id: string) => { const r = await prepare(id); expect(r.statusCode, r.body).toBe(409); expect(r.json().code).toBe("not_sendable"); return r.json().message as string; };
    expect(await why((await make({ draft: true })).id)).toContain("still a draft");
    const v = await make(); expect((await call(member, "POST", `/invoices/${v.id}/void`, { reason: "made twice" })).statusCode).toBe(200);
    expect(await why(v.id)).toContain("voided");
    const imported = (await owner.query("insert into invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, issue_date, due_date, lifecycle) values ($1,$2,'IMP-1','USD',2,1000,'2026-12-01','2026-12-31','open') returning id", [biz, await client("Harbour Labs")])).rows[0].id;
    expect(await why(imported)).toContain("Only invoices made in NoChase");
    expect(await why((await make({ rate: "18" })).id)).toContain("18% tax rate isn't matched");
    expect(await why((await make({ currency: "EUR" })).id)).toContain("doesn't have EUR");
    const taken = await make(); w.sales.push({ id: "aaaaaaaa-0000-4000-8000-000000000001", number: taken.number, status: "AUTHORISED", contactId: "x", currency: "USD", total: "5.00", date: null, dueDate: null });
    expect(await why(taken.id)).toContain(`already has an invoice ${taken.number}`);
    w.addContact("Twin Ltd"); w.addContact("TWIN LTD");
    expect(await why((await make({ client: "Twin Ltd" })).id)).toContain("2 contacts named");
    expect(creates()).toBe(n);
    expect((await owner.query("select count(*)::int as n from accounting_invoice_pushes where business_id = $1 and invoice_id = any($2)", [biz, [v.id, imported, taken.id]])).rows[0].n).toBe(0);
  });

  it("T03: changed after preparing: not approved, then it's prepared again; changed after approving: not sent", async () => {
    const i = await make({ client: "Moving Ltd" });
    const p = await prepared(i.id);
    await owner.query("update contacts set email = 'new@moving.example.com' where customer_id = $1", [await client("Moving Ltd")]);
    const r = await act(p.id, "approve");
    expect(r.statusCode).toBe(409); expect(r.json().message).toContain("changed since it was prepared");
    expect((await row(p.id)).status).toBe("blocked");
    const id = await approved(i.id); // replaces the blocked one
    expect((await row(p.id)).status).toBe("cancelled");
    await owner.query("update customers set address = 'elsewhere' where id = $1", [await client("Moving Ltd")]);
    const n = creates();
    expect(await job()).toMatchObject({ blocked: 1 });
    expect(creates()).toBe(n);
    expect((await row(id)).last_error).toContain("changed after it was approved");
  });

  it("T03: a contact with that name appears in Xero after preparing: the Admin sees it first", async () => {
    const p = await prepared((await make({ client: "Sudden Ltd" })).id);
    w.addContact("Sudden Ltd");
    const r = await act(p.id, "approve");
    expect(r.statusCode).toBe(409); expect(r.json().message).toContain("contact in Xero changed");
  });

  it("T04: roles: a Viewer can't prepare, the Accounts team can't approve; they cancel only their own", async () => {
    const i = await make();
    expect((await prepare(i.id, viewer)).statusCode).toBe(403);
    const p = await prepared(i.id);
    expect((await act(p.id, "approve", member)).statusCode).toBe(403);
    expect((await act(p.id, "retry", member)).statusCode).toBe(403);
    expect((await act(p.id, "cancel", member)).json().status).toBe("cancelled");
    const p2 = (await prepare(i.id, admin)).json();
    expect((await act(p2.id, "cancel", member)).statusCode).toBe(403);
    expect((await prepare(i.id, member)).json().code).toBe("already_prepared");
    expect((await act(p2.id, "cancel")).statusCode).toBe(200);
  });

  it("T04: the database keeps these rules too", async () => {
    const p = await prepared((await make()).id);
    const { withUser } = await import("../src/db.js");
    const as = (u: U, sql: string) => withUser(db, { sub: u.id, role: "authenticated" }, (tx) => tx.query(sql, [p.id]));
    await expect(as(member, "update public.accounting_invoice_pushes set status = 'approved', approved_by = private.current_user_id() where id = $1")).rejects.toThrow(/only an Admin/);
    await expect(as(admin, "update public.accounting_invoice_pushes set content = '{}' where id = $1")).rejects.toThrow(/permission denied/);
    await expect(as(admin, "update public.accounting_invoice_pushes set status = 'sent', external_id = 'x' where id = $1")).rejects.toThrow(/can't change from/);
    await expect(withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query("update public.invoices set external_provider = 'xero', external_id = 'made:up' where id = $1", [p.invoice_id]))).rejects.toThrow(/linked only by sending/);
  });

  it("T05: another business sees and changes nothing", async () => {
    const i = await make(); const p = await prepared(i.id);
    expect((await prepare(i.id, other)).statusCode).toBe(404);
    for (const a of ["approve", "cancel", "retry", "mark-in-xero"]) expect((await act(p.id, a, other)).statusCode, a).toBe(404);
    expect((await call(other, "GET", `/accounting/push/invoices/${p.id}/match`)).statusCode).toBe(404);
    // each attempt is on record for the business that tried (V14-06); an id that doesn't exist isn't
    expect((await act("99999999-9999-4999-8999-999999999999", "cancel", other)).statusCode).toBe(404);
    const { rows: ev } = await owner.query("select entity_id::text from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [otherBiz]);
    expect(ev.map((e) => e.entity_id).sort()).toEqual([i.id, p.id, p.id, p.id, p.id, p.id].sort());
    expect((await call(other, "GET", `/accounting/push/invoices?invoice_id=${i.id}`)).json().items).toEqual([]);
    const { withUser } = await import("../src/db.js");
    for (const t of ["accounting_invoice_pushes", "accounting_invoice_push_attempts", "accounting_tax_map"]) {
      expect((await withUser(db, { sub: other.id, role: "authenticated" }, (tx) => tx.query(`select 1 from public.${t} where business_id = $1`, [biz]))).rowCount, t).toBe(0);
    }
    expect((await row(p.id)).status).toBe("waiting_approval");
  });
});

describe("sending once (T07 to T10)", () => {
  it("T07: made in Xero but the answer was lost: the same key gives the same invoice", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["lost"];
    expect(await job()).toMatchObject({ waiting: 1 });
    expect(await row(id)).toMatchObject({ status: "unknown", sends: 1 });
    expect((await act(id, "cancel")).json().code).toBe("may_exist_in_xero");
    expect((await call(member, "POST", `/invoices/${i.id}/void`, { reason: "changed my mind" })).json().code).toBe("in_accounting_tool");
    await ago(id, 1);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(w.sales.filter((s) => s.number === i.number)).toHaveLength(1);
    const keys = w.calls.filter((c) => c.op === "createInvoice").slice(-2).map((c) => c.key);
    expect(keys[0]).toBe(keys[1]);
  });

  it("T07: later than Xero keeps the key: the number is looked up and the invoice linked, with exactly one create", async () => {
    const i = await make({ client: "Lookup Ltd" }); const id = await approved(i.id); w.salePlan = ["lost"];
    const n = creates();
    await job(); w.expireKeys(); await ago(id, 8);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(creates()).toBe(n + 1);
    expect(await inv(i.id)).toMatchObject({ external_id: `${ORG}:${w.sales.find((s) => s.number === i.number)!.id}` });
  });

  it("T07: not made and no answer: looked up, then sent again with a new key", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["timeout"];
    await job(); await ago(id, 6);
    expect(await job()).toMatchObject({ waiting: 1 }); // between 5 and 7 minutes: only waits
    await ago(id, 3);
    expect(await job()).toMatchObject({ sent: 1 });
    expect((await row(id)).sends).toBe(2);
    expect(w.sales.filter((s) => s.number === i.number)).toHaveLength(1);
  });

  it("T07: Xero has the number but it isn't what NoChase sent: a person decides, and can link it", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["lost"];
    await job(); w.expireKeys(); await ago(id, 8);
    const x = w.sales.find((s) => s.number === i.number)!; x.total = "250.00";
    expect(await job()).toMatchObject({ blocked: 1 });
    expect(await row(id)).toMatchObject({ status: "blocked", match_external_id: x.id });
    const r = await act(id, "retry"); expect(r.statusCode).toBe(409); expect(r.json().message).toContain("isn't the same");
    expect((await act(id, "mark-in-xero")).json()).toMatchObject({ status: "sent", xero_total: "250.00", total_differs: true });
    expect((await inv(i.id)).external_id).toBe(`${ORG}:${x.id}`);
  });

  it("linking an invoice of another Xero contact never ties the client to that contact (V14-07)", async () => {
    const s0 = await sent({ client: "Acme Own" });
    const was = (await inv(s0.id)).customer_id;
    const link = async () => (await owner.query("select external_id from customers where id = $1", [was])).rows[0].external_id;
    const before = await link();
    const i = await make({ client: "Acme Own" }); const id = await approved(i.id); w.salePlan = ["lost"];
    await job(); w.expireKeys(); await ago(id, 8);
    const x = w.sales.find((s) => s.number === i.number)!; x.contactId = w.addContact("Zed Ltd");
    expect(await job()).toMatchObject({ blocked: 1 });
    expect((await call(admin, "GET", `/accounting/push/invoices/${id}/match`)).json()).toMatchObject({ number: i.number, contact_name: "Zed Ltd", same_contact: false, total: "100.00", currency: "USD" });
    expect((await call(member, "GET", `/accounting/push/invoices/${id}/match`)).statusCode).toBe(403);
    expect((await act(id, "mark-in-xero")).json()).toMatchObject({ status: "sent" });
    expect(await link()).toBe(before);
  });

  it("a worker stopped mid-send: a next run is planned, and the invoice is found and linked, never sent twice (V14-02)", async () => {
    const i = await make({ client: "Crash Ltd" }); const id = await approved(i.id); w.salePlan = ["lost"];
    const n = creates();
    await job(); w.expireKeys();
    const { withUser } = await import("../src/db.js");
    await withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query("update public.accounting_invoice_pushes set status = 'sending', claim_token = gen_random_uuid(), next_attempt_at = null where id = $1", [id]));
    const clear = () => owner.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]);
    await clear();
    expect(await runInvoicePushJob(cfg, db, biz)).toMatchObject({ processed: 0 });
    const { rows: q } = await owner.query("select extract(epoch from vt - now())::int as s from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]);
    await holdJobs();
    expect(q).toHaveLength(1);
    expect(Math.abs(q[0].s - (PUSH_TIMING.staleSendingMs / 1000 + 5))).toBeLessThan(90);
    // later: stale, checked in Xero, linked
    const brief = { ...cfg, push: { ...cfg.push!, timing: { ...PUSH_TIMING, staleSendingMs: 0, waitOutMs: 0, sameKeyWindowMs: 0 } } };
    await new Promise((r) => setTimeout(r, 1500));
    expect(await runInvoicePushJob(brief, db, biz)).toMatchObject({ sent: 1 }); await holdJobs();
    expect(creates()).toBe(n + 1);
    expect((await row(id)).status).toBe("sent");
  });

  it("a wait longer than 5 minutes really queues the next run, though this run's own message is still there (V14-01)", async () => {
    const { withUser } = await import("../src/db.js");
    const mine = "message->>'name' = 'accounting_push' and message->>'business_id' = $1";
    await owner.query(`delete from pgmq.q_nochase_jobs where ${mine}`, [biz]);
    const m = JSON.stringify({ name: "accounting_push", business_id: biz, payload: { business_id: biz } });
    await owner.query("with s as (select pgmq.send('nochase_jobs', $1::jsonb, 300) as id) select id from s", [m]);
    await owner.query(`update pgmq.q_nochase_jobs set read_ct = 1 where ${mine}`, [biz]); // picked up: running now
    const later = async (s: number) => (await withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query("select private.job_enqueue_later('accounting_push', $1) as id", [s]))).rows[0] as J;
    expect((await later(480)).id).not.toBeNull();
    expect((await later(3600)).id).toBeNull(); // still one waiting job per business
    await owner.query(`delete from pgmq.q_nochase_jobs where ${mine}`, [biz]);
  });

  it("T08: the job runs twice at once: one create", async () => {
    const i = await make(); await approved(i.id); const n = creates();
    await Promise.all([runInvoicePushJob(cfg, db, biz), runInvoicePushJob(cfg, db, biz)]); await holdJobs();
    expect(creates()).toBe(n + 1);
    expect(w.sales.filter((s) => s.number === i.number)).toHaveLength(1);
  });

  it("T09: the contact was added but the answer was lost: found by name, never a second one", async () => {
    const i = await make({ client: "Once Only Ltd" }); const id = await approved(i.id); w.contactPlan = ["lost"];
    const c = contactCreates();
    expect(await job()).toMatchObject({ waiting: 1 });
    expect(await row(id)).toMatchObject({ status: "approved", sends: 0 });
    await owner.query("update accounting_invoice_pushes set next_attempt_at = null where id = $1", [id]);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(contactCreates()).toBe(c + 1);
    expect(w.contacts.filter((x) => x.name === "Once Only Ltd")).toHaveLength(1);
  });

  it("T09: the name was added by someone else just before: not used until the Admin has seen it (V14-10)", async () => {
    const i = await make({ client: "Race Ltd" }); const id = await approved(i.id); const n = creates();
    const real = w.contactsByName.bind(w); let first = true;
    w.contactsByName = async (...a) => { const r = await real(...a); if (first) { first = false; w.addContact("Race Ltd"); } return r; };
    try { expect(await job()).toMatchObject({ blocked: 1 }); } finally { w.contactsByName = real; }
    expect((await row(id)).last_error).toContain("appeared in Xero after this was approved");
    expect(creates()).toBe(n);
    // the same when it appeared while the approval waited
    const again = await prepared(i.id); expect(again.contact_mode).toBe("existing");
    expect((await act(again.id, "approve")).statusCode).toBe(200);
    expect(await job()).toMatchObject({ sent: 1 });
    const j = await make({ client: "Late Ltd" }); const jd = await approved(j.id); w.addContact("Late Ltd");
    expect(await job()).toMatchObject({ blocked: 1 });
    expect((await row(jd)).last_error).toContain("appeared in Xero after this was approved");
    expect(w.contacts.filter((x) => x.name === "Race Ltd")).toHaveLength(1);
  });

  it("T10: Xero rounds tax per line: the difference is announced before approving and shown after", async () => {
    const i = await make({ rate: "8.25", lines: [["A", "1", "1.01"], ["B", "1", "1.01"], ["C", "1", "1.01"]] });
    const p = await prepared(i.id);
    expect(p).toMatchObject({ total: "3.28", expected_xero_total: "3.27", rounding_differs: true });
    await act(p.id, "approve"); await job();
    const x = (await call(admin, "GET", `/accounting/push/invoices?invoice_id=${i.id}`)).json().items[0];
    expect(x).toMatchObject({ status: "sent", xero_total: "3.27", total_differs: true, xero_status: "DRAFT" });
    expect((await inv(i.id)).total_minor).toBe("328"); // NoChase's own total, until Xero's approved one comes in
  });

  it("a refusal makes nothing and can be retried or cancelled; a missing permission says what to do; slow down waits", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["refused"];
    expect(await job()).toMatchObject({ failed: 1 });
    expect(await row(id)).toMatchObject({ status: "failed", sends: 0, last_error: expect.stringContaining("Account code") });
    expect((await act(id, "retry")).json().status).toBe("waiting_approval");
    expect((await act(id, "approve")).statusCode).toBe(200);
    w.salePlan = ["401"];
    expect(await job()).toMatchObject({ failed: 1 });
    expect((await row(id)).last_error).toContain("permission");
    expect((await owner.query("select push_status from accounting_connections where business_id = $1", [biz])).rows[0].push_status).toBe("connected"); // payments carry on
    await act(id, "retry"); await act(id, "approve"); w.salePlan = ["429"];
    expect(await job()).toMatchObject({ waiting: 1 });
    expect(await row(id)).toMatchObject({ status: "approved", sends: 0 });
  });

  it("failed after an unclear send: it can't be cancelled; Retry waits, looks in Xero, then asks for a new approval and sends afresh", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["timeout", "refused"];
    await job(); await ago(id, 8);
    expect(await job()).toMatchObject({ failed: 1 });
    expect(await row(id)).toMatchObject({ status: "failed", sends: 1 });
    expect((await act(id, "cancel")).json().code).toBe("may_exist_in_xero");
    expect((await prepare(i.id)).json().code).toBe("already_prepared");
    expect((await act(id, "retry")).json().code).toBe("too_soon");
    await ago(id, 8);
    expect((await act(id, "retry")).json()).toMatchObject({ status: "waiting_approval", sends: 0, approved_by: null });
    expect((await act(id, "approve")).statusCode).toBe(200);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(w.sales.filter((s) => s.number === i.number)).toHaveLength(1);
  });

  it("failed after an unclear send, and it is in Xero after all: Retry links it, nothing is sent", async () => {
    const i = await make(); const id = await approved(i.id); w.salePlan = ["lost"];
    await job();
    await owner.query("update accounting_invoice_pushes set status = 'failed', next_attempt_at = null where id = $1", [id]);
    await ago(id, 8); const n = creates();
    expect((await act(id, "retry")).json()).toMatchObject({ status: "sent" });
    expect(creates()).toBe(n);
    expect((await inv(i.id)).external_provider).toBe("xero");
  });

  it("the daily limit: no more than the cap is sent, the rest waits", async () => {
    const i = await make(); const id = await approved(i.id); const n = creates();
    await runInvoicePushJob({ ...cfg, push: { ...cfg.push!, dailyCap: 1 } }, db, biz); await holdJobs();
    expect(creates()).toBe(n);
    expect(await row(id)).toMatchObject({ status: "approved", last_error: expect.stringContaining("daily limit of 1") });
  });

  it("voided while it was waiting to be sent: not sent", async () => {
    const i = await make(); const id = await approved(i.id);
    expect((await call(member, "POST", `/invoices/${i.id}/void`, { reason: "wrong client" })).statusCode).toBe(200);
    const n = creates();
    expect(await job()).toMatchObject({ blocked: 1 });
    expect(creates()).toBe(n);
    expect((await row(id)).last_error).toContain("voided");
  });
});

describe("after sending (T11, T12, T14)", () => {
  it("T11: a draft in Xero changes nothing here; approved, edited and voided there: NoChase follows", async () => {
    const s = await sent({ rate: "8.25", client: "Follow Ltd", lines: [["A", "1", "1.01"], ["B", "1", "1.01"], ["C", "1", "1.01"]] });
    // a draft isn't read by the sync; the adapter asks for it by id and leaves it out (not deleted)
    const real = books.snapshot.bind(books);
    books.snapshot = async (...a) => { const r = await real(...a); return { ...r, deletedIds: r.deletedIds.filter((x) => x !== s.xero) }; };
    try { await sync(); } finally { books.snapshot = real; }
    expect(await inv(s.id)).toMatchObject({ external_id: `${ORG}:${s.xero}`, lifecycle: "open", total_minor: "328" });
    w.approveSale(s.xero);
    books.invoices = [book(s.xero)];
    const r1 = await sync();
    expect(r1.problems.filter((p: J) => p.ref === s.number)).toEqual([]);
    expect(await inv(s.id)).toMatchObject({ total_minor: "327", subtotal_minor: "303", tax_minor: "25", lifecycle: "open" }); // Xero's total; NoChase's own lines stay
    expect(await row(s.push)).toMatchObject({ xero_status: "AUTHORISED", status: "sent" });
    books.invoices = [book(s.xero, { dueDate: "2027-01-15" })];
    await sync();
    expect((await inv(s.id)).due_date).toBe("2027-01-15");
    // a member may start a sync too
    books.invoices = [book(s.xero, { voided: true, total: "0", balance: "0" })];
    expect((await call(member, "POST", "/accounting/sync")).statusCode).toBeLessThan(404);
    await sync();
    expect((await inv(s.id)).lifecycle).toBe("void");
    expect((await row(s.push)).xero_status).toBe("VOIDED");
    books.invoices = [];
  });

  it("T11: the draft is deleted in Xero: listed, still open here, unlinked, and it can be sent again or voided", async () => {
    for (const how of ["status", "gone"] as const) {
      const s = await sent({ client: "Deleted Ltd" });
      w.sales.find((x) => x.id === s.xero)!.status = "DELETED";
      books.invoices = how === "status" ? [book(s.xero, { voided: true, deleted: true, total: "0", balance: "0" })] : [];
      const r = await sync();
      expect(r.problems.find((p: J) => p.ref === s.number)?.reason, how).toContain("Deleted in Xero");
      expect(await inv(s.id)).toMatchObject({ lifecycle: "open", external_id: null, external_provider: null });
      expect((await row(s.push)).status).toBe("deleted_in_xero");
      if (how === "status") {
        const again = await approved(s.id); await job();
        expect((await row(again)).status).toBe("sent");
        expect(w.sales.filter((x) => x.number === s.number && x.status === "DRAFT")).toHaveLength(1);
        books.invoices = [];
      } else expect((await call(member, "POST", `/invoices/${s.id}/void`, { reason: "not needed" })).statusCode).toBe(200);
    }
  });

  it("the number is used again in Xero: the linked invoice still follows its own, and the new one is listed (V14-03)", async () => {
    const other = (s: J) => { const c = w.addContact(`Someone ${s.number}`); return { id: crypto.randomUUID(), number: s.number, customerId: c, customerName: `Someone ${s.number}`, email: null, currency: "USD", total: "5", balance: "5", issueDate: "2026-12-01", dueDate: "2026-12-31", voided: false } as BookInvoice; };
    const gone = await sent({ client: "Reuse A" }), voided = await sent({ client: "Reuse B" });
    const x1 = other(gone), x2 = other(voided);
    books.invoices = [x1, book(gone.xero, { voided: true, deleted: true, total: "0", balance: "0" }), x2, book(voided.xero, { voided: true, total: "0", balance: "0" })];
    const r = await sync();
    expect(await inv(gone.id)).toMatchObject({ lifecycle: "open", external_id: null });
    expect((await row(gone.push)).status).toBe("deleted_in_xero");
    expect((await inv(voided.id)).lifecycle).toBe("void");
    expect(r.problems.filter((p: J) => p.ref === voided.number).length).toBeGreaterThan(0);
    const r2 = await sync(); // and again: nothing is taken over
    expect(await inv(voided.id)).toMatchObject({ lifecycle: "void", external_id: `${ORG}:${voided.xero}` });
    expect(r2.problems.filter((p: J) => p.ref === voided.number).length).toBeGreaterThan(0);
    // still open in Xero, with a second one of the same number: its own changes keep coming in
    const live = await sent({ client: "Reuse C" }); w.approveSale(live.xero);
    books.invoices = [other(live), book(live.xero, { dueDate: "2027-02-01" })];
    const r3 = await sync();
    expect((await inv(live.id)).due_date).toBe("2027-02-01");
    expect(r3.problems.find((p: J) => p.ref === live.number)?.reason).toContain("used by two invoices");
    books.invoices = [];
  });

  it("part-paid in Xero before the next sync: the payment comes in once, and one recorded here isn't lost", async () => {
    const s = await sent({ client: "Part Ltd" }); w.approveSale(s.xero);
    books.invoices = [book(s.xero, { balance: "60" })];
    await sync(); await sync();
    const { rows } = await owner.query("select balance_minor::text as b from invoice_balances where invoice_id = $1", [s.id]);
    expect(rows[0].b).toBe("6000");
    books.invoices = [];
  });

  it("an unlinked invoice made in NoChase is still never taken over by the sync", async () => {
    const i = await make(); const cid = w.addContact("Someone Else");
    books.invoices = [{ id: "bbbbbbbb-0000-4000-8000-000000000099", number: i.number, customerId: cid, customerName: "Someone Else", email: null, currency: "USD", total: "5", balance: "5", issueDate: "2026-12-01", dueDate: "2026-12-31", voided: false }];
    expect((await sync()).problems.find((p: J) => p.ref === i.number)?.reason).toContain("made in NoChase");
    expect(await inv(i.id)).toMatchObject({ external_id: null, total_minor: "10000" });
    books.invoices = [];
  });

  it("T12: a payment on it can be pushed only once Xero shows it approved", async () => {
    expect((await call(admin, "PUT", "/accounting/push/settings", { enabled: true, account_id: "acc-bank-1" })).statusCode).toBe(200);
    const s = await sent({ client: "Payer Ltd" });
    const pay = await call(member, "POST", `/invoices/${s.id}/payments`, { amount: "10.00", currency: "USD", paid_on: "2026-12-05" });
    expect(pay.statusCode, pay.body).toBe(201);
    const early = await call(member, "POST", "/accounting/push", { payment_ids: [pay.json().payment_id] });
    expect(early.statusCode).toBe(409); expect(early.json().message).toContain("is draft in Xero");
    w.approveSale(s.xero);
    const p = await call(member, "POST", "/accounting/push", { payment_ids: [pay.json().payment_id] });
    expect(p.statusCode, p.body).toBe(201);
    expect((await call(admin, "POST", `/accounting/push/${p.json().items[0].id}/approve`)).statusCode).toBe(200);
  });

  it("T14: once in Xero, it can't be edited, voided, issued or discarded here, nor sent twice", async () => {
    const s = await sent();
    expect((await call(member, "POST", `/invoices/${s.id}/void`, { reason: "no longer needed" })).json()).toMatchObject({ code: "in_accounting_tool" });
    expect((await call(member, "POST", `/invoices/${s.id}/issue`)).statusCode).toBe(409);
    expect((await call(member, "DELETE", `/invoices/${s.id}`)).statusCode).toBe(409);
    expect((await prepare(s.id)).json().message).toContain("already in Xero");
    const { withUser } = await import("../src/db.js");
    for (const set of ["lifecycle = 'void'", "total_minor = total_minor + 1", "external_id = null, external_provider = null"]) {
      await expect(withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(`update public.invoices set ${set} where id = $1`, [s.id])), set).rejects.toThrow(/can't be changed|accounting tool/);
    }
  });

  it("disconnecting Xero switches it off", async () => {
    expect((await call(admin, "DELETE", "/accounting/push/connection")).statusCode).toBe(200);
    expect((await call(admin, "GET", "/accounting/push/invoice-settings")).json()).toMatchObject({ enabled: false, push_status: "none", sales_account: { code: "200" } });
    await call(admin, "POST", "/accounting/push/connect"); await call(admin, "POST", "/accounting/push/connect/confirm");
    expect((await settings({ enabled: true })).json().enabled).toBe(true);
  });
});

describe("money (T13)", () => {
  it("a quantity of 2.5, whole yen and dinar that fit Xero's 2 decimals arrive exactly", async () => {
    for (const [o, total] of [[{ currency: "JPY", lines: [["A", "2.5", "1500"]] }, "3750"], [{ currency: "KWD", lines: [["A", "2", "12.345"]] }, "24.690"], [{ lines: [["A", "2.5", "10.10"]] }, "25.25"]] as Array<[Opts, string]>) {
      const s = await sent(o);
      const x = (await call(admin, "GET", `/accounting/push/invoices?invoice_id=${s.id}`)).json().items[0];
      expect(x, o.currency).toMatchObject({ total, xero_total: total, total_differs: false });
    }
  });
  it("Xero keeps 2 decimals: a dinar difference is announced first, also after a lost answer; a yen total it can't hold isn't sent (V14-04)", async () => {
    const k = await make({ currency: "KWD", lines: [["A", "2.5", "12.345"]] });
    const p = await prepared(k.id);
    expect(p).toMatchObject({ total: "30.863", expected_xero_total: "30.860", rounding_differs: true });
    await act(p.id, "approve"); w.salePlan = ["lost"]; await job(); w.expireKeys(); await ago(p.id, 8);
    expect(await job()).toMatchObject({ sent: 1 });
    expect((await call(admin, "GET", `/accounting/push/invoices?invoice_id=${k.id}`)).json().items[0]).toMatchObject({ xero_total: "30.860", total_differs: true });
    const y = await make({ currency: "JPY", rate: "8.25", lines: [["A", "1", "1010"]] });
    const r = await prepare(y.id);
    expect(r.statusCode).toBe(409); expect(r.json().message).toContain("2 decimals");
  });
});

describe("the writer reads Xero's real answers (E10 to E15)", () => {
  const wr = (status: number, data: unknown, seen: J[] = []) => new ComposioXeroWriter("k", (async (_u: string, o: RequestInit) => { seen.push(JSON.parse(String(o.body))); return new Response(JSON.stringify({ status, data, headers: {} }), { status: 200 }); }) as typeof fetch);
  const i = { contactId: "c1", number: "NC-1", reference: null, date: "2026-12-01", dueDate: "2026-12-31", currency: "KWD", exponent: 3, lines: [{ description: "A", quantity: "2.5", unitPrice: "12.345", accountCode: "200", taxType: "NONE" }] };
  it("200 with a validation error, or an all-zero id, is a refusal or no answer, never created", async () => {
    const zero = "00000000-0000-0000-0000-000000000000";
    expect(await wr(200, { Invoices: [{ InvoiceID: zero, ValidationErrors: [{ Message: "Invoice # must be unique." }] }] }).createInvoice("c", "b", "t", i, "k")).toMatchObject({ kind: "refused", message: "Invoice # must be unique." });
    expect(await wr(200, { Invoices: [{ InvoiceID: "9af78df8-8b62-4a8a-8e5f-ed79a37aca7d", ValidationErrors: [{ Message: "Organisation is not subscribed to currency KWD" }] }] }).createInvoice("c", "b", "t", i, "k")).toMatchObject({ kind: "refused" });
    expect(await wr(200, { Contacts: [{ ContactID: zero, ValidationErrors: [{ Message: "The contact name must be unique" }] }] }).createContact("c", "b", "t", { name: "A", email: null, address: null }, "k")).toMatchObject({ kind: "refused" });
    expect(await wr(200, { Invoices: [{ InvoiceID: zero }] }).createInvoice("c", "b", "t", i, "k")).toMatchObject({ kind: "no_answer" });
    expect(await wr(200, {}).invoicesByNumber("c", "b", "t", "NC-1")).toMatchObject({ kind: "no_answer" }); // unreadable, never "none"
    expect(await wr(401, {}).contactsByName("c", "b", "t", "A")).toMatchObject({ kind: "auth" });
  });
  it("sends one DRAFT with the key, and reads ids, dates and lists", async () => {
    const seen: J[] = [];
    const r = await wr(200, { Invoices: [{ InvoiceID: "9af78df8-8b62-4a8a-8e5f-ed79a37aca7d", InvoiceNumber: "NC-1", Status: "DRAFT", Contact: { ContactID: "c1" }, CurrencyCode: "KWD", Total: 30.86, DateString: "2026-12-01T00:00:00", DueDateString: "2026-12-31T00:00:00" }] }, seen).createInvoice("c", "b", "t", i, "key-1");
    expect(r).toMatchObject({ kind: "ok", value: { status: "DRAFT", total: "30.86", date: "2026-12-01", contactId: "c1" } });
    expect(seen[0]).toMatchObject({ method: "PUT", endpoint: expect.stringMatching(/\/Invoices\?SummarizeErrors=false&unitdp=4$/), body: { Invoices: [{ Type: "ACCREC", Status: "DRAFT", LineAmountTypes: "Exclusive", LineItems: [{ Quantity: 2.5, UnitAmount: 12.345 }] }] } });
    expect(seen[0].parameters).toContainEqual({ name: "Idempotency-Key", value: "key-1", type: "header", in: "header" });
    const list = [{ InvoiceID: "a1", InvoiceNumber: "nc-1", Type: "ACCREC", Status: "DRAFT" }, { InvoiceID: "a2", InvoiceNumber: "NC-1", Type: "ACCREC", Status: "DELETED" }, { InvoiceID: "a3", InvoiceNumber: "NC-1", Type: "ACCPAY", Status: "AUTHORISED" }, { InvoiceID: "a4", InvoiceNumber: "NC-10", Type: "ACCREC", Status: "DRAFT" }];
    expect((await wr(200, { Invoices: list }).invoicesByNumber("c", "b", "t", "NC-1") as J).value.map((x: J) => x.id)).toEqual(["a1"]);
  });
});
