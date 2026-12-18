import { describe, expect, it } from "vitest";
import { xeroInvoice } from "../src/accounting.js";
import { applySnapshot, checkBookInvoice } from "../src/accounting-sync.js";
import type { Tx } from "../src/db.js";
import { FakeEmail } from "../src/email.js";
import { readInvoiceCsv, validateInvoiceRecords } from "../src/imports.js";
import { hasCompletePdfDetails } from "../src/invoice-pdf.js";
import { prepareInvoiceSend, previewInvoiceSend } from "../src/invoice-send.js";

describe("imported invoice PDF data (unit regression)", () => {
  it("CSV import preserves line items, quantities, prices, tax, and totals", () => {
    const linesJson = JSON.stringify([
      { description: "Discovery workshop", quantity: "2.5", unit_price: "40.00" },
      { description: "Implementation", quantity: "1", unit_price: "100.00" },
    ]).replace(/"/g, '""');
    const csv = [
      "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,line_items,subtotal,tax_rate,tax",
      `CSV-101,Acme Ltd,Asha,ap@acme.example.com,INR,236.00,2026-12-01,2026-12-31,"${linesJson}",200.00,18,36.00`,
    ].join("\n");

    const parsed = readInvoiceCsv(csv);
    expect(parsed.errors).toEqual([]);
    const res = validateInvoiceRecords(parsed.records);
    expect(res.errors).toEqual([]);
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toMatchObject({
      invoice_number: "CSV-101",
      currency: "INR",
      total_minor: 23600n,
      subtotal_minor: 20000n,
      tax_rate: "18.00",
      tax_minor: 3600n,
      lines: [
        { description: "Discovery workshop", quantity: "2.500", unit_price_minor: 4000n, line_total_minor: 10000n, tax_minor: null },
        { description: "Implementation", quantity: "1.000", unit_price_minor: 10000n, line_total_minor: 10000n, tax_minor: null },
      ],
    });
  });

  it("Xero sync preserves available line items and tax details", () => {
    const parsed = xeroInvoice({
      InvoiceID: "xero-inv-1",
      InvoiceNumber: "XR-201",
      Status: "AUTHORISED",
      CurrencyCode: "INR",
      Total: 1180,
      AmountDue: 1180,
      SubTotal: 1000,
      TotalTax: 180,
      DateString: "2026-12-01",
      DueDateString: "2026-12-31",
      Contact: { ContactID: "xero-c-1", Name: "Northwind", EmailAddress: "ap@northwind.example.com" },
      LineItems: [
        { Description: "Design sprint", Quantity: 2, UnitAmount: 500, LineAmount: 1000, TaxAmount: 180, TaxRate: 18 },
      ],
    });
    expect(parsed).toMatchObject({
      subtotal: "1000",
      taxTotal: "180",
      taxRate: "18",
      lines: [{ description: "Design sprint", quantity: "2", unitPrice: "500", lineTotal: "1000", taxAmount: "180" }],
    });
    expect(checkBookInvoice(parsed!, "xero")).toMatchObject({
      subtotal: 100000n,
      taxTotal: 18000n,
      taxRate: "18",
      lines: [{ description: "Design sprint", quantity: "2.000", unitPrice: 50000n, lineTotal: 100000n, taxAmount: 18000n }],
    });
  });

  it("Xero sync updates set nochase.books_sync and replace existing invoice lines", async () => {
    const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    const tx = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from public.businesses")) return { rows: [{ today: "2026-12-18" }], rowCount: 1 };
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [{ id: "inv-1" }], rowCount: 1 };
        if (sql.includes("from public.invoices i join public.invoice_balances")) {
          return {
            rows: [{
              id: "inv-1",
              invoice_number: "XR-301",
              external_id: "org1:xero-inv-301",
              customer_id: "cust-1",
              currency: "INR",
              total_minor: "11800",
              issue_date: "2026-12-01",
              due_date: "2026-12-31",
              subtotal_minor: "10000",
              tax_rate: "18",
              tax_minor: "1800",
              lifecycle: "open",
              source: "sync",
              voided_reason: null,
              net_minor: "0",
              sync_net_minor: "0",
            }],
            rowCount: 1,
          };
        }
        if (sql.includes("from public.invoice_lines")) {
          return {
            rows: [{ invoice_id: "inv-1", description: "Old item", quantity: "1.000", unit_price_minor: "10000", line_total_minor: "10000", tax_minor: "1800" }],
            rowCount: 1,
          };
        }
        if (sql.includes("select invoice_number from public.invoices")) return { rows: [{ invoice_number: "XR-301" }], rowCount: 1 };
        if (sql.includes("from public.customers c")) return { rows: [{ id: "cust-1", name: "Sync Co", external_id: "org1:c1", matched_by: "Sync Co" }], rowCount: 1 };
        if (sql.includes("from public.contacts")) return { rows: [{ customer_id: "cust-1" }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      },
    } as unknown as Tx;

    const result = await applySnapshot(tx, "biz-1", "actor-1", "xero", "org1", {
      truncated: false,
      lastPaid: {},
      deletedIds: [],
      invoices: [{
        id: "xero-inv-301",
        number: "XR-301",
        customerId: "c1",
        customerName: "Sync Co",
        email: "ap@sync.example.com",
        currency: "INR",
        total: "236.00",
        balance: "236.00",
        issueDate: "2026-12-01",
        dueDate: "2026-12-31",
        voided: false,
        subtotal: "200.00",
        taxTotal: "36.00",
        taxRate: "18",
        lines: [
          { description: "New item A", quantity: "1", unitPrice: "150.00", lineTotal: "150.00", taxAmount: "27.00" },
          { description: "New item B", quantity: "1", unitPrice: "50.00", lineTotal: "50.00", taxAmount: "9.00" },
        ],
      }],
    });

    expect(result.problems).toEqual([]);
    expect(result.counts.invoices_updated).toBe(1);
    expect(queries.some((q) => q.sql.includes("set_config('nochase.books_sync', 'on', true)"))).toBe(true);
    expect(queries.some((q) => q.sql.includes("delete from public.invoice_lines") && JSON.stringify(q.params).includes("inv-1"))).toBe(true);
    const insertLines = queries.find((q) => q.sql.includes("insert into public.invoice_lines"));
    expect(insertLines).toBeDefined();
    expect(insertLines!.params![3]).toEqual(["New item A", "New item B"]);
    expect(insertLines!.params![6]).toEqual(["15000", "5000"]);
  });

  it("incomplete imports cannot preview or send PDFs", async () => {
    expect(hasCompletePdfDetails({
      number: "IMP-1",
      lifecycle: "open",
      currency: "INR",
      exponent: 2,
      issue_date: "2026-12-01",
      due_date: "2026-12-31",
      po_number: null,
      notes: null,
      subtotal_minor: null,
      tax_rate: null,
      tax_minor: null,
      total_minor: "10000",
      paid_minor: "0",
      balance_minor: "10000",
      lines: [],
      customer: { name: "Import Co", address: null, contact_name: "AP", contact_email: "ap@import.example.com" },
      business: { name: "NoChase Studio", address: null, tax_number: null, email: "hi@studio.example.com", phone: null },
    })).toBe(false);

    const tx = {
      query: async (sql: string) => {
        if (sql.includes("from public.invoices i join public.invoice_balances b") && sql.includes("sending_enabled")) {
          return {
            rows: [{
              number: "IMP-1", lifecycle: "open", source: "import", customer_id: "c1", customer_name: "Import Co",
              contact_id: "ct1", contact_name: "AP", email: "ap@import.example.com", phone: null, opted_out: false,
              wa_in: false, wa_out: false, business_name: "NoChase Studio", reply_to: "hi@studio.example.com",
              sending_enabled: true, sim: false, currency: "INR", exponent: 2, total: "10000", balance: "10000", due: "2026-12-31",
            }],
            rowCount: 1,
          };
        }
        if (sql.includes("i.invoice_number, i.lifecycle::text")) {
          return {
            rows: [{
              invoice_number: "IMP-1", lifecycle: "open", currency: "INR", currency_exponent: 2, issue_date: "2026-12-01",
              due_date: "2026-12-31", po_number: null, notes: null, subtotal_minor: null, tax_rate: null, tax_minor: null,
              total_minor: "10000", paid_minor: "0", balance_minor: "10000", customer_name: "Import Co", customer_address: null,
              contact_name: "AP", contact_email: "ap@import.example.com", business_name: "NoChase Studio", business_address: null,
              tax_number: null, business_email: "hi@studio.example.com", business_phone: null,
            }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Tx;

    const emailCfg = { provider: new FakeEmail(), allowlist: ["ap@import.example.com"], dailyLimit: 100 };
    const waCfg = { provider: null, allowlist: [], appSecret: null, verifyToken: null, template: null, displayNumber: null };

    const preview = await previewInvoiceSend(tx, "biz-1", "inv-1", "email", emailCfg, waCfg);
    expect(preview?.can_send).toBe(false);
    expect(preview?.attachment).toBeNull();
    expect(preview?.pdf_kind).toBeNull();
    expect(preview?.problem?.code).toBe("invoice_pdf_incomplete");

    await expect(prepareInvoiceSend(tx, "biz-1", "actor-1", "inv-1", "email", preview!.content_hash, false, null, emailCfg, waCfg))
      .rejects.toMatchObject({ statusCode: 422, code: "invoice_pdf_incomplete" });
  });

  it("Xero sync preserves manually corrected details and flags conflicts for review", async () => {
    const queries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    const tx = {
      query: async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params });
        if (sql.includes("from public.businesses")) return { rows: [{ today: "2026-12-18" }], rowCount: 1 };
        if (sql.includes("pg_advisory_xact_lock")) return { rows: [{ id: "inv-manual" }], rowCount: 1 };
        if (sql.includes("from public.invoices i join public.invoice_balances")) {
          return {
            rows: [{
              id: "inv-manual",
              invoice_number: "XR-MAN-1",
              external_id: "org1:xero-man-1",
              customer_id: "cust-1",
              currency: "EUR",
              total_minor: "980000",
              issue_date: "2026-12-01",
              due_date: "2026-12-31",
              subtotal_minor: "800000",
              tax_rate: "22.50",
              tax_minor: "180000",
              details_edited_manually: true,
              lifecycle: "open",
              source: "sync",
              voided_reason: null,
              net_minor: "0",
              sync_net_minor: "0",
            }],
            rowCount: 1,
          };
        }
        if (sql.includes("from public.invoice_lines")) {
          return {
            rows: [{ invoice_id: "inv-manual", description: "Manual line", quantity: "1.000", unit_price_minor: "800000", line_total_minor: "800000", tax_minor: null }],
            rowCount: 1,
          };
        }
        if (sql.includes("select invoice_number from public.invoices")) return { rows: [{ invoice_number: "XR-MAN-1" }], rowCount: 1 };
        if (sql.includes("from public.customers c")) return { rows: [{ id: "cust-1", name: "Sync Co", external_id: "org1:c1", matched_by: "Sync Co" }], rowCount: 1 };
        if (sql.includes("from public.contacts")) return { rows: [{ customer_id: "cust-1" }], rowCount: 1 };
        return { rows: [], rowCount: 1 };
      },
    } as unknown as Tx;

    const result = await applySnapshot(tx, "biz-1", "actor-1", "xero", "org1", {
      truncated: false,
      lastPaid: {},
      deletedIds: [],
      invoices: [{
        id: "xero-man-1",
        number: "XR-MAN-1",
        customerId: "c1",
        customerName: "Sync Co",
        email: "ap@sync.example.com",
        currency: "EUR",
        total: "9800.00",
        balance: "9800.00",
        issueDate: "2026-12-01",
        dueDate: "2026-12-31",
        voided: false,
        subtotal: "9000.00",
        taxTotal: "800.00",
        taxRate: "8.89",
        lines: [{ description: "Books line", quantity: "1", unitPrice: "9000.00", lineTotal: "9000.00", taxAmount: "800.00" }],
      }],
    });

    expect(result.problems).toEqual([
      {
        kind: "invoice",
        ref: "XR-MAN-1",
        reason: "Line/tax details were manually corrected in NoChase and differ from the books; manual details were kept for review",
      },
    ]);
    expect(queries.some((q) => q.sql.includes("delete from public.invoice_lines"))).toBe(false);
    expect(queries.some((q) => q.sql.includes("insert into public.invoice_lines"))).toBe(false);
  });
});
