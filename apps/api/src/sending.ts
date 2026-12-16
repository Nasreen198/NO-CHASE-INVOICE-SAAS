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
import { renderWhatsApp, type FactsSnapshot } from "./templates.js";
import { LIST_BUTTON_LABEL, NO_WHATSAPP, SIMULATED_WHATSAPP, canHearReplies, reminderOptions, type OutgoingWhatsApp, type WhatsAppConfig } from "./whatsapp.js";

export const APPROVAL_HOURS = 48; // decision D4
/** A send still "pending" after this long is treated as interrupted (crash between provider call and record; V5-01). */
export const STALE_PENDING_MINUTES = 10;
/** Resend keeps an idempotency key for 24 h; retries with the same key are only safe inside that window (V5-02). */
export const SAFE_RETRY_HOURS = 23;

/** True while a send of this reminder is in flight: its content must not change (V5-03). */
export async function hasPendingDelivery(tx: Tx, reminderId: string): Promise<boolean> {
  const { rows } = await tx.query("select 1 from public.deliveries where reminder_id = $1 and result::text = 'pending'", [reminderId]);
  return rows.length > 0;
}
export async function refuseIfSending(tx: Tx, reminderId: string) {
  if (await hasPendingDelivery(tx, reminderId)) throw new ApiError(409, "sending", "This reminder is being sent right now: it can't be changed. Reload in a minute.");
}

interface Rem {
  id: string; channel: string; customer_id: string; recipient: string; subject: string; body: string; facts_snapshot: FactsSnapshot;
  content_hash: string; status: string; checks: { ok: boolean; problems: string[]; warnings?: string[] } | null;
}
const REM_SQL = `select id, channel::text as channel, customer_id, recipient, subject, body, facts_snapshot, content_hash, status::text, checks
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
  await refuseIfSending(tx, reminderId);
  // After an "unknown" outcome the email may have arrived: new text would get a new key and could duplicate it.
  const { rows } = await tx.query("select 1 from public.deliveries where reminder_id = $1 and result::text = 'unknown'", [reminderId]);
  if (rows.length) throw new ApiError(409, "check_inbox", "Not sure the earlier attempt was sent. Check the inbox first: if it never arrived, discard this reminder and prepare a new one.");
  await invalidateApproval(tx, reminderId, "Edited after approval");
  await tx.query("update public.reminders set status = 'draft', block_reason = null, updated_at = now() where id = $1 and status in ('approved', 'queued')", [reminderId]);
}

/**
 * Gap report A1: the reply address or the mailbox changed, so every approved, queued or failed reminder loses its
 * approval (audited as reminder_paused). Those without a send in progress or of unknown outcome go back to draft for a
 * person to check and approve again; nothing resumes on its own. Returns how many went back to draft.
 */
export async function pauseApprovedReminders(tx: Tx, businessId: string, actor: string, reason: string): Promise<number> {
  // Lock first (prepareSend locks the same rows), then look at each reminder's deliveries in a fresh statement,
  // so a send that started just before is seen.
  const { rows } = await tx.query<{ id: string; status: string }>(
    `select r.id, r.status::text from public.reminders r
      where r.business_id = $1 and r.status in ('approved', 'queued', 'failed')
      order by r.id for update of r`, [businessId]);
  let drafts = 0;
  for (const r of rows) {
    // The approval always goes: any later retry stops at "No valid approval".
    await invalidateApproval(tx, r.id, `Paused: ${reason}`);
    const { rows: open } = await tx.query<{ result: string }>(
      "select result::text from public.deliveries where reminder_id = $1 and result::text in ('pending', 'unknown') limit 1", [r.id]);
    if (open[0]) {
      // A send is in progress or its outcome is unknown: the reminder must not become an editable draft,
      // or new text could be sent as a second email. It keeps its status; the reason says the approval went.
      await tx.query(
        "update public.reminders set block_reason = concat_ws(' ', nullif(block_reason, ''), $2::text), updated_at = now() where id = $1",
        [r.id, `Approval withdrawn: ${reason}.`]);
      await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: r.id, action: "reminder_paused", reason,
        before: { status: r.status }, after: { status: r.status, approval_withdrawn: true, delivery: open[0].result } });
      continue;
    }
    await tx.query("update public.reminders set status = 'draft', block_reason = $2, updated_at = now() where id = $1",
      [r.id, `Paused: ${reason}. Check it and approve it again.`]);
    await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: r.id, action: "reminder_paused", reason,
      before: { status: r.status }, after: { status: "draft", approval_withdrawn: true } });
    drafts++;
  }
  return drafts;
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
  await refuseIfSending(tx, id);
  if (until <= today) throw new ApiError(400, "validation_failed", "The end date must be after today.", { field: "until" });
  for (const inv of r.facts_snapshot.invoices) {
    const holdReason = `Not now: ${reason}`;
    const { rows: h } = await tx.query<{ id: string }>(
      `insert into public.holds (business_id, invoice_id, type, reason, until_date, created_by) values ($1, $2, 'manual', $3, $4, $5) returning id`,
      [businessId, inv.id, holdReason, until, actor]);
    // gap report A5: the hold is audited like any other, so it shows on the invoice timeline
    await writeAudit(tx, { businessId, actor, entity: "hold", entityId: h[0]!.id, action: "hold_added",
      after: { invoice_id: inv.id, type: "manual", label: "manual hold", until, reason: holdReason }, reason: holdReason });
  }
  await invalidateApproval(tx, id, "Not now");
  await cancelDraft(tx, businessId, actor, id, `Not now until ${until}: ${reason}`);
  return { id, status: "cancelled" as const };
}

// ---------------------------------------------------------------- send: phase 1 (checks + claim), in one transaction
export type SendPlan =
  | { kind: "done"; status: "sent"; message: string }
  | { kind: "stop"; status: "blocked" | "queued" | "sending" | "draft" | "check_inbox"; message: string }
  // saved, then reported as 409 by the route (an error thrown inside the transaction would undo these changes)
  | { kind: "conflict"; code: "facts_changed" | "approval_expired"; message: string; newDraftId?: string }
  // exactly one of email / whatsapp is set, matching channel; `to` is the address or the E.164 number
  | { kind: "send"; deliveryId: string; channel: "email" | "whatsapp"; to: string; email?: OutgoingEmail; whatsapp?: OutgoingWhatsApp; invoiceIds: string[];
      /** set = simulation mode: the route must use the simulator, never Meta; the customer is for the on-screen phone */
      simulated?: { businessId: string; customerId: string } };

function blockReasonFor(code: string, label: string, chaseReason: string): string {
  if (code === "paid" || code === "overpaid") return "Settled";
  if (code === "disputed") return "Disputed";
  if (code === "void") return "Void";
  if (code === "on_hold") return label; // "On hold: contact opted out", "On hold: client says paid", ...
  return chaseReason;
}

export async function prepareSend(tx: Tx, businessId: string, actor: string, id: string, cfg: EmailConfig, wa: WhatsAppConfig = NO_WHATSAPP): Promise<SendPlan | null> {
  const r = await loadForUpdate(tx, businessId, id);
  if (!r) return null;
  const isWa = r.channel === "whatsapp";
  if (r.status === "sent") return { kind: "done", status: "sent", message: "Already sent. Nothing was sent again." };
  if (!["approved", "queued", "failed"].includes(r.status)) throw new ApiError(409, "not_approved", "Approve the reminder before sending it.");

  const block = async (reason: string, status: "blocked" | "draft" = "blocked"): Promise<SendPlan> => {
    await invalidateApproval(tx, id, reason);
    await tx.query("update public.reminders set status = $2, block_reason = $3, updated_at = now() where id = $1", [id, status, reason]);
    await writeAudit(tx, { businessId, actor, entity: "reminder", entityId: id, action: "send_blocked", reason, after: { status } });
    return { kind: "stop", status, message: reason };
  };

  // 0. A send already started for this content (V5-01/02): never start a second one blindly.
  const hash0 = contentHash(r.recipient, r.subject, r.body, r.facts_snapshot);
  const key0 = `${id}:${hash0}`;
  const { rows: prior } = await tx.query<{ id: string; result: string; stale: boolean; safe: boolean }>(
    `select id, result::text, attempted_at < now() - make_interval(mins => $2) as stale,
            coalesce(first_attempted_at, attempted_at) > now() - make_interval(hours => $3) as safe
       from public.deliveries where idempotency_key = $1 for update`, [key0, STALE_PENDING_MINUTES, SAFE_RETRY_HOURS]);
  const p0 = prior[0];
  if (p0?.result === "pending" && !p0.stale) return { kind: "stop", status: "sending", message: "This reminder is being sent right now." };
  // Email: an unclear outcome is retried inside 23 h (Resend refuses a second copy with the same key). WhatsApp has no
  // such protection, so an unclear outcome is NEVER retried: a person checks the phone first (M13).
  if (p0 && (p0.result === "unknown" || p0.result === "pending") && (isWa || !p0.safe)) {
    // The message may already have gone out, and nothing protects against a duplicate.
    await tx.query("update public.deliveries set result = 'unknown', completed_at = coalesce(completed_at, now()) where id = $1 and result::text = 'pending'", [p0.id]);
    const where = isWa ? "phone" : "inbox";
    const why = isWa ? "WhatsApp can't protect against a duplicate, so it is not retried" : "too long ago to retry safely";
    await tx.query(`update public.reminders set status = 'failed', block_reason = $2, updated_at = now() where id = $1`, [id,
      `Not sure it was sent, and ${why}. Check the test ${where}: if it never arrived, discard this reminder and prepare a new one.`]);
    return { kind: "stop", status: "check_inbox", message: `Not sure the earlier attempt was sent, and ${why}. Check the ${where} first; if it never arrived, discard this reminder and prepare a new one.` };
  }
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
    // A PO request is fine for an invoice whose ONLY obstacle is the missing PO (no other hold, dispute or opt-out; V5-uncertain).
    const okForTemplate = e.chase.allowed || (r.facts_snapshot.template === "po_request" && e.chase.reason === "Missing PO"
      && e.activeHolds.every((h) => h.type === "missing_po"));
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

  if (isWa) {
    // WhatsApp (M13). Same order as email: allowlist, kill switch, provider, ONE daily limit, a delivery row before the call.
    const { rows: bz } = await tx.query<{ sending_enabled: boolean; sim: boolean }>("select sending_enabled, whatsapp_simulation as sim from public.businesses where id = $1", [businessId]);
    // Simulation mode: the message can't leave NoChase, so the gates about leaving (test phones, kill switch, Meta's set-up, the
    // template, the daily limit) don't apply. Everything else does: approval, the facts re-check, the 7-day gap and the wording.
    const sim = bz[0]!.sim === true;
    if (!sim && !wa.allowlist.includes(r.recipient)) return block("Live sending not enabled: only test phones can receive WhatsApp messages in the demo");
    if (!sim && !bz[0]!.sending_enabled) return wait("Sending is switched off (Settings). Nothing was sent: switch it on, then press Send again.");
    if (!sim && !wa.provider) return wait("WhatsApp sending is not set up yet.");
    // Without the app secret every incoming call from Meta is refused (401), so a client's STOP and Meta's failure reports would never
    // arrive. A reminder must not go out while we could not hear the answer (V13-05). It stays approved; nothing is sent.
    if (!sim && !canHearReplies(wa)) return wait(`WhatsApp is not fully set up: the ${wa.provider?.name === "kapso" ? "webhook secret" : "app secret"} for incoming messages is missing, so a client's STOP could not be received. Nothing was sent: set it, then press Send again.`);
    // The words that go out are exactly the approved words, and fit WhatsApp's limit.
    const filled = renderWhatsApp(r.facts_snapshot);
    if (filled.body !== r.body) return block("The WhatsApp wording no longer matches the approved template");
    if (filled.body.length > 1024) return block("The message is too long for WhatsApp (1,024 characters)");
    // Free text inside the 24-hour window (the client wrote to us); the approved template outside it.
    const { rows: wo } = await tx.query<{ o: boolean }>("select private.whatsapp_window_open($1, $2) as o", [businessId, r.recipient]);
    let msg: OutgoingWhatsApp;
    if (sim || wo[0]!.o) {
      msg = { kind: "list", to: r.recipient, body: filled.body, buttonLabel: LIST_BUTTON_LABEL, rows: reminderOptions(id) };
    } else if (wa.template) {
      msg = { kind: "template", to: r.recipient, name: wa.template.name, language: wa.template.language, bodyParams: filled.params,
        quickReplyPayloads: reminderOptions(id).map((o) => o.id) };
    } else if (wa.provider!.name === "kapso") {
      return wait("This client has not written to the WhatsApp test number in the last 24 hours, so nothing was sent. The test number can't start a chat: ask the tester to send it a message, then press Send again.");
    } else {
      return wait("This client has not written to you in the last 24 hours, and no approved WhatsApp template is set up, so nothing was sent. A template must be approved by Meta first.");
    }
    // a simulated send has its own key: it is never mistaken for a real one, nor the other way round
    const key = sim ? `${id}:${hash}:simulation` : `${id}:${hash}`;
    const { rows: ex } = await tx.query<{ id: string; result: string }>("select id, result::text from public.deliveries where idempotency_key = $1 for update", [key]);
    if (ex[0]?.result === "sent") {
      await tx.query("update public.reminders set status = 'sent', block_reason = null where id = $1", [id]);
      return { kind: "done", status: "sent", message: "Already sent. Nothing was sent again." };
    }
    await tx.query("select pg_advisory_xact_lock(hashtext('nochase_email_daily_limit'))");
    const { rows: q } = await tx.query<{ n: number }>("select private.messages_sent_today() as n");
    if (!sim && q[0]!.n >= cfg.dailyLimit) return wait("Waiting for quota: today's sending limit (email and WhatsApp together) is reached. Nothing was sent: press Send again tomorrow.");
    let deliveryId: string;
    const provider = sim ? SIMULATED_WHATSAPP.name : wa.provider!.name; // the one used now: it can have changed since the last attempt
    if (ex[0]) {
      await tx.query("update public.deliveries set result = 'pending', attempted_at = now(), error = null, completed_at = null, claimed_by = $2, provider = $3 where id = $1", [ex[0].id, actor, provider]);
      deliveryId = ex[0].id;
    } else {
      const { rows: d } = await tx.query<{ id: string }>(
        `insert into public.deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by, first_attempted_at)
         values ($1, $2, 'whatsapp', $3, $4, 'pending', $5, $6, $7, now()) returning id`, [businessId, id, provider, key, r.recipient, hash, actor]);
      deliveryId = d[0]!.id;
    }
    await tx.query("update public.reminders set status = 'queued', block_reason = 'Sending…', updated_at = now() where id = $1", [id]);
    return { kind: "send", deliveryId, invoiceIds: invIds, channel: "whatsapp", to: r.recipient, whatsapp: msg,
      ...(sim ? { simulated: { businessId, customerId: r.customer_id } } : {}) };
  }

  // 3. Test inboxes only: the backend allowlist (REQ-SAFE-001, AT-F9-02).
  if (!cfg.allowlist.includes(r.recipient.toLowerCase())) return block("Live sending not enabled: only test inboxes can receive emails in the demo");

  // 3b. A reply-to address is required: without it, the client's reply would go to the sending service's address and
  //     nobody would see it (M7 gap #1). Stays approved, nothing sent. After the allowlist, so a recipient who may
  //     never receive email is "blocked" first (audit M7-15).
  const { rows: rt } = await tx.query<{ reply_to_email: string | null }>("select reply_to_email from public.businesses where id = $1", [businessId]);
  if (!rt[0]?.reply_to_email?.trim()) {
    return wait("No accounts email is set (Settings → Business profile → Accounts email), so the client's reply would be lost. Nothing was sent: add it, then press Send again.");
  }


  // 4. Kill switch (FR-22 AC2): stays queued, nothing sent.
  const { rows: biz } = await tx.query<{ name: string; reply_to_email: string | null; sending_enabled: boolean }>(
    "select name, reply_to_email, sending_enabled from public.businesses where id = $1", [businessId]);
  if (!biz[0]!.sending_enabled) return wait("Sending is switched off (Settings). Nothing was sent: switch it on, then press Send again.");
  if (!cfg.provider) return wait("Email sending is not set up yet.");

  // 5. One delivery per reminder + content (idempotency); a replay sends nothing.
  const key = `${id}:${hash}`;
  const { rows: existing } = await tx.query<{ id: string; result: string }>("select id, result::text from public.deliveries where idempotency_key = $1 for update", [key]);
  if (existing[0]?.result === "sent") {
    await tx.query("update public.reminders set status = 'sent', block_reason = null where id = $1", [id]);
    return { kind: "done", status: "sent", message: "Already sent. Nothing was sent again." };
  }
  // (a fresh pending send was handled in step 0; a stale or unknown one inside the safe window is retried with the SAME key)

  // 6. Daily limit across the account (Resend free plan: 100/day). One counter at a time, so parallel sends can't overshoot (V5-06).
  await tx.query("select pg_advisory_xact_lock(hashtext('nochase_email_daily_limit'))");
  const { rows: q } = await tx.query<{ n: number }>("select private.messages_sent_today() as n"); // email and WhatsApp share ONE limit (M13)
  if (q[0]!.n >= cfg.dailyLimit) return wait("Waiting for quota: today's sending limit (email and WhatsApp together) is reached. Nothing was sent: press Send again tomorrow.");

  let deliveryId: string;
  if (existing[0]) {
    await tx.query("update public.deliveries set result = 'pending', attempted_at = now(), error = null, completed_at = null, claimed_by = $2 where id = $1",
      [existing[0].id, actor]);
    deliveryId = existing[0].id;
  } else {
    const { rows: d } = await tx.query<{ id: string }>(
      `insert into public.deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by, first_attempted_at)
       values ($1, $2, 'email', $3, $4, 'pending', $5, $6, $7, now()) returning id`, [businessId, id, cfg.provider.name, key, r.recipient, hash, actor]);
    deliveryId = d[0]!.id;
  }
  await tx.query("update public.reminders set status = 'queued', block_reason = 'Sending…', updated_at = now() where id = $1", [id]);
  return {
    kind: "send", deliveryId, invoiceIds: invIds, channel: "email", to: r.recipient,
    email: { fromName: biz[0]!.name, replyTo: biz[0]!.reply_to_email?.trim() || null, to: r.recipient, subject: r.subject, text: r.body, idempotencyKey: key },
  };
}

// ---------------------------------------------------------------- send: phase 3 (record the outcome)
/**
 * Records what the provider said, through private.complete_delivery: it completes only a PENDING delivery claimed by the
 * same person, so it works even if their role changed during the send (V5-04) and never touches anything else.
 * The provider's own error text stays in deliveries.error; people see a plain reason (V5-07).
 */
/** Simulation mode: what the on-screen phone shows, with the same words and buttons the real message would carry. */
export async function showOnSimulatedPhone(tx: Tx, businessId: string, customerId: string, m: OutgoingWhatsApp) {
  if (m.kind === "template") throw new Error("a simulated message is never a template"); // prepareSend builds a list in simulation mode
  const options = m.kind === "list" ? m.rows : m.kind === "buttons" ? m.buttons : [];
  await tx.query(
    "insert into public.whatsapp_simulated_messages (business_id, customer_id, phone, direction, body, options) values ($1, $2, $3, 'to_client', $4, $5::jsonb)",
    [businessId, customerId, m.to, m.body, JSON.stringify(options)]);
}

export async function completeSend(tx: Tx, id: string, plan: Extract<SendPlan, { kind: "send" }>,
  result: { ok: true; providerId: string } | { ok: false; error: string; uncertain: boolean }) {
  const outcome = result.ok ? "sent" : result.uncertain ? "unknown" : "failed";
  const { rows } = await tx.query<{ r: string }>("select private.complete_delivery($1, $2, $3, $4) as r",
    [plan.deliveryId, outcome, result.ok ? result.providerId : null, result.ok ? null : result.error]);
  const recorded = rows[0]?.r;
  if (plan.simulated && outcome === "sent") {
    if (recorded === "sent") await showOnSimulatedPhone(tx, plan.simulated.businessId, plan.simulated.customerId, plan.whatsapp!);
    return { id, status: "sent" as const, recorded, simulated: true, message: "Simulated: the reminder is on the on-screen phone (WhatsApp simulator). Nothing was sent to WhatsApp." };
  }
  if (outcome === "sent") return { id, status: "sent" as const, message: `Sent to ${plan.to}.`, recorded };
  if (plan.channel === "whatsapp") {
    if (outcome === "unknown") {
      return { id, status: "failed" as const, recorded,
        message: "Not sure it was sent: WhatsApp gave no clear answer. Check the test phone first. It is not retried automatically, because WhatsApp can't protect against a duplicate." };
    }
    return { id, status: "failed" as const, recorded, message: "Not sent: WhatsApp refused it. Nothing is retried automatically; try again when ready." };
  }
  if (outcome === "unknown") {
    return { id, status: "failed" as const, recorded,
      message: "Not sure it was sent: the email provider gave no clear answer. Check the test inbox; trying again within 23 hours can't send a second copy." };
  }
  return { id, status: "failed" as const, recorded, message: "Not sent: the email provider refused it. Nothing is retried automatically; try again when ready." };
}
