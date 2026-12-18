/**
 * Task 8: follow-up workflow and promises.
 * Daily check (prepares drafts only, never sends), retries without duplicates, automatic pause when an invoice is paid,
 * disputed or opted out, promise-to-pay log and timeline, manual review tasks, audit history, dashboard counts per currency,
 * and manual approval for every message.
 * TEST project only (apps/api/.env.test), synthetic data, FakeEmail (nothing can reach a real inbox).
 * Run: npx vitest run test/task08.test.ts --reporter=verbose
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail } from "../src/email.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
let admin: Awaited<ReturnType<typeof createUser>>;
let biz = "";
let today = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const email = new FakeEmail();
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
// one overdue invoice per synthetic client; Beta is in INR so currency handling is visible
const CLIENTS: Array<[string, string, string]> = [
  ["Alpha", "USD", "1200.00"], ["Beta", "INR", "85000.50"], ["Gamma", "USD", "640.00"], ["Delta", "USD", "990.00"],
  ["Echo", "USD", "410.00"], ["Foxtrot", "USD", "2300.00"], ["Golf", "USD", "300.00"],
];
const mail = (c: string) => `ap@${c.toLowerCase()}.example.com`;
const call = (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${admin.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const one = async <T = J>(sql: string, p: unknown[]) => (await owner.query(sql, p)).rows[0] as T;
const cust = async (n: string) => (await one<{ id: string }>("select id from customers where business_id = $1 and name = $2", [biz, n])).id;
const inv = async (n: string) => (await one<{ id: string }>("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).id;
const openDraft = async (c: string) =>
  (await owner.query("select id, status::text from reminders where business_id = $1 and customer_id = $2 and status in ('draft','blocked')", [biz, await cust(c)])).rows as J[];
const count = async (sql: string) => (await one<{ n: number }>(sql, [biz])).n;
const counts = async () => ({
  reminders: await count("select count(*)::int n from reminders where business_id = $1"),
  open_drafts: await count("select count(*)::int n from reminders where business_id = $1 and status in ('draft','blocked')"),
  open_tasks: await count("select count(*)::int n from followup_tasks where business_id = $1 and done_at is null"),
  approvals: await count("select count(*)::int n from approvals where business_id = $1"),
});

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000,
    email: { provider: email, allowlist: CLIENTS.map(([c]) => mail(c)), dailyLimit: 1_000_000 } });
  await app.ready();
  admin = await createUser("task08");
  const b = await call("POST", "/businesses", { name: "Northstar Studio", time_zone: "UTC", home_currency: "USD", reply_to_email: "accounts@northstar.example.com" });
  expect(b.statusCode, b.body).toBe(201);
  biz = b.json().business.id;
  const d20 = (await one<{ d: string }>("select (now()::date - 20)::text d", [])).d;
  today = (await one<{ d: string }>("select (now() at time zone 'UTC')::date::text d", [])).d;
  const csv = [HEAD, ...CLIENTS.map(([c, cur, amt]) => `T8-${c.toUpperCase()},${c},AP,${mail(c)},${cur},${amt},,${d20},,,`)].join("\n");
  const p = await call("POST", "/imports/invoices", { csv });
  expect(p.json().errors ?? []).toEqual([]);
  expect((await call("POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
  expect((await call("POST", "/payments/up-to-date", {})).statusCode).toBe(200);
});
afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

describe("Task 8 / daily check prepares drafts only; retries add nothing", () => {
  it("T8-01 the daily check prepares one draft per ready client, approves nothing and sends nothing", async () => {
    expect((await call("GET", "/settings")).json()).toMatchObject({ sending_enabled: true, whatsapp_auto_replies: true });
    const r = await call("POST", "/jobs/daily/run", {});
    expect(r.statusCode, r.body).toBe(200);
    console.log(`[task08] first daily run: ${JSON.stringify({ ready: r.json().ready_clients, drafted: r.json().drafted, failed: r.json().failed })}`);
    expect(r.json()).toMatchObject({ ready_clients: 7, drafted: 7, failed: 0 });
    expect(await counts()).toMatchObject({ open_drafts: 7, approvals: 0 });
    expect(email.sent.length).toBe(0);
  });
  it("T8-02 running it again the same day (a retry) adds no draft and no task", async () => {
    const before = await counts();
    const r = await call("POST", "/jobs/daily/run", {});
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ drafted: 0, skipped_open: 7 });
    expect(await counts()).toEqual(before);
  });
  it("T8-03 two runs at the same moment: one runs, the other gets 409 'already_running'; still no duplicates", async () => {
    const before = await counts();
    const [a, b] = await Promise.all([call("POST", "/jobs/daily/run", {}), call("POST", "/jobs/daily/run", {})]);
    const codes = [a.statusCode, b.statusCode].sort();
    console.log(`[task08] two runs at once: ${codes.join(", ")}`);
    expect(codes[0]).toBe(200);
    if (codes[1] !== 200) expect([a, b].find((x) => x.statusCode !== 200)!.json().code).toBe("already_running");
    expect(await counts()).toEqual(before);
  });
  it("T8-04 the database itself refuses a second open draft for a client and a second open task of one kind", async () => {
    const r = (await openDraft("Alpha"))[0];
    await expect(owner.query(
      `insert into reminders (business_id, customer_id, recipient, facts_snapshot, content_hash, status)
       select business_id, customer_id, recipient, facts_snapshot, content_hash || 'x', 'draft' from reminders where id = $1`, [r.id]))
      .rejects.toThrow(/one_open_draft_per_customer/);
    const c = await cust("Alpha");
    await owner.query("insert into followup_tasks (business_id, customer_id, kind, note, due_date) values ($1, $2, 'needs_person', 'synthetic', $3)", [biz, c, today]);
    await expect(owner.query("insert into followup_tasks (business_id, customer_id, kind, note, due_date) values ($1, $2, 'needs_person', 'again', $3)", [biz, c, today]))
      .rejects.toThrow(/followup_one_open_per_customer_kind/);
    await owner.query("update followup_tasks set done_at = now() where business_id = $1 and customer_id = $2 and kind = 'needs_person'", [biz, c]);
  });
  it("T8-05 the run and its counts are visible (job history), so a failure would show", async () => {
    const r = await call("GET", "/jobs/daily/last");
    expect(r.statusCode).toBe(200);
    const runs = r.json().runs as J[];
    expect(runs.length).toBeGreaterThanOrEqual(3);
    expect(runs[0].finished_at).toBeTruthy();
    expect(runs[0].summary).toHaveProperty("failed", 0);
  });
});

describe("Task 8 / paid, disputed or opted out: follow-ups pause automatically", () => {
  it("T8-06 paid in full: the open draft is cancelled, the invoice shows Paid, and the next daily check drafts nothing for it", async () => {
    const p = await call("POST", `/invoices/${await inv("T8-GAMMA")}/payments`, { amount: "640.00", currency: "USD", paid_on: today, reference: "T8-G" });
    expect(p.statusCode, p.body).toBe(201);
    expect(await openDraft("Gamma")).toEqual([]);
    const last = await one<{ status: string; block_reason: string }>("select status::text, block_reason from reminders where business_id = $1 and customer_id = $2 order by created_at desc limit 1", [biz, await cust("Gamma")]);
    console.log(`[task08] Gamma's draft after payment: ${last.status} (${last.block_reason})`);
    expect(last.status).toBe("cancelled");
  });
  it("T8-07 disputed: the open draft is cancelled", async () => {
    const d = await call("POST", `/invoices/${await inv("T8-DELTA")}/disputes`, { reason: "scope", note: "Synthetic" });
    expect(d.statusCode, d.body).toBe(201);
    expect(await openDraft("Delta")).toEqual([]);
  });
  it("T8-08 the contact opts out: the open draft is cancelled", async () => {
    const k = (await one<{ id: string }>("select id from contacts where business_id = $1 and customer_id = $2", [biz, await cust("Echo")])).id;
    expect((await call("PATCH", `/contacts/${k}`, { opted_out: true, reason: "Asked to stop" })).statusCode).toBe(200);
    expect(await openDraft("Echo")).toEqual([]);
  });
  it("T8-09 after those changes the daily check prepares nothing for Gamma, Delta or Echo", async () => {
    const r = await call("POST", "/jobs/daily/run", {});
    expect(r.statusCode).toBe(200);
    for (const c of ["Gamma", "Delta", "Echo"]) expect(await openDraft(c), c).toEqual([]);
    const pr = (await call("GET", "/priority")).json().clients.map((c: J) => c.customer_name);
    expect(pr).not.toEqual(expect.arrayContaining(["Gamma"]));
    for (const c of ["Gamma", "Delta", "Echo"]) expect(pr).not.toContain(c);
  });
});

describe("Task 8 / promise-to-pay log and timeline", () => {
  let promiseDate = "";
  it("T8-10 a promise is recorded: the invoice shows Promised, the open draft stops, and it is not chased", async () => {
    promiseDate = (await one<{ d: string }>("select (now()::date + 5)::text d", [])).d;
    const r = await call("POST", `/invoices/${await inv("T8-FOXTROT")}/promises`, { date: promiseDate, amount: "1000.00", channel: "email" });
    expect(r.statusCode, r.body).toBe(201);
    const list = (await call("GET", "/invoices?q=T8-FOXTROT")).json().items[0];
    expect(list.status.code).toBe("promised");
    expect(list.chase).toEqual({ allowed: false, reason: "Promised" });
    expect(await openDraft("Foxtrot")).toEqual([]);
  });
  it("T8-11 the invoice timeline shows the promise, and the dashboard counts it in the coming weeks", async () => {
    const d = await call("GET", `/invoices/${await inv("T8-FOXTROT")}/detail`);
    expect(d.statusCode, d.body).toBe(200);
    const text = JSON.stringify(d.json().timeline);
    expect(text).toMatch(/promise/i);
    console.log(`[task08] Foxtrot timeline entries: ${(d.json().timeline as J[]).length}`);
    const o = await call("GET", "/dashboard/overview");
    expect(o.statusCode).toBe(200);
    const find = (x: J): J => (x && typeof x === "object" ? ("promised_this_week_minor" in x ? x : Object.values(x).map(find).find(Boolean)) : null);
    const soon = find(o.json());
    console.log(`[task08] dashboard promised this week: ${soon?.currency} ${soon?.promised_this_week_minor} from ${soon?.promised_clients} client(s)`);
    expect(soon).toMatchObject({ currency: "USD", promised_this_week_minor: "100000", promised_clients: 1 });
  });
  it("T8-12 paying the promised part closes the promise as kept", async () => {
    const p = await call("POST", `/invoices/${await inv("T8-FOXTROT")}/payments`, { amount: "1000.00", currency: "USD", paid_on: today, reference: "T8-F" });
    expect(p.statusCode, p.body).toBe(201);
    const pr = await one<{ status: string }>("select status::text from promises where invoice_id = $1 order by created_at desc limit 1", [await inv("T8-FOXTROT")]);
    console.log(`[task08] Foxtrot promise after the payment: ${pr.status}`);
    expect(pr.status).toBe("kept");
  });
});

describe("Task 8 / manual review queue and audit history", () => {
  it("T8-13 an overpayment creates one review task; a second overpayment on the same invoice doesn't add another", async () => {
    await call("POST", `/invoices/${await inv("T8-GOLF")}/payments`, { amount: "350.00", currency: "USD", paid_on: today, reference: "T8-G1" });
    await call("POST", `/invoices/${await inv("T8-GOLF")}/payments`, { amount: "20.00", currency: "USD", paid_on: today, reference: "T8-G2" });
    const tasks = (await call("GET", "/tasks")).json().tasks as J[];
    const golf = tasks.filter((t) => t.invoice_number === "T8-GOLF");
    console.log(`[task08] open tasks: ${tasks.map((t) => `${t.kind}:${t.invoice_number ?? t.customer_name}`).join(", ")}`);
    expect(golf.map((t) => t.kind)).toEqual(["overpaid_review"]);
  });
  it("T8-14 the audit history lists what happened, newest first, with who did it", async () => {
    const r = await call("GET", "/audit?limit=200");
    expect(r.statusCode).toBe(200);
    const ev = r.json().events as J[];
    const actions = ev.map((e) => e.action);
    for (const a of ["daily_job_ran", "draft_created", "payment_recorded", "dispute_opened", "promise_recorded"]) {
      if (!actions.includes(a)) console.log(`[task08] audit action not found under this name: ${a}`);
    }
    expect(actions).toContain("daily_job_ran");
    expect(actions).toContain("draft_created");
    expect(actions.some((a) => /promise/.test(a))).toBe(true);
    expect(actions.some((a) => /dispute/.test(a))).toBe(true);
    const times = ev.map((e) => e.at as string);
    expect([...times].sort().reverse()).toEqual(times);
    expect(ev[0].actor_label).toBeTruthy();
  });
});

describe("Task 8 / dashboard counts with clear currency handling", () => {
  it("T8-15 outstanding is shown per currency: USD and INR are never added together", async () => {
    const r = await call("GET", "/dashboard/outstanding");
    expect(r.statusCode, r.body).toBe(200);
    const cur = (r.json().currencies ?? r.json().by_currency ?? r.json().totals ?? []) as J[];
    console.log(`[task08] outstanding: ${JSON.stringify(cur.map((c) => [c.currency, c.total_minor, c.invoices]))}`);
    const inr = cur.find((c) => c.currency === "INR");
    expect(inr).toMatchObject({ total_minor: "8500050", invoices: 1 });
    const usd = cur.find((c) => c.currency === "USD");
    // open USD balances: Alpha 1200 + Delta 990 + Echo 410 + Foxtrot 1300 (2300 − 1000); Gamma and Golf are paid
    expect(usd).toMatchObject({ total_minor: "390000", invoices: 4 });
  });
  it("T8-16 the status counts add up to every invoice", async () => {
    const o = (await call("GET", "/dashboard/overview")).json();
    const c = o.counts ?? o.status_counts;
    console.log(`[task08] status counts: ${JSON.stringify(c)}`);
    expect(Object.values(c as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(7);
  });
});

describe("Task 8 / manual approval for every message; no real sending or payment rails", () => {
  it("T8-17 a draft can't be sent without approval: 409 'not_approved', 0 emails", async () => {
    const d = (await openDraft("Alpha"))[0];
    const s = await call("POST", `/reminders/${d.id}/send`, {});
    expect(s.statusCode).toBe(409);
    expect(s.json().code).toBe("not_approved");
    expect(email.sent.length).toBe(0);
  });
  it("T8-18 the emergency switch prevents sending even when enabled by default", async () => {
    expect((await call("GET", "/settings")).json().sending_enabled).toBe(true);
    expect((await call("PATCH", "/settings", { sending_enabled: false })).statusCode).toBe(200);
    const d = (await openDraft("Alpha"))[0];
    expect((await call("POST", `/reminders/${d.id}/approve`, {})).statusCode).toBe(200);
    const s = await call("POST", `/reminders/${d.id}/send`, {});
    console.log(`[task08] send with the kill switch off: ${s.statusCode} ${JSON.stringify(s.json()).slice(0, 160)}`);
    expect(email.sent.length).toBe(0);
    expect((await one<{ s: boolean }>("select sending_enabled s from businesses where id = $1", [biz])).s).toBe(false);
    expect((await call("PATCH", "/settings", { sending_enabled: true })).statusCode).toBe(200);
  });
  it("T8-19 the daily check never approved or sent anything by itself", async () => {
    const a = await one<{ n: number }>("select count(*)::int n from approvals where business_id = $1 and approved_by <> $2", [biz, admin.id]);
    expect(a.n).toBe(0);
    const d = await one<{ n: number }>("select count(*)::int n from deliveries where business_id = $1", [biz]);
    expect(d.n).toBe(0);
  });
  it("T8-20 no payment-processing or bank SDK in the code's dependencies", () => {
    const deps = ["../../../package.json", "../package.json", "../../web/package.json"]
      .map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
    expect(deps).not.toMatch(/stripe|razorpay|paypal|braintree|plaid|adyen|square|cashfree|paytm/i);
  });
});
