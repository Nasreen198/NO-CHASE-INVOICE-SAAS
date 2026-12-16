/**
 * Task 8: the promises log (GET /promises, the Promises page).
 * Every promise to pay in the business on one list: open (upcoming, date passed, grace over), kept, broken, replaced.
 * Read-only, money per currency, one business only.
 * TEST project only (apps/api/.env.test), synthetic data, FakeEmail (nothing can reach a real inbox).
 * Run: npx vitest run test/task08-promises.test.ts --reporter=verbose
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail } from "../src/email.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

type U = Awaited<ReturnType<typeof createUser>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
let admin: U, viewer: U, other: U;
let biz = "";
let today = "";
const email = new FakeEmail();
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const call = (u: U, method: "GET" | "POST", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const one = async <T = J>(sql: string, p: unknown[]) => (await owner.query(sql, p)).rows[0] as T;
const inv = async (n: string) => (await one<{ id: string }>("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).id;
const day = async (n: number) => (await one<{ d: string }>(`select ((now() at time zone 'UTC')::date + $1::int)::text d`, [n])).d;
const list = async (q = "", u: U = admin) => { const r = await call(u, "GET", `/promises${q}`); expect(r.statusCode, r.body).toBe(200); return r.json() as J; };
const row = (l: J, n: string) => (l.promises as J[]).filter((p) => p.invoice_number === n);

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000,
    email: { provider: email, allowlist: [], dailyLimit: 1_000_000 } });
  await app.ready();
  [admin, viewer, other] = await Promise.all([createUser("t8p-admin"), createUser("t8p-viewer"), createUser("t8p-other")]);
  const b = await call(admin, "POST", "/businesses", { name: "Harbour Design", time_zone: "UTC", home_currency: "USD", reply_to_email: "accounts@harbour.example.com" });
  expect(b.statusCode, b.body).toBe(201);
  biz = b.json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'viewer')", [viewer.id, biz]);
  today = await day(0);
  const due = await day(-20);
  const csv = [HEAD,
    `TP-ANCHOR,Anchor,AP,ap@anchor.example.com,USD,1000.00,,${due},,,`,
    `TP-BUOY,Buoy,AP,ap@buoy.example.com,INR,50000.00,,${due},,,`,
    `TP-CREST,Crest,AP,ap@crest.example.com,USD,400.00,,${due},,,`,
    `TP-DOCK,Dock,AP,ap@dock.example.com,USD,700.00,,${due},,,`].join("\n");
  const p = await call(admin, "POST", "/imports/invoices", { csv });
  expect(p.json().errors ?? []).toEqual([]);
  expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
  expect((await call(admin, "POST", "/payments/up-to-date", {})).statusCode).toBe(200);
  // a second business with its own promise: it must never show here
  const ob = await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD", reply_to_email: "ap@otherco.example.com" });
  expect(ob.statusCode, ob.body).toBe(201);
  const oc = await call(other, "POST", "/imports/invoices", { csv: [HEAD, `TP-OTHER,Stranger,AP,ap@stranger.example.com,USD,999.00,,${due},,,`].join("\n") });
  await call(other, "POST", `/imports/${oc.json().batch_id}/commit`, {});
  const oid = (await one<{ id: string }>("select id from invoices where business_id = $1 and invoice_number = 'TP-OTHER'", [ob.json().business.id])).id;
  expect((await call(other, "POST", `/invoices/${oid}/promises`, { date: await day(3), amount: "100.00" })).statusCode).toBe(201);
});
afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

describe("Task 8 / promises log", () => {
  it("TP-01 lists every open promise with client, invoice, amount and date; open totals stay per currency", async () => {
    expect((await call(admin, "POST", `/invoices/${await inv("TP-ANCHOR")}/promises`, { date: await day(5), amount: "300.00", channel: "phone" })).statusCode).toBe(201);
    expect((await call(admin, "POST", `/invoices/${await inv("TP-BUOY")}/promises`, { date: await day(2) })).statusCode).toBe(201); // no amount: the whole balance
    const l = await list();
    expect(l.counts).toEqual({ open: 2, kept: 0, broken: 0, cancelled: 0 });
    expect(row(l, "TP-ANCHOR")[0]).toMatchObject({ status: "open", timing: "upcoming", amount_minor: "30000", currency: "USD", customer_name: "Anchor", channel: "phone" });
    expect(row(l, "TP-ANCHOR")[0].recorded_by_email).toBe(admin.email);
    expect(row(l, "TP-ANCHOR")[0].recorded_on).toBe(today); // the business's own day (UTC here), not the server's
    expect(row(l, "TP-BUOY")[0]).toMatchObject({ status: "open", amount_minor: null, balance_minor: "5000000", currency: "INR" });
    console.log(`[task08-promises] open per currency: ${JSON.stringify(l.open_by_currency.map((c: J) => [c.currency, c.amount_minor, c.promises]))}`);
    expect(l.open_by_currency).toEqual([
      { currency: "INR", currency_exponent: 2, amount_minor: "5000000", promises: 1 },
      { currency: "USD", currency_exponent: 2, amount_minor: "30000", promises: 1 },
    ]);
    // open promises come first, the soonest date first
    expect((l.promises as J[]).map((p) => p.invoice_number)).toEqual(["TP-BUOY", "TP-ANCHOR"]);
  });

  it("TP-02 a payment closes the promise as kept, and it stays on the log", async () => {
    expect((await call(admin, "POST", `/invoices/${await inv("TP-CREST")}/promises`, { date: await day(1), amount: "400.00" })).statusCode).toBe(201);
    const p = await call(admin, "POST", `/invoices/${await inv("TP-CREST")}/payments`, { amount: "400.00", currency: "USD", paid_on: today, reference: "TP-C" });
    expect(p.statusCode, p.body).toBe(201);
    const l = await list();
    expect(row(l, "TP-CREST")[0]).toMatchObject({ status: "kept", timing: null });
    expect(l.counts.kept).toBe(1);
  });

  it("TP-03 a promise past its date plus the grace days shows 'grace over', then the daily check saves it as broken", async () => {
    // recorded earlier (the API only takes today or later, so the past date is set up directly)
    await owner.query("insert into promises (business_id, invoice_id, promised_date, amount_minor) values ($1, $2, $3, 70000)", [biz, await inv("TP-DOCK"), await day(-10)]);
    const before = await list();
    expect(before.grace_days).toBe(3);
    expect(row(before, "TP-DOCK")[0]).toMatchObject({ status: "open", timing: "past_grace", grace_until: await day(-7) });
    const r = await call(admin, "POST", "/jobs/daily/run", {});
    expect(r.statusCode, r.body).toBe(200);
    const after = await list();
    console.log(`[task08-promises] TP-DOCK after the daily check: ${row(after, "TP-DOCK")[0].status}`);
    expect(row(after, "TP-DOCK")[0]).toMatchObject({ status: "broken", timing: null });
    expect(after.counts).toMatchObject({ broken: 1 });
    expect(email.sent.length).toBe(0); // the daily check sent nothing
  });

  it("TP-04 a new promise on the same invoice replaces the old one; both stay on the log", async () => {
    expect((await call(admin, "POST", `/invoices/${await inv("TP-ANCHOR")}/promises`, { date: await day(9), amount: "500.00" })).statusCode).toBe(201);
    const l = await list();
    expect(row(l, "TP-ANCHOR").map((p: J) => [p.status, p.amount_minor]).sort()).toEqual([["cancelled", "30000"], ["open", "50000"]]);
    expect(l.counts).toEqual({ open: 2, kept: 1, broken: 1, cancelled: 1 });
  });

  it("TP-05 filters: by status and by client; a wrong value is refused", async () => {
    const open = await list("?status=open");
    expect((open.promises as J[]).every((p) => p.status === "open")).toBe(true);
    expect(open.promises).toHaveLength(2);
    expect((await list("?status=broken")).promises.map((p: J) => p.invoice_number)).toEqual(["TP-DOCK"]);
    const anchor = (await one<{ customer_id: string }>("select customer_id from invoices where id = $1", [await inv("TP-ANCHOR")])).customer_id;
    const byClient = await list(`?customer=${anchor}`);
    expect(new Set((byClient.promises as J[]).map((p) => p.invoice_number))).toEqual(new Set(["TP-ANCHOR"]));
    expect(byClient.counts).toEqual({ open: 1, kept: 0, broken: 0, cancelled: 1 });
    const bad = await call(admin, "GET", "/promises?status=paid");
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("validation_failed");
    expect((await call(admin, "GET", "/promises?customer=not-an-id")).statusCode).toBe(400);
  });

  it("TP-06 a Viewer can read the log; another business sees none of these promises and this one sees none of theirs", async () => {
    const v = await list("", viewer);
    expect(v.promises).toHaveLength(5);
    const mine = await list();
    expect((mine.promises as J[]).some((p) => p.invoice_number === "TP-OTHER")).toBe(false);
    const theirs = await list("", other);
    expect((theirs.promises as J[]).map((p) => p.invoice_number)).toEqual(["TP-OTHER"]);
  });

  it("TP-07 reading the log changes nothing: no audit entry, no promise or draft changed", async () => {
    const snap = async () => ({
      audit: (await one<{ n: number }>("select count(*)::int n from audit_events where business_id = $1", [biz])).n,
      promises: (await owner.query("select id, status::text from promises where business_id = $1 order by id", [biz])).rows,
      reminders: (await owner.query("select id, status::text from reminders where business_id = $1 order by id", [biz])).rows,
    });
    const before = await snap();
    await list(); await list("?status=open"); await list("", viewer);
    expect(await snap()).toEqual(before);
  });
});
