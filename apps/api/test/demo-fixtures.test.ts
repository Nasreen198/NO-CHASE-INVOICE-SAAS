/**
 * The demo sample files in fixtures/demo/ import as documented in fixtures/demo/README.md.
 * Runs against the TEST project (apps/api/.env.test). Synthetic data only.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

const file = (n: string) => readFileSync(new URL(`../../../fixtures/demo/${n}`, import.meta.url), "utf8");
let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
let u: Awaited<ReturnType<typeof createUser>>;
const auth = () => ({ authorization: `Bearer ${u.token}` });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  u = await createUser("demo-fixtures");
  const r = await app.inject({ method: "POST", url: "/businesses", headers: auth(), payload: { name: "Demo fixtures", time_zone: "UTC", home_currency: "USD" } });
  expect(r.statusCode).toBe(201);
});
afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

async function importFile(kind: "invoices" | "payments", name: string) {
  const p = await app.inject({ method: "POST", url: `/imports/${kind}`, headers: auth(), payload: { csv: file(name), file_name: name } });
  return p.json();
}

describe("fixtures/demo sample files", () => {
  it("01-invoices.csv: 20 invoices, 19 clients, no errors", async () => {
    const p = await importFile("invoices", "01-invoices.csv");
    expect(p.errors).toEqual([]);
    expect(p.summary).toMatchObject({ new_invoices: 20, new_customers: 19, errors: 0 });
    const c = await app.inject({ method: "POST", url: `/imports/${p.batch_id}/commit`, headers: auth(), payload: {} });
    expect(c.json()).toMatchObject({ created: 20, customers: 19 });
  });

  it("02-payments.csv: 9 rows, one overpayment note, no errors", async () => {
    const p = await importFile("payments", "02-payments.csv");
    expect(p.errors).toEqual([]);
    expect(p.summary.payments).toBe(9);
    expect(p.warnings.map((w: { message: string }) => w.message)).toEqual(["NC-1010 will be overpaid by USD 50.00: needs review"]);
    const c = await app.inject({ method: "POST", url: `/imports/${p.batch_id}/commit`, headers: auth(), payload: {} });
    expect(c.json().created).toBe(9);
  });

  it("after 02: NC-1012 is paid", async () => {
    const r = await app.inject({ method: "GET", url: "/invoices?q=NC-1012", headers: auth() });
    expect(r.json().items[0]).toMatchObject({ lifecycle: "settled", balance_minor: "0" });
  });

  it("04-bounced-payment.csv: the cheque bounces, so NC-1012 reopens", async () => {
    const p = await importFile("payments", "04-bounced-payment.csv");
    expect(p.errors).toEqual([]);
    const c = await app.inject({ method: "POST", url: `/imports/${p.batch_id}/commit`, headers: auth(), payload: {} });
    expect(c.json().created).toBe(1);
  });

  it("every invoice ends in the documented state", async () => {
    const r = await app.inject({ method: "GET", url: "/invoices?limit=100", headers: auth() });
    const by = Object.fromEntries((r.json().items as Array<Record<string, string>>).map((i) => [i.invoice_number, [i.lifecycle, i.balance_minor, i.due_date]]));
    expect(by).toEqual({
      "NC-1001": ["open", "120000", "2026-12-01"],
      "NC-1002": ["open", "35000000", "2026-12-10"],
      "NC-1003": ["open", "80000", "2026-11-23"],
      "NC-1004": ["open", "250000", "2026-11-13"],
      "NC-1005": ["open", "420000", "2026-10-01"],
      "NC-1006": ["open", "980000", "2026-08-14"],
      "NC-1007": ["open", "300000", "2026-10-31"],
      "NC-1008": ["open", "25000000", "2026-12-05"],
      "NC-1009": ["settled", "0", "2026-10-31"],
      "NC-1010": ["settled", "-5000", "2026-11-03"],
      "NC-1011": ["open", "300000", "2026-10-26"],
      "NC-1012": ["open", "150000", "2026-10-31"],
      "NC-1013": ["open", "125000", "2026-11-09"],
      "NC-1014": ["open", "310500", "2026-11-12"],
      "NC-1015": ["settled", "0", "2026-10-15"],
      "NC-1016": ["draft", "210000", null],
      "NC-1017": ["void", "70000", "2026-11-19"],
      "NC-1018": ["open", "65000", "2026-11-19"],
      "NC-1019": ["settled", "0", "2026-11-14"],
      "NC-1020": ["open", "540000", "2026-10-20"],
    });
    const biz = (await owner.query("select business_id from memberships where user_id = $1", [u.id])).rows[0].business_id;
    const tasks = await owner.query("select i.invoice_number from followup_tasks f join invoices i on i.id = f.invoice_id where f.business_id = $1 and f.kind = 'overpaid_review'", [biz]);
    expect(tasks.rows.map((x) => x.invoice_number)).toEqual(["NC-1010"]);
    const holds = await owner.query("select i.invoice_number, h.type from holds h join invoices i on i.id = h.invoice_id where h.business_id = $1", [biz]);
    expect(holds.rows).toEqual([{ invoice_number: "NC-1012", type: "reopened_needs_review" }]);
  });

  it("dashboard: outstanding per currency, open invoices only, never mixed", async () => {
    const r = await app.inject({ method: "GET", url: "/dashboard/outstanding", headers: auth() });
    expect(r.statusCode).toBe(200);
    const d = r.json() as { home_currency: string; invoice_count: number; currencies: Array<{ currency: string; total_minor: string; invoices: number; buckets: Record<string, { total_minor: string; invoices: number }> }> };
    expect(d.home_currency).toBe("USD");
    expect(d.invoice_count).toBe(20);
    expect(d.currencies[0]!.currency).toBe("USD"); // home currency first
    const totals = Object.fromEntries(d.currencies.map((c) => [c.currency, [c.total_minor, c.invoices]]));
    // Open, positive balances only: drafts, void, paid and overpaid invoices are left out.
    expect(totals).toEqual({
      USD: ["965000", 6], INR: ["60000000", 2], EUR: ["980000", 1], GBP: ["420000", 1],
      AUD: ["300000", 1], SGD: ["540000", 1], JPY: ["125000", 1], KWD: ["310500", 1],
    });
    for (const c of d.currencies) {
      const sum = Object.values(c.buckets).reduce((s, b) => s + BigInt(b.total_minor), 0n);
      expect(sum, c.currency).toBe(BigInt(c.total_minor));
    }
    // Due 2026-08-14: 90+ days late from 2026-11-12 onwards.
    expect(d.currencies.find((c) => c.currency === "EUR")!.buckets.d90_plus!.total_minor).toBe("980000");
  });

  it("03-invoices-with-errors.csv: every row is refused with its message, and nothing can be committed", async () => {
    const p = await importFile("invoices", "03-invoices-with-errors.csv");
    expect(p.can_commit).toBe(false);
    expect((p.errors as Array<{ row: number; message: string }>).map((e) => [e.row, e.message])).toEqual([
      [2, "invoice_number is required"],
      [3, "Use digits and a dot, e.g. 150000.00"],
      [4, "Use digits and a dot, e.g. 150000.00"],
      [5, "Invalid currency code"],
      [6, "Currency not supported"],
      [7, "JPY has no decimal places, e.g. 1500"],
      [8, "USD allows at most 2 decimal places, e.g. 150000.00"],
      [9, "due_date is before issue_date"],
      [10, "due_date and terms_days disagree (issue_date + 30 days is 2026-12-01)"],
      [11, "Invalid email address"],
      [12, "Use a date like 2026-11-23 (YYYY-MM-DD)"],
      [13, "Give due_date, or issue_date with terms_days"],
      [14, "status must be open, draft or void (payments settle an invoice)"],
      [16, "Duplicate invoice_number in this file (also on row 15)"],
    ]);
  });
});
