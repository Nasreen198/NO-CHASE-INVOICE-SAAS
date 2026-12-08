/**
 * Dashboard overview (design v7). Runs against the TEST project through the restricted API login. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the remote test database is slow from here

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, viewer: U, other: U, outsider: U;
let today = "";
let biz = "";
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
async function commit(u: U, url: string, csv: string) {
  const p = await call(u, "POST", url, { csv });
  expect(p.json().errors ?? [], JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(u, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, viewer, other, outsider] = (await Promise.all(["dash-admin", "dash-viewer", "dash-other", "dash-outsider"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Orbit Digital", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$2,'viewer')", [viewer.id, biz]);
  const otherBiz = (await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d;
  const d = (n: number) => owner.query(`select (now()::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  const [d40, d10, f10, d200] = await Promise.all([d(40), d(10), d(-10), d(200)]);
  await commit(admin, "/imports/invoices", [HEAD,
    `A-1,Alpha,AP,ap@alpha.example.com,USD,1000.00,,${d40},,,`,   // overdue 40 days, part-paid later
    `A-2,Alpha,AP,ap@alpha.example.com,USD,200.00,,${d10},,,`,    // overdue 10 days
    `B-1,Beta,AP,ap@beta.example.com,USD,300.00,,${f10},,,`,      // not due yet
    `C-1,Gamma,AP,ap@gamma.example.com,INR,5000.00,,${d10},,,`,  // paid in full
    `D-1,Delta,,,USD,50.00,,,,,draft`,
    `E-1,Epsilon,AP,ap@epsilon.example.com,USD,80.00,,${d40},,,`, // 40 days past due but on hold (missing PO)
  ].join("\n"));
  await commit(admin, "/imports/payments", ["invoice_number,amount,currency,paid_on,reference,kind",
    `A-1,400.00,USD,${d10},BANK-1,payment`,
    `A-1,100.00,USD,${today},BANK-2,payment`,
    `C-1,5000.00,INR,${today},BANK-3,payment`,
    `A-2,25.00,USD,${d200},OLD-1,payment`,                         // older than 90 days: not in the chart
    `B-1,30.00,USD,${d10},BANK-4,payment`,                         // paid, then bounced today (reversal)
  ].join("\n"));
  await commit(admin, "/imports/payments", `invoice_number,amount,currency,paid_on,reference,kind\nB-1,30.00,USD,${today},BOUNCE-4,reversal`);
  const e1 = (await owner.query("select id from invoices where business_id = $1 and invoice_number = 'E-1'", [biz])).rows[0].id;
  expect((await call(admin, "POST", `/invoices/${e1}/holds`, { type: "missing_po" })).statusCode).toBe(201);
  // other business's money must never show up
  await commit(other, "/imports/invoices", [HEAD, `X-1,Xeno,AP,ap@xeno.example.com,USD,999.00,,${d10},,,`].join("\n"));
  await commit(other, "/imports/payments", `invoice_number,amount,currency,paid_on,reference\nX-1,999.00,USD,${today},X`);
  // the other business has an open reminder draft: it must not count in ours
  await commit(other, "/imports/invoices", [HEAD, `X-2,Xeno,AP,ap@xeno.example.com,USD,500.00,,${d40},,,`].join("\n"));
  const xeno = (await owner.query("select id from customers where name = 'Xeno' and business_id = $1", [otherBiz])).rows[0].id;
  expect((await call(other, "POST", "/reminders/generate", { customer_id: xeno })).statusCode).toBeLessThan(300);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("GET /dashboard/overview", () => {
  it("counts invoices by status group and averages days late over overdue open invoices", async () => {
    const r = await call(viewer, "GET", "/dashboard/overview");
    expect(r.statusCode).toBe(200);
    const j: J = r.json();
    expect(j.today).toBe(today);
    expect(j.home_currency).toBe("USD");
    expect(j.status_counts).toEqual({ overdue: 2, not_due: 0, on_hold: 2, paid: 1, draft_void: 1 }); // B-1: the bounced payment puts it on hold (M3 rule)
    // the same invoices as the donut's Overdue: E-1 is 40 days past due but on hold, so it is not counted (audit V8-04)
    expect(j.overdue_invoices).toBe(2);
    expect(j.avg_days_late).toBe(25); // (40 + 10) / 2
    expect(j.status_items.on_hold.map((i: J) => i.invoice_number)).toEqual(["E-1", "B-1"]); // most days late first
    // the donut's details: who is in each group, latest first, what is still owed (A-2 had $25 paid long ago)
    expect(j.status_items.overdue.map((i: J) => [i.invoice_number, i.customer_name, i.amount_minor, i.days_late])).toEqual([
      ["A-1", "Alpha", "50000", 40], ["A-2", "Alpha", "17500", 10],
    ]);
    expect(j.status_items.paid).toMatchObject([{ invoice_number: "C-1", currency: "INR", amount_minor: "500000" }]);
    expect(j.status_items.draft_void.map((i: J) => i.invoice_number)).toEqual(["D-1"]);
  });

  it("gives money received per day and currency for the last 90 days, never mixing currencies", async () => {
    const j: J = (await call(admin, "GET", "/dashboard/overview")).json();
    expect(j.received.map((c: J) => c.currency)).toEqual(["USD", "INR"]); // home currency first
    const usd = j.received[0];
    // 400 + 30 ten days ago; today 100 - 30 (bounced); the 200-day-old payment and the other business are left out
    expect(usd.total_minor).toBe("50000");
    expect(usd.days).toEqual([{ date: (await owner.query("select (now()::date - 10)::text d")).rows[0].d, amount_minor: "43000" }, { date: today, amount_minor: "7000" }]);
    expect(j.received[1]).toMatchObject({ currency: "INR", exponent: 2, total_minor: "500000" });
  });

  it("dashboard v2: money expected in the next 4 weeks (promised by its date, otherwise by due date) and promised this week", async () => {
    const a2 = (await owner.query("select id from invoices where business_id = $1 and invoice_number = 'A-2'", [biz])).rows[0].id;
    await owner.query("insert into promises (business_id, invoice_id, amount_minor, promised_date) values ($1, $2, 10000, (now()::date + 3))", [biz, a2]);
    try {
      const ci = (await call(viewer, "GET", "/dashboard/overview")).json().coming_in;
      expect(ci).toMatchObject({ currency: "USD", exponent: 2, approximate: false, promised_this_week_minor: "10000", promised_clients: 1 });
      expect(ci.weeks).toHaveLength(4);
      expect(ci.weeks[0]).toMatchObject({ from: today, promised_minor: "10000", due_minor: "0" });
      // B-1 (USD 300.00 open, due in 10 days) falls due in the second week; draft, paid and other-business invoices don't count
      expect(ci.weeks[1]).toMatchObject({ promised_minor: "0", due_minor: "30000" });
      expect(ci.weeks.slice(2).every((w: J) => w.promised_minor === "0" && w.due_minor === "0")).toBe(true);
      // 2026-12-08: each week lists what it's made of, in the invoice's own currency
      expect(ci.weeks[0].items).toEqual([expect.objectContaining({ kind: "promise", invoice_id: a2, invoice_number: "A-2", currency: "USD", amount_minor: "10000", counted: true })]);
      expect(ci.weeks[1].items).toEqual([expect.objectContaining({ kind: "due", invoice_number: "B-1", currency: "USD", amount_minor: "30000", counted: true })]);
      expect(ci.weeks[1].items[0].customer_name).toEqual(expect.any(String));
      expect(ci.weeks.slice(2).every((w: J) => w.items.length === 0)).toBe(true);
    } finally {
      await owner.query("delete from promises where invoice_id = $1", [a2]);
    }
  });

  it("someone without a business is refused", async () => {
    expect((await call(outsider, "GET", "/dashboard/overview")).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call(outsider, "GET", "/nav-counts")).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call(outsider, "GET", "/dashboard/recent?range=30d")).statusCode).toBeGreaterThanOrEqual(400);
  });

  // UI redesign (D77): the dashboard's date-range control
  it("D77: ?range= picks the period; totals cover the period, the period before it is given for comparison", async () => {
    const d10 = (await owner.query("select (now()::date - 10)::text d")).rows[0].d;
    const week: J = (await call(viewer, "GET", "/dashboard/overview?range=7d")).json();
    expect(week.period).toMatchObject({ key: "7d", to: today, days: 7 });
    expect(week.period.from).toBe((await owner.query("select (now()::date - 6)::text d")).rows[0].d);
    expect(week.period.previous_to).toBe((await owner.query("select (now()::date - 7)::text d")).rows[0].d);
    expect(week.received_from).toBe(week.period.previous_from); // the history covers both periods
    const usd = week.received.find((c: J) => c.currency === "USD");
    // this week: 100 today minus the 30 bounced; the week before: 400 + 30 ten days ago
    expect(usd).toMatchObject({ total_minor: "7000", previous_total_minor: "43000" });
    expect(usd.days.map((x: J) => x.date)).toEqual([d10, today]);

    const month: J = (await call(admin, "GET", "/dashboard/overview?range=month")).json();
    expect(month.period).toMatchObject({ key: "month", from: `${today.slice(0, 8)}01`, to: today });
    expect(month.period.days).toBe(Number(today.slice(8, 10)));

    const thirty: J = (await call(admin, "GET", "/dashboard/overview?range=30d")).json();
    expect(thirty.received.find((c: J) => c.currency === "USD")).toMatchObject({ total_minor: "50000", previous_total_minor: "0" });
    // Phase B: 6 months; the 200-day-old payment (25.00) falls in the 6 months before
    const half: J = (await call(viewer, "GET", "/dashboard/overview?range=180d")).json();
    expect(half.period).toMatchObject({ key: "180d", to: today, days: 180 });
    expect(half.received.find((c: J) => c.currency === "USD")).toMatchObject({ total_minor: "50000", previous_total_minor: "2500" });
    expect((await call(viewer, "GET", "/dashboard/recent?range=180d")).statusCode).toBe(200);
    // no range: the old 90-day window (the 200-day-old payment is never included)
    const plain: J = (await call(admin, "GET", "/dashboard/overview")).json();
    expect(plain.period).toMatchObject({ key: "90d", days: 90 });
  });

  it("D77: an unknown range is refused with a clear message", async () => {
    for (const bad of ["365d", "1y", "-7d", "7d;drop"]) {
      for (const url of ["/dashboard/overview", "/dashboard/recent"]) {
        const r = await call(viewer, "GET", `${url}?range=${encodeURIComponent(bad)}`);
        expect(r.statusCode, `${url} ${bad}`).toBe(400);
        expect(r.json()).toMatchObject({ code: "validation_failed" });
      }
    }
  });
});

describe("GET /dashboard/recent (D77)", () => {
  it("counts what happened in the period and lists the latest payments and invoice events, this business only", async () => {
    const r = await call(viewer, "GET", "/dashboard/recent?range=30d");
    expect(r.statusCode).toBe(200);
    const j: J = r.json();
    expect(j.period).toMatchObject({ key: "30d", to: today, days: 30 });
    // payments (not reversals) paid in the last 30 days: A-1 x2, C-1, B-1; the 200-day-old one and the other business's are left out
    expect(j.counts).toMatchObject({ payments: 4, reminders_sent: 0, replies: 0, invoices_added: 5 }); // D-1 is a draft
    expect(j.paid_after_reminder).toEqual({ reminded: 0, paid: 0 });
    expect(j.payments.map((p: J) => p.invoice_number).sort()).toEqual(["A-1", "A-1", "B-1", "B-1", "C-1"]);
    expect(j.payments[0].paid_on).toBe(today); // newest first
    expect(j.payments.find((p: J) => p.kind === "reversal")).toMatchObject({ invoice_number: "B-1", customer_name: "Beta", amount_minor: "3000", currency: "USD", exponent: 2 });
    expect(j.payments.some((p: J) => p.customer_name === "Xeno")).toBe(false);
    // the hold on E-1 is an invoice event, with its invoice and client
    expect(j.events).toEqual(expect.arrayContaining([expect.objectContaining({ action: "hold_added", invoice_number: "E-1", customer_name: "Epsilon", on: today })]));
    expect(j.events.some((e: J) => e.customer_name === "Xeno")).toBe(false);
  });

  it("a short period leaves older activity out", async () => {
    const j: J = (await call(admin, "GET", "/dashboard/recent?range=7d")).json();
    expect(j.counts.payments).toBe(2); // only today's: A-1 and C-1
    expect(j.payments.every((p: J) => p.paid_on === today)).toBe(true);
  });
});

describe("GET /nav-counts", () => {
  it("counts open invoices, clients ready to chase, open drafts and payment freshness", async () => {
    const r = await call(viewer, "GET", "/nav-counts");
    expect(r.statusCode).toBe(200);
    const j: J = r.json();
    expect(j.total_invoices).toBe(6); // the same number the Invoices page lists under "All"
    expect(j.open_invoices).toBe(4); // A-1, A-2, B-1, E-1 (C-1 paid, D-1 draft)
    expect(j.ready_clients).toBe(1); // Alpha: both overdue invoices, one client
    expect(j).toMatchObject({ drafts_open: 0, drafts_blocked: 0, payments_stale: false, payments_fresh_on: today });
    expect(j).not.toHaveProperty("needs_you_today"); // not shown in the sidebar, so not computed (audit V8-12)
  });
});
