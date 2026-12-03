/**
 * M9 (D63, D64 as changed by D65): the invoice as a PDF, made by the browser's own "Save as PDF" (print), so every
 * language and currency sign renders correctly with no extra library. The layout is the one Nasreen approved:
 * business details top left, INVOICE and number top right with a gold mark, Bill to, dates, midnight-blue line header,
 * subtotal / tax / total, notes, and "Payment details: please contact …" (no bank, card or UPI details, fixed rule).
 * All text is HTML-escaped before it goes into the page.
 */
import { api, type InvoiceDetail, type Settings } from "./api";
import { formatMoney } from "./money";

const esc = (s: string | null | undefined) =>
  (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const lines = (s: string | null | undefined) => esc(s).replace(/\n/g, "<br>");
const day = (d: string | null | undefined) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
const qty = (q: string) => (q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q);
const rateText = (r: string) => (r.includes(".") ? r.replace(/0+$/, "").replace(/\.$/, "") : r);

/** The printable page (exported for tests). */
export function invoiceHtml(d: InvoiceDetail, b: Pick<Settings, "name" | "address" | "tax_number" | "billing_email" | "reply_to_email">): string {
  const m = (v: string | null | undefined) => esc(v ? formatMoney(v, d.currency, d.currency_exponent) : "–");
  const contactEmail = b.billing_email || b.reply_to_email || "";
  const rate = d.tax_rate ? `${rateText(d.tax_rate)}%` : "";
  const rows = (d.lines ?? []).map((l) =>
    `<tr><td>${esc(l.description)}</td><td class="r">${esc(qty(l.quantity))}</td><td class="r">${m(l.unit_price_minor)}</td><td class="r">${m(l.line_total_minor)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(d.invoice_number)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  @media screen { body { max-width: 794px; margin: 0 auto; padding: 32px; } }
  * { box-sizing: border-box; }
  body { margin: 0; color: #14213d; font: 12px/1.5 Inter, "Noto Sans", "Segoe UI", system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .top { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
  .muted { color: #4b556b; } .dim { color: #5d667b; font-size: 11px; }
  h1 { margin: 0; font-size: 24px; letter-spacing: 1px; font-weight: 600; text-align: right; }
  .biz { font-size: 17px; font-weight: 600; margin: 0; }
  .mark { display: inline-block; margin-top: 6px; height: 4px; width: 48px; background: #f2a900; border-radius: 2px; }
  .meta { display: flex; justify-content: space-between; gap: 16px; margin-top: 22px; padding-top: 14px; border-top: 1px solid #e5e2d8; }
  table { border-collapse: collapse; }
  .lines { width: 100%; margin-top: 18px; }
  .lines th { background: #14213d; color: #fff; text-align: left; font-weight: 500; padding: 6px 8px; }
  .lines td { padding: 6px 8px; border-bottom: 1px solid #e5e2d8; vertical-align: top; }
  .lines tr { break-inside: avoid; }
  .r { text-align: right; white-space: nowrap; }
  .totals { margin: 12px 0 0 auto; min-width: 240px; }
  .totals td { padding: 2px 0 2px 12px; } .totals td:first-child { padding-left: 0; color: #4b556b; }
  .grand td { border-top: 2px solid #14213d; padding-top: 6px; font-weight: 600; font-size: 15px; color: #14213d !important; }
  .notes { margin-top: 20px; padding: 10px 12px; background: #fdf7e7; border-radius: 6px; break-inside: avoid; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 96px; font-weight: 700; color: rgba(179, 38, 30, 0.12); transform: rotate(-20deg); pointer-events: none; }
  .foot { margin-top: 18px; font-size: 10px; color: #5d667b; text-align: center; }
</style></head><body>
${d.lifecycle === "draft" ? '<div class="draft">DRAFT</div>' : ""}${d.lifecycle === "void" ? '<div class="draft">VOID</div>' : ""}
<div class="top">
  <div><p class="biz">${esc(b.name)}</p><p class="muted" style="margin:2px 0 0">${lines(b.address)}${b.address ? "<br>" : ""}${b.tax_number ? `Tax number ${esc(b.tax_number)}<br>` : ""}${esc(contactEmail)}</p></div>
  <div style="text-align:right"><h1>INVOICE</h1><p class="muted" style="margin:2px 0 0">${esc(d.invoice_number)}</p><span class="mark"></span></div>
</div>
<div class="meta">
  <div><p class="dim" style="margin:0">Bill to</p><p style="margin:2px 0 0;font-weight:600">${esc(d.customer_name)}</p>
    <p class="muted" style="margin:0">${esc([d.contact?.name, d.contact?.email].filter(Boolean).join(" · "))}${d.customer_address ? `<br>${lines(d.customer_address)}` : ""}</p></div>
  <table><tr><td class="dim" style="padding:1px 10px 1px 0">Issue date</td><td class="r">${day(d.issue_date)}</td></tr>
    <tr><td class="dim" style="padding:1px 10px 1px 0">Due date</td><td class="r" style="font-weight:600">${day(d.due_date)}</td></tr>
    ${d.po_number ? `<tr><td class="dim" style="padding:1px 10px 1px 0">PO number</td><td class="r">${esc(d.po_number)}</td></tr>` : ""}</table>
</div>
<table class="lines"><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table class="totals">
  <tr><td>Subtotal</td><td class="r">${m(d.subtotal_minor)}</td></tr>
  <tr><td>Tax${rate ? ` ${esc(rate)}` : ""}</td><td class="r">${m(d.tax_minor)}</td></tr>
  <tr class="grand"><td>Total due (${esc(d.currency)})</td><td class="r">${m(d.total_minor)}</td></tr>
</table>
${d.notes ? `<div class="notes"><p class="dim" style="margin:0">Notes</p><p style="margin:2px 0 0">${lines(d.notes)}</p></div>` : ""}
<p class="muted" style="margin:14px 0 0;font-size:11px">Payment details: please contact ${esc(contactEmail || b.name)}.</p>
<p class="foot">Made with NoChase</p>
</body></html>`;
}

/**
 * Opens a new tab for the PDF. Call this straight from the click (before any await) so pop-up blockers allow it.
 * Returns null when the browser blocked it.
 */
export function openInvoiceTab(): Window | null {
  const w = window.open("", "_blank");
  if (w) {
    w.opener = null; // the invoice tab can't reach back into NoChase (security review S-19)
    w.document.title = "Preparing the invoice…";
    w.document.body.textContent = "Preparing the invoice…";
  }
  return w;
}

/**
 * Writes the invoice into the tab and opens the print window there (choose "Save as PDF"; on phones use Print or
 * Share). The file is named after the page title, the invoice number. Works without frames, which the site forbids.
 */
export async function downloadInvoicePdf(d: InvoiceDetail, w: Window): Promise<void> {
  try {
    const b = await api<Settings>("/settings");
    w.document.open();
    w.document.write(invoiceHtml(d, b));
    w.document.close();
    w.focus();
    // Give the page a moment to lay out (fonts), then open the print window; the invoice stays in the tab either way.
    setTimeout(() => { try { w.print(); } catch { /* some phones only allow printing from their own menu */ } }, 400);
  } catch (e) {
    w.close();
    throw e;
  }
}
