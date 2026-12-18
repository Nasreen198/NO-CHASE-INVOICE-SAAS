/**
 * M15 (D89): send an invoice to the client from NoChase (email with the PDF, or the PDF on WhatsApp).
 *   GET  /invoices/:id/send-preview?channel=email|whatsapp  exactly what would go, and why it can't (saves nothing)
 *   POST /invoices/:id/send  { channel, content_hash, send_again? }  sends THAT content, once
 *   GET  /invoices/:id/pdf  the PDF the client would get (to look at before sending)
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import type { EmailConfig } from "./email.js";
import { NO_WHATSAPP, type WhatsAppConfig } from "./whatsapp.js";
import { notFoundLogged } from "./routes-m2.js";
import { completeInvoiceSend, deliverInvoice, markStalePending, prepareInvoiceSend, previewInvoiceSend, type SendChannel } from "./invoice-send.js";
import { Buffer } from "node:buffer"; // not a global on the Supabase runtime (M13-42)
import { invoicePdf, loadPdfInvoice, pdfFileName } from "./invoice-pdf.js";
import { hasCompletePdfDetails } from "./invoice-pdf.js";
import { PDFDocument } from "pdf-lib";
import { writeAudit } from "./audit.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M15Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  email: EmailConfig;
  whatsapp?: WhatsAppConfig;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field: string) => new ApiError(400, "validation_failed", message, { field });
function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}
function channelOf(v: unknown): SendChannel {
  if (v === "email" || v === "whatsapp") return v;
  throw bad("Channel must be email or whatsapp.", "channel");
}
// sending is slow and outward-facing: a few a minute per person is plenty
const SEND_LIMIT = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const PDF_LIMIT = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

export function registerM15(app: FastifyInstance, h: M15Helpers) {
  const { asUser, requireRole, email } = h;
  const wa = h.whatsapp ?? NO_WHATSAPP;

  app.get("/invoices/:id/send-preview", async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const p = await previewInvoiceSend(tx, mm.businessId, id, channelOf((req.query as Record<string, unknown>).channel ?? "email"), email, wa);
      if (!p) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      return p!;
    }));

  app.get("/invoices/:id/pdf", PDF_LIMIT, async (req, reply) => {
    const d = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = idParam(req);
      const x = await loadPdfInvoice(tx, mm.businessId, id);
      if (!x) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      return x!;
    });
    if (!d.original_pdf && !hasCompletePdfDetails(d)) throw new ApiError(422, "invoice_pdf_incomplete", "This invoice has no complete line and tax details or attached original PDF.");
    const bytes = d.original_pdf ?? await invoicePdf(d);
    reply.header("Content-Type", "application/pdf").header("Content-Disposition", `inline; filename="${pdfFileName(d.number)}"`).header("Cache-Control", "no-store");
    return reply.send(Buffer.from(bytes));
  });

  app.put("/invoices/:id/original-pdf", { bodyLimit: 7 * 1024 * 1024, config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => !["pdf_base64", "file_name", "confirmed_invoice_match"].includes(k))) {
      throw bad("Send pdf_base64, file_name, and confirmed_invoice_match.", "body");
    }
    if (body.confirmed_invoice_match !== true) throw bad("Confirm that the original PDF matches this invoice number, client, and total.", "confirmed_invoice_match");
    if (typeof body.pdf_base64 !== "string" || body.pdf_base64.length > 7 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.pdf_base64)) {
      throw bad("Choose a PDF under 5 MB.", "pdf_base64");
    }
    const bytes = Buffer.from(body.pdf_base64, "base64");
    if (bytes.length < 8 || bytes.length > 5 * 1024 * 1024 || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw bad("This does not look like a PDF under 5 MB.", "pdf_base64");
    const name = typeof body.file_name === "string" ? body.file_name.slice(0, 200).replace(/[\\/\r\n\0]/g, "-") : "Original invoice.pdf";
    if (!name.toLowerCase().endsWith(".pdf")) throw bad("The file name must end in .pdf.", "file_name");
    try { await PDFDocument.load(bytes, { updateMetadata: false }); } catch { throw bad("The PDF is damaged, encrypted, or cannot be opened.", "pdf_base64"); }
    return asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const { rows } = await tx.query<{ source: string; lifecycle: string }>("select source::text, lifecycle::text from public.invoices where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      if (rows[0]!.lifecycle === "draft" || rows[0]!.lifecycle === "void") throw new ApiError(409, rows[0]!.lifecycle, "Draft and void invoices cannot receive a sendable PDF.");
      if (rows[0]!.source === "created") throw new ApiError(409, "not_imported", "Attach an original PDF only to an imported invoice.");
      await tx.query(
        `insert into public.invoice_documents (business_id, invoice_id, pdf_bytes, file_name, uploaded_by)
         values ($1, $2, $3, $4, $5)
         on conflict (business_id, invoice_id) do update set pdf_bytes = excluded.pdf_bytes, file_name = excluded.file_name,
           uploaded_at = now(), uploaded_by = excluded.uploaded_by`, [mm.businessId, id, bytes, name, user.id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "original_invoice_pdf_uploaded", after: { file_name: name, bytes: bytes.length, confirmed_invoice_match: true } });
      return { uploaded: true, file_name: name };
    });
  });

  app.post("/invoices/:id/send", SEND_LIMIT, async (req) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body !== "object" || Array.isArray(body)) throw bad("The request body must be a JSON object.", "body");
    const channel = channelOf(body.channel);
    const hash = typeof body.content_hash === "string" && /^[0-9a-f]{32}$/.test(body.content_hash) ? body.content_hash : null;
    if (!hash) throw bad("Open the preview first: the content to send is missing.", "content_hash");
    const again = body.send_again === true;
    const lastSendId = typeof body.last_send_id === "string" && UUID.test(body.last_send_id) ? body.last_send_id : null;
    let actor = "";
    await asUser(req, async (tx, _user, m) => markStalePending(tx, requireRole(m, ["admin", "member"]).businessId, idParam(req)));
    const plan = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      actor = user.id;
      const p = await prepareInvoiceSend(tx, mm.businessId, user.id, id, channel, hash, again, lastSendId, email, wa);
      if (!p) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      return p!;
    });
    // The checks passed and the "pending" row is saved: now (and only now) the provider is called.
    const out = await deliverInvoice(plan, email, wa);
    // Recorded even if the sender's role changed meanwhile (the authorization happened in phase 1, as M5's V5-04).
    return asUser(req, async (tx) => completeInvoiceSend(tx, actor, plan, out));
  });
}
