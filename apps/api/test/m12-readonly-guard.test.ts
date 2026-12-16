/**
 * M12 write scope (changed on purpose with the push code, 2026-12-10: D79 decided by Nasreen, Razeen to confirm).
 * Before M12 this test said "nothing writes". Now it says exactly what may write, so a wider write can't slip in:
 *   - every Composio tool slug anywhere in the API is still one of READ_TOOLS (no write tool is ever called);
 *   - Composio's raw-request route and Xero's API appear in accounting-push.ts only;
 *   - that file reads invoices, payments, contacts, accounts, tax rates and currencies, and creates with PUT /Payments and,
 *     since M14 (D82, 2026-12-15), PUT /Invoices (DRAFT only) and PUT /Contacts. Nothing else: no POST, no DELETE, no
 *     payment deletion, no change to an existing invoice or contact;
 *   - push routes are in routes-m12.ts and routes-m14.ts only; push is off (no writer) unless ACCOUNTING_PUSH_ENABLED=true and a write auth config are set.
 * No database: plain file reads.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_TOOLS } from "../src/accounting.js";
import { pushConfigFromEnv } from "../src/accounting-push.js";

const here = fileURLToPath(new URL(".", import.meta.url));
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" ? [] : files(p);
    return /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}
const api = files(join(here, "../src")).map((p) => ({ p, s: readFileSync(p, "utf8") }));
const isPush = (p: string) => /[\\/]accounting-push\.ts$/.test(p);
const isM12 = (p: string) => /[\\/]routes-m1[24]\.ts$/.test(p);
const pushFile = api.find(({ p }) => isPush(p))!;

describe("M12 write scope (D79)", () => {
  it("every accounting tool used anywhere in the API is a read tool", () => {
    const used = api.flatMap(({ p, s }) => [...s.matchAll(/["'`]((?:QUICKBOOKS|XERO|ZOHO_BOOKS)_[A-Z_]+)["'`]/g)].map((m) => ({ p, tool: m[1]! })));
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) expect(READ_TOOLS as readonly string[], `${u.tool} in ${u.p}`).toContain(u.tool);
  });

  it("the raw-request route and Xero's API appear in accounting-push.ts only", () => {
    expect(pushFile).toBeTruthy();
    for (const { p, s } of api) {
      if (isPush(p)) continue;
      expect(s, p).not.toMatch(/tools\/execute\/proxy|proxy_execute|tool_router/i);
      expect(s, p).not.toMatch(/api\.xero\.com|identity\.xero\.com/i);
    }
  });

  it("accounting-push.ts asks Xero for these things only, creates invoices as drafts, and never deletes or changes anything", () => {
    const s = pushFile.s;
    const calls = [...s.matchAll(/this\.raw\([^,]+,[^,]+,[^,]+,\s*"([A-Z]+)",\s*[`"]([^`"?$]+)/g)].map((m) => `${m[1]} ${m[2]}`);
    // every call is seen by this pattern, so none can hide from the list below
    expect(calls.length).toBe([...s.matchAll(/this\.raw\(/g)].length);
    expect([...new Set(calls)].sort()).toEqual(["GET /Accounts", "GET /Contacts", "GET /Contacts/", "GET /Currencies", "GET /Invoices", "GET /Invoices/", "GET /Payments", "GET /TaxRates",
      "PUT /Contacts", "PUT /Invoices", "PUT /Payments"]);
    // the one place that creates an invoice fixes its status to DRAFT, and sends no id (an id would change an existing one)
    const create = s.slice(s.indexOf("async createInvoice("), s.indexOf('"PUT", `/Invoices'));
    expect(create).toMatch(/Type: "ACCREC", Status: "DRAFT"/);
    expect(create).not.toMatch(/InvoiceID/);
    expect(s.slice(s.indexOf("async createContact("), s.indexOf('"PUT", "/Contacts'))).not.toMatch(/ContactID/);
    expect(s).toMatch(/method: "GET" \| "PUT"/);
    expect(s).not.toMatch(/"(POST|DELETE|PATCH)"\s*,\s*[`"]\//);
    expect(s).not.toMatch(/Status:\s*"DELETED"|"Status"\s*:\s*"DELETED"/);
    expect(s).not.toMatch(/[`"]\/(CreditNotes|Overpayments|Prepayments|BankTransactions|Items|ManualJournals)/);
  });

  it("push routes exist in routes-m12.ts and routes-m14.ts only; push is off without the server flag and a write auth config", () => {
    for (const { p, s } of api) if (!isM12(p)) expect(s, p).not.toMatch(/app\.(get|post|put|delete)\(\s*["'`]\/accounting\/(push|xero\/accounts)/);
    const env = (o: Record<string, string>) => (k: string) => o[k];
    expect(pushConfigFromEnv(env({}))).toBeUndefined();
    expect(pushConfigFromEnv(env({ COMPOSIO_API_KEY: "k", COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID: "ac" }))).toBeUndefined();
    expect(pushConfigFromEnv(env({ ACCOUNTING_PUSH_ENABLED: "yes", COMPOSIO_API_KEY: "k", COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID: "ac" }))).toBeUndefined();
    expect(pushConfigFromEnv(env({ ACCOUNTING_PUSH_ENABLED: "true", COMPOSIO_API_KEY: "k" }))).toBeUndefined();
    expect(pushConfigFromEnv(env({ ACCOUNTING_PUSH_ENABLED: "true", COMPOSIO_API_KEY: "k", COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID: "ac" }))).toBeTruthy();
  });
});
