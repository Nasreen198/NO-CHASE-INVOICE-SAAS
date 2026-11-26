/**
 * Milestone 5: approval (FR-14), final re-check (FR-15) and email sending (FR-16), with the kill switch (FR-22).
 *
 * Reminder statuses: draft → approved → (queued) → sent | failed; blocked / cancelled on the way.
 *   queued  = approved and asked to send, but waiting: kill switch off, daily limit reached, or the send in progress.
 *
 * Exactly-once: a delivery row is created BEFORE the provider is called, under a unique idempotency key
 * (reminder id + content hash), and the same key goes to Resend. A replay finds the row and sends nothing.
 * A failed attempt can be retried by a person (no automatic retry, FR-15/16); the retry re-runs every check.
 */
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import type { EmailConfig, OutgoingEmail } from "./email.js";
import { buildCandidate, cancelDraft, contentHash, draftStaleness, factsKey, insertDraft, recheckDrafts } from "./reminders.js";
import { businessContext, evaluateInvoices } from "./status.js";
import type { FactsSnapshot } from "./templates.js";

export const APPROVAL_HOURS = 48; // decision D4

interface Rem {
  id: string; customer_id: string; recipient: string; subject: string; body: string; facts_snapshot: FactsSnapshot;
  content_hash: string; status: string; checks: { ok: boolean; problems: string[]; warnings?: string[] } | null;
}
const REM_SQL = `select id, customer_id, recipient, subject, body, facts_snapshot, content_hash, status::text, checks
                   from public.reminders where id = $1 and business_id = $2`;

async function loadForUpdate(tx: Tx, businessId: string, id: string): Promise<Rem | null> {
  const { rows } = await tx.query<Rem>(`${REM_SQL} for update`, [id, businessId]);
  return rows[0] ?? null;
}

async function invalidateApproval(tx: Tx, reminderId: string, reason: string) {
  await tx.query("update public.approvals set invalidated_at = now(), invalidated_reason = $2 where reminder_id = $1 and invalidated_at is null",
    [reminderId, reason]);
}

/** FR-14 AC1: an edit of an approved reminder sends it back to draft (called from PATCH before the edit). */
export async function revokeApprovalForEdit(tx: Tx, reminderId: string) {
  await invalidateApproval(tx, reminderId, "Edited after approval");
  await tx.query("update public.reminders set status = 'draft', block_reason = null, updated_at = now() where id = $1 and status in ('approved', 'queued')", [reminderId]);
}

// ---------------------------------------------------------------- approve (FR-14)
export async function approveReminder(tx: Tx, businessId: string, role: string, actor: string, id: string, confirmRecipient: boolean) {
  const { rows: biz } = await tx.query<{ admin_only_approval: boolean }>("select admin_only_approval from public.businesses where id = $1", [businessId]);
  if (biz[0]?.admin_only_approval && role !== "admin") {
    throw new ApiError(403, "forbidden", "Only an Admin can approve reminders in this business (Settings).");
  }
  const r = await loadForUpdate(tx, businessId, id);
  if (!r) return null;
  if (r.status === "approved" || r.status === "queued") throw new ApiError(409, "already_approved", "This reminder is already approved.");
  if (r.status !== "draft") throw new ApiError(409, "not_approvable", r.status === "blocked" ? "Fix the problems in this draft before approving it." : "Only an open draft can be approved.");
  if (!r.checks?.ok) throw new ApiError(409, "not_approvable", "Fix the problems in this draft before approving it.");
  if ((r.checks.warnings ?? []).some((w) => w.startsWith("CONFIRM RECIPIENT")) && !confirmRecipient) {
    throw new ApiError(400, "confirm_recipient", "Confirm the recipient first: this email address is also used by another client.", { field: "confirm_recipient" });
  }
  // The facts must still be today's facts.
  const stale = await draftStaleness(tx, businessId, r.customer_id, r.facts_snapshot);
  if (stale) {
    await recheckDrafts(tx, businessId, actor, { customerIds: [r.customer_id] });
    return { conflict: `The facts changed since this draft was made (${stale}). Review the new draft.` };
  }
  const hash = contentHash(r.recipient, r.subject, r.body, r.facts_snapshot);
  if (hash !== r.content_hash) throw new ApiError(409, "content_changed", "The draft changed. Reload it and approve again.");
  try {
    await tx.query(
      `insert into public.approvals (business_id, reminder_id, approved_by, content_hash, expires_at)
       values ($1, $2, $3, $4, now() + make_interval(hours => $5))`, [businessId, id, actor, hash, APPROVAL_HOURS]);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ApiError(409, "already_approved", "This reminder was just approved by someone else.");
    throw e;
  }
  await tx.query("update public.reminders set status = 'approved', block_reason = null, updated_at = now() where id = $1", [id]);
  await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "reminder_approved",
    after: { content_hash: hash, recipient: r.recipient, expires_in_hours: APPROVAL_HOURS, recipient_confirmed: confirmRecipient || undefined } });
  return { id, status: "approved" as const, conflict: undefined };
}

// ---------------------------------------------------------------- "Not now" (FR-14): hold with reason and end date
export async function notNow(tx: Tx, businessId: string, actor: string, id: string, reason: string, until: string, today: string) {
  const r = await loadForUpdate(tx, businessId, id);
  if (!r) return null;
  if (!["draft", "blocked", "approved", "queued", "failed"].includes(r.status)) throw new ApiError(409, "not_open", "This reminder is no longer open.");
  if (until <= today) throw new ApiError(400, "validation_failed", "The end date must be after today.", { field: "until" });
  for (const inv of r.facts_snapshot.invoices) {
    await tx.query(`insert into public.holds (business_id, invoice_id, type, reason, until_date, created_by) values ($1, $2, 'manual', $3, $4, $5)`,
      [businessId, inv.id, `Not now: ${reason}`, until, actor]);
  }
  await invalidateApproval(tx, id, "Not now");
  await cancelDraft(tx, businessId, actor, id, `Not now until ${until}: ${reason}`);
  return { id, status: "cancelled" as const };
}

// ---------------------------------------------------------------- send: phase 1 (checks + claim), in one transaction
export type SendPlan =
  | { kind: "done"; status: "sent"; message: string }
  | { kind: "stop"; status: "blocked" | "queued" | "sending"; message: string }
  // saved, then reported as 409 by the route (an error thrown inside the transaction would undo these changes)
  | { kind: "conflict"; code: "facts_changed" | "approval_expired"; message: string; newDraftId?: string }
  | { kind: "send"; deliveryId: string; email: OutgoingEmail; invoiceIds: string[] };

function blockReasonFor(code: string, label: string, chaseReason: string): string {
  if (code === "paid" || code === "overpaid") return "Settled";
  if (code === "disputed") return "Disputed";
  if (code === "void") return "Void";
  if (code === "on_hold") return label; // "On hold: contact opted out", "On hold: client says paid", ...
  return chaseReason;
}

export async function prepareSend(tx: Tx, businessId: string, actor: string, id: string, cfg: EmailConfig): Promise<SendPlan | null> {
  const r = await loadForUpdate(tx, businessId, id);
  if (!r) return null;
  if (r.status === "sent") return { kind: "done", status: "sent", message: "Already sent. Nothing was sent again." };
  if (!["approved", "queued", "failed"].includes(r.status)) throw new ApiError(409, "not_approved", "Approve the reminder before sending it.");

  const block = async (reason: string, status: "blocked" | "draft" = "blocked"): Promise<SendPlan> => {
    await invalidateApproval(tx, id, reason);
    await tx.query("update public.reminders set status = $2, block_reason = $3, updated_at = now() where id = $1", [id, status, reason]);
    await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "send_blocked", reason, after: { status } });
    return { kind: "stop", status: "blocked", message: reason };
  };
  const wait = async (reason: string): Promise<SendPlan> => {
    await tx.query("update public.reminders set status = 'queued', block_reason = $2, updated_at = now() where id = $1", [id, reason]);
    await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "send_waiting", reason });
    return { kind: "stop", status: "queued", message: reason };
  };

  // 1. The approval: active, not expired, for exactly this content (FR-14, FR-15 AC3).
  const { rows: ap } = await tx.query<{ content_hash: string; expired: boolean }>(
    "select content_hash, expires_at <= now() as expired from public.approvals where reminder_id = $1 and invalidated_at is null", [id]);
  const hash = contentHash(r.recipient, r.subject, r.body, r.facts_snapshot);
  if (!ap[0]) return block("No valid approval", "draft");
  if (ap[0].expired) {
    await invalidateApproval(tx, id, "Approval expired");
    await tx.query("update public.reminders set status = 'draft', block_reason = 'Approval expired: approve again', updated_at = now() where id = $1", [id]);
    return { kind: "conflict", code: "approval_expired", message: `The approval expired (after ${APPROVAL_HOURS} hours). Check the draft and approve it again.` };
  }
  if (ap[0].content_hash !== hash || r.content_hash !== hash) return block("The content changed after approval");

  // 2. Final re-check of the facts, right now (FR-15).
  const ctx = await businessContext(tx, businessId);
  const invIds = r.facts_snapshot.invoices.map((i) => i.id);
  const ev = await evaluateInvoices(tx, businessId, invIds, ctx);
  for (const inv of r.facts_snapshot.invoices) {
    const e = ev.get(inv.id);
    if (!e) return block(`${inv.number} no longer exists`);
    const okForTemplate = e.chase.allowed || (r.facts_snapshot.template === "po_request" && e.chase.reason === "Missing PO");
    if (!okForTemplate) return block(`${blockReasonFor(e.status.code, e.status.label, e.chase.reason)} (${inv.number})`);
  }
  const cand = await buildCandidate(tx, businessId, r.customer_id, ctx);
  if (!cand.ok) return block(cand.reason);
  if (factsKey(cand.snapshot) !== factsKey(r.facts_snapshot)) {
    // e.g. a part payment: the amounts changed, so the text is rebuilt and must be approved again (FR-15).
    await invalidateApproval(tx, id, "Facts changed before sending");
    await cancelDraft(tx, businessId, actor, id, "Facts changed before sending: approve the new draft");
    const newId = await insertDraft(tx, businessId, actor, cand, "draft_regenerated", "Facts changed between approval and sending");
    return { kind: "conflict", code: "facts_changed", message: "The facts changed after approval (for example a payment). A new draft was prepared: review and approve it.", newDraftId: newId };
  }

  // 3. Test inboxes only: the backend allowlist (REQ-SAFE-001, AT-F9-02).
  if (!cfg.allowlist.includes(r.recipient.toLowerCase())) return block("Live sending not enabled: only test inboxes can receive emails in the demo");

  // 4. Kill switch (FR-22 AC2): stays queued, nothing sent.
  const { rows: biz } = await tx.query<{ name: string; reply_to_email: string | null; sending_enabled: boolean }>(
    "select name, reply_to_email, sending_enabled from public.businesses where id = $1", [businessId]);
  if (!biz[0]!.sending_enabled) return wait("Sending is switched off (Settings). It stays queued until sending is switched on.");
  if (!cfg.provider) return wait("Email sending is not set up yet.");

  // 5. One delivery per reminder + content (idempotency); a replay sends nothing.
  const key = `${id}:${hash}`;
  const { rows: existing } = await tx.query<{ id: string; result: string }>("select id, result::text from public.deliveries where idempotency_key = $1 for update", [key]);
  if (existing[0]?.result === "sent") {
    await tx.query("update public.reminders set status = 'sent', block_reason = null where id = $1", [id]);
    return { kind: "done", status: "sent", message: "Already sent. Nothing was sent again." };
  }
  if (existing[0]?.result === "pending") return { kind: "stop", status: "sending", message: "This reminder is being sent right now." };

  // 6. Daily limit across the account (Resend free plan: 100/day).
  const { rows: q } = await tx.query<{ n: number }>("select private.emails_sent_today() as n");
  if (q[0]!.n >= cfg.dailyLimit) return wait("Waiting for quota: today's email limit is reached. It stays queued.");

  let deliveryId: string;
  if (existing[0]) {
    await tx.query("update public.deliveries set result = 'pending', attempted_at = now(), error = null, completed_at = null where id = $1", [existing[0].id]);
    deliveryId = existing[0].id;
  } else {
    const { rows: d } = await tx.query<{ id: string }>(
      `insert into public.deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash)
       values ($1, $2, 'email', $3, $4, 'pending', $5, $6) returning id`, [businessId, id, cfg.provider.name, key, r.recipient, hash]);
    deliveryId = d[0]!.id;
  }
  await tx.query("update public.reminders set status = 'queued', block_reason = 'Sending…', updated_at = now() where id = $1", [id]);
  return {
    kind: "send", deliveryId, invoiceIds: invIds,
    email: { fromName: biz[0]!.name, replyTo: biz[0]!.reply_to_email, to: r.recipient, subject: r.subject, text: r.body, idempotencyKey: key },
  };
}

// ---------------------------------------------------------------- send: phase 2 (record the outcome)
export async function completeSend(tx: Tx, businessId: string, actor: string, id: string, plan: Extract<SendPlan, { kind: "send" }>,
  result: { ok: true; providerId: string } | { ok: false; error: string }) {
  if (result.ok) {
    await tx.query("update public.deliveries set result = 'sent', provider_message_id = $2, completed_at = now() where id = $1", [plan.deliveryId, result.providerId]);
    await tx.query("update public.reminders set status = 'sent', block_reason = null, sent_at = now(), updated_at = now() where id = $1", [id]);
    await tx.query("update public.invoices set reminder_count = reminder_count + 1, last_reminder_at = now() where business_id = $1 and id = any($2::uuid[])",
      [businessId, plan.invoiceIds]);
    await tx.query("update public.approvals set invalidated_at = now(), invalidated_reason = 'Used: sent' where reminder_id = $1 and invalidated_at is null", [id]);
    await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "reminder_sent",
      after: { delivery_id: plan.deliveryId, to: plan.email.to, provider_message_id: result.providerId } });
    return { id, status: "sent" as const, message: `Sent to ${plan.email.to}.` };
  }
  await tx.query("update public.deliveries set result = 'failed', error = $2, completed_at = now() where id = $1", [plan.deliveryId, result.error]);
  await tx.query("update public.reminders set status = 'failed', block_reason = $2, updated_at = now() where id = $1", [id, result.error]);
  await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "send_failed", reason: result.error,
    after: { delivery_id: plan.deliveryId } });
  return { id, status: "failed" as const, message: `Not sent: ${result.error}. Nothing is retried automatically; try again when ready.` };
}
