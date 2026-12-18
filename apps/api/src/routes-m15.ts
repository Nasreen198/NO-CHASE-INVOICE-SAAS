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
import { parseAmount, type Exponent } from "./money.js";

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

  app.put("/invoices/:id/details", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => {
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => !["lines", "tax_rate", "tax"].includes(k))) {
      throw bad("Send lines and optional tax_rate or tax.", "body");
    }
    if (!Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 200) {
      throw bad("Add between 1 and 200 line items.", "lines");
    }
    const rawTaxRate = body.tax_rate === undefined || body.tax_rate === null || body.tax_rate === "" ? null : String(body.tax_rate).trim();
    if (rawTaxRate !== null && !/^(?:100|\d{1,2})(?:\.\d{1,2})?$/.test(rawTaxRate)) {
      throw bad("Tax rate must be between 0 and 100 with up to 2 decimal places.", "tax_rate");
    }
    const taxRateText = rawTaxRate !== null ? Number(rawTaxRate).toFixed(2) : null;
    const rawTax = body.tax === undefined || body.tax === null || body.tax === "" ? null : String(body.tax).trim();

    return asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const { rows } = await tx.query<{
        source: string; lifecycle: string; currency: string; currency_exponent: Exponent;
        total_minor: string; subtotal_minor: string | null; tax_rate: string | null; tax_minor: string | null;
      }>(
        `select source::text, lifecycle::text, currency::text, currency_exponent,
                total_minor::text, subtotal_minor::text, tax_rate::text, tax_minor::text
           from public.invoices where id = $1 and business_id = $2 for update`,
        [id, mm.businessId],
      );
      const inv = rows[0];
      if (!inv) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      if (inv!.source === "created") throw new ApiError(409, "not_imported", "Edit details here only for imported or synced invoices.");
      if (inv!.lifecycle !== "open") throw new ApiError(409, inv!.lifecycle, "Only open imported invoices can have their line details edited.");
      const { rows: disp } = await tx.query("select 1 from public.disputes where business_id = $1 and invoice_id = $2 and status = 'open' limit 1", [mm.businessId, id]);
      if (disp.length) throw new ApiError(409, "disputed", "Resolve the open dispute before editing invoice details.");

      const parsedLines = (body.lines as unknown[]).map((entry, idx) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw bad(`Line ${idx + 1} is invalid.`, "lines");
        const l = entry as Record<string, unknown>;
        if (Object.keys(l).some((k) => !["description", "quantity", "unit_price"].includes(k))) {
          throw bad(`Line ${idx + 1} has an unexpected field.`, "lines");
        }
        const description = typeof l.description === "string" ? l.description.trim() : "";
        if (!description || description.length > 500) throw bad(`Line ${idx + 1}: description must be 1 to 500 characters.`, "lines");
        const qtyText = typeof l.quantity === "string" || typeof l.quantity === "number" ? String(l.quantity).trim() : "";
        const qMilli = /^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(qtyText) ? Math.round(Number(qtyText) * 1000) : 0;
        if (!qMilli) throw bad(`Line ${idx + 1}: quantity must be greater than 0 (up to 3 decimals).`, "lines");
        const priceText = typeof l.unit_price === "string" || typeof l.unit_price === "number" ? String(l.unit_price).trim() : "";
        const price = parseAmount(priceText, inv!.currency, inv!.currency_exponent);
        if ("error" in price) throw bad(`Line ${idx + 1}: ${price.error}`, "lines");
        const lineTotal = (BigInt(qMilli) * price.minor + 500n) / 1000n;
        return {
          position: idx + 1,
          description,
          quantity: (qMilli / 1000).toFixed(3),
          unit_price_minor: price.minor,
          line_total_minor: lineTotal,
        };
      });

      const subtotal = parsedLines.reduce((sum, l) => sum + l.line_total_minor, 0n);
      let taxMinor: bigint;
      if (rawTax !== null) {
        const t = parseAmount(rawTax, inv!.currency, inv!.currency_exponent);
        if ("error" in t) throw bad(t.error, "tax");
        taxMinor = t.minor;
      } else if (taxRateText !== null) {
        taxMinor = (subtotal * BigInt(Math.round(Number(taxRateText) * 100)) + 5000n) / 10000n;
      } else {
        taxMinor = 0n;
      }
      const existingTotal = BigInt(inv!.total_minor);
      if (subtotal + taxMinor !== existingTotal) {
        throw bad("Subtotal plus tax must equal the existing invoice total.", "lines");
      }

      const { rows: prevLines } = await tx.query<{ position: number; description: string; quantity: string; unit_price_minor: string; line_total_minor: string }>(
        "select position, description, quantity::text, unit_price_minor::text, line_total_minor::text from public.invoice_lines where invoice_id = $1 and business_id = $2 order by position",
        [id, mm.businessId],
      );

      await tx.query("select set_config('nochase.imported_detail_edit', 'on', true)");
      await tx.query("delete from public.invoice_lines where invoice_id = $1 and business_id = $2", [id, mm.businessId]);
      await tx.query(
        `update public.invoices set subtotal_minor = $3, tax_rate = $4, tax_minor = $5, details_edited_manually = true
          where id = $1 and business_id = $2`,
        [id, mm.businessId, subtotal.toString(), taxRateText, taxMinor.toString()],
      );
      await tx.query(
        `insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor, tax_minor)
         select $1, $2, x.position, x.description, x.quantity::numeric, x.unit_price, x.total, null
           from unnest($3::int[], $4::text[], $5::text[], $6::bigint[], $7::bigint[])
                as x(position, description, quantity, unit_price, total)`,
        [
          mm.businessId, id,
          parsedLines.map((l) => l.position),
          parsedLines.map((l) => l.description),
          parsedLines.map((l) => l.quantity),
          parsedLines.map((l) => l.unit_price_minor.toString()),
          parsedLines.map((l) => l.line_total_minor.toString()),
        ],
      );
      await tx.query("select set_config('nochase.imported_detail_edit', '', true)");

      await writeAudit(tx, {
        businessId: mm.businessId,
        actor: user.id,
        entity: "invoice",
        entityId: id,
        action: "imported_invoice_details_updated",
        before: { subtotal_minor: inv!.subtotal_minor, tax_rate: inv!.tax_rate, tax_minor: inv!.tax_minor, lines: prevLines },
        after: { subtotal_minor: subtotal.toString(), tax_rate: taxRateText, tax_minor: taxMinor.toString(), lines: parsedLines.length },
      });

      return {
        id,
        subtotal_minor: subtotal.toString(),
        tax_rate: taxRateText,
        tax_minor: taxMinor.toString(),
        total_minor: inv!.total_minor,
        lines: parsedLines.map((l) => ({
          position: l.position,
          description: l.description,
          quantity: l.quantity,
          unit_price_minor: l.unit_price_minor.toString(),
          line_total_minor: l.line_total_minor.toString(),
        })),
      };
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
