/**
 * Task 6: invoice intake, statuses and payment ledger.
 *   Part 1 (pure, no database): state transitions, dates and money precision in the rules engine and money code.
 *   Part 2 (TEST project, apps/api/.env.test): the 20-invoice CSV with invalid rows, manual partial/full/over payments,
 *   void and delete protection, and the reminder candidate list (GET /priority).
 * Synthetic data only (fixtures/task-06/). Run: npx vitest run test/task06.test.ts
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { lineTotal, totals } from "../src/invoice-math.js";
import { parseAmount, toDecimal } from "../src/money.js";
import { addDays, chaseGate, daysBetween, evaluate, position, type InvoiceFacts } from "../src/rules.js";
import { createUser, localStack } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow

// ---------------------------------------------------------------------------------------------------------------
// Part 1: pure financial-domain rules
// ---------------------------------------------------------------------------------------------------------------
const TODAY = "2026-12-08";
/** An overdue USD 1,000.00 invoice that is ready to chase; each test changes one thing. */
const facts = (o: Partial<InvoiceFacts> = {}): InvoiceFacts => ({
  sameBusiness: true, lifecycle: "open", currency: "USD", exponent: 2,
  totalMinor: 100000n, paidOrCreditedMinor: 0n, balanceMinor: 100000n, dueDate: "2026-11-30",
  dispute: null, holds: [], promise: null, contact: { email: "ap@client.example.com", optedOut: false },
  paymentsFreshOn: TODAY, lastReminderOn: null, ...o,
});
const minor = (raw: string, cur = "USD", exp: 0 | 2 | 3 = 2) => {
  const r = parseAmount(raw, cur, exp);
  if ("error" in r) throw new Error(r.error);
  return r.minor;
};

describe("Task 6 / dates: overdue comes from the due date and the business's today", () => {
  it("T6-U01 before, on and after the due date: not due, due today, overdue", () => {
    expect(position("2026-12-09", TODAY)).toEqual({ position: "not_due", daysLate: 0 });
    expect(position("2026-12-08", TODAY)).toEqual({ position: "due_today", daysLate: 0 });
    expect(position("2026-12-07", TODAY)).toEqual({ position: "overdue", daysLate: 1 });
  });
  it("T6-U02 days late are counted in calendar days across month ends, year ends and a leap day", () => {
    expect(daysBetween("2026-11-30", "2026-12-01")).toBe(1);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2); // 2028 is a leap year
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
  });
  it("T6-U03 terms: issue date + 30 days, across a month end", () => {
    expect(addDays("2026-10-01", 30)).toBe("2026-10-31");
    expect(addDays("2026-12-15", 30)).toBe("2027-01-14");
  });
  it("T6-U04 an invoice due today is not overdue and can't be chased yet", () => {
    const e = evaluate(facts({ dueDate: TODAY }), TODAY);
    expect(e.status.code).toBe("due_today");
    expect(e.chase).toEqual({ allowed: false, reason: "Not due" });
  });
  it("T6-U05 overdue is not a manual flag: a past due date with nothing owed is paid, not overdue", () => {
    const e = evaluate(facts({ lifecycle: "settled", balanceMinor: 0n, paidOrCreditedMinor: 100000n }), TODAY);
    expect(e.status.code).toBe("paid");
    expect(e.chase.allowed).toBe(false);
  });
});

describe("Task 6 / state transitions: the status follows the money and the lifecycle", () => {
  it("T6-U06 open, past due, nothing paid: overdue with the days late, ready to chase", () => {
    const e = evaluate(facts(), TODAY);
    expect(e.status).toMatchObject({ code: "overdue", label: "Overdue (8 days)" });
    expect(e.chase).toEqual({ allowed: true, reason: "" });
  });
  it("T6-U07 part paid and past due: partially paid, overdue, still a candidate", () => {
    const e = evaluate(facts({ paidOrCreditedMinor: 40000n, balanceMinor: 60000n }), TODAY);
    expect(e.status.code).toBe("partially_paid_overdue");
    expect(e.chase.allowed).toBe(true);
  });
  it("T6-U08 part paid, not due yet: partially paid, not a candidate", () => {
    const e = evaluate(facts({ paidOrCreditedMinor: 40000n, balanceMinor: 60000n, dueDate: "2027-01-31" }), TODAY);
    expect(e.status.code).toBe("partially_paid");
    expect(e.chase).toEqual({ allowed: false, reason: "Not due" });
  });
  it("T6-U09 paid in full: excluded from reminders (G1 'Not open (paid)')", () => {
    const f = facts({ lifecycle: "settled", balanceMinor: 0n, paidOrCreditedMinor: 100000n });
    expect(chaseGate(f, TODAY)).toEqual({ allowed: false, reason: "Not open (paid)" });
  });
  it("T6-U10 overpaid: shown as overpaid, excluded from reminders", () => {
    const e = evaluate(facts({ lifecycle: "settled", balanceMinor: -5000n, paidOrCreditedMinor: 105000n, overpaidReviewOpen: true }), TODAY);
    expect(e.status.code).toBe("overpaid");
    expect(e.chase.allowed).toBe(false);
  });
  it("T6-U11 disputed: excluded from reminders even when overdue (G4 'Disputed')", () => {
    const e = evaluate(facts({ dispute: { reason: "rate", openedOn: TODAY } }), TODAY);
    expect(e.status.code).toBe("disputed");
    expect(e.chase).toEqual({ allowed: false, reason: "Disputed" });
  });
  it("T6-U12 void: excluded from reminders, whatever its balance or due date", () => {
    const e = evaluate(facts({ lifecycle: "void" }), TODAY);
    expect(e.status.code).toBe("void");
    expect(e.chase).toEqual({ allowed: false, reason: "Not open (void)" });
  });
  it("T6-U13 draft: not issued, excluded from reminders", () => {
    const e = evaluate(facts({ lifecycle: "draft", dueDate: null }), TODAY);
    expect(e.status.code).toBe("draft");
    expect(e.chase.allowed).toBe(false);
  });
  it("T6-U14 another business's invoice is refused first (G11), before any other rule", () => {
    expect(chaseGate(facts({ sameBusiness: false, lifecycle: "void" }), TODAY)).toEqual({ allowed: false, reason: "Wrong tenant" });
  });
});

describe("Task 6 / money precision: whole minor units, never floating point", () => {
  it("T6-U15 0.10 + 0.20 is exactly 0.30 (in floating point it is 0.30000000000000004)", () => {
    expect(0.1 + 0.2).not.toBe(0.3);
    expect(minor("0.10") + minor("0.20")).toBe(minor("0.30"));
    expect(minor("0.30")).toBe(30n);
  });
  it("T6-U16 each currency's own decimals: JPY 0, USD 2, KWD 3; too many decimals is refused", () => {
    expect(minor("125000", "JPY", 0)).toBe(125000n);
    expect(minor("310.500", "KWD", 3)).toBe(310500n);
    expect(minor("2500.5")).toBe(250050n);
    expect("error" in parseAmount("12.345", "USD", 2)).toBe(true);
    expect("error" in parseAmount("10.5", "JPY", 0)).toBe(true);
  });
  it("T6-U17 negative amounts, symbols and Indian digit grouping are refused, not guessed", () => {
    for (const raw of ["-50.00", "₹500", "1,00,000"]) expect("error" in parseAmount(raw, "INR", 2), raw).toBe(true);
  });
  it("T6-U18 a partial and a final payment bring the balance to exactly zero", () => {
    const total = minor("1200.00");
    const balance = total - minor("500.00") - minor("700.00");
    expect(balance).toBe(0n);
    expect(toDecimal(total - minor("500.00"), 2)).toBe("700.00");
  });
  it("T6-U19 line totals round half-up once per line; tax rounds once on the subtotal", () => {
    expect(lineTotal(2500n, 123456n)).toBe(308640n);   // 2.5 × 1234.56
    expect(lineTotal(1000n, 1n) + lineTotal(1000n, 2n)).toBe(3n);
    expect(lineTotal(333n, 100n)).toBe(33n);            // 0.333 × 1.00 = 0.333 → 0.33
    expect(lineTotal(335n, 100n)).toBe(34n);            // 0.335 → 0.34 (half-up)
    const t = totals([{ quantityMilli: 1000n, unitPriceMinor: 10001n }], 1800n); // 100.01 at 18 %
    expect(t).toMatchObject({ subtotal: 10001n, tax: 1800n, total: 11801n });   // 18.0018 → 18.00
  });
  it("T6-U20 an overpayment shows as a negative balance in the invoice's own decimals", () => {
    expect(toDecimal(-5000n, 2)).toBe("-50.00");
    expect(toDecimal(310500n, 3)).toBe("310.500");
    expect(toDecimal(125000n, 0)).toBe("125000");
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Part 2: through the API, on the TEST project
// ---------------------------------------------------------------------------------------------------------------
const fixture = (n: string) => readFileSync(new URL(`../../../fixtures/task-06/${n}`, import.meta.url), "utf8");
let app: FastifyInstance;
let db: Db;
let u: Awaited<ReturnType<typeof createUser>>;
const auth = () => ({ authorization: `Bearer ${u.token}` });
type Inv = Record<string, string> & { chase: { allowed: boolean; reason: string }; status: { code: string; label: string }; days_late: number };
const call = (method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth(), ...(payload === undefined ? {} : { payload: payload as object }) });
const preview = (csv: string, name: string) => call("POST", "/imports/invoices", { csv, file_name: name });
async function all(): Promise<Map<string, Inv>> {
  const r = await call("GET", "/invoices?limit=500");
  expect(r.statusCode).toBe(200);
  return new Map((r.json().items as Inv[]).map((i) => [i.invoice_number!, i]));
}
const inv = async (n: string) => (await all()).get(n)!;
const pay = async (n: string, amount: string, currency: string, reference: string, kind = "payment") =>
  call("POST", `/invoices/${(await inv(n)).id}/payments`, { amount, currency, paid_on: "2026-11-20", kind, reference });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  u = await createUser("task06");
  const r = await call("POST", "/businesses", { name: "Task 6 synthetic agency", time_zone: "UTC", home_currency: "USD" });
  expect(r.statusCode).toBe(201);
});
afterAll(async () => { await app?.close(); await db?.end(); });

describe("Task 6 / CSV intake: 20 synthetic invoices, invalid rows flagged", () => {
  it("T6-A01 the 26-row file: 20 good invoices previewed, the 6 bad rows flagged with row, column and reason", async () => {
    const p = await preview(fixture("01-invoices-26-rows-with-errors.csv"), "01-invoices-26-rows-with-errors.csv");
    expect(p.statusCode, p.body).toBe(200);
    const j = p.json();
    expect(j.summary).toMatchObject({ new_invoices: 20, new_customers: 19, rejected_rows: 6 });
    expect(j.can_commit).toBe(false);
    const flagged = (j.errors as Array<{ row: number; column: string | null; message: string }>).map((e) => `${e.row} ${e.column}: ${e.message}`);
    console.log(`[task06] flagged rows:\n  ${flagged.join("\n  ")}`);
    expect(j.errors.map((e: { column: string }) => e.column).sort()).toEqual(["currency", "due_date", "invoice_number", "issue_date", "total", "total"]);
    expect(flagged.some((f) => f.includes("Duplicate invoice_number"))).toBe(true);
  });
  it("T6-A02 committing a file with flagged rows is refused, and nothing is imported (all or nothing, D8)", async () => {
    const p = await preview(fixture("01-invoices-26-rows-with-errors.csv"), "01-invoices-26-rows-with-errors.csv");
    const c = await call("POST", `/imports/${p.json().batch_id}/commit`, {});
    expect(c.statusCode).toBe(409);
    expect(c.json().code).toBe("has_errors");
    expect((await all()).size).toBe(0);
  });
  it("T6-A03 the corrected file loads all 20 invoices for 19 clients", async () => {
    const p = await preview(fixture("02-invoices-20-fixed.csv"), "02-invoices-20-fixed.csv");
    expect(p.json().errors).toEqual([]);
    expect(p.json().summary).toMatchObject({ new_invoices: 20, new_customers: 19, rejected_rows: 0 });
    const c = await call("POST", `/imports/${p.json().batch_id}/commit`, {});
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json()).toMatchObject({ created: 20, customers: 19 });
    expect((await all()).size).toBe(20);
  });
  it("T6-A04 importing the same file again creates no duplicates: 20 unchanged, nothing to commit", async () => {
    const p = await preview(fixture("02-invoices-20-fixed.csv"), "again.csv");
    expect(p.json().summary).toMatchObject({ new_invoices: 0, changes: 0, unchanged: 20 });
    expect(p.json().can_commit).toBe(false);
  });
  it("T6-A05 amounts and dates are stored exactly: INR paise, JPY, KWD 3 decimals, due date from terms", async () => {
    const m = await all();
    expect(m.get("T6-008")).toMatchObject({ total_minor: "12500050", currency_exponent: 2 });
    expect(m.get("T6-009")).toMatchObject({ total_minor: "125000", currency_exponent: 0 });
    expect(m.get("T6-010")).toMatchObject({ total_minor: "310500", currency_exponent: 3 });
    expect(m.get("T6-013")!.due_date).toBe("2026-10-31"); // 2026-10-01 + 30 days
    expect(m.get("T6-011")).toMatchObject({ lifecycle: "draft", due_date: null });
    expect(m.get("T6-004")!.lifecycle).toBe("void");
  });
  it("T6-A06 overdue is computed: days late = business today − due date; not-due invoices are not overdue", async () => {
    const m = await all();
    const today = new Date().toISOString().slice(0, 10); // the business is in UTC
    expect(m.get("T6-005")!.status.code).toBe("overdue");
    expect(m.get("T6-005")!.days_late).toBe(daysBetween("2026-11-14", today));
    expect(m.get("T6-007")!.status.code).toBe("sent"); // due 2027-06-30
    expect(m.get("T6-007")!.days_late).toBe(0);
  });
});

describe("Task 6 / payment ledger: partial and full payments recalculate the balance", () => {
  it("T6-A07 a partial payment lowers the balance; the invoice stays open and overdue", async () => {
    const r = await pay("T6-002", "1000.00", "USD", "T6-PAY-002A");
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().invoice).toMatchObject({ paid_minor: "100000", balance_minor: "300000", lifecycle: "open" });
    expect((await inv("T6-002")).status.code).toBe("partially_paid_overdue");
  });
  it("T6-A08 a second payment for the rest brings the balance to 0: paid", async () => {
    expect((await pay("T6-001", "500.00", "USD", "T6-PAY-001A")).json().invoice).toMatchObject({ balance_minor: "70000", lifecycle: "open" });
    const r = await pay("T6-001", "700.00", "USD", "T6-PAY-001B");
    expect(r.json().invoice).toMatchObject({ paid_minor: "120000", balance_minor: "0", lifecycle: "settled" });
    expect((await inv("T6-001")).status.code).toBe("paid");
  });
  it("T6-A09 0.10 + 0.20 pays a 0.30 invoice exactly", async () => {
    await pay("T6-015", "0.10", "USD", "T6-PAY-015A");
    const r = await pay("T6-015", "0.20", "USD", "T6-PAY-015B");
    expect(r.json().invoice).toMatchObject({ balance_minor: "0", lifecycle: "settled" });
  });
  it("T6-A10 an overpayment is warned about and sent for review, never silently accepted", async () => {
    const r = await pay("T6-006", "4250.00", "GBP", "T6-PAY-006A");
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().warnings.map((w: { message: string }) => w.message)).toEqual(["T6-006 will be overpaid by GBP 50.00: needs review"]);
    expect(r.json().invoice).toMatchObject({ balance_minor: "-5000", lifecycle: "settled" });
    expect((await inv("T6-006")).status.code).toBe("overpaid");
  });
  it("T6-A11 the same payment twice (same amount, date and reference) is refused as a duplicate", async () => {
    const r = await pay("T6-002", "1000.00", "USD", "T6-PAY-002A");
    expect(r.statusCode).toBe(400);
    expect(r.body).toContain("Duplicate");
    expect((await inv("T6-002")).balance_minor).toBe("300000");
  });
  it("T6-A12 wrong currency and too many decimals are refused; the balance does not move", async () => {
    expect((await pay("T6-005", "100.00", "EUR", "T6-PAY-005X")).statusCode).toBe(400);
    expect((await pay("T6-005", "100.005", "USD", "T6-PAY-005Y")).statusCode).toBe(400);
    expect((await inv("T6-005")).balance_minor).toBe("250000");
  });
});

describe("Task 6 / void and audited records are protected", () => {
  it("T6-A13 a payment on a void invoice, or on a draft, is refused", async () => {
    const v = await pay("T6-004", "100.00", "USD", "T6-PAY-004A");
    expect(v.statusCode).toBe(400);
    expect(v.body).toContain("void");
    expect((await pay("T6-011", "100.00", "USD", "T6-PAY-011A")).statusCode).toBe(400);
  });
  it("T6-A14 an issued invoice can't be deleted (only a NoChase draft can be discarded); it stays with its payments", async () => {
    const r = await call("DELETE", `/invoices/${(await inv("T6-001")).id}`);
    expect(r.statusCode).toBe(409);
    expect((await inv("T6-001"))).toMatchObject({ lifecycle: "settled", paid_minor: "120000" });
  });
});

describe("Task 6 / reminder candidates exclude paid, disputed and void invoices", () => {
  it("T6-A15 GET /priority lists only open, overdue, undisputed invoices with money owed", async () => {
    const d = await call("POST", `/invoices/${(await inv("T6-003")).id}/disputes`, { reason: "rate", note: "Synthetic: client queries the hours" });
    expect(d.statusCode, d.body).toBe(201);
    expect((await call("POST", "/payments/up-to-date", {})).statusCode).toBe(200);
    const r = await call("GET", "/priority");
    expect(r.statusCode).toBe(200);
    const listed = (r.json().clients as Array<{ invoices: Array<{ number: string }> }>).flatMap((c) => c.invoices.map((i) => i.number)).sort();
    console.log(`[task06] reminder candidates: ${listed.join(", ")}`);
    for (const n of ["T6-001", "T6-015"]) expect(listed, `${n} is paid`).not.toContain(n);
    expect(listed, "T6-006 is overpaid").not.toContain("T6-006");
    expect(listed, "T6-003 is disputed").not.toContain("T6-003");
    expect(listed, "T6-004 is void").not.toContain("T6-004");
    expect(listed, "T6-011 is a draft").not.toContain("T6-011");
    for (const n of ["T6-007", "T6-014"]) expect(listed, `${n} is not due`).not.toContain(n);
    expect(listed).toEqual(["T6-002", "T6-005", "T6-008", "T6-009", "T6-010", "T6-012", "T6-013", "T6-016", "T6-017", "T6-018", "T6-019", "T6-020"]);
  });
  it("T6-A16 each excluded invoice says why, from its own data", async () => {
    const m = await all();
    expect(m.get("T6-001")!.chase).toEqual({ allowed: false, reason: "Not open (paid)" });
    expect(m.get("T6-003")!.chase).toEqual({ allowed: false, reason: "Disputed" });
    expect(m.get("T6-004")!.chase).toEqual({ allowed: false, reason: "Not open (void)" });
    expect(m.get("T6-003")!.status.code).toBe("disputed");
  });
});
