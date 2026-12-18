/**
 * Milestone 11, Xero (D69; built 2026-12-01): Xero's answers read correctly, and a business connected to Xero syncs
 * through the same rules as QuickBooks (a stand-in here: nothing reaches Composio or Xero). TEST project only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeBooks, READ_TOOLS, xeroDay, xeroInvoice, xeroLastPaid, type BookInvoice } from "../src/accounting.js";
import { checkBookInvoice } from "../src/accounting-sync.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 180_000 });

const C1 = "11111111-1111-4111-8111-111111111111";
const I1 = "aaaaaaaa-0000-4000-8000-000000000001";
const I2 = "aaaaaaaa-0000-4000-8000-000000000002";
const raw = (over: Record<string, unknown> = {}) => ({
  Type: "ACCREC", InvoiceID: I1, InvoiceNumber: "INV-0027", Status: "AUTHORISED",
  Contact: { ContactID: C1, Name: "Ridgeway University", EmailAddress: "ap@ridgeway.example.com" },
  CurrencyCode: "usd", Total: 1250.5, AmountDue: 250.5, AmountPaid: 1000,
  DateString: "2026-11-01T00:00:00", DueDate: "/Date(1796774400000+0000)/", ...over,
});

describe("reading Xero's answers", () => {
  it("dates, sales invoices, bills and drafts, voided invoices, payments", () => {
    expect(xeroDay("/Date(1796774400000+0000)/")).toBe("2026-12-09");
    expect(xeroDay("2026-11-01T00:00:00")).toBe("2026-11-01");
    expect(xeroDay("nonsense")).toBeNull();
    expect(xeroInvoice(raw())).toMatchObject({ id: I1, number: "INV-0027", customerId: C1, customerName: "Ridgeway University", email: "ap@ridgeway.example.com",
      currency: "USD", total: "1250.5", balance: "250.5", issueDate: "2026-11-01", dueDate: "2026-12-09", voided: false });
    expect(xeroInvoice(raw({ Type: "ACCPAY" }))).toBeNull(); // a bill to pay, not money owed to the business
    expect(xeroInvoice(raw({ Status: "DRAFT" }))).toBeNull();
    expect(xeroInvoice(raw({ Status: "SUBMITTED" }))).toBeNull();
    expect(xeroInvoice(raw({ Status: "VOIDED" }))).toMatchObject({ voided: true, total: "0", balance: "0" });
    expect(xeroInvoice(raw({ Status: "DELETED" }))?.voided).toBe(true);
    expect(xeroLastPaid([
      { Status: "AUTHORISED", Date: "/Date(1795910400000+0000)/", Invoice: { InvoiceID: I1 } },
      { Status: "AUTHORISED", Date: "/Date(1795996800000+0000)/", Invoice: { InvoiceID: I1 } },
      { Status: "DELETED", Date: "/Date(1796083200000+0000)/", Invoice: { InvoiceID: I1 } },
    ])).toEqual({ [I1]: "2026-11-30" });
    const c = checkBookInvoice({ ...xeroInvoice(raw())!, number: null }, "xero");
    expect("reason" in c ? c.reason : c.number).toBe(`XR-${I1}`);
  });
  it("only read tools are used for Xero too", () => {
    for (const t of READ_TOOLS) expect(t).toMatch(/_(GET|QUERY|READ|LIST)_/);
    expect(READ_TOOLS).toEqual(expect.arrayContaining(["XERO_GET_CONNECTIONS", "XERO_LIST_INVOICES", "XERO_LIST_PAYMENTS"]));
  });
  it("retains Xero line, subtotal, and tax details for the NoChase invoice PDF", () => {
    const full = xeroInvoice(raw({ Total: 1100, AmountDue: 100, SubTotal: 1000, TotalTax: 100, LineItems: [
      { Description: "Design", Quantity: 1, UnitAmount: 1000, LineAmount: 1000, TaxAmount: 100, TaxRate: 10 },
    ] }));
    expect(full).toMatchObject({ subtotal: "1000", taxTotal: "100", taxRate: "10", lines: [
      { description: "Design", quantity: "1", unitPrice: "1000", lineTotal: "1000", taxAmount: "100" },
    ] });
    expect(checkBookInvoice(full!, "xero")).toMatchObject({ subtotal: 100000n, taxTotal: 10000n, lines: [
      { description: "Design", quantity: "1.000", unitPrice: 100000n, lineTotal: 100000n, taxAmount: 10000n },
    ] });
  });
});

describe("a business connected to Xero", () => {
  let app: FastifyInstance;
  let db: Db;
  let owner: ReturnType<typeof ownerPool>;
  type U = Awaited<ReturnType<typeof createUser>>;
  let admin: U;
  let biz = "";
  const xero = new FakeBooks();
  xero.orgName = "Demo Company (Global)";
  xero.orgId = "b1c2d3e4-0000-4000-8000-00000000demo".slice(0, 36);
  const inv = (p: Partial<BookInvoice> & { id: string }): BookInvoice => ({ ...xeroInvoice(raw())!, ...p });
  const call = (method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${admin.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });

  beforeAll(async () => {
    const st = localStack();
    db = createPool(st.apiDbUrl);
    owner = ownerPool();
    app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000,
      accounting: { adapters: { quickbooks: new FakeBooks(), xero }, appUrl: "https://app.example.com" } });
    await app.ready();
    admin = await createUser("m11x-admin");
    biz = (await call("POST", "/businesses", { name: "Xero Works", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  });
  afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

  it("offers both tools, connects Xero, syncs its invoices and payments, and Xero links carry the organisation", async () => {
    expect((await call("GET", "/accounting/connection")).json().available).toEqual(["quickbooks", "xero"]);
    expect((await call("POST", "/accounting/connect", { provider: "xero" })).statusCode).toBe(200);
    expect((await call("POST", "/accounting/connection/confirm")).json()).toMatchObject({ status: "connected", provider: "xero", org_name: "Demo Company (Global)", company_known: true });
    expect((await call("POST", "/accounting/connect", { provider: "quickbooks" })).json().code).toBe("other_tool_connected");
    xero.invoices = [inv({ id: I1 }), inv({ id: I2, number: "INV-0028", total: "400", balance: "0" })];
    xero.lastPaid = { [I1]: "2026-11-20", [I2]: "2026-11-25" };
    const r = (await call("POST", "/accounting/sync")).json();
    expect(r).toMatchObject({ invoices_added: 2, customers_added: 1, payments_recorded: 2 });
    const rows = (await owner.query(`select i.invoice_number, i.external_provider, i.external_id, i.lifecycle::text, b.balance_minor::text
                                       from invoices i join invoice_balances b on b.invoice_id = i.id where i.business_id = $1 order by 1`, [biz])).rows;
    expect(rows).toEqual([
      { invoice_number: "INV-0027", external_provider: "xero", external_id: `${xero.orgId}:${I1}`, lifecycle: "open", balance_minor: "25050" },
      { invoice_number: "INV-0028", external_provider: "xero", external_id: `${xero.orgId}:${I2}`, lifecycle: "settled", balance_minor: "0" },
    ]);
    // voided in Xero -> void here
    xero.invoices = [inv({ id: I1, voided: true, total: "0", balance: "0" }), inv({ id: I2, number: "INV-0028", total: "400", balance: "0" })];
    expect((await call("POST", "/accounting/sync")).json().invoices_voided).toBe(1);
    expect((await owner.query("select lifecycle::text from invoices where business_id = $1 and invoice_number = 'INV-0027'", [biz])).rows[0].lifecycle).toBe("void");
  });
});
