/**
 * Milestone 15 (D89): send an invoice from NoChase (email with the PDF, the PDF on WhatsApp), and the morning sync.
 * TEST project only, synthetic data. FakeEmail, FakeWhatsApp and FakeBooks: nothing reaches Resend, Meta, Kapso or Xero.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import { FakeWhatsApp, MetaCloudWhatsApp, type WhatsAppConfig } from "../src/whatsapp.js";
import { FakeBooks } from "../src/accounting.js";
import { applySnapshot, makeAccountingSyncJob } from "../src/accounting-sync.js";
import { PDFDocument } from "pdf-lib";
import { invoicePdf, pdfFileName, pdfSafe, type PdfInvoice } from "../src/invoice-pdf.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 240_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, outsider: U;
let biz = "";
let today = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const fakeEmail = new FakeEmail();
const cfg: EmailConfig = { provider: fakeEmail, allowlist: [], dailyLimit: 1_000_000 };
const fakeWa = new FakeWhatsApp();
const wa: WhatsAppConfig = { provider: fakeWa, allowlist: [], appSecret: "m15-secret", verifyToken: "m15-verify", template: null, displayNumber: null };
const books = new FakeBooks();
const tag = Math.random().toString(36).slice(2, 8);
const phone = `+9190${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

const call = (u: U, method: "GET" | "POST" | "PATCH" | "PUT", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });

async function makeInvoice(name: string, issue = true): Promise<string> {
  const r = await call(admin, "POST", "/invoices", {
    new_client: { name: `${name} ${tag}`, email: `ap+${name.toLowerCase()}-${tag}@m15.example.com`, contact_name: "Asha Rao", phone: "+91 98765 43210", address: "4 Marine Drive\nMumbai" },
    currency: "INR", issue_date: today, terms_days: 30, tax_rate: "18", notes: "Thank you for your business.",
    lines: [{ description: "Website design", quantity: "1", unit_price: "40000.00" }, { description: "Support (hours)", quantity: "2.5", unit_price: "2000.00" }],
  });
  expect(r.statusCode, r.body).toBe(201);
  const id = r.json().id as string;
  if (issue) { const i = await call(admin, "POST", `/invoices/${id}/issue`, {}); expect(i.statusCode, i.body).toBe(200); }
  return id;
}
const emailOf = async (id: string) => (await owner.query(
  "select ct.email from invoices i join contacts ct on ct.customer_id = i.customer_id and ct.is_billing where i.id = $1", [id])).rows[0].email as string;
const preview = async (id: string, channel = "email", u = member) => (await call(u, "GET", `/invoices/${id}/send-preview?channel=${channel}`)).json() as J;
const send = (id: string, hash: string, channel = "email", extra: Record<string, unknown> = {}, u = member) =>
  call(u, "POST", `/invoices/${id}/send`, { channel, content_hash: hash, ...extra });
const sends = async (id: string) => (await owner.query("select channel::text, provider, result, recipient from invoice_sends where invoice_id = $1 order by created_at", [id])).rows as J[];
const settings = (b: Record<string, unknown>) => call(admin, "PATCH", "/settings", b);

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 100000, email: cfg, whatsapp: wa,
    accounting: { adapters: { quickbooks: books }, appUrl: "https://app.example.com" } });
  await app.ready();
  [admin, member, viewer, outsider] = (await Promise.all(["m15-admin", "m15-member", "m15-viewer", "m15-outsider"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "M15 Studio", time_zone: "Asia/Kolkata", home_currency: "INR", reply_to_email: "accounts@m15.example.com" })).json().business.id;
  await call(outsider, "POST", "/businesses", { name: "M15 Other", time_zone: "UTC", home_currency: "USD" });
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $3, 'member'), ($2, $3, 'viewer')", [member.id, viewer.id, biz]);
  today = (await owner.query("select (now() at time zone 'Asia/Kolkata')::date::text as d")).rows[0].d;
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

// ============================================================================ the PDF
describe("M15-T01: the PDF made on the server", () => {
  const base: PdfInvoice = {
    number: "NC-1004", lifecycle: "open", currency: "INR", exponent: 2, issue_date: "2026-12-01", due_date: "2026-12-31", po_number: "PO-7",
    notes: "Thanks", subtotal_minor: "4500000", tax_rate: "18.00", tax_minor: "810000", total_minor: "5310000", paid_minor: "0", balance_minor: "5310000",
    lines: [{ description: "Design", quantity: "1.000", unit_price_minor: "4500000", line_total_minor: "4500000" }],
    customer: { name: "Northwind", address: "1 Road", contact_name: "Tom", contact_email: "ap@northwind.example.com" },
    business: { name: "Orbit Digital", address: "2 Street", tax_number: "GST1", email: "accounts@orbit.example.com", phone: "+919876543210" },
  };
  it("is a PDF; amounts carry the currency code; letters the font lacks become ? instead of failing", async () => {
    const b = await invoicePdf(base);
    expect(String.fromCharCode(...b.subarray(0, 5))).toBe("%PDF-");
    expect(pdfSafe("₹ 100 · Café 日本")).toBe("? 100 · Café ??");
    expect(pdfFileName("NC/10 04")).toBe("Invoice NC-10-04.pdf");
    const odd = await invoicePdf({ ...base, customer: { ...base.customer, name: "株式会社 Ünïcode ₹" }, notes: "x".repeat(3000) });
    expect(odd.length).toBeGreaterThan(1000);
  });
  it("V15-06: very long notes and addresses carry on over the next pages instead of running off the page", async () => {
    const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();
    const b = await invoicePdf({ ...base, notes: Array.from({ length: 200 }, (_, k) => `note ${k}`).join("\n"),
      business: { ...base.business, address: "A very long street name ".repeat(20) } });
    expect(await pages(b)).toBeGreaterThan(3);
  });
  it("many lines run onto more pages", async () => {
    const one = await invoicePdf(base);
    const many = await invoicePdf({ ...base, lines: Array.from({ length: 80 }, (_, k) => ({ ...base.lines[0]!, description: `Line ${k} ${"long words ".repeat(12)}` })) });
    const pages = async (b: Uint8Array) => (await PDFDocument.load(b)).getPageCount();
    expect(await pages(one)).toBe(1);
    expect(await pages(many)).toBeGreaterThan(2);
  });
  it("GET /invoices/:id/pdf: the business's own invoice only", async () => {
    const id = await makeInvoice("Pdfco");
    const r = await call(viewer, "GET", `/invoices/${id}/pdf`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toContain("application/pdf");
    expect(r.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await call(outsider, "GET", `/invoices/${id}/pdf`)).statusCode).toBe(404);
  });
});

// ============================================================================ by email
describe("M15-T02: send an invoice by email, with the PDF", () => {
  let id = "";
  beforeAll(async () => { id = await makeInvoice("Mailco"); });

  it("who may send: Admin and Member; a Viewer and another business can't", async () => {
    expect((await call(viewer, "GET", `/invoices/${id}/send-preview?channel=email`)).statusCode).toBe(403);
    expect((await call(outsider, "GET", `/invoices/${id}/send-preview?channel=email`)).statusCode).toBe(404);
    expect((await send(id, "0".repeat(32), "email", {}, viewer)).statusCode).toBe(403);
  });

  it("the preview shows exactly what goes, and every gate in order; nothing is sent while a gate is shut", async () => {
    const p = await preview(id);
    expect(p).toMatchObject({ channel: "email", subject: expect.stringMatching(/^Invoice .+ from M15 Studio$/), attachment: expect.stringMatching(/^Invoice .+\.pdf$/), can_send: false });
    expect(p.body).toMatch(/^Hello Asha Rao,\n\nPlease find attached invoice .+ for INR 53,100\.00, due on /);
    expect(p.problem.code).toBe("not_test_inbox");
    cfg.allowlist.push(await emailOf(id));
    expect((await call(admin, "GET", "/settings")).json().sending_enabled).toBe(true);
    expect((await settings({ sending_enabled: false })).statusCode).toBe(200);
    expect((await preview(id)).problem.code).toBe("sending_off"); // the emergency switch remains available
    const r = await send(id, (await preview(id)).content_hash);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("sending_off");
    expect(fakeEmail.sent.length).toBe(0);
    expect(await sends(id)).toEqual([]);
  });

  it("sends once, with the PDF attached and the accounts email for replies; the history says so", async () => {
    expect((await settings({ sending_enabled: true })).statusCode).toBe(200);
    const p = await preview(id);
    expect(p.can_send, JSON.stringify(p.problem)).toBe(true);
    const r = await send(id, p.content_hash);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe("sent");
    const m = fakeEmail.sent.at(-1)!;
    expect(m).toMatchObject({ to: p.to, subject: p.subject, text: p.body, replyTo: "accounts@m15.example.com", fromName: "M15 Studio" });
    expect(m.attachments).toHaveLength(1);
    expect(m.attachments![0]!.filename).toBe(p.attachment);
    expect(Buffer.from(m.attachments![0]!.contentBase64, "base64").subarray(0, 5).toString()).toBe("%PDF-");
    expect(await sends(id)).toEqual([{ channel: "email", provider: "fake", result: "sent", recipient: p.to }]);
    const d = (await call(member, "GET", `/invoices/${id}/detail`)).json();
    expect(d.timeline.map((t: J) => t.text)).toContain(`Invoice sent by email to ${p.to}`);
  });

  it("a second send needs a second, explicit yes; changed content needs a new preview", async () => {
    const p = await preview(id);
    expect(p.sent_before[0]).toMatchObject({ channel: "email", result: "sent" });
    const n = fakeEmail.sent.length;
    const again = await send(id, p.content_hash);
    expect(again.json().code).toBe("already_sent");
    expect((await send(id, "f".repeat(32), "email", { send_again: true })).json().code).toBe("content_changed");
    expect(fakeEmail.sent.length).toBe(n);
    expect((await send(id, p.content_hash, "email", { send_again: true })).json().code).toBe("already_sent"); // which send is "again"?
    const ok = await send(id, p.content_hash, "email", { send_again: true, last_send_id: p.sent_before[0].id });
    expect(ok.json().status, ok.body).toBe("sent");
    expect(fakeEmail.sent.length).toBe(n + 1);
    // V15-07: the same "again" request repeated after it went is refused
    expect((await send(id, p.content_hash, "email", { send_again: true, last_send_id: p.sent_before[0].id })).json().code).toBe("already_sent");
    expect(fakeEmail.sent.length).toBe(n + 1);
    // a payment changes the content: the old preview is refused
    const pay = await call(member, "POST", `/invoices/${id}/payments`, { amount: "1000.00", currency: "INR", paid_on: today, kind: "payment" });
    expect(pay.statusCode, pay.body).toBeLessThan(300);
    expect((await send(id, p.content_hash, "email", { send_again: true })).json().code).toBe("content_changed");
  });

  it("a refusal is 'failed' and an unclear answer is 'unknown' (never 'not sent'); both blocks are recorded", async () => {
    const id2 = await makeInvoice("Failco");
    cfg.allowlist.push(await emailOf(id2));
    fakeEmail.mode = "fail";
    const f = await send(id2, (await preview(id2)).content_hash);
    expect(f.json().status).toBe("failed");
    fakeEmail.mode = "lostReply";
    const u = await send(id2, (await preview(id2)).content_hash);
    expect(u.json().status).toBe("unknown");
    fakeEmail.mode = "ok";
    expect((await sends(id2)).map((s) => s.result)).toEqual(["failed", "unknown"]);
    expect((await send(id2, (await preview(id2)).content_hash)).json().code).toBe("already_sent"); // it may have arrived
  });

  it("drafts, void invoices and invoices from the books are never sent; an opted-out contact is not written to", async () => {
    const draft = await makeInvoice("Draftco", false);
    expect((await preview(draft)).problem.code).toBe("draft");
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const imp = await call(admin, "POST", "/imports/invoices", { csv: `${h}\nIMP-${tag},Importco ${tag},AP,ap@imp.m15.example.com,INR,100.00,${today},${today},,,` });
    await call(admin, "POST", `/imports/${imp.json().batch_id}/commit`, {});
    const impId = (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, `IMP-${tag}`])).rows[0].id;
    const impPrev = await preview(impId);
    expect(impPrev.can_send).toBe(false);
    expect(impPrev.attachment).toBeNull();
    expect(impPrev.pdf_kind).toBeNull();
    expect(impPrev.problem.code).toBe("invoice_pdf_incomplete");
    const impBlocked = await send(impId, impPrev.content_hash);
    expect(impBlocked.statusCode).toBe(422);
    expect(impBlocked.json().code).toBe("invoice_pdf_incomplete");
    const upload = await PDFDocument.create();
    upload.addPage();
    const original = Buffer.from(await upload.save());
    expect((await call(member, "GET", `/invoices/${impId}/pdf`)).statusCode).toBe(422);
    const up = await call(admin, "PUT", `/invoices/${impId}/original-pdf`, {
      pdf_base64: original.toString("base64"), file_name: "Imported invoice.pdf", confirmed_invoice_match: true,
    });
    expect(up.statusCode, up.body).toBe(200);
    expect((await call(member, "GET", `/invoices/${impId}/pdf`)).rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect((await preview(impId)).problem.code).toBe("not_test_inbox");
    const noConfirm = await call(admin, "PUT", `/invoices/${impId}/original-pdf`, { pdf_base64: original.toString("base64"), file_name: "x.pdf" });
    expect(noConfirm.json().code).toBe("validation_failed");
    const out = await makeInvoice("Stopco");
    const c = (await owner.query("select ct.id from invoices i join contacts ct on ct.customer_id = i.customer_id and ct.is_billing where i.id = $1", [out])).rows[0].id;
    expect((await call(member, "PATCH", `/contacts/${c}`, { opted_out: true, reason: "Asked to stop" })).statusCode).toBe(200);
    expect((await preview(out)).problem.code).toBe("opted_out");
    expect((await call(admin, "POST", `/invoices/${out}/void`, { reason: "No longer needed" })).statusCode).toBe(200);
    expect((await preview(out)).problem.code).toBe("void");
  });

  it("CSV-imported detailed invoices retain exact lines and totals and can use either send channel", async () => {
    const number = `CSV-${tag}`;
    const json = JSON.stringify([{ description: "Imported design", quantity: "1", unit_price: "100.00" }]).replace(/"/g, '""');
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,line_items,subtotal,tax_rate,tax";
    const csv = `${h}\n${number},Csv Client ${tag},Asha Rao,ap+csv-${tag}@m15.example.com,INR,118.00,${today},${today},"${json}",100.00,18,18.00`;
    const p = await call(admin, "POST", "/imports/invoices", { csv });
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json().can_commit).toBe(true);
    expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
    const row = (await owner.query("select id, subtotal_minor::text, tax_minor::text from invoices where business_id=$1 and invoice_number=$2", [biz, number])).rows[0];
    expect(row).toMatchObject({ subtotal_minor: "10000", tax_minor: "1800" });
    const lines = (await owner.query("select description, quantity::text, unit_price_minor::text, line_total_minor::text from invoice_lines where invoice_id=$1", [row.id])).rows;
    expect(lines).toEqual([{ description: "Imported design", quantity: "1.000", unit_price_minor: "10000", line_total_minor: "10000" }]);
    const pdf = await call(member, "GET", `/invoices/${row.id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    const recipient = await emailOf(row.id);
    cfg.allowlist.push(recipient);
    await settings({ sending_enabled: true });
    const emailPreview = await preview(row.id, "email");
    expect(emailPreview.can_send).toBe(true);

    const contact = (await owner.query("select id from contacts where customer_id=(select customer_id from invoices where id=$1) and is_billing", [row.id])).rows[0].id as string;
    await owner.query("update contacts set phone_e164=$2 where id=$1", [contact, phone]);
    await call(member, "PATCH", `/contacts/${contact}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree to WhatsApp messages" });
    wa.allowlist.push(phone);
    wa.invoiceTemplate = { name: "invoice_ready", language: "en" };
    const waPreview = await preview(row.id, "whatsapp");
    expect(waPreview.can_send, JSON.stringify(waPreview.problem)).toBe(true);

    // Direct api_user inserts onto an open CSV-imported invoice outside import scope remain blocked by RLS.
    await expect(withUser(db, { sub: admin.id, role: "authenticated" }, (tx) =>
      tx.query("insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor) values ($1, $2, 99, 'Bypass', 1, 100, 100)", [biz, row.id])))
      .rejects.toThrow(/row-level security/i);
  });

  it("Xero-imported invoices retain book line and tax data for a generated PDF", async () => {
    const number = `XR-${tag}`;
    const contactEmail = `xero-${tag}@m15.example.com`;
    const c = (await owner.query<{ id: string }>("insert into customers (business_id,name) values ($1,$2) returning id", [biz, `Xero Client ${tag}`])).rows[0]!.id;
    await owner.query("insert into contacts (business_id,customer_id,name,email,is_billing) values ($1,$2,'Xero AP',$3,true)", [biz, c, contactEmail]);
    const id = (await owner.query<{ id: string }>(
      `insert into invoices (business_id,customer_id,invoice_number,currency,currency_exponent,total_minor,subtotal_minor,tax_rate,tax_minor,issue_date,due_date,lifecycle,source,external_provider,external_id)
       values ($1,$2,$3,'INR',2,11800,10000,18,1800,$4,$4,'open','sync','xero',$5) returning id`, [biz, c, number, today, `org:${tag}`])).rows[0]!.id;
    await owner.query("insert into invoice_lines (business_id,invoice_id,position,description,quantity,unit_price_minor,line_total_minor,tax_minor) values ($1,$2,1,'Book service',1,10000,10000,1800)", [biz, id]);
    cfg.allowlist.push(contactEmail);
    await settings({ sending_enabled: true });
    const p = await preview(id, "email");
    expect(p.can_send, JSON.stringify(p.problem)).toBe(true);
    const pdf = await call(member, "GET", `/invoices/${id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("accounting sync inserts and replaces imported invoice lines under api_user RLS without weakening direct-write guards", async () => {
    const number = `XRSYNC-${tag}`;
    const extId = `inv-sync-${tag}`;
    const contactEmail = `xero-sync-${tag}@m15.example.com`;
    await withUser(db, { sub: admin.id, role: "authenticated" }, (tx) =>
      applySnapshot(tx, biz, admin.id, "xero", `org-${tag}`, {
        truncated: false,
        lastPaid: {},
        deletedIds: [],
        invoices: [{
          id: extId, number, customerId: `cust-${tag}`, customerName: `Sync RLS Client ${tag}`, email: contactEmail,
          currency: "INR", total: "118.00", balance: "118.00", issueDate: today, dueDate: today, voided: false,
          subtotal: "100.00", taxTotal: "18.00", taxRate: "18",
          lines: [{ description: "Initial scope", quantity: "1", unitPrice: "100.00", lineTotal: "100.00", taxAmount: "18.00" }],
        }],
      }));
    const invId = (await owner.query<{ id: string }>("select id from invoices where business_id = $1 and invoice_number = $2", [biz, number])).rows[0]!.id;
    expect((await owner.query("select description, line_total_minor::text from invoice_lines where invoice_id = $1 order by position", [invId])).rows)
      .toEqual([{ description: "Initial scope", line_total_minor: "10000" }]);

    await withUser(db, { sub: admin.id, role: "authenticated" }, (tx) =>
      applySnapshot(tx, biz, admin.id, "xero", `org-${tag}`, {
        truncated: false,
        lastPaid: {},
        deletedIds: [],
        invoices: [{
          id: extId, number, customerId: `cust-${tag}`, customerName: `Sync RLS Client ${tag}`, email: contactEmail,
          currency: "INR", total: "236.00", balance: "236.00", issueDate: today, dueDate: today, voided: false,
          subtotal: "200.00", taxTotal: "36.00", taxRate: "18",
          lines: [
            { description: "Updated scope A", quantity: "1", unitPrice: "150.00", lineTotal: "150.00", taxAmount: "27.00" },
            { description: "Updated scope B", quantity: "1", unitPrice: "50.00", lineTotal: "50.00", taxAmount: "9.00" },
          ],
        }],
      }));
    expect((await owner.query("select description, line_total_minor::text from invoice_lines where invoice_id = $1 order by position", [invId])).rows)
      .toEqual([
        { description: "Updated scope A", line_total_minor: "15000" },
        { description: "Updated scope B", line_total_minor: "5000" },
      ]);
    const pdf = await call(member, "GET", `/invoices/${invId}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    // Direct api_user writes to non-draft invoice_lines outside sync/import transaction scope must remain blocked by RLS.
    await expect(withUser(db, { sub: admin.id, role: "authenticated" }, (tx) =>
      tx.query("insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor) values ($1, $2, 99, 'Bypass', 1, 100, 100)", [biz, invId])))
      .rejects.toThrow(/row-level security/i);
    const delCount = await withUser(db, { sub: admin.id, role: "authenticated" }, async (tx) =>
      (await tx.query("delete from public.invoice_lines where business_id = $1 and invoice_id = $2", [biz, invId])).rowCount);
    expect(delCount).toBe(0);
  });

  it("allows editing details on eligible open imported invoices while preserving total, payments, and RLS", async () => {
    const num = `EDIT-${tag}`;
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const imp = await call(admin, "POST", "/imports/invoices", { csv: `${h}\n${num},Edit Client ${tag},AP,ap+edit-${tag}@m15.example.com,EUR,9800.00,${today},${today},,,open` });
    await call(admin, "POST", `/imports/${imp.json().batch_id}/commit`, {});
    const invId = (await owner.query<{ id: string }>("select id from invoices where business_id = $1 and invoice_number = $2", [biz, num])).rows[0]!.id;

    // Mismatched total rejected without modifying stored invoice
    const bad = await call(member, "PUT", `/invoices/${invId}/details`, {
      lines: [{ description: "Setup", quantity: "1", unit_price: "5000.00" }],
      tax_rate: "0",
    });
    expect(bad.statusCode).toBe(400);

    // Valid reconciled edit succeeds and makes generated PDF ready
    const ok = await call(member, "PUT", `/invoices/${invId}/details`, {
      lines: [
        { description: "Platform license", quantity: "1", unit_price: "8000.00" },
        { description: "Onboarding", quantity: "2", unit_price: "500.00" },
      ],
      tax_rate: "0",
      tax: "800.00",
    });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ subtotal_minor: "900000", tax_minor: "80000", total_minor: "980000" });

    const pdf = await call(member, "GET", `/invoices/${invId}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");

    cfg.allowlist.push(`ap+edit-${tag}@m15.example.com`);
    await settings({ sending_enabled: true });
    const prev = await preview(invId, "email");
    expect(prev.can_send).toBe(true);
    expect(prev.pdf_kind).toBe("generated");
    expect(prev.attachment).toBe(`Invoice ${num}.pdf`);
  });

  it("V15-01: a send stuck part-way is cleared after 10 minutes by anyone on the team, not only by the person who started it", async () => {
    const id4 = await makeInvoice("Stuckco");
    cfg.allowlist.push(await emailOf(id4));
    const p = await preview(id4);
    await owner.query(`insert into invoice_sends (business_id, invoice_id, channel, provider, recipient, subject, body, content_hash, idempotency_key, result, sent_by, created_at)
                       values ($1, $2, 'email', 'fake', $3, 's', 'b', $4, $5, 'pending', $6, now() - interval '11 minutes')`, [biz, id4, p.to, p.content_hash, `stuck-${tag}`, admin.id]);
    const r = await send(id4, p.content_hash, "email", {}, member);
    expect(r.json().code).toBe("already_sent"); // it may have arrived: now "unknown", so a second yes is needed
    expect((await sends(id4)).map((x) => x.result)).toEqual(["unknown"]);
  });

  it("invoice sends count towards the one daily limit", async () => {
    const id3 = await makeInvoice("Limitco");
    cfg.allowlist.push(await emailOf(id3));
    const used = (await owner.query("select private.messages_sent_today() as n")).rows[0].n as number;
    cfg.dailyLimit = used;
    const r = await send(id3, (await preview(id3)).content_hash);
    cfg.dailyLimit = 1_000_000;
    expect(r.json().code).toBe("daily_limit");
    expect(await sends(id3)).toEqual([]);
  });
});

// ============================================================================ on WhatsApp
describe("M15-T03: the invoice PDF on WhatsApp", () => {
  let id = "";
  let contact = "";
  beforeAll(async () => {
    id = await makeInvoice("Waco");
    contact = (await owner.query("select ct.id from invoices i join contacts ct on ct.customer_id = i.customer_id and ct.is_billing where i.id = $1", [id])).rows[0].id;
    await owner.query("update contacts set phone_e164 = $2 where id = $1", [contact, phone]);
  });

  it("needs the client's agreement first", async () => {
    expect((await preview(id, "whatsapp")).problem.code).toBe("no_opt_in");
    const o = await call(member, "PATCH", `/contacts/${contact}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree to WhatsApp messages" });
    expect(o.statusCode, o.body).toBe(200);
    expect((await preview(id, "whatsapp")).problem.code).toBe("not_test_phone");
  });

  it("outside the 24-hour window and with no approved invoice template, nothing is sent", async () => {
    wa.allowlist.push(phone);
    const p = await preview(id, "whatsapp");
    expect(p.problem.code).toBe("window_closed");
    expect((await send(id, p.content_hash, "whatsapp")).statusCode).toBe(409);
    expect(fakeWa.uploads).toEqual([]);
  });

  it("with the approved template (Meta), the PDF is uploaded and sent as its header, with the five variables", async () => {
    wa.invoiceTemplate = { name: "invoice_ready", language: "en" };
    const p = await preview(id, "whatsapp");
    expect(p.can_send, JSON.stringify(p.problem)).toBe(true);
    expect(p.body).toMatch(/^Hello Asha Rao, M15 Studio has sent you invoice .+ for INR 53,100\.00, due on .+\. The PDF is attached\./);
    const r = await send(id, p.content_hash, "whatsapp");
    expect(r.json().status, r.body).toBe("sent");
    expect(fakeWa.uploads).toEqual([p.attachment]);
    const m = fakeWa.sent.at(-1) as J;
    expect(m).toMatchObject({ kind: "template", to: phone, name: "invoice_ready", headerDocument: { filename: p.attachment } });
    expect(m.bodyParams).toHaveLength(5);
    expect(m.bodyParams[0]).toBe("Asha Rao");
    expect(p.whatsapp_template).toBe(true);
    // V15-02: the preview showed the template's own words, which is what the client gets
    expect(p.body).toBe(m.bodyParams.reduce((t: string, x: string, i: number) => t.replace(`{{${i + 1}}}`, x),
      "Hello {{1}}, {{2}} has sent you invoice {{3}} for {{4}}, due on {{5}}. The PDF is attached. If you have a question, reply here. Thank you."));
    expect(new MetaCloudWhatsApp("t", "123456").payloadFor(m).template).toMatchObject({ components: [{ type: "header" }, { type: "body" }] });
    wa.invoiceTemplate = null;
  });

  it("a failed upload sends nothing and says so", async () => {
    const id2 = await makeInvoice("Waupco");
    const c2 = (await owner.query("select ct.id from invoices i join contacts ct on ct.customer_id = i.customer_id and ct.is_billing where i.id = $1", [id2])).rows[0].id;
    await owner.query("update contacts set phone_e164 = $2 where id = $1", [c2, phone]);
    await call(member, "PATCH", `/contacts/${c2}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree" });
    wa.invoiceTemplate = { name: "invoice_ready", language: "en" };
    fakeWa.uploadFails = true;
    const n = fakeWa.sent.length;
    const r = await send(id2, (await preview(id2, "whatsapp")).content_hash, "whatsapp");
    fakeWa.uploadFails = false;
    wa.invoiceTemplate = null;
    expect(r.json().status).toBe("failed");
    expect(fakeWa.sent.length).toBe(n);
  });

  it("simulation mode: the PDF appears on the on-screen phone; nothing reaches WhatsApp, even with sending off", async () => {
    expect((await settings({ whatsapp_simulation: true, sending_enabled: false })).statusCode).toBe(200);
    const id3 = await makeInvoice("Simco");
    const c3 = (await owner.query("select ct.id from invoices i join contacts ct on ct.customer_id = i.customer_id and ct.is_billing where i.id = $1", [id3])).rows[0].id;
    await owner.query("update contacts set phone_e164 = '+15550001111' where id = $1", [c3]);
    await call(member, "PATCH", `/contacts/${c3}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree" });
    const n = fakeWa.sent.length, u = fakeWa.uploads.length;
    const p = await preview(id3, "whatsapp");
    expect(p).toMatchObject({ can_send: true, simulated: true });
    const r = await send(id3, p.content_hash, "whatsapp");
    expect(r.json().status, r.body).toBe("sent");
    expect(r.json().message).toMatch(/^Simulated/);
    expect([fakeWa.sent.length, fakeWa.uploads.length]).toEqual([n, u]);
    const shown = (await owner.query("select body from whatsapp_simulated_messages where business_id = $1 and phone = '+15550001111'", [biz])).rows;
    expect(shown.at(-1).body).toMatch(/^📄 Invoice .+\.pdf\nHello Asha Rao/);
    expect((await sends(id3))[0]).toMatchObject({ provider: "simulation", result: "sent" });
    await settings({ whatsapp_simulation: false, sending_enabled: true });
  });
});

// ============================================================================ the daily books sync
describe("M15-T04: the books every morning", () => {
  beforeAll(async () => {
    await owner.query(`insert into accounting_connections (business_id, provider, connected_account_id, org_name, status, connected_at, org_id)
                       values ($1, 'quickbooks', $2, 'Sandbox Company', 'connected', now(), '9341')`, [biz, `qb_m15_${tag}`]);
  });

  it("the morning schedule queues one sync before the daily check and suppresses duplicates and recent failures", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      const queued = async (name: string) => (await c.query(`select msg_id::text from pgmq.q_nochase_jobs
        where message->>'name' = $1 and message->>'business_id' = $2 order by msg_id`, [name, biz])).rows;
      await c.query("select private.enqueue_daily_jobs()");
      const initialSync = await queued("accounting_sync");
      expect(initialSync).toHaveLength(1);
      expect((await queued("daily"))).toHaveLength(1);
      expect(BigInt(initialSync[0].msg_id)).toBeLessThan(BigInt((await queued("daily"))[0].msg_id));

      // Calling the daily enqueue again cannot add another sync while the first is still in the queue.
      // Mark the message as leased to prove the guard covers an in-flight job too.
      await c.query("update pgmq.q_nochase_jobs set read_ct = 1, vt = now() + interval '5 minutes' where msg_id = $1", [initialSync[0].msg_id]);
      await c.query("select private.enqueue_daily_jobs()");
      expect(await queued("accounting_sync")).toHaveLength(1);

      // A recent latest failure is left to the next morning; the daily reminder job still queues.
      await c.query("delete from pgmq.q_nochase_jobs where message->>'name' = 'accounting_sync' and message->>'business_id' = $1", [biz]);
      await c.query(`insert into sync_runs (business_id, provider, org_id, trigger, started_by, status, started_at, finished_at)
        values ($1, 'quickbooks', '9341', 'daily', $2, 'failed', now() - interval '1 hour', now())`, [biz, admin.id]);
      await c.query("select private.enqueue_daily_jobs()");
      expect(await queued("accounting_sync")).toHaveLength(0);
      expect(await queued("daily")).toHaveLength(3);

      expect((await c.query("select count(*)::int n from cron.job where jobname = 'nochase-books-sync'")).rows[0].n).toBe(0);
      expect((await c.query("select count(*)::int n from cron.job where jobname = 'nochase-daily' and schedule = '30 1 * * *'")).rows[0].n).toBe(1);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("keeps the retired hourly automatic enqueuer inert", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      const mine = async () => (await c.query(`select count(*)::int n from pgmq.q_nochase_jobs where message->>'name' = 'accounting_sync'
                                               and message->>'business_id' = $1 and message->'payload'->>'trigger' = 'auto'`, [biz])).rows[0].n;
      await c.query("select private.enqueue_auto_sync()");
      expect(await mine()).toBe(0);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  it("a legacy queued automatic run is still understood while old queue entries drain", async () => {
    const job = makeAccountingSyncJob({ adapters: { quickbooks: books }, appUrl: null });
    const ctx = { msgId: "1", attempt: 1, businessId: biz, db };
    await job({ business_id: biz, trigger: "auto" }, ctx);
    const audits = async () => (await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'books_synced'", [biz])).rows[0].n as number;
    const runs = async () => (await owner.query("select trigger, status from sync_runs where business_id = $1 order by started_at", [biz])).rows;
    expect(await runs()).toEqual([{ trigger: "auto", status: "ok" }]);
    expect(await audits()).toBe(0);
    books.invoices = [{ id: `m15-${tag}`, number: `QB-${tag}`, customerId: "77", customerName: `Books Client ${tag}`, email: null, currency: "INR",
      total: "500.00", balance: "500.00", issueDate: today, dueDate: today, voided: false }];
    await owner.query("update sync_runs set started_at = now() - interval '20 minutes' where business_id = $1", [biz]);
    await job({ business_id: biz, trigger: "auto" }, ctx);
    expect((await runs()).at(-1)).toEqual({ trigger: "auto", status: "ok" });
    expect(await audits()).toBe(1);
  });

  it("an unreachable morning sync is recorded once and handled for the daily back-off", async () => {
    books.fail = true;
    const job = makeAccountingSyncJob({ adapters: { quickbooks: books }, appUrl: null });
    await expect(job({ business_id: biz }, { msgId: "2", attempt: 1, businessId: biz, db })).resolves.toBeUndefined();
    books.fail = false;
    expect((await owner.query("select status from sync_runs where business_id = $1 order by started_at desc limit 1", [biz])).rows[0].status).toBe("failed");
  });
});
