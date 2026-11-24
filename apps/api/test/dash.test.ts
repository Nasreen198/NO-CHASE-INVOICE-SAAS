/**
 * Dashboard overview (design v7). Runs against the TEST project through the restricted API login. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, viewer: U, other: U, outsider: U;
let today = "";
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
  const biz = (await call(admin, "POST", "/businesses", { name: "Orbit Digital", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$2,'viewer')", [viewer.id, biz]);
  await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD" });
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d;
  const d = (n: number) => owner.query(`select (now()::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  const [d40, d10, f10, d200] = await Promise.all([d(40), d(10), d(-10), d(200)]);
  await commit(admin, "/imports/invoices", [HEAD,
    `A-1,Alpha,AP,ap@alpha.example.com,USD,1000.00,,${d40},,,`,   // overdue 40 days, part-paid later
    `A-2,Alpha,AP,ap@alpha.example.com,USD,200.00,,${d10},,,`,    // overdue 10 days
    `B-1,Beta,AP,ap@beta.example.com,USD,300.00,,${f10},,,`,      // not due yet
    `C-1,Gamma,AP,ap@gamma.example.com,INR,5000.00,,${d10},,,`,  // paid in full
    `D-1,Delta,,,USD,50.00,,,,,draft`,
  ].join("\n"));
  await commit(admin, "/imports/payments", ["invoice_number,amount,currency,paid_on,reference",
    `A-1,400.00,USD,${d10},BANK-1`,
    `A-1,100.00,USD,${today},BANK-2`,
    `C-1,5000.00,INR,${today},BANK-3`,
    `A-2,25.00,USD,${d200},OLD-1`,                                 // older than 90 days: not in the chart
  ].join("\n"));
  // other business's money must never show up
  await commit(other, "/imports/invoices", [HEAD, `X-1,Xeno,AP,ap@xeno.example.com,USD,999.00,,${d10},,,`].join("\n"));
  await commit(other, "/imports/payments", `invoice_number,amount,currency,paid_on,reference\nX-1,999.00,USD,${today},X`);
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
    expect(j.status_counts).toEqual({ overdue: 2, not_due: 1, on_hold: 0, paid: 1, draft_void: 1 });
    expect(j.overdue_invoices).toBe(2);
    expect(j.avg_days_late).toBe(25); // (40 + 10) / 2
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
    expect(usd.total_minor).toBe("50000"); // 400 + 100; the 200-day-old payment and the other business are left out
    expect(usd.days).toHaveLength(2);
    expect(usd.days.at(-1)).toEqual({ date: today, amount_minor: "10000" });
    expect(j.received[1]).toMatchObject({ currency: "INR", exponent: 2, total_minor: "500000" });
  });

  it("someone without a business is refused", async () => {
    expect((await call(outsider, "GET", "/dashboard/overview")).statusCode).toBeGreaterThanOrEqual(400);
    expect((await call(outsider, "GET", "/nav-counts")).statusCode).toBeGreaterThanOrEqual(400);
  });
});

describe("GET /nav-counts", () => {
  it("counts open invoices, clients ready to chase, open drafts and payment freshness", async () => {
    const r = await call(viewer, "GET", "/nav-counts");
    expect(r.statusCode).toBe(200);
    const j: J = r.json();
    expect(j.total_invoices).toBe(5); // the same number the Invoices page lists under "All"
    expect(j.open_invoices).toBe(3); // A-1, A-2, B-1 (C-1 paid, D-1 draft)
    expect(j.ready_clients).toBe(1); // Alpha: both overdue invoices, one client
    expect(j).toMatchObject({ drafts_open: 0, drafts_blocked: 0, payments_stale: false, payments_fresh_on: today });
    expect(j.needs_you_today).toBeGreaterThanOrEqual(1);
  });
});
