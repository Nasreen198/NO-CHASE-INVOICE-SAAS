/**
 * GET /payments (Phase 2 B2): the payments list. Runs against the TEST project through the restricted API login.
 * Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, viewer: U, other: U, outsider: U;
let biz = "";
let otherBiz = "";
const d: Record<string, string> = {};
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
  [admin, viewer, other, outsider] = (await Promise.all(["pay-admin", "pay-viewer", "pay-other", "pay-outsider"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Ledger Lane (test)", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$2,'viewer')", [viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Ledger (test)", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  for (const n of [0, 5, 20, 40]) d[n] = (await owner.query(`select (now()::date - ${n})::text d`)).rows[0].d;
  await commit(admin, "/imports/invoices", [HEAD,
    `L-1,Harbor Logistics,AP,ap@harbor.example.com,USD,1000.00,,${d[40]},,,`,
    `L-2,Kite_Studio,AP,ap@kite.example.com,USD,500.00,,${d[20]},,,`,
    `L-3,Sakura Works,AP,ap@sakura.example.com,JPY,90000,,${d[20]},,,`,
  ].join("\n"));
  await commit(admin, "/imports/payments", ["invoice_number,amount,currency,paid_on,reference,kind",
    `L-1,400.00,USD,${d[20]},BANK-1,payment`,
    `L-1,100.00,USD,${d[5]},BANK-2,payment`,
    `L-2,50.00,USD,${d[5]},CN-1,credit_note`,
    `L-3,30000,JPY,${d[0]},BANK-3,payment`,
  ].join("\n"));
  await commit(admin, "/imports/payments", `invoice_number,amount,currency,paid_on,reference,kind\nL-1,100.00,USD,${d[0]},BOUNCE-2,reversal`);
  // the other business's payment must never show up
  await commit(other, "/imports/invoices", [HEAD, `L-1,Harbor Logistics,AP,ap@x.example.com,USD,999.00,,${d[5]},,,`].join("\n"));
  await commit(other, "/imports/payments", `invoice_number,amount,currency,paid_on,reference\nL-1,999.00,USD,${d[0]},X-1`);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("GET /payments", () => {
  it("lists the business's payments, newest first, with kind, source, amounts as text and totals per currency", async () => {
    const r = await call(admin, "GET", "/payments");
    expect(r.statusCode).toBe(200);
    const j: J = r.json();
    expect(j).toMatchObject({ total: 5, limit: 50, offset: 0 });
    expect(j.items.map((i: J) => [i.paid_on, i.kind, i.reference])).toEqual([
      [d[0], expect.any(String), expect.any(String)], [d[0], expect.any(String), expect.any(String)],
      [d[5], expect.any(String), expect.any(String)], [d[5], expect.any(String), expect.any(String)], [d[20], "payment", "BANK-1"],
    ]);
    // the reversal was recorded after the JPY payment on the same day: newest first
    expect(j.items[0]).toMatchObject({ kind: "reversal", reference: "BOUNCE-2", amount_minor: "10000", currency: "USD", currency_exponent: 2, source: "csv", invoice_number: "L-1", customer_name: "Harbor Logistics" });
    expect(j.items[1]).toMatchObject({ kind: "payment", amount_minor: "30000", currency: "JPY", currency_exponent: 0 });
    for (const i of j.items) expect(typeof i.amount_minor).toBe("string");
    expect(j.totals).toEqual([
      expect.objectContaining({ currency: "JPY", currency_exponent: 0, count: 1, payments_minor: "30000", received_minor: "30000", credited_minor: "0" }),
      expect.objectContaining({ currency: "USD", currency_exponent: 2, count: 4, payments_minor: "50000", reversals_minor: "10000", credit_notes_minor: "5000", received_minor: "40000", credited_minor: "5000" }),
    ]);
    // the other business's 999.00 is nowhere
    expect(JSON.stringify(j)).not.toContain("X-1");
  });

  it("business A never sees business B's payments, and B never sees A's", async () => {
    const j: J = (await call(other, "GET", "/payments")).json();
    expect(j.total).toBe(1);
    expect(j.items[0]).toMatchObject({ reference: "X-1", amount_minor: "99900" });
  });

  it("a viewer can read; someone without a business is refused", async () => {
    const r = await call(viewer, "GET", "/payments?limit=2");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ total: 5, limit: 2 });
    expect(r.json().items).toHaveLength(2);
    expect((await call(outsider, "GET", "/payments")).statusCode).toBeGreaterThanOrEqual(400);
  });

  it("filters by date, words (invoice number or client) and kind; pages with limit and offset", async () => {
    const range: J = (await call(admin, "GET", `/payments?from=${d[5]}&to=${d[5]}`)).json();
    expect(range.total).toBe(2);
    expect(range.items.every((i: J) => i.paid_on === d[5])).toBe(true);
    expect((await call(admin, "GET", "/payments?q=sakura")).json().total).toBe(1);
    expect((await call(admin, "GET", "/payments?q=L-2")).json().items[0]).toMatchObject({ kind: "credit_note", customer_name: "Kite_Studio" });
    // LIKE wildcards are matched literally: "o_k" would match "Works" as a pattern, but nothing as text
    expect((await call(admin, "GET", "/payments?q=o_k")).json().total).toBe(0);
    expect((await call(admin, "GET", "/payments?q=%25")).json().total).toBe(0);
    expect((await call(admin, "GET", "/payments?q=Kite_")).json().total).toBe(1);
    // the words are a bound parameter: this is just text that matches nothing
    expect((await call(admin, "GET", `/payments?q=${encodeURIComponent("' or 1=1 --")}`)).json().total).toBe(0);
    expect((await call(admin, "GET", "/payments?kind=reversal")).json().items.map((i: J) => i.reference)).toEqual(["BOUNCE-2"]);
    const page2: J = (await call(admin, "GET", "/payments?limit=2&offset=2")).json();
    expect(page2).toMatchObject({ total: 5, limit: 2, offset: 2 });
    expect(page2.items.map((i: J) => i.paid_on)).toEqual([d[5], d[5]]);
  });

  it("bad dates, limits, offsets, kinds and unknown filters get 400", async () => {
    for (const qs of ["from=2026-13-01", "to=2026-02-30", "from=yesterday", `from=${d[0]}&to=${d[5]}`, "limit=0", "limit=201", "limit=abc",
      "offset=-1", "kind=refund", "sort=amount"]) {
      const r = await call(admin, "GET", `/payments?${qs}`);
      expect(r.statusCode, qs).toBe(400);
      expect(r.json().code, qs).toBe("validation_failed");
    }
  });
});
