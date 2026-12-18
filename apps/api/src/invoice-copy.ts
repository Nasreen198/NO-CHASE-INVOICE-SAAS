/**
 * M15: Automatic invoice-copy replies.
 *
 * When a client makes a clear, explicit request for an invoice copy (e.g. "Please send me the invoice" or
 * "Can you share a copy of invoice T6-006?"), NoChase resolves the target invoice safely, checks every
 * sending, consent, hold, allowlist, kill-switch, and PDF-readiness gate, and sends the PDF through the
 * existing invoice-send pipeline. Anything ambiguous, blocked, or missing a sendable PDF is never guessed
 * or fabricated: it is flagged for human review with a clear reason.
 */
import { writeAudit } from "./audit.js";
import { withUser, type Db, type Tx } from "./db.js";
import type { EmailConfig } from "./email.js";
import { ApiError } from "./errors.js";
import { completeInvoiceSend, deliverInvoice, prepareInvoiceSend, previewInvoiceSend, type InvoiceSendPlan, type SendChannel } from "./invoice-send.js";
import type { WhatsAppConfig } from "./whatsapp.js";

export type InvoiceCopyMatch =
  | { kind: "matched"; invoiceId: string; invoiceNumber: string }
  | { kind: "review"; reason: string; invoiceIds: string[] };

export type PreparedInvoiceCopy =
  | { kind: "send"; plan: InvoiceSendPlan; invoiceId: string; invoiceNumber: string; itemId: string | null }
  | { kind: "blocked"; code: string; reason: string; invoiceId: string; invoiceNumber: string }
  | { kind: "duplicate" };

/** Emergency env kill switch (defaults to ON unless explicitly set to false/0/off). */
export function isAutoInvoiceCopyEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.AUTO_INVOICE_COPY_ENABLED ?? "").trim().toLowerCase();
  return v !== "false" && v !== "0" && v !== "off";
}

const REFUSAL_OR_NON_REQUEST = /\b(don'?t|do not|never|stop|quit|cancel|already paid|we paid|i paid|dispute|disputed|wrong amount|why did you|when is)\b/i;
const REQUEST_VERB = /\b(send|resend|re-send|share|forward|email|mail|whatsapp|give|get|need|have|attach|provide)\b/i;
const INVOICE_NOUN = /\b(invoice|inv|tax invoice|bill)\b/i;
const EXPLICIT_INV_TOKEN = /\b(?:invoice|inv)(?:\s+(?:no\.?|number|#))?(?:\s+|[:#]\s*)([A-Za-z0-9][A-Za-z0-9_-]{1,39})\b/i;
const CODE_TOKEN = /\b([A-Z]{1,6}-\d{2,8}|\d{1,4}-[A-Z0-9]{2,8})\b/i;

/**
 * Recognises clear, explicit requests for an invoice copy/PDF.
 * Rejects ambiguous replies like "Please send it." or non-request statements.
 */
export function parseInvoiceCopyRequest(text: string | null | undefined): { explicit: true; invoiceToken: string | null } | { explicit: false } {
  const clean = (text ?? "").trim();
  if (!clean || clean.length > 1000) return { explicit: false };
  if (REFUSAL_OR_NON_REQUEST.test(clean)) return { explicit: false };
  if (!REQUEST_VERB.test(clean) || !INVOICE_NOUN.test(clean)) return { explicit: false };
  const explicitMatch = clean.match(EXPLICIT_INV_TOKEN)?.[1] ?? null;
  const ignoreWords = new Set(["copy", "pdf", "please", "pls", "me", "us", "to", "for", "of", "the", "a", "an", "again", "now", "by", "via", "on"]);
  const candidate = explicitMatch && !ignoreWords.has(explicitMatch.toLowerCase()) ? explicitMatch : (clean.match(CODE_TOKEN)?.[1] ?? null);
  return { explicit: true, invoiceToken: candidate };
}

function containsWholeToken(haystack: string, token: string): boolean {
  const hay = haystack.toLowerCase();
  const needle = token.toLowerCase();
  let at = hay.indexOf(needle);
  while (at !== -1) {
    const before = at === 0 || !/[a-z0-9]/i.test(hay[at - 1]!);
    const after = at + needle.length === hay.length || !/[a-z0-9]/i.test(hay[at + needle.length]!);
    if (before && after) return true;
    at = hay.indexOf(needle, at + 1);
  }
  return false;
}

/**
 * Resolves the exact non-draft, non-void invoice requested by the client, or flags for review if ambiguous.
 */
export async function resolveRequestedInvoice(
  tx: Tx,
  businessId: string,
  customerId: string,
  reminderId: string | null,
  text: string,
  explicitToken: string | null,
): Promise<InvoiceCopyMatch> {
  const { rows: invoices } = await tx.query<{ id: string; invoice_number: string; lifecycle: string }>(
    `select id, invoice_number, lifecycle::text
       from public.invoices
      where business_id = $1 and customer_id = $2 and lifecycle in ('open', 'settled')
      order by due_date asc, created_at desc`,
    [businessId, customerId],
  );
  const named = invoices.filter((i) => containsWholeToken(text, i.invoice_number));
  if (named.length === 1) return { kind: "matched", invoiceId: named[0]!.id, invoiceNumber: named[0]!.invoice_number };
  if (named.length > 1) {
    return { kind: "review", reason: "Multiple invoices were mentioned; a person should confirm which copy to send.", invoiceIds: named.map((i) => i.id) };
  }
  if (explicitToken) {
    return { kind: "review", reason: `Requested invoice "${explicitToken}" did not match an issued invoice for this client.`, invoiceIds: [] };
  }
  if (reminderId) {
    const { rows: remInvoices } = await tx.query<{ id: string; invoice_number: string }>(
      `select i.id, i.invoice_number
         from public.reminder_invoices ri
         join public.invoices i on i.id = ri.invoice_id and i.business_id = ri.business_id
        where ri.reminder_id = $1 and ri.business_id = $2 and i.lifecycle in ('open', 'settled')`,
      [reminderId, businessId],
    );
    if (remInvoices.length === 1) return { kind: "matched", invoiceId: remInvoices[0]!.id, invoiceNumber: remInvoices[0]!.invoice_number };
    if (remInvoices.length > 1) {
      return { kind: "review", reason: "The reminder covers multiple invoices and the client did not name one.", invoiceIds: remInvoices.map((i) => i.id) };
    }
  }
  const open = invoices.filter((i) => i.lifecycle === "open");
  if (open.length === 1) return { kind: "matched", invoiceId: open[0]!.id, invoiceNumber: open[0]!.invoice_number };
  return {
    kind: "review",
    reason: open.length > 1 ? "This client has multiple open invoices and did not name which invoice to send." : "No open invoice could be matched to this request.",
    invoiceIds: open.map((i) => i.id),
  };
}

/**
 * Phase 1: validates kill switches, holds/disputes, duplicate request key, and all invoice-send gates.
 */
export async function prepareAutomaticInvoiceCopy(
  tx: Tx,
  opts: {
    businessId: string;
    actor: string;
    invoiceId: string;
    invoiceNumber: string;
    channel: SendChannel;
    requestId: string;
    itemId: string | null;
    emailCfg: EmailConfig;
    waCfg: WhatsAppConfig;
    autoRepliesEnabled: boolean;
  },
): Promise<PreparedInvoiceCopy> {
  const { businessId, actor, invoiceId, invoiceNumber, channel, requestId, itemId, emailCfg, waCfg, autoRepliesEnabled } = opts;
  const idempotencyKey = `auto-copy:${businessId}:${invoiceId}:${channel}:${requestId}`;

  await writeAudit(tx, {
    businessId,
    actor,
    entity: "invoice",
    entityId: invoiceId,
    action: "invoice_copy_requested",
    after: { channel, request_id: requestId, invoice_number: invoiceNumber },
  });

  const block = async (code: string, reason: string): Promise<PreparedInvoiceCopy> => {
    await writeAudit(tx, {
      businessId,
      actor,
      entity: "invoice",
      entityId: invoiceId,
      action: "invoice_copy_auto_blocked",
      reason: reason.slice(0, 300),
      after: { channel, code, request_id: requestId, invoice_number: invoiceNumber },
    });
    return { kind: "blocked", code, reason, invoiceId, invoiceNumber };
  };

  const { rows: dup } = await tx.query("select 1 from public.invoice_sends where idempotency_key = $1", [idempotencyKey]);
  if (dup.length) return { kind: "duplicate" };

  if (!isAutoInvoiceCopyEnabled() || !autoRepliesEnabled) {
    return block("auto_copy_off", "Automatic invoice-copy replies are switched off.");
  }

  const [{ rows: activeHolds }, { rows: openDisputes }] = await Promise.all([
    tx.query("select 1 from public.holds where business_id = $1 and invoice_id = $2 and released_at is null limit 1", [businessId, invoiceId]),
    tx.query("select 1 from public.disputes where business_id = $1 and invoice_id = $2 and status = 'open' limit 1", [businessId, invoiceId]),
  ]);
  if (activeHolds.length || openDisputes.length) {
    return block("active_hold_or_dispute", "This invoice has an active hold or open dispute; a person must review before sending.");
  }

  const preview = await previewInvoiceSend(tx, businessId, invoiceId, channel, emailCfg, waCfg);
  if (!preview) return block("not_found", "Invoice could not be loaded.");
  if (!preview.can_send) {
    return block(preview.problem?.code ?? "blocked", preview.problem?.message ?? "This invoice cannot be sent automatically.");
  }

  const lastSendId = preview.sent_before.find((s) => s.channel === channel && (s.result === "sent" || s.result === "unknown"))?.id ?? null;
  try {
    const plan = await prepareInvoiceSend(
      tx,
      businessId,
      actor,
      invoiceId,
      channel,
      preview.content_hash,
      Boolean(lastSendId),
      lastSendId,
      emailCfg,
      waCfg,
      idempotencyKey,
    );
    if (!plan) return block("not_found", "Invoice could not be loaded.");
    return { kind: "send", plan, invoiceId, invoiceNumber, itemId };
  } catch (e) {
    const err = e as ApiError;
    return block(err.code ?? "blocked", err.message || "This invoice cannot be sent automatically.");
  }
}

/**
 * Phase 2 & 3: delivers the invoice PDF outside the transaction, then records final status and audit.
 */
export async function completeAutomaticInvoiceCopy(
  db: Db,
  actor: string,
  prepared: Extract<PreparedInvoiceCopy, { kind: "send" }>,
  emailCfg: EmailConfig,
  waCfg: WhatsAppConfig,
): Promise<{ status: "sent" | "failed" | "unknown"; message: string }> {
  const out = await deliverInvoice(prepared.plan, emailCfg, waCfg);
  return withUser(db, { sub: actor, role: "authenticated" }, async (tx) => {
    const summary = await completeInvoiceSend(tx, actor, prepared.plan, out);
    const ok = summary.status === "sent";
    if (prepared.itemId) {
      if (ok) {
        await tx.query(
          `update public.whatsapp_reply_items
              set status = 'resolved', decided_by = $2::uuid, decided_at = now(),
                  decision_note = left($3::text, 500), updated_at = now()
            where id = $1 and business_id = $4`,
          [prepared.itemId, actor, `Automatically sent invoice ${prepared.invoiceNumber} PDF via ${prepared.plan.channel}.`, prepared.plan.businessId],
        );
      } else {
        await tx.query(
          `update public.whatsapp_reply_items
              set detail = left(concat_ws(chr(10), detail, $2::text), 1000), updated_at = now()
            where id = $1 and business_id = $3`,
          [prepared.itemId, `(Automatic send ${summary.status}: ${summary.message})`, prepared.plan.businessId],
        );
      }
    }
    await writeAudit(tx, {
      businessId: prepared.plan.businessId,
      actor,
      entity: "invoice",
      entityId: prepared.invoiceId,
      action: ok ? "invoice_copy_auto_sent" : "invoice_copy_auto_failed",
      reason: ok ? undefined : summary.message.slice(0, 300),
      after: { channel: prepared.plan.channel, recipient: prepared.plan.to, invoice_number: prepared.invoiceNumber, simulated: prepared.plan.simulated || undefined },
    });
    return { status: summary.status as "sent" | "failed" | "unknown", message: summary.message };
  });
}
