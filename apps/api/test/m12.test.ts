/**
 * Milestone 12 (D79, Nasreen 2026-12-10; Razeen to confirm): push approved payments to Xero.
 * TEST project only, synthetic data. Xero is a stand-in (FakeXeroWriter, with Xero's 6-minute idempotency cache):
 * nothing reaches Composio or Xero. Time moves by shifting the row's timestamps (as the owner), never by waiting.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { FakeBooks, type BookInvoice } from "../src/accounting.js";
import {
  FakePushConnector, FakeXeroWriter, PUSH_TIMING, markerOf, newIdempotencyKey, referenceFor, runPushJob, type ConfigWithPush,
} from "../src/accounting-push.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

/**
 * The deployed TEST server takes due jobs from the same queue every minute. With push switched on there (since 2026-12-14)
 * it raced these tests for their own payments (2026-12-16: 36 jobs taken, different tests failed each run). So a push job
 * queued here is checked as usual (the real call, rolled back), then queued with an hour's delay: that server never sees it.
 */
const holdJobs = () => owner.query("update pgmq.q_nochase_jobs set vt = now() + interval '1 hour' where message->>'name' = 'accounting_push' and message->>'business_id' = any($1)", [[biz, otherBiz]]);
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

const ORG = "c0ffee00-0000-4000-8000-00000000d3m0".slice(0, 36);
const X = (n: number) => `bbbbbbbb-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NUM = (n: number) => `INV-2${String(n).padStart(2, "0")}`;
const N = 16;

let app: FastifyInstance, off: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "";
const books = new FakeBooks();
books.orgId = ORG;
books.orgName = "Demo Company (Global)";
const w = new FakeXeroWriter();
const pc = new FakePushConnector();
pc.orgId = ORG;
const cfg: ConfigWithPush = { adapters: { xero: books }, appUrl: "https://app.example.com", push: { writer: w, connector: pc, timing: PUSH_TIMING, dailyCap: 100 } };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown, a: FastifyInstance = app) =>
  a.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const bookInv = (n: number, balance = "1000"): BookInvoice => ({
  id: X(n), number: NUM(n), customerId: "dddddddd-0000-4000-8000-000000000001", customerName: "Ridgeway University", email: "ap@ridgeway.example.com",
  currency: "USD", total: "1000", balance, issueDate: "2026-11-01", dueDate: "2026-12-31", voided: false,
});
const invoiceId = async (n: number) => (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, NUM(n)])).rows[0].id as string;
const pay = async (n: number, amount: string, reference?: string, kind?: string) => {
  const r = await call(member, "POST", `/invoices/${await invoiceId(n)}/payments`, { amount, currency: "USD", paid_on: "2026-12-01", ...(reference ? { reference } : {}), ...(kind ? { kind } : {}) });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().payment_id as string;
};
const prepare = async (paymentId: string, u: U = member) => call(u, "POST", "/accounting/push", { payment_ids: [paymentId] });
const prepared = async (paymentId: string) => { const r = await prepare(paymentId); expect(r.statusCode, r.body).toBe(201); return r.json().items[0].id as string; };
const approve = (id: string, u: U = admin) => call(u, "POST", `/accounting/push/${id}/approve`);
const job = async () => { const r = await runPushJob(cfg, db, biz); await holdJobs(); return r; };
const row = async (id: string) => (await owner.query("select * from accounting_push_items where id = $1", [id])).rows[0];
const creates = () => w.calls.filter((c) => c.op === "create").length;
/** moves a row's clock back (the key's first use, the last send, and makes it due now) */
const ago = async (id: string, minutes: number) => owner.query(
  `update accounting_push_items set key_first_used_at = key_first_used_at - make_interval(mins => $2), last_send_at = last_send_at - make_interval(mins => $2),
          next_attempt_at = now() - interval '1 second' where id = $1`, [id, minutes]);
const due = (id: string) => owner.query("update accounting_push_items set next_attempt_at = now() - interval '1 second' where id = $1", [id]);
/** prepare + approve one payment of `amount` on invoice n */
const approved = async (n: number, amount: string, reference?: string) => {
  const id = await prepared(await pay(n, amount, reference));
  const a = await approve(id);
  expect(a.statusCode, a.body).toBe(200);
  return id;
};

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  const base = { db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 };
  app = await buildApp({ ...base, accounting: cfg });
  off = await buildApp({ ...base, accounting: { adapters: { xero: books }, appUrl: "https://app.example.com" } });
  await Promise.all([app.ready(), off.ready()]);
  [admin, member, viewer, other] = (await Promise.all(["m12-admin", "m12-member", "m12-viewer", "m12-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Push Works", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Push Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  // Xero connected (read), its invoices pulled; the same invoices in the stand-in Xero
  expect((await call(admin, "POST", "/accounting/connect", { provider: "xero" })).statusCode).toBe(200);
  expect((await call(admin, "POST", "/accounting/connection/confirm")).json()).toMatchObject({ status: "connected", provider: "xero" });
  books.invoices = Array.from({ length: N }, (_, k) => bookInv(k + 1));
  books.invoices.push({ ...bookInv(90, "600") }); // 400 already paid in Xero: the pull records it as a sync payment
  for (let k = 40; k <= 49; k++) books.invoices.push(bookInv(k)); // for the audit-fix tests (V12)
  expect((await call(admin, "POST", "/accounting/sync")).json()).toMatchObject({ invoices_added: N + 11 });
  for (let k = 1; k <= N; k++) w.addInvoice(X(k), 1000);
  for (let k = 40; k <= 49; k++) w.addInvoice(X(k), 1000);
  w.addInvoice(X(90), 1000, { paid: 400 });
});
afterAll(async () => {
  await owner?.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = any($1)", [[biz, otherBiz]]).catch(() => undefined);
  await app?.close();
  await off?.close();
  await db?.end();
  await owner?.end();
});

// Some tests leave a push waiting on purpose (e.g. unknown, next try in 7 minutes). On a slow connection it could come due
// inside a later test and be sent there instead of that test's own payment: park what's left over.
beforeEach(async () => {
  await owner.query("update accounting_push_items set next_attempt_at = now() + interval '1 day' where business_id = $1 and status in ('approved', 'unknown', 'sending')", [biz]);
});

describe("helpers", () => {
  it("marker, reference and idempotency key", () => {
    expect(markerOf("AB12CD34")).toBe("NoChase P-AB12CD34");
    expect(referenceFor("AB12CD34", "BACS 991")).toBe("NoChase P-AB12CD34 · BACS 991");
    expect(referenceFor("AB12CD34", null)).toBe("NoChase P-AB12CD34");
    const k = newIdempotencyKey();
    expect(k).toMatch(/^[0-9a-f]{128}$/);
    expect(newIdempotencyKey()).not.toBe(k);
  });
});

describe("set-up and switches (M12-T13, T14)", () => {
  it("the server switch off: every push call answers 503 and the connection says push isn't available", async () => {
    for (const [m, u, b] of [["POST", "/accounting/push", { payment_ids: [X(1)] }], ["PUT", "/accounting/push/settings", { enabled: true }],
      ["GET", "/accounting/xero/accounts", undefined], ["POST", "/accounting/push/connect", undefined]] as const) {
      const r = await call(admin, m, u, b, off);
      expect(r.statusCode, u).toBe(503);
      expect(r.json().code).toBe("push_off");
    }
    expect((await call(admin, "GET", "/accounting/connection", undefined, off)).json().push).toMatchObject({ available: false, enabled: false, status: "none" });
    expect((await call(admin, "GET", "/accounting/connection")).json().push).toMatchObject({ available: true, enabled: false, status: "none" });
  });

  it("nothing can be prepared before an Admin sets up push; only an Admin sets it up", async () => {
    // push not live yet: gap fix A3 stands, the payment is recorded in Xero (Nasreen, 2026-12-15)
    const early = await call(member, "POST", `/invoices/${await invoiceId(16)}/payments`, { amount: "10.00", currency: "USD", paid_on: "2026-12-01" });
    expect(early.statusCode, early.body).toBe(400);
    expect(early.json().message).toContain("record the payment in Xero");
    // a payment recorded earlier (before Xero was connected) still can't be prepared
    const old = (await owner.query(
      `insert into payments (business_id, invoice_id, kind, amount_minor, currency, paid_on, source, recorded_by)
       select business_id, id, 'payment', 1000, currency, '2026-12-01', 'manual', $2 from invoices where id = $1 returning id`, [await invoiceId(16), member.id])).rows[0].id as string;
    expect((await prepare(old)).json().code).toBe("push_not_set_up");
    expect((await call(member, "POST", "/accounting/push/connect")).statusCode).toBe(403);
    const c = await call(admin, "POST", "/accounting/push/connect");
    expect(c.json().redirect_url).toMatch(/^https:\/\/connect\.composio\.dev\/xero-write\//);
    // a sign-in to another organisation is refused and removed
    pc.orgId = "another-org";
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json()).toMatchObject({ push_status: "failed" });
    expect(pc.disconnected).toHaveLength(1);
    expect(pc.kept).toHaveLength(1); // forgotten, not cancelled: cancelling in Xero would end the good sign-ins too (V14-26)
    // one sign-in reaching several companies: refused without the connected one, fine with it in any place (V14-25)
    pc.orgs = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
    await call(admin, "POST", "/accounting/push/connect");
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json()).toMatchObject({ push_status: "failed", org_name: "A, B" });
    pc.orgs = [{ id: "a", name: "A" }, { id: ORG, name: "Demo Company (Global)" }];
    await call(admin, "POST", "/accounting/push/connect");
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json()).toMatchObject({ push_status: "connected", org_name: "Demo Company (Global)" });
    pc.orgs = undefined; pc.orgId = ORG;
    await call(admin, "POST", "/accounting/push/connect");
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json()).toMatchObject({ push_status: "connected", org_name: "Demo Company (Global)" });
    expect(pc.kept).toEqual(pc.disconnected);
    // switching on needs a bank account; the accounts come from Xero; a made-up account is refused
    expect((await call(admin, "PUT", "/accounting/push/settings", { enabled: true })).json().code).toBe("push_not_ready");
    expect((await call(member, "GET", "/accounting/xero/accounts")).statusCode).toBe(403);
    expect((await call(admin, "GET", "/accounting/xero/accounts")).json().accounts).toEqual([{ id: "acc-bank-1", name: "Business Bank Account", code: "090", currency: null }]);
    expect((await call(admin, "PUT", "/accounting/push/settings", { account_id: "made-up" })).statusCode).toBe(400);
    expect((await call(member, "PUT", "/accounting/push/settings", { enabled: true, account_id: "acc-bank-1" })).statusCode).toBe(403);
    const s = await call(admin, "PUT", "/accounting/push/settings", { enabled: true, account_id: "acc-bank-1" });
    expect(s.json()).toEqual({ push_enabled: true, account_name: "Business Bank Account", account_currency: null });
    expect((await call(viewer, "GET", "/accounting/connection")).json().push).toMatchObject({ available: true, enabled: true, status: "connected", account_name: "Business Bank Account" });
    const audit = (await owner.query("select action from audit_events where business_id = $1 and entity = 'accounting' and action like 'push_%' order by at", [biz])).rows.map((x) => x.action);
    expect(audit).toEqual(["push_connect_started", "push_connect_failed", "push_connect_started", "push_connect_failed",
      "push_connect_started", "push_connected", "push_connect_started", "push_connected", "push_settings_changed"]);
  });

  it("A3 with push live: the form records on a Xero invoice; a CSV, or a server without the push flag, still refuses", async () => {
    const id = await invoiceId(16);
    const body = { amount: "3.00", currency: "USD", paid_on: "2026-12-01" };
    const noFlag = await call(member, "POST", `/invoices/${id}/payments`, body, off);
    expect(noFlag.statusCode, noFlag.body).toBe(400);
    expect(noFlag.json().message).toContain("record the payment in Xero");
    const csv = await call(member, "POST", "/imports/payments", { csv: `invoice_number,amount,currency,paid_on,reference\n${NUM(16)},3.00,USD,2026-12-01,C1` });
    expect(JSON.stringify(csv.json().errors)).toContain("comes from Xero");
    const ok = await call(member, "POST", `/invoices/${id}/payments`, body);
    expect(ok.statusCode, ok.body).toBe(201);
  });
});

describe("pushing a payment", () => {
  let first = "";
  it("M12-T01: prepare, approve, job: one PUT with the marker and a key; sent; audited; the job is queued by the approval", async () => {
    const paymentId = await pay(1, "400.00", "BACS 991");
    const cand = (await call(viewer, "GET", "/accounting/push/candidates")).json().candidates;
    expect(cand.find((c: J) => c.payment_id === paymentId)).toMatchObject({ invoice_number: NUM(1), amount: "400.00", currency: "USD", source: "manual", balance: "600.00" });
    const p = await prepare(paymentId);
    expect(p.statusCode).toBe(201);
    const item = p.json().items[0];
    expect(item).toMatchObject({ status: "waiting_approval", amount: "400.00", currency: "USD", paid_on: "2026-12-01", xero_seen: { amount_due: "1000.00" } });
    expect(item).not.toHaveProperty("idempotency_key");
    first = item.id;
    expect((await approve(first, member)).statusCode).toBe(403); // only an Admin approves (D79 #3)
    const before = Number((await owner.query("select count(*)::int n from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz])).rows[0].n);
    const a = await approve(first);
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json()).toMatchObject({ status: "approved", approved_by: admin.id });
    expect(Number((await owner.query("select count(*)::int n from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz])).rows[0].n)).toBe(before + 1);
    expect(await job()).toMatchObject({ processed: 1, sent: 1 });
    const r = await row(first);
    expect(r.status).toBe("sent");
    const made = w.payments.filter((x) => x.invoiceId === X(1));
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ amount: 400, date: "2026-12-01", reference: `NoChase P-${r.code} · BACS 991`, status: "AUTHORISED" });
    expect(r.external_id).toBe(made[0]!.id);
    expect(w.calls.filter((c) => c.op === "create")[0]!.key).toHaveLength(128);
    const audit = (await owner.query("select action, actor, after from audit_events where business_id = $1 and entity = 'accounting_push' and entity_id = $2 order by at", [biz, first])).rows;
    expect(audit.map((x) => x.action)).toEqual(["push_prepared", "push_approved", "push_sent"]);
    expect(audit[0]).toMatchObject({ actor: member.id, after: { invoice_number: NUM(1), amount: "400.00", currency: "USD" } });
    expect(audit[2].after).toMatchObject({ approved_by: admin.id, by: "push job", amount: "400.00", xero_payment_id: made[0]!.id });
    const list = (await call(viewer, "GET", "/accounting/push")).json();
    expect(list.items[0]).toMatchObject({ id: first, status: "sent", invoice_number: NUM(1), customer_name: "Ridgeway University", marker: `NoChase P-${r.code}` });
    expect(list.items[0].calls.map((c: J) => `${c.step}:${c.outcome}`)).toEqual(expect.arrayContaining(["send:ok", "check:ok", "lookup:ok"]));
  });

  it("M12-T02: prepare twice gives one row; approve twice at once approves once; two jobs at once send once", async () => {
    const sentAgain = await prepare((await row(first)).payment_id); // already sent: the same row comes back, nothing new
    expect(sentAgain.statusCode).toBe(200);
    expect(sentAgain.json()).toMatchObject({ created: 0, items: [{ id: first, status: "sent" }] });
    const paymentId = await pay(2, "100.00");
    const id = await prepared(paymentId);
    const again = await prepare(paymentId);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ created: 0, items: [{ id }] });
    const [a, b] = await Promise.all([approve(id), approve(id)]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const n = creates();
    const [j1, j2] = await Promise.all([job(), job()]);
    expect(j1.sent + j2.sent).toBe(1);
    expect(creates()).toBe(n + 1);
    expect(w.payments.filter((x) => x.invoiceId === X(2))).toHaveLength(1);
    expect((await job()).processed).toBe(0); // nothing left
  });

  it("M12-T03 / R02: a partial push; the next pull records nothing new and the balances match", async () => {
    books.invoices = books.invoices.map((i) => (i.id === X(1) ? { ...i, balance: "600" } : i.id === X(2) ? { ...i, balance: "900" } : i));
    const s = (await call(admin, "POST", "/accounting/sync")).json();
    expect(s.payments_recorded).toBe(0);
    expect(s.problems.filter((p: J) => p.ref === NUM(1) || p.ref === NUM(2))).toEqual([]);
    const b = (await owner.query("select b.balance_minor::text from invoice_balances b where b.invoice_id = $1", [await invoiceId(1)])).rows[0].balance_minor;
    expect(b).toBe("60000");
    expect(w.invoices.get(X(1))!.due).toBe(600);
  });

  it("M12-T23: the pull lists a possible duplicate on a pushed invoice and records no sync payment for it", async () => {
    books.invoices = books.invoices.map((i) => (i.id === X(1) ? { ...i, balance: "200" } : i)); // Xero shows 800 received, NoChase 400
    const s = (await call(admin, "POST", "/accounting/sync")).json();
    expect(s.payments_recorded).toBe(0);
    expect(s.problems).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "payment", ref: NUM(1), reason: expect.stringMatching(/^Possible duplicate payment in Xero/) })]));
    books.invoices = books.invoices.map((i) => (i.id === X(1) ? { ...i, balance: "600" } : i));
  });

  it("M12-T04: more than Xero's amount due is blocked before sending", async () => {
    w.addPayment(X(3), 700, "2026-11-20", "cheque"); // paid in Xero meanwhile: 300 due
    const id = await prepared(await pay(3, "500.00"));
    const n = creates();
    const a = await approve(id);
    expect(a.statusCode).toBe(409);
    expect(a.json()).toMatchObject({ code: "push_blocked" });
    expect(a.json().message).toMatch(/would overpay/);
    expect((await row(id)).status).toBe("blocked");
    expect(creates()).toBe(n);
  });
});

describe("uncertain outcomes (plan 4.6)", () => {
  it("M12-T05: the answer is lost after Xero made it: the same key within 5 minutes gets Xero's answer; one payment", async () => {
    const id = await approved(4, "250.00");
    w.sendPlan = ["lost"];
    expect(await job()).toMatchObject({ waiting: 1 });
    let r = await row(id);
    expect(r).toMatchObject({ status: "unknown", sends: 1 });
    expect((await call(admin, "POST", `/accounting/push/${id}/cancel`)).json().code).toBe("may_exist_in_xero"); // M12-T22
    const key = r.idempotency_key;
    await due(id);
    expect(await job()).toMatchObject({ sent: 1 });
    r = await row(id);
    expect(r.status).toBe("sent");
    expect(w.calls.filter((c) => c.op === "create").slice(-2).map((c) => c.key)).toEqual([key, key]);
    expect(w.payments.filter((x) => x.invoiceId === X(4))).toHaveLength(1);
  });

  it("M12-T05/T21: after the key expired, the look-up by invoice finds the marker (with the person's reference) and sends nothing", async () => {
    const id = await approved(5, "300.00", "BACS 991");
    w.sendPlan = ["lost"];
    await job();
    expect((await row(id)).status).toBe("unknown");
    await ago(id, 8);
    w.expireKeys();
    const n = creates();
    expect(await job()).toMatchObject({ sent: 1 });
    const r = await row(id);
    expect(r.status).toBe("sent");
    expect(creates()).toBe(n);
    const made = w.payments.filter((x) => x.invoiceId === X(5));
    expect(made).toHaveLength(1);
    expect(made[0]!.reference).toBe(`NoChase P-${r.code} · BACS 991`);
    expect(r.external_id).toBe(made[0]!.id);
    const audit = (await owner.query("select after from audit_events where entity_id = $1 and action = 'push_sent'", [id])).rows[0].after;
    expect(audit.found_by).toBe("marker");
  });

  it("M12-T24: the wait-out rule: no send before 7 minutes after the last; then a look-up, then one new key", async () => {
    const id = await approved(6, "100.00");
    w.sendPlan = ["timeout"]; // not made in Xero
    await job();
    const first = (await row(id)).idempotency_key;
    await ago(id, 6); // past the same-key window, inside the wait-out
    const n = creates();
    expect(await job()).toMatchObject({ waiting: 1 });
    expect(creates()).toBe(n);
    const r = await row(id);
    expect(r.status).toBe("unknown");
    expect(r.last_error).toMatch(/retry window/);
    expect(new Date(r.next_attempt_at).getTime()).toBeGreaterThan(Date.now());
    await ago(id, 2);
    w.expireKeys();
    expect(await job()).toMatchObject({ sent: 1 });
    expect(creates()).toBe(n + 1);
    const done = await row(id);
    expect(done.idempotency_key).not.toBe(first);
    expect(done.sends).toBe(2);
    expect(w.payments.filter((x) => x.invoiceId === X(6))).toHaveLength(1);
  });

  it("M12-T19: the marker payment was deleted in Xero: failed, never re-created", async () => {
    const id = await approved(7, "120.00");
    w.sendPlan = ["lost"];
    await job();
    w.deletePayment(w.payments.find((x) => x.invoiceId === X(7))!.id);
    await ago(id, 8);
    w.expireKeys();
    const n = creates();
    expect(await job()).toMatchObject({ failed: 1 });
    const r = await row(id);
    expect(r.status).toBe("failed");
    expect(r.last_error).toMatch(/^Deleted in Xero/);
    expect(creates()).toBe(n);
    expect((await call(admin, "POST", `/accounting/push/${id}/cancel`)).json().code).toBe("may_exist_in_xero"); // M12-T22
  });

  it("M12-T20: an unreadable look-up stays unknown; nothing is sent", async () => {
    const id = await approved(8, "80.00");
    w.sendPlan = ["timeout"];
    await job();
    await ago(id, 8);
    w.lookupPlan = ["unreadable"];
    const n = creates();
    expect(await job()).toMatchObject({ waiting: 1 });
    expect(creates()).toBe(n);
    const r = await row(id);
    expect(r.status).toBe("unknown");
    expect(r.last_error).toMatch(/couldn't be read/);
    const calls = (await owner.query("select step, outcome from accounting_push_attempts where item_id = $1 order by id", [id])).rows;
    expect(calls.at(-1)).toEqual({ step: "lookup", outcome: "no_answer" });
  });

  it("M12-T11: a stopped worker's 'sending' row becomes unknown and Xero is checked before any send", async () => {
    const id = await approved(9, "90.00");
    await owner.query(`update accounting_push_items set status = 'sending', sends = 1, idempotency_key = 'k-stopped', key_first_used_at = now() - interval '11 minutes',
                         last_send_at = now() - interval '11 minutes', updated_at = now() - interval '11 minutes' where id = $1`, [id]);
    const before = w.calls.length;
    expect(await job()).toMatchObject({ sent: 1 });
    const ops = w.calls.slice(before).map((c) => c.op);
    expect(ops[0]).toBe("lookup"); // looked first
    expect(ops.filter((o) => o === "create")).toHaveLength(1);
    expect(w.payments.filter((x) => x.invoiceId === X(9))).toHaveLength(1);
  });
});

describe("refusals, limits and changes in Xero", () => {
  it("M12-T06: Xero refuses (locked period): failed, no automatic retry; Retry needs a new approval", async () => {
    const id = await approved(10, "50.00");
    w.sendPlan = ["400lock"];
    expect(await job()).toMatchObject({ failed: 1 });
    let r = await row(id);
    expect(r.last_error).toMatch(/period lock date/);
    expect(r.sends).toBe(0); // a clear refusal made nothing in Xero, so it can still be cancelled
    expect((await job()).processed).toBe(0);
    expect((await call(member, "POST", `/accounting/push/${id}/retry`)).statusCode).toBe(403);
    const t = await call(admin, "POST", `/accounting/push/${id}/retry`);
    expect(t.json()).toMatchObject({ status: "waiting_approval", approved_by: null });
    expect((await approve(id)).statusCode).toBe(200);
    expect(await job()).toMatchObject({ sent: 1 });
    r = await row(id);
    expect(r.status).toBe("sent");
  });

  it("M12-T07: Xero refuses the connection: the row waits, push is marked for reconnecting; after reconnecting it is sent once", async () => {
    const id = await approved(11, "60.00");
    w.sendPlan = ["401"];
    await job();
    expect(await row(id)).toMatchObject({ status: "approved", sends: 0 });
    expect((await call(admin, "GET", "/accounting/connection")).json().push.status).toBe("failed");
    const n = w.calls.length;
    expect((await job()).processed).toBe(0);
    expect(w.calls.length).toBe(n); // no calls while it needs reconnecting
    expect((await call(admin, "POST", "/accounting/push/connect/confirm")).json().push_status).toBe("connected");
    await due(id);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(w.payments.filter((x) => x.invoiceId === X(11))).toHaveLength(1);
  });

  it("M12-T08: rate limits: not before Retry-After; the daily limit waits and says so; sent once", async () => {
    const id = await approved(12, "70.00");
    w.sendPlan = ["429"];
    await job();
    let r = await row(id);
    expect(r).toMatchObject({ status: "approved", sends: 0 });
    const wait = new Date(r.next_attempt_at).getTime() - Date.now();
    expect(wait).toBeGreaterThan(20_000);
    expect(wait).toBeLessThan(31_000);
    expect((await job()).processed).toBe(0);
    await due(id);
    w.sendPlan = ["429day"];
    await job();
    r = await row(id);
    expect(r.last_error).toMatch(/daily limit/);
    expect(new Date(r.next_attempt_at).getTime() - Date.now()).toBeGreaterThan(3_000_000);
    await due(id);
    expect(await job()).toMatchObject({ sent: 1 });
    expect(w.payments.filter((x) => x.invoiceId === X(12))).toHaveLength(1);
    const outcomes = (await owner.query("select outcome from accounting_push_attempts where item_id = $1 and step = 'send' order by id", [id])).rows.map((x) => x.outcome);
    expect(outcomes).toEqual(["rate_limited", "rate_limited", "ok"]);
  });

  it("M12-T09: changed in Xero after it was prepared: blocked; Retry takes a new picture; then it sends", async () => {
    const id = await prepared(await pay(13, "40.00"));
    w.touch(X(13));
    const a = await approve(id);
    expect(a.json().message).toMatch(/Changed in Xero since this was prepared/);
    expect((await call(admin, "POST", `/accounting/push/${id}/retry`)).statusCode).toBe(200);
    expect((await approve(id)).statusCode).toBe(200);
    await job(); // (a row an earlier test left waiting may be due too: only this row is checked)
    expect((await row(id)).status).toBe("sent");
    // voided in Xero: blocked, then cancelled (nothing was ever sent)
    const v = await prepared(await pay(14, "40.00"));
    w.invoices.get(X(14))!.status = "VOIDED";
    expect((await approve(v)).json().message).toMatch(/voided in Xero/);
    expect((await call(member, "POST", `/accounting/push/${v}/cancel`)).json()).toEqual({ id: v, status: "cancelled" }); // who prepared it
  });

  it("M12-T10: the same payment typed into Xero by hand: blocked; Mark as already in Xero links it; nothing sent", async () => {
    const handTyped = w.addPayment(X(15), 45, "2026-12-01", "typed by hand");
    const id = await prepared(await pay(15, "45.00"));
    const n = creates();
    expect((await approve(id)).json().message).toMatch(/may already have this payment/);
    expect((await call(member, "POST", `/accounting/push/${id}/mark-in-xero`)).statusCode).toBe(403);
    const m = await call(admin, "POST", `/accounting/push/${id}/mark-in-xero`);
    expect(m.json()).toMatchObject({ status: "sent", xero_payment_id: handTyped });
    expect(creates()).toBe(n);
  });

  it("M12-T14: switched off after approval: it waits, and continues when switched on", async () => {
    const id = await approved(16, "30.00");
    await call(admin, "PUT", "/accounting/push/settings", { enabled: false });
    const n = w.calls.length;
    expect((await job()).processed).toBe(0);
    expect(w.calls.length).toBe(n);
    expect((await row(id)).last_error).toMatch(/switched off/);
    expect((await approve(id)).statusCode).toBe(409);
    await call(admin, "PUT", "/accounting/push/settings", { enabled: true });
    expect(await job()).toMatchObject({ sent: 1 });
  });

  it("M12-T16: a push waits while a pull runs", async () => {
    const id2 = await prepared(await pay(13, "5.00"));
    expect((await approve(id2)).statusCode).toBe(200);
    const run = (await owner.query("insert into sync_runs (business_id, provider, trigger, status) values ($1, 'xero', 'manual', 'running') returning id", [biz])).rows[0].id;
    const n = w.calls.length;
    expect((await job()).processed).toBe(0);
    expect(w.calls.length).toBe(n);
    await owner.query("update sync_runs set status = 'ok', finished_at = now() where id = $1", [run]);
    expect(await job()).toMatchObject({ sent: 1 });
  });

  it("M12-T17: the bank account's currency doesn't fit the invoice: blocked before sending", async () => {
    w.accounts = [{ id: "acc-gbp", name: "GBP Account", code: "091", currency: "GBP" }];
    await call(admin, "PUT", "/accounting/push/settings", { account_id: "acc-gbp" });
    const id = await prepared(await pay(13, "6.00"));
    expect((await approve(id)).json().message).toMatch(/bank account is in GBP/);
    w.accounts = [{ id: "acc-bank-1", name: "Business Bank Account", code: "090", currency: null }];
    expect((await call(admin, "PUT", "/accounting/push/settings", { account_id: "acc-bank-1" })).json().account_currency).toBeNull();
  });
});

describe("audit fixes (V12)", () => {
  const sync = async () => (await call(admin, "POST", "/accounting/sync")).json();
  const asAdmin = (sql: string, params: unknown[]) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql, params));
  const asMember = (sql: string, params: unknown[]) => withUser(db, { sub: member.id, role: "authenticated" }, (tx) => tx.query(sql, params));
  const queued = async () => Number((await owner.query("select count(*) from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz])).rows[0].count);

  it("V12-A01: a real payment entered in Xero on a pushed invoice is recorded; a push still on its way takes nothing back", async () => {
    await approved(40, "400.00");
    expect(await job()).toMatchObject({ sent: 1 });
    await prepared(await pay(41, "250.00")); // waiting for approval: not in Xero yet
    // Xero: 400 pushed + 100 the bookkeeper entered on INV-240; nothing yet on INV-241
    books.invoices = books.invoices.map((i) => (i.id === X(40) ? { ...i, balance: "500" } : i));
    const s = await sync();
    expect(s.problems.filter((p: J) => p.ref === NUM(40) || p.ref === NUM(41))).toEqual([]);
    const got = (await owner.query("select p.kind, p.amount_minor::text from payments p where p.invoice_id = $1 and p.source = 'sync'", [await invoiceId(40)])).rows;
    expect(got).toEqual([{ kind: "payment", amount_minor: "10000" }]);
    expect((await owner.query("select count(*)::int as n from payments where invoice_id = $1 and source = 'sync'", [await invoiceId(41)])).rows[0].n).toBe(0);
    // exactly the pushed amount more again is still listed as a possible duplicate
    books.invoices = books.invoices.map((i) => (i.id === X(40) ? { ...i, balance: "100" } : i));
    expect((await sync()).problems).toEqual(expect.arrayContaining([expect.objectContaining({ ref: NUM(40), reason: expect.stringMatching(/^Possible duplicate payment/) })]));
    books.invoices = books.invoices.map((i) => (i.id === X(40) ? { ...i, balance: "500" } : i));
  });

  it("V12-A02: switching push off while the job runs stops the next send at once", async () => {
    const a = await approved(42, "10.00");
    const b = await approved(43, "11.00");
    w.duringSend = [async () => { expect((await call(admin, "PUT", "/accounting/push/settings", { enabled: false })).statusCode).toBe(200); }];
    const n = creates();
    await job();
    expect(creates()).toBe(n + 1);
    expect((await row(a)).status).toBe("sent");
    expect((await row(b)).status).toBe("approved");
    await call(admin, "PUT", "/accounting/push/settings", { enabled: true });
    expect(await job()).toMatchObject({ sent: 1 });
  });

  it("V12-A03: a payment reversed, or an invoice voided, in NoChase after approval is never sent", async () => {
    const a = await approved(44, "500.00");
    await pay(44, "500.00", undefined, "reversal");
    const n = creates();
    expect(await job()).toMatchObject({ blocked: 1 });
    expect((await row(a)).last_error).toMatch(/reversed in NoChase/);
    const b = await approved(45, "50.00");
    await owner.query("update invoices set lifecycle = 'void' where id = $1", [await invoiceId(45)]);
    expect(await job()).toMatchObject({ blocked: 1 });
    expect((await row(b)).last_error).toMatch(/voided in NoChase/);
    expect(creates()).toBe(n);
    // a payment already reversed isn't offered and can't be prepared
    const p = await pay(46, "70.00");
    await pay(46, "70.00", undefined, "reversal");
    expect((await call(admin, "GET", "/accounting/push/candidates")).json().candidates.map((c: J) => c.payment_id)).not.toContain(p);
    expect((await prepare(p)).json().message).toMatch(/reversed in NoChase/);
  });

  it("V12-A06: a bank account changed after approval blocks the send", async () => {
    const id = await approved(47, "20.00");
    w.accounts = [...w.accounts, { id: "acc-bank-2", name: "Savings", code: "092", currency: null }];
    expect((await call(admin, "PUT", "/accounting/push/settings", { account_id: "acc-bank-2" })).statusCode).toBe(200);
    const n = creates();
    expect(await job()).toMatchObject({ blocked: 1 });
    expect((await row(id)).last_error).toMatch(/bank account changed/);
    expect(creates()).toBe(n);
    await call(admin, "PUT", "/accounting/push/settings", { account_id: "acc-bank-1" });
    w.accounts = w.accounts.filter((x) => x.id !== "acc-bank-2");
  });

  it("V12-A07: after 'Deleted in Xero', an Admin's Retry checks Xero and a new approval sends it once", async () => {
    const id = await approved(48, "120.00");
    w.sendPlan = ["lost"];
    await job();
    w.deletePayment(w.payments.find((x) => x.invoiceId === X(48))!.id);
    await ago(id, 8);
    w.expireKeys();
    expect(await job()).toMatchObject({ failed: 1 });
    const r = await call(admin, "POST", `/accounting/push/${id}/retry`);
    expect(r.statusCode, r.body).toBe(200);
    expect(await row(id)).toMatchObject({ status: "waiting_approval", sends: 0, idempotency_key: null });
    expect((await approve(id)).statusCode).toBe(200);
    const n = creates();
    expect(await job()).toMatchObject({ sent: 1 });
    expect(creates()).toBe(n + 1);
    expect(w.payments.filter((x) => x.invoiceId === X(48) && x.status !== "DELETED")).toHaveLength(1);
  });

  it("V12-A08: the job doesn't queue itself while push can't send; one delayed job per business", async () => {
    await approved(49, "9.00");
    w.sendPlan = ["401"];
    await job(); // Xero refused the push sign-in: it waits for a reconnect
    const before = await queued();
    expect(await job()).toMatchObject({ processed: 0 });
    expect(await queued()).toBe(before);
    await owner.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_push' and message->>'business_id' = $1", [biz]);
    const first = (await asAdmin("select private.job_enqueue_later('accounting_push', 600) as id", [])).rows[0].id;
    const second = (await asAdmin("select private.job_enqueue_later('accounting_push', 900) as id", [])).rows[0].id;
    expect(first).not.toBeNull();
    expect(second).toBeNull();
    await owner.query("update accounting_connections set push_status = 'connected' where business_id = $1", [biz]);
    expect(await job()).toMatchObject({ sent: 1 });
  });

  it("V12-A10: the database refuses what the API never does", async () => {
    const someSent = (await owner.query("select id from accounting_push_items where business_id = $1 and status = 'sent' and sends > 0 limit 1", [biz])).rows[0].id;
    await expect(asAdmin("update accounting_push_items set sends = 0 where id = $1", [someSent])).rejects.toThrow(/sends count can't go down/);
    await expect(asAdmin("update accounting_push_items set approved_by = $2 where id = $1", [someSent, member.id])).rejects.toThrow(/approval can't be changed/);
    const mine = await prepared(await pay(41, "1.00"));
    // a member cancels only their own; an Admin's preparation is the Admin's
    const adminsP = (await call(admin, "POST", "/accounting/push", { payment_ids: [await pay(41, "2.00")] })).json().items[0].id;
    await expect(asMember("update accounting_push_items set status = 'cancelled' where id = $1", [adminsP])).rejects.toThrow(/only an Admin changes a push/);
    await expect(asMember("update accounting_push_items set last_error = 'x' where id = $1", [mine])).rejects.toThrow(/only an Admin changes a push/);
    await asMember("update accounting_push_items set status = 'cancelled' where id = $1", [mine]);
    expect((await row(mine)).status).toBe("cancelled");
    // the browser's role can't read the idempotency key
    const grants = (await owner.query(`select column_name from information_schema.column_privileges where table_schema = 'public' and table_name = 'accounting_push_items'
                                        and grantee = 'authenticated' and privilege_type = 'SELECT'`)).rows.map((x: J) => x.column_name);
    expect(grants).toContain("status");
    expect(grants).not.toContain("idempotency_key");
    expect(grants).not.toContain("claim_token");
  });

  it("V12-A11: Xero's last-changed time can't be read: blocked at approval", async () => {
    const id = await prepared(await pay(41, "3.00"));
    w.readPlan = ["nodate"];
    const a = await approve(id);
    expect(a.statusCode).toBe(409);
    expect(a.json().message).toMatch(/last-changed time couldn't be read/);
  });
});

describe("what is never pushed, and who may do what", () => {
  it("M12-T18: reversals, credit notes and payments that came from Xero aren't pushed", async () => {
    const rev = await pay(1, "10.00", undefined, "reversal");
    expect((await prepare(rev)).json().message).toMatch(/only payments are pushed/);
    const fromXero = (await owner.query("select p.id from payments p join invoices i on i.id = p.invoice_id where i.business_id = $1 and i.invoice_number = $2 and p.source = 'sync'", [biz, NUM(90)])).rows[0].id;
    expect((await prepare(fromXero)).json().message).toMatch(/came from Xero/);
    const cand = (await call(admin, "GET", "/accounting/push/candidates")).json().candidates.map((c: J) => c.payment_id);
    expect(cand).not.toContain(rev);
    expect(cand).not.toContain(fromXero);
  });

  it("M12-T13: Viewers can't prepare; another business sees and touches nothing", async () => {
    const p = await pay(13, "1.00");
    expect((await prepare(p, viewer)).statusCode).toBe(403);
    const mine = (await call(admin, "GET", "/accounting/push")).json().items;
    expect(mine.length).toBeGreaterThan(5);
    expect((await call(other, "GET", "/accounting/push")).json().items).toEqual([]);
    expect((await call(other, "POST", "/accounting/push", { payment_ids: [p] })).statusCode).toBe(409); // not connected there
    expect((await call(other, "POST", `/accounting/push/${mine[0].id}/cancel`)).statusCode).toBe(404);
    expect((await call(other, "POST", `/accounting/push/${mine[0].id}/approve`)).statusCode).toBe(409); // "Connect Xero first", before anything is read
  });

  it("M12-T12: the records are append-only and what was prepared can't change", async () => {
    const id = (await call(admin, "GET", "/accounting/push")).json().items.find((x: J) => x.status === "sent").id;
    const as = (sql: string, params: unknown[]) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql, params));
    await expect(as("update accounting_push_attempts set detail = 'x' where item_id = $1", [id])).rejects.toThrow(/permission denied/);
    await expect(as("delete from accounting_push_attempts where item_id = $1", [id])).rejects.toThrow(/permission denied/);
    await expect(as("delete from accounting_push_items where id = $1", [id])).rejects.toThrow(/permission denied/);
    await expect(as("update accounting_push_items set amount_minor = 1 where id = $1", [id])).rejects.toThrow(/permission denied/);
    await expect(as("update accounting_push_items set status = 'cancelled' where id = $1", [id])).rejects.toThrow(/can't be cancelled|can't change/);
    await expect(as("update accounting_push_items set status = 'approved' where id = $1", [id])).rejects.toThrow(/can't change from sent to approved/);
    // an Accounts team member can't approve even directly in the database
    const p = await prepared(await pay(13, "2.00"));
    await expect(withUser(db, { sub: member.id, role: "authenticated" }, (tx) => tx.query("update accounting_push_items set status = 'approved', approved_by = $2 where id = $1", [p, member.id])))
      .rejects.toThrow(/only an Admin (approves|changes a push)/);
    // nor prepare one in someone else's name
    await expect(withUser(db, { sub: member.id, role: "authenticated" }, (tx) => tx.query(
      `insert into accounting_push_items (business_id, provider, org_id, code, payment_id, invoice_id, external_invoice_id, amount_minor, currency, currency_exponent, paid_on, prepared_by)
       select business_id, provider, org_id, 'ZZZZZZZZ', payment_id, invoice_id, external_invoice_id, amount_minor, currency, currency_exponent, paid_on, $2 from accounting_push_items where id = $1`, [p, admin.id])))
      .rejects.toThrow(/row-level security|duplicate key/);
  });

  it("disconnecting Xero removes the push access and switches push off", async () => {
    const d = await call(admin, "DELETE", "/accounting/connection");
    expect(d.json()).toMatchObject({ status: "disconnected", revoke_failed: false });
    expect(pc.disconnected.length).toBeGreaterThanOrEqual(2);
    expect((await call(admin, "GET", "/accounting/connection")).json().push).toMatchObject({ enabled: false, status: "none" });
  });
});

describe("read only lists", () => {
  it("imported invoices and contacts", async () => {
    const inv = (await call(viewer, "GET", "/accounting/imported/invoices")).json().invoices;
    expect(inv.length).toBe(N + 11);
    expect(inv.find((x: J) => x.invoice_number === NUM(1))).toMatchObject({ provider: "xero", currency: "USD", total: "1000.00" });
    const c = (await call(viewer, "GET", "/accounting/imported/contacts")).json().contacts;
    expect(c).toEqual([expect.objectContaining({ name: "Ridgeway University", provider: "xero", invoices: N + 11 })]);
  });
});
