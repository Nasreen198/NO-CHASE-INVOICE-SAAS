/** M9-T09: the printable invoice page (layout approved by Nasreen; no payment details; all text escaped). */
import { describe, expect, it } from "vitest";
import { invoiceHtml } from "./invoicePdf";
import type { InvoiceDetail } from "./api";

const d = {
  id: "i1", invoice_number: "INV-0007", customer_id: "c1", customer_name: "Acme <b>Studio</b>", currency: "INR", currency_exponent: 2,
  total_minor: "8850000", subtotal_minor: "7500000", tax_minor: "1350000", tax_rate: "18.00", issue_date: "2026-11-29", due_date: "2026-12-29",
  po_number: "PO-4471", lifecycle: "open", notes: "Thanks\nSee you", customer_address: "4 Marine Drive",
  contact: { id: "k1", name: "AP Team", email: "ap@acme.example.com", opted_out: false, opted_out_at: null },
  lines: [
    { position: 1, description: "தமிழ் வடிவமைப்பு", quantity: "1.000", unit_price_minor: "4000000", line_total_minor: "4000000" },
    { position: 2, description: "<script>alert(1)</script>", quantity: "2.500", unit_price_minor: "200000", line_total_minor: "500000" },
  ],
} as unknown as InvoiceDetail;
const b = { name: "Lumen Works", address: "12 Park Street\nBengaluru", tax_number: "29ABCDE1234F1Z5", billing_email: "billing@lumen.example.com", reply_to_email: null };

describe("invoiceHtml", () => {
  const html = invoiceHtml(d, b);
  it("has the approved parts: business, INVOICE + number, bill to, dates, lines, totals, notes, contact line", () => {
    for (const part of ["Lumen Works", "Tax number 29ABCDE1234F1Z5", "INVOICE", "INV-0007", "Bill to", "AP Team", "4 Marine Drive", "PO-4471",
      "29 Dec 2026", "Subtotal", "Tax 18%", "Total due (INR)", "Payment details: please contact billing@lumen.example.com", "Made with NoChase", "<title>INV-0007</title>"]) {
      expect(html, part).toContain(part);
    }
    expect(html).toMatch(/₹88,500\.00/);
    expect(html).toContain("12 Park Street<br>Bengaluru");
    expect(html).toContain("தமிழ் வடிவமைப்பு");
    expect(html).toContain(">2.5<"); // quantity without trailing zeros
  });
  it("escapes every piece of text (no markup or scripts get in)", () => {
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Acme &lt;b&gt;Studio&lt;/b&gt;");
  });
  it("carries no bank, card or UPI details, and marks drafts and voided invoices", () => {
    expect(html).not.toMatch(/IFSC|IBAN|SWIFT|UPI|account number|sort code/i);
    expect(invoiceHtml({ ...d, lifecycle: "draft" } as InvoiceDetail, b)).toContain(">DRAFT<");
    expect(invoiceHtml({ ...d, lifecycle: "void" } as InvoiceDetail, b)).toContain(">VOID<");
    expect(html).not.toMatch(/>DRAFT<|>VOID</);
  });
});

// Security review S-19: markup in ANY field stays text (the invoice tab shares NoChase's origin).
describe("invoiceHtml with markup in every field", () => {
  const evil = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
  const bad = {
    ...d, invoice_number: evil, customer_name: evil, po_number: evil, notes: evil, customer_address: evil,
    contact: { ...(d as unknown as { contact: object }).contact, name: evil, email: evil },
    lines: [{ position: 1, description: evil, quantity: "1.000", unit_price_minor: "100", line_total_minor: "100" }],
  } as unknown as InvoiceDetail;
  const html = invoiceHtml(bad, { name: evil, address: evil, tax_number: evil, billing_email: evil, reply_to_email: evil });
  it("never lets an element or event handler through", () => {
    expect(html).not.toMatch(/<img|<script|onerror=alert\(1\)>/i);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });
});
