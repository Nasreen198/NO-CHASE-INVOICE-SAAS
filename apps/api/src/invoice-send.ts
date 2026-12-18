/**
 * M15 (D89): send an invoice to the client from NoChase, by email with the PDF attached, or as the PDF on WhatsApp.
 *
 * The same safety as reminders (M5, M13), in three phases:
 *   1. preview: exactly what would go, who to, and why it can't go (nothing is saved);
 *   2. send, phase 1 (one transaction): the person confirms THAT content (its hash); every check runs again; a row is
 *      saved as "pending" under a unique key BEFORE anything leaves NoChase;
 *   3. the provider is called outside the transaction, then the outcome is recorded (sent / failed / unknown).
 * Gates: Admin or Member; an issued invoice made in NoChase; the billing contact (not opted out); test inboxes or test
 * phones only (allowlists); the emergency kill switch (on by default for new businesses); the accounts email for replies; ONE daily limit shared
 * with reminders; a send in progress or of unknown outcome blocks another; sending again needs a second, explicit yes.
 * Sending an invoice is not a reminder: it does not start or reset the 7-day gap between reminders (D89).
 */
import { createHash } from "node:crypto";
import type { Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import type { EmailConfig, OutgoingEmail, SendResult } from "./email.js";
import { amountWithCode, formatDate, WHATSAPP_INVOICE_TEMPLATE_BODY } from "./templates.js";
import { canHearReplies, SIMULATED_WHATSAPP, type OutgoingWhatsApp, type WhatsAppConfig } from "./whatsapp.js";
import { showOnSimulatedPhone, STALE_PENDING_MINUTES } from "./sending.js";
import { hasCompletePdfDetails, invoicePdf, loadPdfInvoice, pdfFileName, toBase64, type PdfInvoice } from "./invoice-pdf.js";

export type SendChannel = "email" | "whatsapp";

interface Facts {
  invoiceId: string; number: string; lifecycle: string; source: string; customerId: string; customerName: string;
  contactId: string | null; contactName: string | null; email: string | null; phone: string | null; optedOut: boolean;
  waOptIn: boolean; waOut: boolean; businessName: string; replyTo: string | null; sendingEnabled: boolean; sim: boolean;
  amount: string; due: string | null; balance: string; paid: boolean;
}

async function facts(tx: Tx, businessId: string, invoiceId: string, lock: boolean): Promise<Facts | null> {
  const { rows } = await tx.query<{
    number: string; lifecycle: string; source: string; customer_id: string; customer_name: string; contact_id: string | null; contact_name: string | null;
    email: string | null; phone: string | null; opted_out: boolean | null; wa_in: boolean | null; wa_out: boolean | null; business_name: string;
    reply_to: string | null; sending_enabled: boolean; sim: boolean; currency: string; exponent: number; total: string; balance: string; due: string | null;
  }>(
    `select i.invoice_number as number, i.lifecycle::text, i.source::text, i.customer_id, c.name as customer_name, ct.id as contact_id,
            ct.name as contact_name, ct.email, ct.phone_e164 as phone, ct.opted_out, ct.whatsapp_opt_in_at is not null as wa_in,
            ct.whatsapp_opted_out_at is not null as wa_out, z.name as business_name, nullif(trim(z.reply_to_email), '') as reply_to,
            z.sending_enabled, z.whatsapp_simulation as sim, i.currency::text, i.currency_exponent as exponent, b.total_minor::text as total,
            b.balance_minor::text as balance, i.due_date::text as due
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
       join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
       join public.businesses z on z.id = i.business_id
       left join lateral (select * from public.contacts where customer_id = c.id and business_id = i.business_id and is_billing
                           order by created_at limit 1) ct on true
      where i.id = $1 and i.business_id = $2 ${lock ? "for update of i" : ""}`, [invoiceId, businessId]);
  const r = rows[0];
  if (!r) return null;
  return {
    invoiceId, number: r.number, lifecycle: r.lifecycle, source: r.source, customerId: r.customer_id, customerName: r.customer_name,
    contactId: r.contact_id, contactName: r.contact_name, email: r.email, phone: r.phone, optedOut: !!r.opted_out, waOptIn: !!r.wa_in, waOut: !!r.wa_out,
    businessName: r.business_name, replyTo: r.reply_to, sendingEnabled: r.sending_enabled, sim: r.sim,
    amount: amountWithCode(r.total, r.currency, r.exponent), balance: amountWithCode(r.balance, r.currency, r.exponent),
    paid: BigInt(r.balance) <= 0n, due: r.due ? formatDate(r.due) : null,
  };
}

/** The words that go out. Email: subject and text. WhatsApp: the caption under the PDF. */
/** WhatsApp outside the 24-hour window: the approved template's own words (V15-02: the preview shows what really goes). */
export const templateParams = (f: Facts) => [f.contactName?.trim() || f.customerName, f.businessName, f.number, f.amount, f.due ?? ""].map((t) => t.replace(/\s+/g, " ").trim());
const fillTemplate = (f: Facts) => templateParams(f).reduce((t, p, i) => t.replace(`{{${i + 1}}}`, () => p), WHATSAPP_INVOICE_TEMPLATE_BODY);

export function invoiceMessage(f: Facts, channel: SendChannel, mode: WaMode = "document"): { to: string | null; subject: string | null; body: string } {
  if (channel === "whatsapp" && mode === "template") return { to: f.phone, subject: null, body: fillTemplate(f) };
  const hello = `Hello ${f.contactName?.trim() || f.customerName},`;
  const what = `invoice ${f.number} for ${f.amount}${f.paid ? " (paid, thank you)" : f.due ? `, due on ${f.due}` : ""}`;
  if (channel === "whatsapp") {
    return { to: f.phone, subject: null, body: `${hello} ${f.businessName} has sent you ${what}. The PDF is attached. If you have a question, reply here. Thank you.` };
  }
  return {
    to: f.email, subject: `Invoice ${f.number} from ${f.businessName}`,
    body: [hello, "", `Please find attached ${what}.`, "", "If you have any questions, just reply to this email.", "", "Thank you,", f.businessName].join("\n"),
  };
}

type WaMode = "document" | "template";
const hashOf = (channel: SendChannel, to: string | null, subject: string | null, body: string, f: Facts, mode: WaMode, pdfVersion: string) =>
  createHash("sha256").update(JSON.stringify([channel, mode, to, subject, body, f.number, f.lifecycle, f.amount, f.balance, pdfVersion])).digest("hex").slice(0, 32);
const pdfHash = (pdf: PdfInvoice) => createHash("sha256")
  .update(pdf.original_pdf ?? JSON.stringify([pdf.number, pdf.currency, pdf.exponent, pdf.issue_date, pdf.due_date, pdf.po_number, pdf.notes,
    pdf.subtotal_minor, pdf.tax_rate, pdf.tax_minor, pdf.total_minor, pdf.lines, pdf.customer, pdf.business]))
  .digest("hex").slice(0, 32);

/** WhatsApp: the PDF as a message inside the 24-hour window (or on the simulator), else the approved template. Email: "document". */
async function modeFor(tx: Tx, businessId: string, f: Facts, channel: SendChannel, wa: WhatsAppConfig): Promise<WaMode> {
  if (channel === "email" || f.sim || !f.phone) return "document";
  const { rows } = await tx.query<{ o: boolean }>("select private.whatsapp_window_open($1, $2) as o", [businessId, f.phone]);
  return rows[0]!.o || !wa.invoiceTemplate ? "document" : "template";
}

/** Why it can't go now (the first that applies), and whether it can be fixed in NoChase. null = it can go. */
async function problem(tx: Tx, businessId: string, f: Facts, channel: SendChannel, to: string | null, emailCfg: EmailConfig, wa: WhatsAppConfig, mode: WaMode, pdfReady: boolean):
  Promise<{ code: string; message: string; wait?: boolean } | null> {
  if (f.lifecycle === "draft") return { code: "draft", message: "Issue the invoice first. A draft is never sent." };
  if (f.lifecycle === "void") return { code: "void", message: "This invoice is void, so it isn't sent." };
  if (!pdfReady) return { code: "invoice_pdf_incomplete", message: "This invoice is missing line-item or tax details, and no original PDF is attached. Add complete invoice details or upload the original PDF before sending." };
  if (!f.contactId) return { code: "no_contact", message: "This client has no billing contact. Add one first." };
  if (f.optedOut) return { code: "opted_out", message: "The billing contact asked to stop reminders, so nothing is sent to them from NoChase." };
  if (channel === "email") {
    if (!to) return { code: "no_email", message: "The billing contact has no email address." };
    if (!emailCfg.allowlist.includes(to.toLowerCase())) return { code: "not_test_inbox", message: "Live sending is not enabled: only test inboxes can receive emails in the demo." };
    if (!f.replyTo) return { code: "no_reply_to", message: "No accounts email is set (Settings → Business profile), so the client's reply would be lost.", wait: true };
    if (!f.sendingEnabled) return { code: "sending_off", message: "Sending is switched off (Settings). Switch it on, then send.", wait: true };
    if (!emailCfg.provider) return { code: "not_set_up", message: "Email sending is not set up yet.", wait: true };
    return null;
  }
  if (!to) return { code: "no_phone", message: "The billing contact has no phone number. Add one on the client's page." };
  if (f.waOut) return { code: "whatsapp_off", message: "WhatsApp was switched off for this contact. Send it by email." };
  if (!f.waOptIn) return { code: "no_opt_in", message: "The client hasn't agreed to WhatsApp yet. Record their agreement on the client's page first." };
  if (f.sim) return null; // the on-screen phone: nothing leaves NoChase, so the gates about leaving don't apply
  if (!wa.allowlist.includes(to)) return { code: "not_test_phone", message: "Live sending is not enabled: only test phones can receive WhatsApp messages in the demo." };
  if (!f.sendingEnabled) return { code: "sending_off", message: "Sending is switched off (Settings). Switch it on, then send.", wait: true };
  if (!wa.provider?.upload) return { code: "not_set_up", message: "WhatsApp sending is not set up yet.", wait: true };
  if (!canHearReplies(wa)) return { code: "not_set_up", message: "WhatsApp is not fully set up: a client's STOP could not be received, so nothing is sent.", wait: true };
  if (mode === "template" && (f.paid || !f.due)) {
    return { code: "template_not_suitable", wait: true, message: "Outside the 24-hour window only the approved template can go, and it asks for payment by a due date, which doesn't fit this invoice. Send it by email." };
  }
  const { rows } = await tx.query<{ o: boolean }>("select private.whatsapp_window_open($1, $2) as o", [businessId, to]);
  if (!rows[0]!.o && !wa.invoiceTemplate) {
    return { code: "window_closed", wait: true, message: wa.provider.name === "kapso"
      ? "The client hasn't written to the WhatsApp test number in the last 24 hours. The test number can't start a chat: ask them to send it a message, then send again."
      : "The client hasn't written to you in the last 24 hours, and the invoice template isn't approved by Meta yet. Send it by email for now." };
  }
  return null;
}

interface Sent { id: string; at: string; channel: SendChannel; result: string; recipient: string }
async function history(tx: Tx, businessId: string, invoiceId: string): Promise<Sent[]> {
  const { rows } = await tx.query<Sent>(
    `select s.id, s.created_at::text as at, s.channel::text as channel, s.result, s.recipient
       from public.invoice_sends s where s.business_id = $1 and s.invoice_id = $2 order by s.created_at desc limit 10`, [businessId, invoiceId]);
  return rows;
}

/** What would be sent, and whether it can be. Saves nothing. */
export async function previewInvoiceSend(tx: Tx, businessId: string, invoiceId: string, channel: SendChannel, emailCfg: EmailConfig, wa: WhatsAppConfig) {
  const f = await facts(tx, businessId, invoiceId, false);
  if (!f) return null;
  const mode = await modeFor(tx, businessId, f, channel, wa);
  const msg = invoiceMessage(f, channel, mode);
  const pdf = await loadPdfInvoice(tx, businessId, invoiceId);
  const pdfReady = Boolean(pdf && (pdf.original_pdf || hasCompletePdfDetails(pdf)));
  const p = await problem(tx, businessId, f, channel, msg.to, emailCfg, wa, mode, pdfReady);
  return {
    channel, to: msg.to, subject: msg.subject, body: msg.body,
    attachment: pdfReady ? (pdf?.original_pdf_name || pdfFileName(f.number)) : null,
    pdf_kind: !pdfReady ? null : pdf?.original_pdf ? ("original" as const) : ("generated" as const),
    content_hash: hashOf(channel, msg.to, msg.subject, msg.body, f, mode, pdf ? pdfHash(pdf) : "missing"),
    whatsapp_template: mode === "template" || undefined,
    simulated: channel === "whatsapp" && f.sim, can_send: !p, problem: p ? { code: p.code, message: p.message } : null, sent_before: await history(tx, businessId, invoiceId),
  };
}

export type InvoiceSendPlan =
  | { kind: "send"; sendId: string; channel: SendChannel; to: string; pdf: PdfInvoice; originalPdf?: Uint8Array; simulated: boolean; customerId: string; businessId: string;
      email?: OutgoingEmail; caption?: string; useTemplate?: boolean; templateParams?: string[] };

/**
 * A send that stopped part-way (no outcome after 10 minutes) counts as "unknown": it may have arrived. Run in its OWN
 * transaction before phase 1, so a refusal in phase 1 can't undo it (V15-01).
 */
export async function markStalePending(tx: Tx, businessId: string, invoiceId: string) {
  await tx.query(`update public.invoice_sends set result = 'unknown', completed_at = now(), error = 'Stopped before the answer was recorded'
                   where business_id = $1 and invoice_id = $2 and result = 'pending' and created_at < now() - make_interval(mins => $3)`,
    [businessId, invoiceId, STALE_PENDING_MINUTES]);
}

/** Phase 1: every check again, for exactly the confirmed content; then the "pending" row. */
export async function prepareInvoiceSend(tx: Tx, businessId: string, actor: string, invoiceId: string, channel: SendChannel, confirmedHash: string,
  sendAgain: boolean, lastSendId: string | null, emailCfg: EmailConfig, wa: WhatsAppConfig, idempotencyKeyOverride?: string): Promise<InvoiceSendPlan | null> {
  const f = await facts(tx, businessId, invoiceId, true); // one send of this invoice at a time
  if (!f) return null;
  const mode = await modeFor(tx, businessId, f, channel, wa);
  const msg = invoiceMessage(f, channel, mode);
  const pdf = (await loadPdfInvoice(tx, businessId, invoiceId))!;
  if (hashOf(channel, msg.to, msg.subject, msg.body, f, mode, pdfHash(pdf)) !== confirmedHash) {
    throw conflict("content_changed", "The invoice or the contact changed since you opened the preview. Check it again, then send.");
  }
  const pdfReady = Boolean(pdf.original_pdf || hasCompletePdfDetails(pdf));
  const p = await problem(tx, businessId, f, channel, msg.to, emailCfg, wa, mode, pdfReady);
  if (p) throw new ApiError(p.wait ? 409 : 422, p.code, p.message);
  const { rows: before } = await tx.query<{ result: string; n: number }>(
    `select result, count(*)::int as n from public.invoice_sends where business_id = $1 and invoice_id = $2 and channel = $3::public.channel group by result`,
    [businessId, invoiceId, channel]);
  const count = (r: string) => before.find((b) => b.result === r)?.n ?? 0;
  if (count("pending")) throw conflict("sending", "This invoice is being sent right now. Reload in a minute.");
  if ((count("sent") || count("unknown")) && !sendAgain) {
    throw conflict("already_sent", count("unknown")
      ? "An earlier send may have arrived (no clear answer). Check the inbox or phone first; to send it anyway, confirm sending again."
      : "This invoice was already sent this way. To send it again, confirm sending again.");
  }
  if (sendAgain) {
    // V15-07: "again" means again after the send the person saw; a repeated request after a new send is refused
    const { rows: last } = await tx.query<{ id: string }>(
      `select id from public.invoice_sends where business_id = $1 and invoice_id = $2 and channel = $3::public.channel and result in ('sent', 'unknown')
        order by created_at desc limit 1`, [businessId, invoiceId, channel]);
    if (last[0] && last[0].id !== lastSendId) throw conflict("already_sent", "It was sent again meanwhile. Check the list of sends before sending once more.");
  }
  const sim = channel === "whatsapp" && f.sim;
  if (!sim) {
    await tx.query("select pg_advisory_xact_lock(hashtext('nochase_email_daily_limit'))");
    const { rows: q } = await tx.query<{ n: number }>("select private.messages_sent_today() as n");
    if (q[0]!.n >= emailCfg.dailyLimit) throw conflict("daily_limit", "Today's sending limit (email and WhatsApp together) is reached. Nothing was sent: try again tomorrow.");
  }
  const hash = hashOf(channel, msg.to, msg.subject, msg.body, f, mode, pdfHash(pdf));
  const attempt = before.reduce((a, b) => a + b.n, 0) + 1;
  const key = idempotencyKeyOverride ?? `invoice:${invoiceId}:${hash}:${attempt}${sim ? ":simulation" : ""}`;
  const provider = sim ? SIMULATED_WHATSAPP.name : channel === "email" ? emailCfg.provider!.name : wa.provider!.name;
  const { rows: s } = await tx.query<{ id: string }>(
    `insert into public.invoice_sends (business_id, invoice_id, channel, provider, recipient, subject, body, content_hash, idempotency_key, result, sent_by)
     values ($1, $2, $3::public.channel, $4, $5, $6, $7, $8, $9, 'pending', $10) returning id`,
    [businessId, invoiceId, channel, provider, msg.to, msg.subject, msg.body, hash, key, actor]);
  await writeAudit(tx, { businessId, actor, entity: "invoice", entityId: invoiceId, action: "invoice_send_started",
    after: { channel, recipient: msg.to, send_again: sendAgain || undefined, simulated: sim || undefined } });
  const base = { kind: "send" as const, sendId: s[0]!.id, channel, to: msg.to!, pdf, originalPdf: pdf.original_pdf ?? undefined, simulated: sim, customerId: f.customerId, businessId };
  if (channel === "email") {
    return { ...base, email: { fromName: f.businessName, replyTo: f.replyTo, to: msg.to!, subject: msg.subject!, text: msg.body, idempotencyKey: key } };
  }
  return { ...base, caption: msg.body, useTemplate: mode === "template", templateParams: templateParams(f) };
}

/** Phase 2: makes the PDF and calls the provider. Nothing is written here. */
export async function deliverInvoice(plan: InvoiceSendPlan, emailCfg: EmailConfig, wa: WhatsAppConfig): Promise<{ result: SendResult; message?: OutgoingWhatsApp }> {
  let bytes: Uint8Array;
  try { bytes = plan.originalPdf ?? await invoicePdf(plan.pdf); } catch (e) { return { result: { ok: false, uncertain: false, error: `The PDF couldn't be made: ${(e as Error).message.slice(0, 150)}` } }; }
  const filename = pdfFileName(plan.pdf.number);
  if (plan.channel === "email") {
    return { result: await emailCfg.provider!.send({ ...plan.email!, attachments: [{ filename, contentBase64: toBase64(bytes) }] }) };
  }
  if (plan.simulated) {
    const message: OutgoingWhatsApp = { kind: "document", to: plan.to, mediaId: "simulated", filename, caption: plan.caption! };
    return { result: await SIMULATED_WHATSAPP.send(), message };
  }
  const up = await wa.provider!.upload!(bytes, filename);
  if (!up.ok) return { result: { ok: false, uncertain: false, error: up.error } }; // nothing was sent to the client
  const message: OutgoingWhatsApp = plan.useTemplate && wa.invoiceTemplate
    ? { kind: "template", to: plan.to, name: wa.invoiceTemplate.name, language: wa.invoiceTemplate.language, bodyParams: plan.templateParams!,
        quickReplyPayloads: [], headerDocument: { mediaId: up.mediaId, filename } }
    : { kind: "document", to: plan.to, mediaId: up.mediaId, filename, caption: plan.caption! };
  return { result: await wa.provider!.send(message), message };
}

/** Phase 3: the outcome, recorded on the pending row only (a replay changes nothing). */
export async function completeInvoiceSend(tx: Tx, actor: string, plan: InvoiceSendPlan, out: { result: SendResult; message?: OutgoingWhatsApp }) {
  const r = out.result;
  const outcome = r.ok ? "sent" : r.uncertain ? "unknown" : "failed";
  const { rowCount } = await tx.query(
    `update public.invoice_sends set result = $2, provider_message_id = $3, error = $4, completed_at = now() where id = $1 and result = 'pending'`,
    [plan.sendId, outcome, r.ok ? r.providerId : null, r.ok ? null : r.error.slice(0, 500)]);
  if (rowCount && plan.simulated && r.ok && out.message) await showOnSimulatedPhone(tx, plan.businessId, plan.customerId, out.message);
  const { rows } = await tx.query<{ invoice_id: string }>("select invoice_id from public.invoice_sends where id = $1", [plan.sendId]);
  if (rowCount) {
    await writeAudit(tx, { businessId: plan.businessId, actor, entity: "invoice", entityId: rows[0]!.invoice_id, action: `invoice_send_${outcome}`,
      after: { channel: plan.channel, recipient: plan.to, simulated: plan.simulated || undefined } });
  }
  const where = plan.channel === "email" ? "inbox" : "phone";
  if (outcome === "sent") {
    return { status: "sent", message: plan.simulated ? "Simulated: the invoice PDF is on the on-screen phone (WhatsApp simulator). Nothing was sent to WhatsApp."
      : `Sent to ${plan.to}${plan.channel === "email" ? " with the PDF attached" : " on WhatsApp"}.` };
  }
  if (outcome === "unknown") return { status: "unknown", message: `Not sure it was sent: no clear answer came back. Check the test ${where} before sending again.` };
  return { status: "failed", message: `Not sent: ${plan.channel === "email" ? "the email service" : "WhatsApp"} refused it. Nothing was sent; try again when ready.` };
}
