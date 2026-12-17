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
    const bytes = await invoicePdf(d);
    reply.header("Content-Type", "application/pdf").header("Content-Disposition", `inline; filename="${pdfFileName(d.number)}"`).header("Cache-Control", "no-store");
    return reply.send(Buffer.from(bytes));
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
