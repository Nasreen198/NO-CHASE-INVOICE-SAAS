/**
 * Milestone 2 unit tests: money parsing, CSV reading and row validation. No database (runs in CI).
 */
import { describe, expect, it } from "vitest";
import { csvCell, parseCsv } from "../src/csv.js";
import { checkCurrency, parseAmount, toDecimal } from "../src/money.js";
import { isIsoDate, readInvoiceCsv, validateInvoiceRecords, validatePaymentRecords } from "../src/imports.js";

const amt = (v: string, c: string) => {
  const cur = checkCurrency(c);
  if ("error" in cur) return cur.error;
  const r = parseAmount(v, cur.code, cur.exponent);
  return "error" in r ? r.error : r.minor;
};

describe("money (D7, FR-03)", () => {
  it("parses by the currency's exponent", () => {
    expect(amt("150000.00", "USD")).toBe(15000000n);
    expect(amt("150000", "USD")).toBe(15000000n);
    expect(amt("2500.5", "USD")).toBe(250050n);
    expect(amt("1500", "JPY")).toBe(1500n);
    expect(amt("12.345", "KWD")).toBe(12345n);
    expect(amt("1.234", "KWD")).toBe(1234n);
  });
  it("rejects too many decimals for the currency (M2-T04, AC3)", () => {
    expect(amt("10.005", "USD")).toMatch(/at most 2 decimal/);
    expect(amt("1.234", "USD")).toMatch(/at most 2 decimal/);
    expect(amt("10.5", "JPY")).toBe("JPY has no decimal places, e.g. 1500");
    expect(amt("1.2345", "KWD")).toMatch(/at most 3 decimal/);
  });
  it("rejects grouping, symbols, signs and zero (M2-T03)", () => {
    expect(amt("1,50,000", "INR")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("1,00,000", "INR")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("1,500.00", "USD")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("₹500", "INR")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("$5", "USD")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("-5", "USD")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("0.00", "USD")).toBe("Amount must be more than zero");
    expect(amt("1e5", "USD")).toBe("Use digits and a dot, e.g. 150000.00");
    expect(amt("99999999999999999999", "USD")).toBe("Amount is too large");
  });
  it("checks currency codes with the PRD's wording (FR-03 AC1, AC2)", () => {
    expect(checkCurrency("US$")).toEqual({ error: "Invalid currency code" });
    expect(checkCurrency("XAU")).toEqual({ error: "Currency not supported" });
    expect(checkCurrency("ZZZ")).toEqual({ error: "Currency not supported" });
    expect(checkCurrency("usd")).toEqual({ code: "USD", exponent: 2 });
    expect(checkCurrency(" jpy ")).toEqual({ code: "JPY", exponent: 0 });
  });
  it("keeps values beyond 2^53 exact (M2-T10)", () => {
    expect(amt("100000000000000.00", "IRR")).toBe(10000000000000000n);
    expect(amt("90071992547409.93", "USD")).toBe(9007199254740993n); // 2^53 + 1
    expect(toDecimal(9007199254740993n, 2)).toBe("90071992547409.93");
    expect(toDecimal("1500", 0)).toBe("1500");
    expect(toDecimal("5", 3)).toBe("0.005");
    expect(toDecimal(-5000n, 2)).toBe("-50.00");
  });
  it("round-trips JPY and KWD exactly (AC3)", () => {
    for (const [v, c, e] of [["1500", "JPY", 0], ["12.345", "KWD", 3], ["0.001", "KWD", 3], ["4000.00", "USD", 2]] as const) {
      expect(toDecimal(amt(v, c) as bigint, e)).toBe(v);
    }
  });
});

describe("CSV reader", () => {
  it("handles BOM, CRLF, quotes, embedded commas/newlines and blank trailing rows", () => {
    const r = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n"multi\nline",2\r\n\r\n,\r\n', 10);
    expect(r.errors).toEqual([]);
    expect(r.headers).toEqual(["a", "b"]);
    expect(r.records.map((x) => x.values)).toEqual([{ a: "x, y", b: 'say "hi"' }, { a: "multi\nline", b: "2" }]);
    expect(r.records.map((x) => x.row)).toEqual([2, 3]);
  });
  it("normalises header case and spaces", () => {
    expect(parseCsv(" Invoice_Number ,TOTAL\n1,2", 10).headers).toEqual(["invoice_number", "total"]);
  });
  it("reports an unclosed quote, extra cells and too many rows", () => {
    expect(parseCsv('a\n"oops', 10).errors[0]?.message).toMatch(/never closed/);
    expect(parseCsv("a,b\n1,2,3", 10).errors[0]?.message).toMatch(/3 values/);
    expect(parseCsv("a\n1\n2\n3", 2).errors[0]?.message).toMatch(/limit is 2/);
  });
  it("neutralises formulas on export (M2-T05)", () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe(`"'=HYPERLINK(""http://x"",""y"")"`);
    expect(csvCell("+cmd")).toBe(`"'+cmd"`);
    expect(csvCell("@SUM(1)")).toBe(`"'@SUM(1)"`);
    expect(csvCell("-50.00")).toBe("-50.00");
    expect(csvCell("Acme, Ltd")).toBe('"Acme, Ltd"');
    expect(csvCell(null)).toBe("");
  });
});

const HEAD = "invoice_number,customer_name,contact_email,currency,total,issue_date,due_date,terms_days,status";
const one = (line: string) => {
  const r = readInvoiceCsv(`${HEAD}\n${line}`);
  return validateInvoiceRecords(r.records);
};

describe("invoice row validation (FR-03)", () => {
  it("accepts a valid row and derives due_date from terms", () => {
    const v = one("INV-1,Acme,ap@acme.example.com,usd,1000.00,2026-10-01,,30,");
    expect(v.errors).toEqual([]);
    expect(v.rows[0]).toMatchObject({ currency: "USD", total_minor: 100000n, due_date: "2026-10-31", status: "open" });
  });
  it("missing invoice_number gives a row/column error (M2-T02)", () => {
    expect(one(",Acme,,USD,10,2026-10-01,2026-10-31,,").errors).toEqual([{ row: 2, column: "invoice_number", message: "invoice_number is required" }]);
  });
  it("due before issue, and due vs terms disagreement (M2-T06, AC4)", () => {
    expect(one("A,Acme,,USD,10,2026-10-10,2026-10-01,,").errors[0]?.message).toBe("due_date is before issue_date");
    expect(one("A,Acme,,USD,10,2026-10-01,2026-10-20,30,").errors[0]?.message).toMatch(/disagree.*2026-10-31/);
  });
  it("dates must be real ISO dates", () => {
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("23/11/2026")).toBe(false);
    expect(one("A,Acme,,USD,10,2026-13-01,2026-10-20,,").errors[0]).toMatchObject({ column: "issue_date" });
  });
  it("needs a due date unless it's a draft (D22)", () => {
    expect(one("A,Acme,,USD,10,,,,").errors[0]?.message).toBe("Give due_date, or issue_date with terms_days");
    expect(one("A,Acme,,USD,10,,,,draft").errors).toEqual([]);
    expect(one("A,Acme,,USD,10,2026-10-01,2026-10-02,,paid").errors[0]?.column).toBe("status");
  });
  it("email format and per-customer email consistency", () => {
    expect(one("A,Acme,not-an-email,USD,10,2026-10-01,2026-10-02,,").errors[0]?.message).toBe("Invalid email address");
    const r = readInvoiceCsv(`${HEAD}\nA,Acme,a@x.example.com,USD,10,,2026-10-02,,\nB,ACME,b@x.example.com,USD,10,,2026-10-02,,`);
    expect(validateInvoiceRecords(r.records).errors[0]?.message).toMatch(/different contact_email on row 2/);
  });
  it("duplicate invoice_number within a file is an error", () => {
    const r = readInvoiceCsv(`${HEAD}\nA,Acme,,USD,10,,2026-10-02,,\nA,Acme,,USD,10,,2026-10-02,,`);
    expect(validateInvoiceRecords(r.records).errors).toEqual([{ row: 3, column: "invoice_number", message: "Duplicate invoice_number in this file (also on row 2)" }]);
  });
  it("header problems are file-level errors; unknown columns are warnings", () => {
    const r = readInvoiceCsv("invoice_number,customer_name,total,notes\nA,B,1");
    expect(r.errors).toEqual([{ row: 1, column: "currency", message: "Missing column: currency" }]);
    expect(r.warnings[0]?.message).toMatch(/"notes" is not used/);
  });
});

describe("payment row validation (FR-04)", () => {
  const rows = (line: string) => validatePaymentRecords(
    [{ row: 2, values: Object.fromEntries("invoice_number,amount,currency,paid_on,kind,reference".split(",").map((k, i) => [k, line.split(",")[i] ?? ""])) }],
    "2026-11-23",
  );
  it("accepts a payment, credit note and reversal", () => {
    for (const k of ["payment", "credit_note", "reversal", ""]) expect(rows(`A,10.00,USD,2026-11-20,${k},`).errors).toEqual([]);
  });
  it("paid_on can't be in the future; kind must be known", () => {
    expect(rows("A,10.00,USD,2026-11-24,,").errors[0]?.message).toBe("paid_on can't be in the future");
    expect(rows("A,10.00,USD,2026-11-20,refund,").errors[0]?.column).toBe("kind");
  });
});

describe("Milestone 2 audit fixes (pure)", () => {
  it("V2-06: error rows are spreadsheet rows, even after a cell with line breaks", () => {
    const r = parseCsv('a,b\n"x\ny",1\nlast,2', 10);
    expect(r.records.map((x) => x.row)).toEqual([2, 3]);
  });
  it("V2-07: an unquoted 1,50,000 explains the comma problem", () => {
    const r = readInvoiceCsv(`${HEAD}\nA,Acme,a@x.example.com,INR,1,50,000,2026-11-01,2026-12-01,30,open`);
    expect(r.errors[0]?.message).toMatch(/If an amount has commas \(e\.g\. 1,50,000\), use digits and a dot/);
  });
  it("V2-05: years outside 1900-2999 are not dates", () => {
    expect(isIsoDate("0000-01-01")).toBe(false);
    expect(isIsoDate("1899-12-31")).toBe(false);
    expect(isIsoDate("2026-11-23")).toBe(true);
  });
  it("V2-17: stricter email, contact_name length, formula after spaces", () => {
    expect(one("A,Acme,a@b..c,USD,10,,2026-12-01,,").errors[0]?.message).toBe("Invalid email address");
    expect(one("A,Acme,a@.b.c,USD,10,,2026-12-01,,").errors[0]?.message).toBe("Invalid email address");
    expect(csvCell("  =1+1")).toBe(`"'  =1+1"`);
    const long = readInvoiceCsv(`invoice_number,customer_name,contact_name,currency,total,due_date\nA,Acme,${"x".repeat(201)},USD,1,2026-12-01`);
    expect(validateInvoiceRecords(long.records).errors[0]?.column).toBe("contact_name");
  });
  it("V2-11: a blank or missing status keeps the existing status (flag)", () => {
    expect(one("A,Acme,,USD,10,,2026-12-01,,").rows[0]?.status_given).toBe(false);
    expect(one("A,Acme,,USD,10,,2026-12-01,,void").rows[0]?.status_given).toBe(true);
  });
});
