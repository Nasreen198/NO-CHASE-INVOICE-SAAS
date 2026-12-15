/**
 * Milestone 2 integration tests (test.md M2-T01..T12 and FR-02..FR-05 acceptance criteria).
 * Runs against the TEST project (apps/api/.env.test) through the restricted API login. Synthetic data only.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let t01: U, t02: U, viewer: U, scratch: U, perf: U;
const biz: Record<string, string> = {};
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });

// ---------- fixtures (AS-06) -> the PRD import format ----------
type Fx = Record<string, string>;
const FIXTURES: Fx[] = (() => {
  const [head, ...lines] = readFileSync(new URL("../../../fixtures/sample-invoices.csv", import.meta.url), "utf8").trim().split(/\r?\n/);
  const cols = head!.split(",");
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i]!, v])));
})();
const dec = (minor: string | number, exp: number) => {
  const s = String(minor).padStart(exp + 1, "0");
  return exp ? `${s.slice(0, -exp)}.${s.slice(-exp)}` : s;
};
const STATUS: Record<string, string> = { draft: "draft", open: "open", paid: "open", void: "void" };
const INV_HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";

function invoiceCsv(rows: Fx[]): string {
  return [INV_HEAD, ...rows.map((r) => {
    const exp = Number(r.currency_exponent);
    const terms = r.issue_date ? r.terms_days : "";
    return [r.invoice_number, r.customer_name, "Accounts", r.contact_email, r.currency, dec(r.total_minor!, exp),
      r.issue_date, r.due_date, terms, "", STATUS[r.lifecycle_status!]].join(",");
  })].join("\n");
}
function paymentCsv(rows: Fx[]): string {
  const out = ["invoice_number,amount,currency,paid_on,kind,reference"];
  for (const r of rows) {
    const exp = Number(r.currency_exponent);
    if (r.paid_minor !== "0") out.push([r.invoice_number, dec(r.paid_minor!, exp), r.currency, "2026-11-15", "payment", `PAY-${r.invoice_id}`].join(","));
    if (r.credit_minor !== "0") out.push([r.invoice_number, dec(r.credit_minor!, exp), r.currency, "2026-11-16", "credit_note", `CN-${r.invoice_id}`].join(","));
    if (r.reversed_minor !== "0") out.push([r.invoice_number, dec(r.reversed_minor!, exp), r.currency, "2026-11-17", "reversal", `REV-${r.invoice_id}`].join(","));
  }
  return out.join("\n");
}
const balance = (r: Fx) => BigInt(r.total_minor!) - BigInt(r.paid_minor!) - BigInt(r.credit_minor!) + BigInt(r.reversed_minor!);

// ---------- helpers ----------
async function preview(u: U, kind: "invoices" | "payments", csv: string) {
  return app.inject({ method: "POST", url: `/imports/${kind}`, headers: auth(u), payload: { csv, file_name: `${kind}.csv` } });
}
async function commit(u: U, batchId: string, reasons?: Record<string, string>) {
  return app.inject({ method: "POST", url: `/imports/${batchId}/commit`, headers: auth(u), payload: reasons ? { reasons } : {} });
}
async function importOk(u: U, kind: "invoices" | "payments", csv: string) {
  const p = await preview(u, kind, csv);
  expect(p.statusCode, p.body).toBe(200);
  expect(p.json().errors, JSON.stringify(p.json().errors)).toEqual([]);
  const c = await commit(u, p.json().batch_id);
  expect(c.statusCode, c.body).toBe(200);
  return { preview: p.json(), commit: c.json() };
}
async function invoices(u: U, q = "") {
  const r = await app.inject({ method: "GET", url: `/invoices?limit=500${q}`, headers: auth(u) });
  expect(r.statusCode).toBe(200);
  return r.json() as { items: Array<Record<string, string>>; total: number };
}
async function invoiceByNumber(u: U, n: string) {
  return (await invoices(u, `&q=${encodeURIComponent(n)}`)).items.find((i) => i.invoice_number === n)!;
}
async function pay(u: U, invoiceId: string, body: Record<string, string>) {
  return app.inject({ method: "POST", url: `/invoices/${invoiceId}/payments`, headers: auth(u), payload: body });
}

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [t01, t02, viewer, scratch, perf] = (await Promise.all(["m2-t01", "m2-t02", "m2-viewer", "m2-scratch", "m2-perf"].map((l) => createUser(l)))) as [U, U, U, U, U];
  for (const [u, name, tz] of [[t01, "Fixture t-01", "UTC"], [t02, "Fixture t-02", "Europe/Berlin"], [scratch, "Scratch", "UTC"], [perf, "Perf", "UTC"]] as const) {
    const r = await app.inject({ method: "POST", url: "/businesses", headers: auth(u), payload: { name, time_zone: tz, home_currency: "USD" } });
    expect(r.statusCode).toBe(201);
    biz[u.id] = r.json().business.id;
  }
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'viewer')", [viewer.id, biz[t01.id]]);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M2-T01 / AC1: all 20 fixtures import, balances = total − payments − credits + reversals", () => {
  it("imports invoices and payments for both tenants", async () => {
    for (const [u, tenant] of [[t01, "t-01"], [t02, "t-02"]] as const) {
      const rows = FIXTURES.filter((f) => f.tenant_id === tenant);
      const inv = await importOk(u, "invoices", invoiceCsv(rows));
      expect(inv.commit.created).toBe(rows.length);
      const payRows = paymentCsv(rows);
      if (payRows.includes("\n")) await importOk(u, "payments", payRows);
    }
  });
  it("each tenant sees only its own invoices (19 + 1 = 20)", async () => {
    const a = await invoices(t01);
    const b = await invoices(t02);
    expect(a.total).toBe(19);
    expect(b.total).toBe(1);
    expect(b.items[0]!.invoice_number).toBe("INV-2001");
    expect(a.items.some((i) => i.invoice_number === "INV-2001")).toBe(false);
  });
  it("every balance matches the reference rule, in its own currency and exponent", async () => {
    const all = [...(await invoices(t01)).items, ...(await invoices(t02)).items];
    for (const f of FIXTURES) {
      const i = all.find((x) => x.invoice_number === f.invoice_number)!;
      expect(i.currency, f.invoice_id).toBe(f.currency);
      expect(Number(i.currency_exponent), f.invoice_id).toBe(Number(f.currency_exponent));
      expect(BigInt(i.balance_minor!), f.invoice_id).toBe(balance(f));
    }
  });
  it("status follows the money: paid → settled, overpaid → settled, draft and void kept", async () => {
    const all = (await invoices(t01)).items;
    const by = (n: string) => all.find((i) => i.invoice_number === n)!;
    expect(by("INV-001").lifecycle).toBe("draft");
    expect(by("INV-001").due_date).toBeNull();
    expect(by("INV-008").lifecycle).toBe("settled");
    expect(by("INV-010").lifecycle).toBe("settled");
    expect(BigInt(by("INV-010").balance_minor!)).toBe(-5000n);
    expect(by("INV-009").lifecycle).toBe("open");
    expect(by("INV-013").lifecycle).toBe("void");
  });
  it("M2-T08: partial payment on inv-007 leaves 300000 minor units", async () => {
    expect((await invoiceByNumber(t01, "INV-007")).balance_minor).toBe("300000");
  });
  it("JPY (0 decimals) and KWD (3 decimals) are stored exactly (AC3)", async () => {
    const jpy = await invoiceByNumber(t01, "INV-016");
    const kwd = await invoiceByNumber(t01, "INV-017");
    expect([jpy.total_minor, String(jpy.currency_exponent)]).toEqual(["125000", "0"]);
    expect([kwd.total_minor, String(kwd.currency_exponent)]).toEqual(["310000", "3"]);
  });
  it("FR-02 AC3: one import batch and one audit event per invoice", async () => {
    const b = await owner.query("select count(*)::int n from import_batches where business_id = $1 and type = 'invoices' and status = 'committed'", [biz[t01.id]]);
    expect(b.rows[0].n).toBe(1);
    const a = await owner.query("select count(*)::int n from audit_events where business_id = $1 and entity = 'invoice' and action = 'imported'", [biz[t01.id]]);
    expect(a.rows[0].n).toBe(19);
  });
  it("re-importing the same file changes nothing (all unchanged)", async () => {
    const p = await preview(t01, "invoices", invoiceCsv(FIXTURES.filter((f) => f.tenant_id === "t-01")));
    expect(p.json().summary).toMatchObject({ new_invoices: 0, changes: 0, errors: 0 });
    expect(p.json().can_commit).toBe(false);
  });
});

describe("FR-02: preview, commit and changes", () => {
  it("AC1/AC2: a 10-row file shows 10 rows, 0 errors, and commits 150000.00 as 15000000", async () => {
    const lines = Array.from({ length: 10 }, (_, i) => `TEN-${i},Ten Client ${i % 3},Pat,pat${i % 3}@ten.example.com,USD,150000.00,2026-11-01,,30,PO-${i},`);
    const p = await preview(scratch, "invoices", [INV_HEAD, ...lines].join("\n"));
    expect(p.json()).toMatchObject({ rows: 10, can_commit: true, summary: { new_invoices: 10, errors: 0, new_customers: 3 } });
    expect((await commit(scratch, p.json().batch_id)).json()).toMatchObject({ created: 10, customers: 3 });
    const i = await invoiceByNumber(scratch, "TEN-0");
    expect(i.total_minor).toBe("15000000");
    expect(i.due_date).toBe("2026-12-01");
    expect(i.contact_email).toBe("pat0@ten.example.com");
  });
  it("a committed batch can't be committed twice", async () => {
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nTWICE-1,Twice,,,USD,10.00,,2026-12-01,,,`);
    expect((await commit(scratch, p.json().batch_id)).statusCode).toBe(200);
    const again = await commit(scratch, p.json().batch_id);
    expect([again.statusCode, again.json().code]).toEqual([409, "already_committed"]);
  });
  it("an existing number with a changed amount is a change that needs a reason", async () => {
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nTEN-1,Ten Client 1,,,USD,140000.00,2026-11-01,,30,PO-1,`);
    expect(p.json().summary).toMatchObject({ changes: 1, new_invoices: 0 });
    expect(p.json().changes[0].fields).toEqual([{ field: "total", from: "150000.00", to: "140000.00" }]);
    const noReason = await commit(scratch, p.json().batch_id);
    expect([noReason.statusCode, noReason.json().code]).toEqual([400, "reasons_required"]);
    const ok = await commit(scratch, p.json().batch_id, { "TEN-1": "Discount agreed by phone" });
    expect(ok.json()).toMatchObject({ updated: 1, created: 0 });
    expect((await invoiceByNumber(scratch, "TEN-1")).total_minor).toBe("14000000");
    const a = await owner.query("select reason, before, after from audit_events where business_id = $1 and action = 'updated_by_import'", [biz[scratch.id]]);
    expect(a.rows[0]).toMatchObject({ reason: "Discount agreed by phone", before: { total: "150000.00" }, after: { total: "140000.00" } });
  });
  it("an existing paid invoice is locked", async () => {
    const i = await invoiceByNumber(scratch, "TEN-2");
    expect((await pay(scratch, i.id!, { amount: "150000.00", currency: "USD", paid_on: "2026-11-20" })).statusCode).toBe(201);
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nTEN-2,Ten Client 2,,,USD,1.00,2026-11-01,,30,PO-2,`);
    expect(p.json().errors[0].message).toBe("TEN-2 is paid and locked; it can't be changed by import");
  });
  it("currency can't change on an existing invoice", async () => {
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nTEN-3,Ten Client 0,,,EUR,150000.00,2026-11-01,,30,PO-3,`);
    expect(p.json().errors[0]).toMatchObject({ column: "currency", message: "Currency can't change on an existing invoice (USD)" });
  });
});

describe("FR-03: validation blocks the commit (D8)", () => {
  it("M2-T02 / AC5: an error gives row and column, and Commit is refused", async () => {
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nGOOD-1,Good,,,USD,10.00,,2026-12-01,,,\n,Bad,,,USD,10.00,,2026-12-01,,,`);
    expect(p.json().errors).toEqual([{ row: 3, column: "invoice_number", message: "invoice_number is required" }]);
    expect(p.json().can_commit).toBe(false);
    const c = await commit(scratch, p.json().batch_id);
    expect([c.statusCode, c.json().code]).toEqual([409, "has_errors"]);
    expect((await invoices(scratch, "&q=GOOD-1")).total).toBe(0); // nothing imported, not even the good row
  });
  it("M2-T03 / AC1-AC3: bad amounts and currencies are rejected with clear messages", async () => {
    const p = await preview(scratch, "invoices", [INV_HEAD,
      "M-1,Acme,,,INR,\"1,00,000\",,2026-12-01,,,", "M-2,Acme,,,INR,₹500,,2026-12-01,,,", "M-3,Acme,,,USD,-5,,2026-12-01,,,",
      "M-4,Acme,,,US$,10,,2026-12-01,,,", "M-5,Acme,,,XAU,10,,2026-12-01,,,", "M-6,Acme,,,INR,\"1,50,000\",,2026-12-01,,,"].join("\n"));
    const msg = Object.fromEntries((p.json().errors as Array<{ row: number; message: string }>).map((e) => [e.row, e.message]));
    expect(msg).toEqual({
      2: "Use digits and a dot, e.g. 150000.00", 3: "Use digits and a dot, e.g. 150000.00", 4: "Use digits and a dot, e.g. 150000.00",
      5: "Invalid currency code", 6: "Currency not supported", 7: "Use digits and a dot, e.g. 150000.00",
    });
  });
  it("M2-T04: USD 10.005, JPY 10.5 and KWD 1.2345 rejected; KWD 1.234 and JPY 1500 accepted", async () => {
    const p = await preview(scratch, "invoices", [INV_HEAD,
      "E-1,Acme,,,USD,10.005,,2026-12-01,,,", "E-2,Acme,,,JPY,10.5,,2026-12-01,,,", "E-3,Acme,,,KWD,1.2345,,2026-12-01,,,",
      "E-4,Acme,,,KWD,1.234,,2026-12-01,,,", "E-5,Acme,,,jpy,1500,,2026-12-01,,,", "E-6,Acme,,,USD,1.234,,2026-12-01,,,"].join("\n"));
    expect((p.json().errors as Array<{ row: number }>).map((e) => e.row)).toEqual([2, 3, 4, 7]);
    expect(p.json().new_invoices.map((i: { invoice_number: string; total: string; currency: string }) => [i.invoice_number, i.currency, i.total]))
      .toEqual([["E-4", "KWD", "1.234"], ["E-5", "JPY", "1500"]]);
  });
  it("M2-T06 / AC4: due before issue, and due ≠ issue + terms", async () => {
    const p = await preview(scratch, "invoices", [INV_HEAD, "D-1,Acme,,,USD,10,2026-11-10,2026-11-01,,,", "D-2,Acme,,,USD,10,2026-11-01,2026-11-20,30,,"].join("\n"));
    expect(p.json().errors.map((e: { message: string }) => e.message)).toEqual([
      "due_date is before issue_date", "due_date and terms_days disagree (issue_date + 30 days is 2026-12-01)"]);
  });
  it("BOM, CRLF and blank trailing rows are fine", async () => {
    const p = await preview(scratch, "invoices", `﻿${INV_HEAD}\r\nBOM-1,Bom Co,,,usd,5.00,,2026-12-01,,,\r\n\r\n,,,,,,,,,,\r\n`);
    expect(p.json()).toMatchObject({ rows: 1, can_commit: true });
    expect(p.json().new_invoices[0].currency).toBe("USD");
  });
  it("a file over 5,000 rows is refused", async () => {
    const lines = Array.from({ length: 5001 }, (_, i) => `BIG-${i},Big,,,USD,1.00,,2026-12-01,,,`);
    const p = await preview(scratch, "invoices", [INV_HEAD, ...lines].join("\n"));
    expect(p.json().errors[0].message).toBe("The file has 5001 rows; the limit is 5000");
  });
});

describe("M2-T05: formula-like cells are stored as text and neutralised on export", () => {
  it("stores the text exactly and escapes it in the CSV export", async () => {
    const formula = '=HYPERLINK("http://evil.example.com","Click")';
    await importOk(scratch, "invoices", `${INV_HEAD}\nF-1,"${formula.replace(/"/g, '""')}",,,USD,10.00,,2026-12-01,,,`);
    const c = await owner.query("select name from customers where business_id = $1 and name like '=HYPERLINK%'", [biz[scratch.id]]);
    expect(c.rows[0].name).toBe(formula);
    const exp = await app.inject({ method: "GET", url: "/invoices/export.csv", headers: auth(scratch) });
    expect(exp.statusCode).toBe(200);
    expect(exp.headers["content-type"]).toMatch(/text\/csv/);
    expect(exp.body).toContain(`"'=HYPERLINK(""http://evil.example.com"",""Click"")"`);
    expect(exp.body).not.toMatch(/(^|,)=HYPERLINK/m);
  });
});

describe("FR-04: payments", () => {
  let inr = "", usd = "";
  beforeAll(async () => {
    await importOk(scratch, "invoices", [INV_HEAD, "P-INR,Rupee Co,,,INR,5000.00,2026-10-01,,30,,", "P-USD,Dollar Co,,,USD,1000.00,2026-10-01,,30,,", "P-DRAFT,Dollar Co,,,USD,10.00,,,,,draft"].join("\n"));
    inr = (await invoiceByNumber(scratch, "P-INR")).id!;
    usd = (await invoiceByNumber(scratch, "P-USD")).id!;
  });
  it("M2-T07 / AC1: a EUR payment on an INR invoice is rejected (manual and CSV)", async () => {
    const r = await pay(scratch, inr, { amount: "100.00", currency: "EUR", paid_on: "2026-11-20" });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toBe("Payment currency EUR doesn't match the invoice currency INR");
    const p = await preview(scratch, "payments", "invoice_number,amount,currency,paid_on\nP-INR,100.00,EUR,2026-11-20");
    expect(p.json().errors[0].message).toBe("Payment currency EUR doesn't match the invoice currency INR");
  });
  it("AC2: a duplicate row is rejected in the preview (in the file and against recorded payments)", async () => {
    const csv = "invoice_number,amount,currency,paid_on,reference\nP-INR,100.00,INR,2026-11-20,UTR-1\nP-INR,100.00,INR,2026-11-20,UTR-1";
    const p = await preview(scratch, "payments", csv);
    expect(p.json().errors).toEqual([{ row: 3, column: null, message: "Duplicate: this invoice already has the same amount, date and reference" }]);
    await importOk(scratch, "payments", "invoice_number,amount,currency,paid_on,reference\nP-INR,100.00,INR,2026-11-20,UTR-1");
    const again = await preview(scratch, "payments", "invoice_number,amount,currency,paid_on,reference\nP-INR,100.00,INR,2026-11-20,UTR-1");
    expect(again.json().errors[0].message).toMatch(/Duplicate/);
  });
  it("AC3: a manual payment records who entered it", async () => {
    const r = await pay(scratch, inr, { amount: "50.00", currency: "INR", paid_on: "2026-11-21", reference: "cash" });
    expect(r.statusCode).toBe(201);
    const row = await owner.query("select recorded_by, source, amount_minor::text from payments where id = $1", [r.json().payment_id]);
    expect(row.rows[0]).toEqual({ recorded_by: scratch.id, source: "manual", amount_minor: "5000" });
    const a = await owner.query("select actor from audit_events where entity = 'payment' and entity_id = $1", [r.json().payment_id]);
    expect(a.rows[0].actor).toBe(scratch.id);
  });
  it("unknown invoice, future date, draft invoice and Viewer are refused", async () => {
    const p = await preview(scratch, "payments", "invoice_number,amount,currency,paid_on\nNOPE,1.00,USD,2026-11-20\nP-USD,1.00,USD,2099-01-01\nP-DRAFT,1.00,USD,2026-11-20");
    expect(p.json().errors.map((e: { message: string }) => e.message)).toEqual([
      "No invoice NOPE in this business", "paid_on can't be in the future", "P-DRAFT is draft; payments need an issued invoice"]);
    expect((await pay(viewer, usd, { amount: "1.00", currency: "USD", paid_on: "2026-11-20" })).statusCode).toBe(403);
    expect((await preview(viewer, "payments", "x")).statusCode).toBe(403);
  });
  it("another business's invoice or batch is not found", async () => {
    expect((await pay(t02, usd, { amount: "1.00", currency: "USD", paid_on: "2026-11-20" })).statusCode).toBe(404);
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nX-1,X,,,USD,1.00,,2026-12-01,,,`);
    expect((await commit(t02, p.json().batch_id)).statusCode).toBe(404);
  });
  it("recorded payments can't be edited or deleted by the API role (ledger)", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('role','api_user',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: scratch.id })]);
      await expect(c.query("update payments set amount_minor = 1 where invoice_id = $1", [inr])).rejects.toThrow(/permission denied/);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});

describe("FR-05: balances and partial payments", () => {
  let id = "";
  beforeAll(async () => {
    await importOk(scratch, "invoices", `${INV_HEAD}\nB-1,Balance Co,,,USD,1000.00,2026-10-01,2026-10-31,,,`);
    id = (await invoiceByNumber(scratch, "B-1")).id!;
  });
  it("AC1: $1,000.00 with $400.00 paid leaves $600.00", async () => {
    const r = await pay(scratch, id, { amount: "400.00", currency: "USD", paid_on: "2026-11-10" });
    expect(r.json().invoice).toMatchObject({ balance_minor: "60000", lifecycle: "open" });
  });
  it("credit note larger than the balance is rejected", async () => {
    const r = await pay(scratch, id, { amount: "600.01", currency: "USD", paid_on: "2026-11-10", kind: "credit_note" });
    expect(r.json().message).toBe("Credit note is larger than the balance (USD 600.00)");
  });
  it("AC2/AC3: a further $600.00 settles it; due date unchanged", async () => {
    const r = await pay(scratch, id, { amount: "600.00", currency: "USD", paid_on: "2026-11-22" });
    expect(r.json().invoice).toMatchObject({ balance_minor: "0", lifecycle: "settled" });
    expect((await invoiceByNumber(scratch, "B-1")).due_date).toBe("2026-10-31");
  });
  it("M2-T09: a reversal reopens the invoice with a review hold", async () => {
    const big = await pay(scratch, id, { amount: "1000.01", currency: "USD", paid_on: "2026-11-22", kind: "reversal" });
    expect(big.json().message).toBe("Reversal is more than the payments recorded (USD 1000.00)");
    const r = await pay(scratch, id, { amount: "600.00", currency: "USD", paid_on: "2026-11-22", kind: "reversal" });
    expect(r.json().invoice).toMatchObject({ balance_minor: "60000", lifecycle: "open", reversed_minor: "60000" });
    const h = await owner.query("select type from holds where invoice_id = $1", [id]);
    expect(h.rows.map((x) => x.type)).toEqual(["reopened_needs_review"]);
  });
  it("overpayment settles and warns 'needs review'", async () => {
    const r = await pay(scratch, id, { amount: "700.00", currency: "USD", paid_on: "2026-11-22", reference: "over" });
    expect(r.json().invoice).toMatchObject({ balance_minor: "-10000", lifecycle: "settled" });
    expect(r.json().warnings[0].message).toBe("B-1 will be overpaid by USD 100.00: needs review");
  });
  it("invoice detail lists its payments and balance", async () => {
    const r = await app.inject({ method: "GET", url: `/invoices/${id}`, headers: auth(scratch) });
    expect(r.json()).toMatchObject({ invoice_number: "B-1", total_minor: "100000", balance_minor: "-10000" });
    expect(r.json().payments.map((p: { kind: string }) => p.kind)).toEqual(["payment", "payment", "reversal", "payment"]);
  });
});

describe("M2-T10: amounts beyond 2^53 stay exact", () => {
  it("IRR 100,000,000,000,000.00 is returned as an exact string", async () => {
    await importOk(scratch, "invoices", `${INV_HEAD}\nHUGE-1,Huge Co,,,IRR,100000000000000.00,,2026-12-01,,,\nHUGE-2,Huge Co,,,USD,90071992547409.93,,2026-12-01,,,`);
    expect((await invoiceByNumber(scratch, "HUGE-1")).total_minor).toBe("10000000000000000");
    const h2 = await invoiceByNumber(scratch, "HUGE-2");
    const r = await app.inject({ method: "GET", url: `/invoices/${h2.id}`, headers: auth(scratch) });
    expect(r.json().total_minor).toBe("9007199254740993");
    expect(r.json().balance_minor).toBe("9007199254740993");
  });
});

describe("M2-T11 / AC5: 1,000 rows preview + commit ≤ 10 s", () => {
  it("imports 1,000 invoices for 200 customers within the limit", async () => {
    const lines = Array.from({ length: 1000 }, (_, i) => `PERF-${i},Perf Client ${i % 200},,ap${i % 200}@perf.example.com,USD,${100 + i}.50,2026-10-01,,30,,`);
    const t0 = performance.now();
    const p = await preview(perf, "invoices", [INV_HEAD, ...lines].join("\n"));
    const c = await commit(perf, p.json().batch_id);
    const ms = performance.now() - t0;
    expect(c.json()).toMatchObject({ created: 1000, customers: 200 });
    console.log(`1,000-row preview + commit: ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(10_000);
    expect((await invoices(perf)).total).toBe(1000);
  }, 30_000);
});

describe("Viewer can read but not import", () => {
  it("lists invoices; import is 403", async () => {
    expect((await invoices(viewer)).total).toBe(19);
    expect((await preview(viewer, "invoices", "x")).statusCode).toBe(403);
  });
});

describe("Milestone 2 audit fixes (V2-xx)", () => {
  const PAY_HEAD = "invoice_number,amount,currency,paid_on,kind,reference";
  beforeAll(async () => {
    await importOk(scratch, "invoices", [INV_HEAD,
      "AF-VOID,Audit Fix Co,,,USD,100.00,,2026-11-01,,,void", "AF-PAID,Audit Fix Co,,,USD,100.00,,2026-11-01,,,",
      "AF-LOWER,Audit Fix Co,,,USD,100.00,,2026-11-01,,,", "AF-CREDIT,Audit Fix Co,,,USD,100.00,,2026-11-01,,,",
      "AF-REV,Audit Fix Co,,,USD,100.00,,2026-11-01,,,", "AF-RACE,Audit Fix Co,,,USD,100.00,,2026-11-01,,,"].join("\n"));
  });

  it("V2-14: a Viewer gets 403 on every write route even with an empty body", async () => {
    for (const url of ["/imports/invoices", "/imports/payments", `/imports/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/commit`]) {
      const r = await app.inject({ method: "POST", url, headers: auth(viewer) });
      expect(r.statusCode, url).toBe(403);
    }
    const inv = await invoiceByNumber(t01, "INV-004");
    expect((await app.inject({ method: "POST", url: `/invoices/${inv.id}/payments`, headers: auth(viewer) })).statusCode).toBe(403);
  });

  it("a payment on a void invoice is refused", async () => {
    const p = await preview(scratch, "payments", `${PAY_HEAD}\nAF-VOID,1.00,USD,2026-11-20,,`);
    expect(p.json().errors[0].message).toBe("AF-VOID is void; payments need an issued invoice");
  });

  it("V2-11: a file without a status keeps void invoices void; an invoice with payments can't become void", async () => {
    const keep = await preview(scratch, "invoices", "invoice_number,customer_name,currency,total,due_date\nAF-VOID,Audit Fix Co,USD,100.00,2026-11-01");
    expect(keep.json().summary).toMatchObject({ changes: 0, unchanged: 1 });
    const paid = await invoiceByNumber(scratch, "AF-PAID");
    expect((await pay(scratch, paid.id!, { amount: "10.00", currency: "USD", paid_on: "2026-11-20" })).statusCode).toBe(201);
    const v = await preview(scratch, "invoices", `${INV_HEAD}\nAF-PAID,Audit Fix Co,,,USD,100.00,,2026-11-01,,,void`);
    expect(v.json().errors[0].message).toBe("AF-PAID has payments, so it can't become void");
  });

  it("V2-11/V2-12: lowering a total below what was received warns, settles, and opens an overpaid review task", async () => {
    const i = await invoiceByNumber(scratch, "AF-LOWER");
    await pay(scratch, i.id!, { amount: "60.00", currency: "USD", paid_on: "2026-11-20" });
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nAF-LOWER,Audit Fix Co,,,USD,50.00,,2026-11-01,,,`);
    expect(p.json().warnings[0].message).toBe("AF-LOWER: the new total is not more than the USD 60.00 already received, so it will be marked paid and overpaid");
    expect((await commit(scratch, p.json().batch_id, { "AF-LOWER": "Corrected invoice" })).statusCode).toBe(200);
    const after = await invoiceByNumber(scratch, "AF-LOWER");
    expect([after.lifecycle, after.balance_minor]).toEqual(["settled", "-1000"]);
    const t = await owner.query("select kind from followup_tasks where invoice_id = $1", [i.id]);
    expect(t.rows.map((r) => r.kind)).toEqual(["overpaid_review"]);
  });

  it("a credit note can settle an invoice", async () => {
    const i = await invoiceByNumber(scratch, "AF-CREDIT");
    const r = await pay(scratch, i.id!, { amount: "100.00", currency: "USD", paid_on: "2026-11-20", kind: "credit_note" });
    expect(r.json().invoice).toMatchObject({ balance_minor: "0", lifecycle: "settled" });
  });

  it("V2-12: settling and reopening twice keeps a single open review hold", async () => {
    const i = await invoiceByNumber(scratch, "AF-REV");
    for (const ref of ["a", "b"]) {
      await pay(scratch, i.id!, { amount: "100.00", currency: "USD", paid_on: "2026-11-20", reference: ref });
      await pay(scratch, i.id!, { amount: "100.00", currency: "USD", paid_on: "2026-11-21", kind: "reversal", reference: ref });
    }
    const h = await owner.query("select count(*)::int n from holds where invoice_id = $1 and type = 'reopened_needs_review' and released_at is null", [i.id]);
    expect(h.rows[0].n).toBe(1);
  });

  it("V2-01: an import commit and a payment at the same moment never leave a void invoice with a payment", async () => {
    const i = await invoiceByNumber(scratch, "AF-RACE");
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nAF-RACE,Audit Fix Co,,,USD,100.00,,2026-11-01,,,void`);
    expect(p.json().can_commit).toBe(true);
    const [c, m] = await Promise.all([
      commit(scratch, p.json().batch_id, { "AF-RACE": "Cancelled" }),
      pay(scratch, i.id!, { amount: "5.00", currency: "USD", paid_on: "2026-11-20" }),
    ]);
    const s = await owner.query("select lifecycle::text, (select count(*)::int from payments where invoice_id = $1) n from invoices where id = $1", [i.id]);
    expect(s.rows[0].lifecycle === "void" && s.rows[0].n > 0, `commit ${c.statusCode}, payment ${m.statusCode}`).toBe(false);
    expect([200, 409]).toContain(c.statusCode);
  });

  it("V2-01b: a payment that commits while the import commit waits for the invoice lock is not missed (deterministic)", async () => {
    // M12 audit: V2-01 above passed or failed depending on timing. This forces the order: the payment is written and the
    // invoice row locked first, the import commit then waits for that lock, and only then does the payment commit.
    await importOk(scratch, "invoices", `${INV_HEAD}\nAF-RACE2,Audit Fix Co,,,USD,100.00,,2026-11-01,,,open`);
    const i = await invoiceByNumber(scratch, "AF-RACE2");
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nAF-RACE2,Audit Fix Co,,,USD,100.00,,2026-11-01,,,void`);
    expect(p.json().can_commit).toBe(true); // no payment yet, so the preview allows it
    const holder = await owner.connect();
    let commitCall: ReturnType<typeof commit> | undefined;
    try {
      await holder.query("begin");
      await holder.query("select id from invoices where id = $1 for update", [i.id]);
      await holder.query(
        "insert into payments (business_id, invoice_id, kind, amount_minor, currency, paid_on, source) values ($1, $2, 'payment', 500, 'USD', '2026-11-20', 'manual')",
        [biz[scratch.id], i.id]);
      commitCall = commit(scratch, p.json().batch_id, { "AF-RACE2": "Cancelled" });
      let waiting = 0;
      for (let k = 0; k < 60 && !waiting; k++) {
        await new Promise((r) => setTimeout(r, 500));
        waiting = (await owner.query("select count(*)::int n from pg_stat_activity where wait_event_type = 'Lock' and pid <> pg_backend_pid()")).rows[0].n;
      }
      expect(waiting, "the import commit never waited for the lock").toBeGreaterThan(0);
      await holder.query("commit");
    } finally {
      await holder.query("rollback").catch(() => undefined);
      holder.release();
    }
    const c = await commitCall!;
    const s = await owner.query("select lifecycle::text, (select count(*)::int from payments where invoice_id = $1) n from invoices where id = $1", [i.id]);
    expect(s.rows[0].n).toBe(1);
    expect(s.rows[0].lifecycle, `commit answered ${c.statusCode}`).not.toBe("void");
    expect(c.statusCode).toBe(409);
  });

  it("V2-03: an expired preview can't be committed, and a committed one keeps no file content", async () => {
    const p = await preview(scratch, "invoices", `${INV_HEAD}\nAF-OLD,Audit Fix Co,,,USD,1.00,,2026-12-01,,,`);
    await owner.query("update import_batches set created_at = now() - interval '25 hours' where id = $1", [p.json().batch_id]);
    const c = await commit(scratch, p.json().batch_id);
    expect([c.statusCode, c.json().code]).toEqual([409, "preview_expired"]);
    const ok = await preview(scratch, "invoices", `${INV_HEAD}\nAF-NEW,Audit Fix Co,,,USD,1.00,,2026-12-01,,,`);
    await commit(scratch, ok.json().batch_id);
    const b = await owner.query("select status, payload from import_batches where id = $1", [ok.json().batch_id]);
    expect(b.rows[0]).toEqual({ status: "committed", payload: null });
    const old = await owner.query("select status, payload from import_batches where id = $1", [p.json().batch_id]);
    expect(old.rows[0]).toEqual({ status: "expired", payload: null });
  });

  it("V2-16: foreign ids on the new routes are 404 and logged as security events", async () => {
    const theirs = await invoiceByNumber(t01, "INV-004");
    expect((await pay(scratch, theirs.id!, { amount: "1.00", currency: "USD", paid_on: "2026-11-20" })).statusCode).toBe(404);
    const tb = await preview(t01, "invoices", `${INV_HEAD}\nT-X,X,,,USD,1.00,,2026-12-01,,,`);
    expect((await commit(scratch, tb.json().batch_id)).statusCode).toBe(404);
    const ev = await owner.query("select entity_id from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [biz[scratch.id]]);
    expect(ev.rows.map((r) => r.entity_id)).toEqual(expect.arrayContaining([theirs.id, tb.json().batch_id]));
  });

  it("V2-15: a repeated query parameter doesn't crash the list", async () => {
    const r = await app.inject({ method: "GET", url: "/invoices?q=AF&q=zzz", headers: auth(scratch) });
    expect(r.statusCode).toBe(200);
  });
});
