/**
 * M15 (D89): the invoice as a PDF, made on the server, for sending to the client by email or WhatsApp.
 * Same content and order as the approved browser PDF (D63 to D65, apps/web/src/lib/invoicePdf.ts): the business, INVOICE and
 * its number, Bill to, the dates, the lines, the totals, the notes, "Payment details: please contact …". No bank details.
 *
 * The built-in PDF font covers Western European letters only, so: amounts are written with the currency code
 * ("INR 1,000.00", never a symbol the font may lack), and any other character is shown as "?" rather than failing.
 */
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import type { Tx } from "./db.js";
import { amountWithCode, formatDate } from "./templates.js";

export interface PdfInvoice {
  number: string; lifecycle: string; currency: string; exponent: number;
  issue_date: string | null; due_date: string | null; po_number: string | null; notes: string | null;
  subtotal_minor: string | null; tax_rate: string | null; tax_minor: string | null; total_minor: string;
  paid_minor: string; balance_minor: string;
  lines: Array<{ description: string; quantity: string; unit_price_minor: string; line_total_minor: string }>;
  customer: { name: string; address: string | null; contact_name: string | null; contact_email: string | null };
  business: { name: string; address: string | null; tax_number: string | null; email: string | null; phone: string | null };
  original_pdf?: Uint8Array | null;
  original_pdf_name?: string | null;
}

type PdfRow = { currency_exponent: number } & { invoice_number: string | null; lifecycle: string | null; currency: string | null; issue_date: string | null; due_date: string | null; po_number: string | null; notes: string | null; subtotal_minor: string | null; tax_rate: string | null; tax_minor: string | null; total_minor: string | null; paid_minor: string | null; balance_minor: string | null; customer_name: string | null; customer_address: string | null; contact_name: string | null; contact_email: string | null; business_name: string | null; business_address: string | null; tax_number: string | null; business_email: string | null; business_phone: string | null };

/** Everything the PDF shows, read in the caller's transaction (row-level security applies). null = no such invoice here. */
export async function loadPdfInvoice(tx: Tx, businessId: string, invoiceId: string): Promise<PdfInvoice | null> {
  const { rows } = await tx.query<PdfRow>(
    `select i.invoice_number, i.lifecycle::text, i.currency::text, i.currency_exponent, i.issue_date::text, i.due_date::text, i.po_number, i.notes,
            i.subtotal_minor::text, i.tax_rate::text, i.tax_minor::text, b.total_minor::text, (b.total_minor - b.balance_minor)::text as paid_minor,
            b.balance_minor::text, c.name as customer_name, c.address as customer_address,
            ct.name as contact_name, ct.email as contact_email,
            z.name as business_name, z.address as business_address, z.tax_number, coalesce(nullif(z.billing_email, ''), z.reply_to_email) as business_email,
            z.phone_e164 as business_phone
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
       join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
       join public.businesses z on z.id = i.business_id
       left join lateral (select name, email from public.contacts where customer_id = c.id and business_id = i.business_id and is_billing
                           order by created_at limit 1) ct on true
      where i.id = $1 and i.business_id = $2`, [invoiceId, businessId]);
  const r = rows[0];
  if (!r) return null;
  const { rows: document } = await tx.query<{ pdf_bytes: Uint8Array; file_name: string }>(
    "select pdf_bytes, file_name from public.invoice_documents where invoice_id = $1 and business_id = $2", [invoiceId, businessId]);
  const { rows: lines } = await tx.query<{ description: string; quantity: string; unit_price_minor: string; line_total_minor: string }>(
    `select description, quantity::text, unit_price_minor::text, line_total_minor::text from public.invoice_lines
      where invoice_id = $1 and business_id = $2 order by position`, [invoiceId, businessId]);
  return {
    number: r.invoice_number!, lifecycle: r.lifecycle!, currency: r.currency!, exponent: r.currency_exponent,
    issue_date: r.issue_date, due_date: r.due_date, po_number: r.po_number, notes: r.notes,
    subtotal_minor: r.subtotal_minor, tax_rate: r.tax_rate, tax_minor: r.tax_minor, total_minor: r.total_minor!,
    paid_minor: r.paid_minor!, balance_minor: r.balance_minor!, lines,
    customer: { name: r.customer_name!, address: r.customer_address, contact_name: r.contact_name, contact_email: r.contact_email },
    business: { name: r.business_name!, address: r.business_address, tax_number: r.tax_number, email: r.business_email, phone: r.business_phone },
    original_pdf: document[0]?.pdf_bytes ?? null, original_pdf_name: document[0]?.file_name ?? null,
  };
}

/** Generated PDFs are offered only when imported invoice detail reconciles to its stored totals. */
export function hasCompletePdfDetails(d: PdfInvoice): boolean {
  return d.number.trim().length > 0 && d.customer.name.trim().length > 0 && d.currency.trim().length > 0 &&
    BigInt(d.total_minor) >= 0n && d.lines.length > 0 && d.subtotal_minor !== null && d.tax_minor !== null &&
    d.lines.reduce((sum, line) => sum + BigInt(line.line_total_minor), 0n) === BigInt(d.subtotal_minor) &&
    BigInt(d.subtotal_minor) + BigInt(d.tax_minor) === BigInt(d.total_minor);
}

/** The file name the client sees: "Invoice NC-1004.pdf" (only safe characters). */
export const pdfFileName = (number: string) => `Invoice ${number.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80)}.pdf`;

// Characters the standard font (WinAnsi) can draw besides Latin-1.
const WIN_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
/** Text the built-in font can draw: tabs become spaces, other characters it lacks become "?". */
export function pdfSafe(s: string): string {
  let out = "";
  for (const ch of s.replace(/\t/g, " ")) {
    const c = ch.codePointAt(0)!;
    out += (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_EXTRA.has(ch) ? ch : "?";
  }
  return out;
}

const INK = rgb(0x14 / 255, 0x21 / 255, 0x3d / 255);
const MUTED = rgb(0x4b / 255, 0x55 / 255, 0x6b / 255);
const LINE = rgb(0xe5 / 255, 0xe2 / 255, 0xd8 / 255);
const GOLD = rgb(0xf2 / 255, 0xa9 / 255, 0x00 / 255);
const NOTE = rgb(0xfd / 255, 0xf7 / 255, 0xe7 / 255);
const A4: [number, number] = [595.28, 841.89];
const M = 45; // margin

const qtyText = (q: string) => (q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q);
const rateText = (r: string) => (r.includes(".") ? r.replace(/0+$/, "").replace(/\.$/, "") : r);

/** Breaks text into lines that fit `width` (words longer than a line are cut). */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/).map(pdfSafe)) { // split first: the cleaner turns line breaks into "?"
    let line = "";
    for (const word of para.split(" ")) {
      let w = word;
      while (font.widthOfTextAtSize(w, size) > width) { // a very long word: cut it
        let k = w.length - 1;
        while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, k)); w = w.slice(k);
      }
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) <= width) line = next; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

/** The PDF's bytes. */
export async function invoicePdf(d: PdfInvoice): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Invoice ${d.number}`));
  doc.setAuthor(pdfSafe(d.business.name));
  doc.setProducer("NoChase");
  doc.setCreator("NoChase");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const money = (v: string | null) => (v === null ? "-" : amountWithCode(v, d.currency, d.exponent));
  const day = (v: string | null) => (v ? formatDate(v) : "-");

  let page: PDFPage = doc.addPage(A4);
  let y = A4[1] - M;
  const W = A4[0] - 2 * M;
  const text = (s: string, x: number, size: number, f = font, color = INK) => page.drawText(pdfSafe(s), { x, y, size, font: f, color });
  const right = (s: string, xRight: number, size: number, f = font, color = INK) => text(s, xRight - f.widthOfTextAtSize(pdfSafe(s), size), size, f, color);
  const stamp = () => {
    if (d.lifecycle === "draft" || d.lifecycle === "void") {
      const word = d.lifecycle === "draft" ? "DRAFT" : "VOID";
      page.drawText(word, { x: 150, y: 330, size: 96, font: bold, color: rgb(0.7, 0.15, 0.12), opacity: 0.12, rotate: degrees(20) });
    }
  };
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - M; stamp(); };
  const need = (h: number) => { if (y - h < M + 20) newPage(); };
  stamp();

  // ---- the business (left) and INVOICE with its number (right)
  text(d.business.name, M, 17, bold);
  right("INVOICE", A4[0] - M, 24, bold);
  y -= 16;
  right(d.number, A4[0] - M, 10, font, MUTED);
  const left = [...(d.business.address ? d.business.address.split(/\r?\n/) : []), ...(d.business.tax_number ? [`Tax number ${d.business.tax_number}`] : []),
    ...(d.business.email ? [d.business.email] : []), ...(d.business.phone ? [d.business.phone] : [])];
  page.drawRectangle({ x: A4[0] - M - 48, y: y - 10, width: 48, height: 4, color: GOLD });
  for (const l of left.flatMap((t) => wrap(t, font, 10, W * 0.55))) { need(13); text(l, M, 10, font, MUTED); y -= 13; }
  y -= 10;
  page.drawLine({ start: { x: M, y }, end: { x: A4[0] - M, y }, thickness: 1, color: LINE });
  y -= 18;

  // ---- Bill to (left) and the dates (right)
  const top = y;
  text("Bill to", M, 9, font, MUTED); y -= 14;
  text(d.customer.name, M, 11, bold); y -= 13;
  const who = [d.customer.contact_name, d.customer.contact_email].filter(Boolean).join(" · ");
  if (who) { text(who, M, 10, font, MUTED); y -= 13; }
  for (const l of d.customer.address ? wrap(d.customer.address, font, 10, W * 0.5) : []) { need(13); text(l, M, 10, font, MUTED); y -= 13; }
  const leftEnd = y;
  y = top;
  const dates: Array<[string, string, boolean]> = [["Issue date", day(d.issue_date), false], ["Due date", day(d.due_date), true],
    ...(d.po_number ? [["PO number", d.po_number, false] as [string, string, boolean]] : [])];
  for (const [k, v, strong] of dates) { text(k, A4[0] - M - 170, 9, font, MUTED); right(v, A4[0] - M, 10, strong ? bold : font); y -= 14; }
  y = Math.min(y, leftEnd) - 14;

  // ---- the lines
  const cols = { qty: M + W * 0.62, unit: M + W * 0.8, amount: A4[0] - M };
  const header = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W, height: 20, color: INK });
    text("Description", M + 6, 9.5, font, rgb(1, 1, 1));
    right("Qty", cols.qty, 9.5, font, rgb(1, 1, 1)); right("Unit price", cols.unit, 9.5, font, rgb(1, 1, 1)); right("Amount", cols.amount - 6, 9.5, font, rgb(1, 1, 1));
    y -= 22;
  };
  header();
  for (const l of d.lines) {
    const desc = wrap(l.description, font, 10, W * 0.5);
    need(desc.length * 13 + 8);
    if (y > A4[1] - M - 1) header(); // a fresh page starts with the column names
    const rowTop = y;
    right(qtyText(l.quantity), cols.qty, 10); right(money(l.unit_price_minor), cols.unit, 10); right(money(l.line_total_minor), cols.amount - 6, 10);
    for (const t of desc) { text(t, M + 6, 10); y -= 13; }
    y = Math.min(y, rowTop - 13) - 4;
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: A4[0] - M, y: y + 8 }, thickness: 0.6, color: LINE });
    y -= 4;
  }

  // ---- the totals (right)
  need(110);
  y -= 6;
  const total = (k: string, v: string, strong = false) => {
    text(k, A4[0] - M - 230, strong ? 12 : 10, strong ? bold : font, strong ? INK : MUTED); right(v, A4[0] - M, strong ? 12 : 10, strong ? bold : font); y -= strong ? 18 : 14;
  };
  if (d.subtotal_minor !== null) total("Subtotal", money(d.subtotal_minor));
  if (d.tax_minor !== null) total(`Tax${d.tax_rate ? ` ${rateText(d.tax_rate)}%` : ""}`, money(d.tax_minor));
  page.drawLine({ start: { x: A4[0] - M - 230, y: y + 10 }, end: { x: A4[0] - M, y: y + 10 }, thickness: 1.5, color: INK });
  y -= 4;
  total(`Total (${d.currency})`, money(d.total_minor), true);
  if (BigInt(d.paid_minor) > 0n) total("Paid", money(d.paid_minor));
  if (BigInt(d.paid_minor) > 0n || d.lifecycle === "open") total("Balance due", money(d.balance_minor), BigInt(d.paid_minor) > 0n);

  // ---- notes, payment line, footer
  if (d.notes) {
    // line by line, so long notes carry on over the next pages (V15-06); the tinted box follows each page's part
    const n = wrap(d.notes, font, 10, W - 20);
    need(40);
    y -= 8;
    text("Notes", M + 10, 9, font, MUTED); y -= 14;
    for (const t of n) {
      if (y - 13 < M + 20) newPage();
      page.drawRectangle({ x: M, y: y - 4, width: W, height: 14, color: NOTE });
      text(t, M + 10, 10); y -= 13;
    }
    y -= 10;
  }
  need(40);
  y -= 10;
  for (const t of wrap(`Payment details: please contact ${d.business.email || d.business.name}.`, font, 9.5, W)) { text(t, M, 9.5, font, MUTED); y -= 12; }
  const pages = doc.getPages();
  pages.forEach((p, k) => {
    const foot = pages.length > 1 ? `Made with NoChase · page ${k + 1} of ${pages.length}` : "Made with NoChase";
    p.drawText(foot, { x: (A4[0] - font.widthOfTextAtSize(foot, 8)) / 2, y: M - 20, size: 8, font, color: MUTED });
  });
  return doc.save();
}

/** Base64 for an email attachment (works on Node and on the Supabase runtime). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
