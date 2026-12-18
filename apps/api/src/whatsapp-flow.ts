/**
 * WhatsApp replies (M13, decisions D79/D81/D82).
 *
 * What a client taps or writes becomes a PROPOSAL for a person. Nothing here confirms a promise, confirms a hold request,
 * or marks an invoice paid. The one thing that takes effect at once is what protects the client or stops us:
 *   - STOP: WhatsApp for that contact is switched off now (email is a separate channel and keeps its own rules);
 *   - "I have a query" and "Already paid": reminders pause until a person resolves or resumes (existing hold rules).
 * A person's decision runs the SAME code as the reply form (recordPromise, addHold, releaseHold), so the same rules and
 * audit apply. Replies the code can't place with confidence go to manual review: it never guesses an invoice.
 *
 * The webhook has no signed-in user. It finds the business with private.whatsapp_route, then works as that business's
 * first Admin, exactly like the daily job. Every audit entry says "WhatsApp" so a customer's action is never shown as an
 * Admin's own.
 */
import { randomUUID } from "node:crypto";
import { withTransaction, withUser, type Db, type Tx } from "./db.js";
import type { EmailConfig } from "./email.js";
import { completeAutomaticInvoiceCopy, parseInvoiceCopyRequest, prepareAutomaticInvoiceCopy, resolveRequestedInvoice, type PreparedInvoiceCopy } from "./invoice-copy.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { businessContext } from "./status.js";
import { recheckDrafts } from "./reminders.js";
import { addHold, recordPromise, releaseHold } from "./routes-m3.js";
import { notFoundLogged } from "./routes-m2.js";
import { isIsoDate } from "./imports.js";
import { showOnSimulatedPhone } from "./sending.js";
import {
  OPTION_TITLES, SERVICE_TEXT, SIM_ID_PREFIX, SIMULATED_WHATSAPP, decodeAction, isStopKeyword, moreOptions, normalisePhone, parseReplyDate,
  type OutgoingWhatsApp, type ReplyAction, type WaMessage, type WaStatus, type WhatsAppConfig,
} from "./whatsapp.js";

type Membership = { businessId: string; role: "admin" | "member" | "viewer" };
export type ItemKind = "promise" | "more_time" | "query" | "payment_report" | "other";
export type ItemStatus = "collecting" | "pending" | "approved" | "rejected" | "resolved" | "dismissed";

interface Routed { business_id: string; customer_id: string; contact_id: string | null; reminder_id: string | null; actor: string }
interface HeldRoute { ambiguous?: boolean }
interface Item {
  id: string; business_id: string; customer_id: string; contact_id: string | null; reminder_id: string | null; from_phone: string;
  invoice_ids: string[]; kind: ItemKind; status: ItemStatus; attempts: number; proposed_date: string | null; date_sure: boolean;
  detail: string | null; reference: string | null; hold_ids: string[]; response_id: string | null;
}
/** A fixed-wording reply, saved as "pending" inside the transaction and sent only after it commits. */
interface Outgoing { outboundId: string; message: OutgoingWhatsApp; itemId: string | null; kind: string }

const KIND_FOR: Record<"pay" | "time" | "query" | "paid", ItemKind> = { pay: "promise", time: "more_time", query: "query", paid: "payment_report" };
const ASK: Record<ItemKind, string | null> = {
  promise: SERVICE_TEXT.ask_pay, more_time: SERVICE_TEXT.ask_time, query: SERVICE_TEXT.ask_query, payment_report: SERVICE_TEXT.ask_paid, other: null,
};
const COLLECT_HOURS = 24;
/** D86: one client can't use up everyone's messages: at most this many automatic replies to one number in a (UTC) day, all businesses together. */
export const AUTO_REPLY_CAP_PER_NUMBER = 10;
/** D86: this share of the daily limit is kept for reminders. Automatic replies stop earlier; the STOP confirmation may use the whole limit. */
export const REMINDER_RESERVE_SHARE = 0.2;
export const autoReplyLimit = (dailyLimit: number) => Math.floor(dailyLimit * (1 - REMINDER_RESERVE_SHARE));

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// =================================================================== service replies (fixed wording; never reminders)
/**
 * Saves one reply. Order of the gates, as for reminders: kill switch, provider, test-phone allowlist, the 24-hour window,
 * then the ONE daily limit. A gate that says no saves a "skipped" row with the reason, so nothing is silent.
 * The idempotency key (the client's message id + the kind) makes a repeated webhook unable to send it twice.
 */
const AUTO_OFF_REASON = "Automatic WhatsApp replies are switched off for this business";
/** The words of the option a client tapped, for the note a person reads when no automatic question could be sent. Fixed text: never the client's own. */
const TAP_LABEL: Record<string, string> = { promise: "I will pay", more_time: "Need more time", query: "I have a query", payment_report: "Already paid" };
async function queueReply(tx: Tx, r: Routed, wa: WhatsAppConfig, dailyLimit: number, phone: string, key: string, kind: string,
  itemId: string | null, message: OutgoingWhatsApp): Promise<Outgoing | null> {
  const provider = wa.provider?.name ?? "fake";
  // One STOP can reach several businesses, and one confirmation goes out: a business that can't send it must not take the shared key.
  const skipKey = kind === "stop_ack" ? `${key}:${r.business_id}` : key;
  const skip = async (reason: string) => {
    await tx.query(
      `insert into public.whatsapp_outbound (business_id, to_phone, item_id, kind, provider, idempotency_key, result, skipped_reason)
       values ($1, $2, $3, $4, $5, $6, 'skipped', $7) on conflict (idempotency_key) do nothing`, [r.business_id, phone, itemId, kind, provider, skipKey, reason]);
    return null;
  };
  // A contact who has switched WhatsApp off (their own STOP, or a person withdrew it) gets no automatic reply to a later tap or message (V13-06).
  // The one exception is the confirmation of the STOP itself, which is sent right after the opt-out is recorded.
  if (kind !== "stop_ack" && r.contact_id) {
    const { rows: oo } = await tx.query<{ out: boolean }>(
      "select whatsapp_opted_out_at is not null as out from public.contacts where id = $1 and business_id = $2", [r.contact_id, r.business_id]);
    if (oo[0]?.out) return skip("This contact has switched WhatsApp off");
  }
  const { rows: biz } = await tx.query<{ sending_enabled: boolean; auto: boolean; sim: boolean }>(
    "select sending_enabled, whatsapp_auto_replies as auto, whatsapp_simulation as sim from public.businesses where id = $1", [r.business_id]);
  // D82 condition 2: an Admin can switch the automatic replies off for the business. The STOP confirmation is not governed by it (condition 4).
  if (kind !== "stop_ack" && biz[0]?.auto === false) return skip(AUTO_OFF_REASON);
  // Simulation mode and Meta never mix: a simulated message is answered only on the on-screen phone, and while the mode is on
  // nothing goes to Meta, not even an answer to a real message (it is still recorded for a person, and a real STOP still works).
  const sim = provider === "simulation";
  if (sim && !biz[0]?.sim) return skip("Simulation mode is off");
  if (!sim && biz[0]?.sim) return skip("Simulation mode is on: nothing is sent to WhatsApp");
  if (!sim && !biz[0]?.sending_enabled) return skip("Sending is switched off");
  if (!wa.provider) return skip("WhatsApp sending is not set up");
  if (!sim && !wa.allowlist.includes(phone)) return skip("Not on the test-phone allowlist");
  const { rows: win } = await tx.query<{ o: boolean }>("select private.whatsapp_window_open($1, $2) as o", [r.business_id, phone]);
  if (!win[0]?.o) return skip("The 24-hour window is closed");
  await tx.query("select pg_advisory_xact_lock(hashtext('nochase_email_daily_limit'))"); // the same lock as reminders: one counter
  const { rows: q } = await tx.query<{ n: number }>("select private.messages_sent_today() as n");
  if (!sim && q[0]!.n >= dailyLimit) return skip("The daily limit is reached"); // simulated messages are not counted either
  if (!sim && kind === "stop_ack") {
    const { rows: c } = await tx.query<{ done: boolean }>("select private.whatsapp_stop_confirmed_today($1, $2) as done", [phone, key]);
    if (c[0]?.done) return skip("This number's STOP was already confirmed today");
  }
  if (!sim && kind !== "stop_ack") {
    if (q[0]!.n >= autoReplyLimit(dailyLimit)) return skip("The rest of today's limit is kept for reminders");
    const { rows: c } = await tx.query<{ n: number }>("select private.whatsapp_auto_replies_today($1) as n", [phone]);
    if (c[0]!.n >= AUTO_REPLY_CAP_PER_NUMBER) return skip("This number already got the most automatic replies allowed in one day");
  }
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.whatsapp_outbound (business_id, to_phone, item_id, kind, provider, idempotency_key, result)
     values ($1, $2, $3, $4, $5, $6, 'pending') on conflict (idempotency_key) do nothing returning id`, [r.business_id, phone, itemId, kind, provider, key]);
  return rows[0] ? { outboundId: rows[0].id, message, itemId, kind } : null;
}

/** After the transaction has committed: call Meta, then record what it said (a lost answer is "unknown", never retried). */
async function deliverReplies(db: Db, r: Routed, wa: WhatsAppConfig, out: Outgoing[]) {
  for (const o of out) {
    const res = await wa.provider!.send(o.message);
    await withUser(db, { sub: r.actor, role: "authenticated" }, async (tx) => {
      await tx.query(
        `update public.whatsapp_outbound set result = $2, provider_message_id = $3, error = left($4, 500), completed_at = now()
          where id = $1 and result = 'pending'`,
        [o.outboundId, res.ok ? "sent" : res.uncertain ? "unknown" : "failed", res.ok ? res.providerId : null, res.ok ? null : res.error]);
      const sim = wa.provider!.name === "simulation";
      if (sim && res.ok) await showOnSimulatedPhone(tx, r.business_id, r.customer_id, o.message);
      await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: o.itemId ?? o.outboundId,
        action: res.ok ? "whatsapp_service_reply_sent" : "whatsapp_service_reply_failed",
        after: { kind: o.kind, via: "whatsapp", ...(sim ? { simulated: true } : {}) }, reason: res.ok ? undefined : res.error.slice(0, 300) });
      // D84: our question did not reach the client, so no details will come: a person sees the tap now (a pause stays).
      if (!res.ok && o.itemId && o.kind === "ask_details") await showWithoutDetails(tx, r, o.itemId, "the question could not be delivered");
    });
  }
}

// =================================================================== the webhook: one client message
/** dailyLimit is read each time (the one limit for email and WhatsApp), never copied at start-up */
export interface FlowEnv { db: Db; wa: WhatsAppConfig; email?: EmailConfig; dailyLimit: () => number }

export async function handleInbound(env: FlowEnv, msg: WaMessage): Promise<{ result: string }> {
  const decoded = msg.type === "tap" ? decodeAction(msg.payload) : null;
  const { found, seen } = await withTransaction(env.db, null, async (q) =>
    (await q.query<{ found: (Routed & HeldRoute) | null; seen: boolean }>(
      "select private.whatsapp_route($1, $2::uuid) as found, private.whatsapp_message_seen($3) as seen", [msg.phone, decoded?.reminderId ?? null, msg.id])).rows[0]!);
  const routed = found && !found.ambiguous ? found : null;
  // STOP first, also when repeated: a business whose step failed the first time still has to record it.
  if (isStopKeyword(msg.type === "text" ? msg.text : null) || decoded?.action === "stop") return stopEverywhere(env, routed, msg, decoded);
  // A repeated webhook: a business already has this message. Routing again could show its words to another business.
  if (seen) return { result: "duplicate" };
  // D83: more than one business could be meant. It is never guessed: the message waits where no business can read it. The client gets
  // no automatic answer, because the wording of that answer is still waiting for Razeen's approval.
  if (found?.ambiguous) {
    await withTransaction(env.db, null, (q) => q.query("select private.whatsapp_hold_message($1, $2, $3, $4, $5)",
      [msg.phone, msg.id, msg.type, msg.text, saneTime(msg.at)]));
    return { result: "held" };
  }
  if (!routed) return { result: "unknown_sender" }; // nothing is stored for a number we never wrote to
  return runMessage(env, routed, msg, decoded);
}

/**
 * D83: STOP belongs to the phone number. The number is closed first, in its own transaction, so a later failure can't undo it;
 * then every business that has this number records the opt-out and withdraws its waiting WhatsApp reminders. One confirmation
 * goes out, not one per business: its key is the client's message id. A failure makes Meta repeat the call, which is safe.
 */
async function stopEverywhere(env: FlowEnv, routed: Routed | null, msg: WaMessage, decoded: ReturnType<typeof decodeAction>): Promise<{ result: string }> {
  const rows = await withTransaction(env.db, null, async (q) =>
    (await q.query<{ business_id: string; customer_id: string; contact_id: string; actor: string | null }>(
      "select business_id, customer_id, contact_id, actor from private.whatsapp_stop_phone($1, $2)", [msg.phone, msg.id])).rows);
  const targets = new Map<string, Routed>();
  if (routed) targets.set(routed.business_id, routed);
  for (const x of rows) {
    if (x.actor && !targets.has(x.business_id)) targets.set(x.business_id, { business_id: x.business_id, customer_id: x.customer_id, contact_id: x.contact_id, reminder_id: null, actor: x.actor });
  }
  if (!targets.size) return { result: "unknown_sender" };
  let result = "duplicate";
  let failure: unknown = null;
  for (const t of targets.values()) {
    try { if ((await runMessage(env, t, msg, decoded)).result !== "duplicate") result = "stopped"; } catch (e) { failure ??= e; }
  }
  if (failure) throw failure;
  return { result };
}

/** A message NoChase staff handed to one business (D83): handled as if it had been routed there. */
export async function handleHeld(env: FlowEnv, route: Routed, m: { message_id: string; phone: string; kind: WaMessage["type"]; body: string | null; at: number }) {
  return runMessage(env, route, { id: m.message_id, phone: m.phone, at: Math.floor(m.at), type: m.kind, text: m.body, payload: null }, null);
}
export type HeldTarget = Routed;

const saneTime = (at: number | null) => (at && at > 1_500_000_000 && at < Date.now() / 1000 + 300 ? at : null);

/**
 * Simulation mode: what a person pressed or typed on the on-screen phone, through the SAME logic as a real client message.
 * Two differences: the business comes from the signed-in person (never looked up by phone number, so it can't reach another
 * business), and the answers go to the on-screen phone.
 */
export async function handleSimulated(env: FlowEnv, at: { businessId: string; customerId: string; contactId: string; reminderId: string | null; actor: string },
  m: { phone: string; text: string | null; option: string | null }): Promise<{ result: string }> {
  const msg: WaMessage = { id: `${SIM_ID_PREFIX}${randomUUID()}`, phone: m.phone, at: Math.floor(Date.now() / 1000),
    type: m.option ? "tap" : "text", text: m.text, payload: m.option };
  const routed: Routed = { business_id: at.businessId, customer_id: at.customerId, contact_id: at.contactId, reminder_id: at.reminderId, actor: at.actor };
  return runMessage({ ...env, wa: { ...env.wa, provider: SIMULATED_WHATSAPP } }, routed, msg, m.option ? decodeAction(m.option) : null);
}

type AutoCopySend = Extract<PreparedInvoiceCopy, { kind: "send" }>;

async function runMessage(env: FlowEnv, routed: Routed, msg: WaMessage, decoded: ReturnType<typeof decodeAction>): Promise<{ result: string }> {
  const out: Outgoing[] = [];
  const autoCopies: AutoCopySend[] = [];
  const emailCfg: EmailConfig = { ...(env.email ?? { provider: null, allowlist: [], dailyLimit: env.dailyLimit() }), dailyLimit: env.dailyLimit() };
  const result = await withUser(env.db, { sub: routed.actor, role: "authenticated" }, (tx) => processMessage(tx, env, emailCfg, routed, msg, decoded, out, autoCopies));
  if (out.length) await deliverReplies(env.db, routed, env.wa, out);
  for (const copy of autoCopies) {
    await completeAutomaticInvoiceCopy(env.db, routed.actor, copy, emailCfg, env.wa);
  }
  return { result };
}

async function processMessage(tx: Tx, env: FlowEnv, emailCfg: EmailConfig, r: Routed, msg: WaMessage, decoded: ReturnType<typeof decodeAction>, out: Outgoing[], autoCopies: AutoCopySend[]): Promise<string> {
  const mm: Membership = { businessId: r.business_id, role: "admin" };
  const user = { id: r.actor };
  const ctx = await businessContext(tx, r.business_id);
  const { rows: bz } = await tx.query<{ name: string; auto: boolean }>("select name, whatsapp_auto_replies as auto from public.businesses where id = $1", [r.business_id]);
  const business = bz[0]?.name ?? "us";
  const autoOn = bz[0]?.auto !== false; // D82: with the switch off no automatic question goes, so a tap must become a visible note for a person
  const text = msg.type === "text" ? msg.text : null;
  const sim = env.wa.provider?.name === "simulation";
  const stop = isStopKeyword(text) || decoded?.action === "stop";
  const kind = stop ? "stop" : msg.type === "tap" ? "button" : msg.type === "text" ? "text" : "other";

  // 1. Duplicate protection first: a repeated or delayed webhook changes nothing. The marker also opens the 24-hour window.
  const at = saneTime(msg.at);
  const { rows: ins } = await tx.query<{ id: string }>(
    `insert into public.whatsapp_messages (business_id, customer_id, contact_id, from_phone, provider_message_id, kind, received_at, simulated)
     values ($1, $2, $3, $4, $5, $6, coalesce(to_timestamp($7::double precision), now()), $8)
     on conflict (business_id, provider_message_id) do nothing returning id`,
    [r.business_id, r.customer_id, r.contact_id, msg.phone, msg.id, kind, at, sim]);
  if (!ins[0]) return "duplicate";
  if (sim) {
    await tx.query("insert into public.whatsapp_simulated_messages (business_id, customer_id, phone, direction, body) values ($1, $2, $3, 'from_client', $4)",
      [r.business_id, r.customer_id, msg.phone, msg.text ?? ""]);
  }
  const reply = (key: string, k: string, itemId: string | null, m: OutgoingWhatsApp) =>
    queueReply(tx, r, env.wa, env.dailyLimit(), msg.phone, `${msg.id}:${key}`, k, itemId, m).then((o) => { if (o) out.push(o); return !!o; });
  const say = (k: string, itemId: string | null, body: string) => reply(k, k, itemId, { kind: "text", to: msg.phone, body });

  // 2. STOP: effective at once, for WhatsApp only.
  if (stop) {
    await stopWhatsApp(tx, mm, user, r, msg, sim);
    await say("stop_ack", null, SERVICE_TEXT.stop_ack(business));
    return "stopped";
  }

  // 3. A tap on one of our options.
  if (msg.type === "tap") {
    const a = decoded?.action;
    const confident = !!a && decoded!.reminderId === r.reminder_id; // the tap must belong to the reminder we matched to this number
    if (a === "more" && confident) {
      const sent = await reply("options", "options", null, { kind: "buttons", to: msg.phone, body: SERVICE_TEXT.options, buttons: moreOptions(r.reminder_id!) });
      if (sent) return "options";
      await newItem(tx, r, msg, "other", "pending", [], await noQuestionNote(tx, r, autoOn, "More options", "the menu was not sent"));
      return "manual_review";
    }
    if ((a === "pay" || a === "time" || a === "query" || a === "paid") && confident) {
      const k = KIND_FOR[a];
      // The same option tapped twice in a row: one question is enough.
      const { rows: same } = await tx.query(
        `select 1 from public.whatsapp_reply_items where business_id = $1 and from_phone = $2 and kind = $3
            and (status = 'collecting' or (status = 'pending' and detail like '(The client tapped%'))
            and reminder_id = $4 and created_at > now() - interval '2 minutes'`, [r.business_id, msg.phone, k, r.reminder_id]);
      if (same.length) return "repeat_ignored";
      await closeOpenQuestions(tx, r, msg.phone, sim, "Replaced by a newer reply", "the client then chose another option");
      const item = await startItem(tx, mm, user, r, msg, k);
      if (await say("ask_details", item.id, ASK[k]!)) return "started"; // otherwise a "skipped" row holds the reason (nothing is silent)
      // D84: no question was sent, so the item will never collect details: show it to a person at once, with the pause (if any) kept.
      await tx.query("update public.whatsapp_reply_items set status = 'pending', detail = $2, updated_at = now() where id = $1",
        [item.id, await noQuestionNote(tx, r, autoOn, TAP_LABEL[k]!, "no question was sent")]);
      await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: item.id, action: "whatsapp_reply_proposed",
        after: { kind: k, via: "whatsapp", question_sent: false } });
      return "started_manual";
    }
    // Any other tap (an old message, an unknown code): a person decides. Never guessed.
    await newItem(tx, r, msg, "other", "pending", [], `Tapped "${(msg.text ?? "an option").slice(0, 100)}" on a message that could not be matched to a reminder.`);
    return "manual_review";
  }

  // 4. Words.
  if (msg.type === "text" && text) {
    const { rows: col } = await tx.query<Item>(
      `select * from public.whatsapp_reply_items where business_id = $1 and from_phone = $2 and status = 'collecting'
          and (coalesce(source_message_id, '') like 'sim.%') = $3 -- a real message never answers a simulated question, nor the other way round
          and (expires_at is null or expires_at > now()) order by created_at desc limit 1 for update`, [r.business_id, msg.phone, sim]);
    const it = col[0];
    if (!it) {
      const copyReq = parseInvoiceCopyRequest(text);
      if (copyReq.explicit) {
        const match = await resolveRequestedInvoice(tx, r.business_id, r.customer_id, r.reminder_id, text, copyReq.invoiceToken);
        const invoiceIds = match.kind === "matched" ? [match.invoiceId] : match.invoiceIds;
        const item = await newItem(tx, r, msg, "other", "pending", invoiceIds, text);
        if (match.kind === "review") {
          await tx.query("update public.whatsapp_reply_items set detail = left($2::text, 1000), updated_at = now() where id = $1",
            [item.id, `${text}\n(Invoice copy request flagged for review: ${match.reason})`]);
          return "manual_review";
        }
        const prep = await prepareAutomaticInvoiceCopy(tx, {
          businessId: r.business_id,
          actor: r.actor,
          invoiceId: match.invoiceId,
          invoiceNumber: match.invoiceNumber,
          channel: "whatsapp",
          requestId: msg.id,
          itemId: item.id,
          emailCfg,
          waCfg: env.wa,
          autoRepliesEnabled: autoOn,
        });
        if (prep.kind === "duplicate") return "duplicate";
        if (prep.kind === "send") {
          autoCopies.push(prep);
          return "auto_invoice_copy";
        }
        const statusNote = prep.code === "invoice_pdf_incomplete"
          ? `PDF is unavailable for ${prep.invoiceNumber}: missing line/tax details and no original PDF attached. Attach the original PDF on the invoice page.`
          : `Automatic send blocked (${prep.code}): ${prep.reason}`;
        await tx.query("update public.whatsapp_reply_items set detail = left($2::text, 1000), updated_at = now() where id = $1",
          [item.id, `${text}\n(${statusNote})`]);
        return "manual_review";
      }
      // Free words with no open question: the invoice is named only if the client wrote its number; otherwise none.
      const named = await invoicesNamedIn(tx, r, text);
      await newItem(tx, r, msg, "other", "pending", named, text);
      return "manual_review";
    }
    return collectDetails(tx, ctx.today, it, text, user, r, business, say);
  }

  // 5. Pictures, documents, locations...: kept as a note for a person (we don't store the file).
  const { rows: col2 } = await tx.query<Item>(
    `select * from public.whatsapp_reply_items where business_id = $1 and from_phone = $2 and status = 'collecting'
        and (coalesce(source_message_id, '') like 'sim.%') = $3
        and (expires_at is null or expires_at > now()) order by created_at desc limit 1 for update`, [r.business_id, msg.phone, sim]);
  if (col2[0]) {
    await tx.query("update public.whatsapp_reply_items set detail = left(coalesce(detail || chr(10), '') || '(the client sent an attachment: not stored)', 1000), updated_at = now() where id = $1", [col2[0].id]);
    return "attachment_noted";
  }
  await newItem(tx, r, msg, "other", "pending", [], "(the client sent an attachment: not stored)");
  return "manual_review";
}

// ------------------------------------------------------------------- taps that get no question (D84)
async function noQuestionNote(tx: Tx, r: Routed, autoOn: boolean, label: string, what: string): Promise<string> {
  const { rows } = await tx.query<{ out: boolean }>(
    "select whatsapp_opted_out_at is not null as out from public.contacts where id = $1 and business_id = $2", [r.contact_id, r.business_id]);
  if (rows[0]?.out) return `(The client tapped "${label}" after WhatsApp was switched off for them (STOP or withdrawn); ${what}. Contact them by email or phone.)`;
  return autoOn ? `(The client tapped "${label}", but ${what}. Contact the client yourself.)`
    : `(The client tapped "${label}". Automatic replies are switched off for this business, so ${what}: contact the client yourself.)`;
}
/** An item still waiting for details that will not come: a person sees it, with its pause. */
async function showWithoutDetails(tx: Tx, r: Routed, itemId: string, why: string) {
  const { rows } = await tx.query<{ kind: string }>(
    `update public.whatsapp_reply_items set status = 'pending', updated_at = now(),
            detail = left(concat_ws(chr(10), detail, '(No details from the client: ' || $2::text || '. Contact them yourself.)'), 1000)
      where id = $1 and status = 'collecting' returning kind`, [itemId, why]);
  if (rows[0]) {
    await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: itemId, action: "whatsapp_reply_proposed",
      after: { kind: rows[0].kind, via: "whatsapp", details: "none" } });
  }
}
/** Ends the open questions to a number. One that paused reminders is never closed unseen: a person gets it, because only a person ends the pause. */
async function closeOpenQuestions(tx: Tx, r: Routed, phone: string, sim: boolean, note: string, why: string) {
  const { rows } = await tx.query<{ id: string; keep: boolean }>(
    `select id, (cardinality(hold_ids) > 0 or coalesce(expires_at <= now(), false)) as keep from public.whatsapp_reply_items
      where business_id = $1 and from_phone = $2 and status = 'collecting' and (coalesce(source_message_id, '') like 'sim.%') = $3 for update`, [r.business_id, phone, sim]);
  for (const o of rows) {
    if (o.keep) await showWithoutDetails(tx, r, o.id, why);
    else await tx.query("update public.whatsapp_reply_items set status = 'dismissed', decision_note = $2, updated_at = now() where id = $1", [o.id, note]);
  }
}

// ------------------------------------------------------------------- creating items
async function newItem(tx: Tx, r: Routed, msg: WaMessage, kind: ItemKind, status: ItemStatus, invoiceIds: string[], detail: string | null): Promise<Item> {
  const { rows } = await tx.query<Item>(
    `insert into public.whatsapp_reply_items (business_id, customer_id, contact_id, reminder_id, from_phone, invoice_ids, kind, status, detail, source_message_id,
                                               expires_at)
     values ($1, $2, $3, $4, $5, $6::uuid[], $7, $8, left($9, 1000), $10, case when $8 = 'collecting' then now() + make_interval(hours => $11) end) returning *`,
    [r.business_id, r.customer_id, r.contact_id, r.reminder_id, msg.phone, invoiceIds, kind, status, detail, msg.id, COLLECT_HOURS]);
  await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: rows[0]!.id, action: "whatsapp_reply_received",
    after: { kind, status, invoices: invoiceIds.length, via: "whatsapp" } });
  return rows[0]!;
}

/** Invoice numbers of the matched reminder that the client wrote in their message (whole token, any case). */
async function invoicesNamedIn(tx: Tx, r: Routed, text: string): Promise<string[]> {
  if (!r.reminder_id) return [];
  const { rows } = await tx.query<{ id: string; invoice_number: string }>(
    `select i.id, i.invoice_number from public.reminder_invoices ri join public.invoices i on i.id = ri.invoice_id and i.business_id = ri.business_id
      where ri.reminder_id = $1 and ri.business_id = $2`, [r.reminder_id, r.business_id]);
  const hay = text.toLowerCase();
  return rows.filter((i) => {
    const n = i.invoice_number.toLowerCase();
    const at = hay.indexOf(n);
    if (at < 0) return false;
    const before = hay[at - 1] ?? " ";
    const after = hay[at + n.length] ?? " ";
    return !/[a-z0-9-]/.test(before) && !/[a-z0-9-]/.test(after);
  }).map((i) => i.id);
}

async function startItem(tx: Tx, mm: Membership, user: { id: string }, r: Routed, msg: WaMessage, kind: ItemKind): Promise<Item> {
  const { rows: inv } = await tx.query<{ invoice_id: string }>(
    "select invoice_id from public.reminder_invoices where reminder_id = $1 and business_id = $2 order by invoice_id", [r.reminder_id, r.business_id]);
  const item = await newItem(tx, r, msg, kind, "collecting", inv.map((i) => i.invoice_id), null);
  // These two pause reminders at once (the existing hold rules); a person ends the pause. Failures are recorded, not hidden.
  if (kind === "query" || kind === "payment_report") {
    const holdIds: string[] = [];
    const problems: string[] = [];
    for (const id of item.invoice_ids) {
      try {
        const h = await addHold(tx, mm, user, id,
          kind === "query" ? { type: "customer_query", reason: "Customer query (WhatsApp)" }
            : { type: "claimed_paid", reason: "Reported on WhatsApp", reference: undefined });
        if (typeof h.hold_id === "string") holdIds.push(h.hold_id);
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        problems.push(e.message.slice(0, 120));
      }
    }
    await tx.query("update public.whatsapp_reply_items set hold_ids = $2::uuid[], updated_at = now() where id = $1", [item.id, holdIds]);
    item.hold_ids = holdIds;
    if (problems.length) {
      await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: item.id, action: "whatsapp_pause_incomplete",
        after: { problems, via: "whatsapp" } });
    }
  }
  return item;
}

// ------------------------------------------------------------------- the client's answer to our question
async function collectDetails(tx: Tx, today: string, it: Item, text: string, user: { id: string }, r: Routed, business: string,
  say: (k: string, itemId: string | null, body: string) => Promise<boolean>): Promise<string> {
  if (it.kind === "query") {
    await tx.query("update public.whatsapp_reply_items set detail = left($2, 1000), status = 'pending', updated_at = now() where id = $1", [it.id, text]);
    await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: it.id, action: "whatsapp_reply_proposed",
      after: { kind: it.kind, via: "whatsapp" } });
    await say("ack", it.id, SERVICE_TEXT.ack(business));
    return "proposed";
  }
  const past = it.kind === "payment_report";
  const parsed = parseReplyDate(text, today, past ? "past" : "future");
  const inRange = !!parsed.date && isIsoDate(parsed.date)
    && (past ? parsed.date <= today && parsed.date >= addDays(today, -90) : parsed.date >= today && parsed.date <= addDays(today, 365));
  if (!inRange && it.attempts < 1) {
    await tx.query("update public.whatsapp_reply_items set attempts = attempts + 1, updated_at = now() where id = $1", [it.id]);
    await say("retry_date", it.id, SERVICE_TEXT.retry_date);
    return "asked_again";
  }
  // A readable date becomes the proposal; after one retry without one, the words go to a person as they are.
  const date = inRange ? parsed.date : null;
  await tx.query(
    `update public.whatsapp_reply_items set status = 'pending', attempts = attempts + 1, proposed_date = $2, date_sure = $3,
            detail = left($4, 1000), reference = $5, updated_at = now() where id = $1`,
    [it.id, date, !!date, date ? (parsed.rest || null) : text, past && date ? (parsed.rest || null)?.slice(0, 200) ?? null : null]);
  if (past && it.hold_ids.length) {
    // the existing "client says paid" hold now carries what the client said
    await tx.query("update public.holds set reason = left(coalesce(reason, '') || $2, 300) where id = any($1::uuid[])",
      [it.hold_ids, `; client says paid${date ? ` on ${date}` : ""}${parsed.rest ? `; ${parsed.rest.slice(0, 120)}` : ""}`]);
  }
  await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "whatsapp_reply", entityId: it.id, action: "whatsapp_reply_proposed",
    after: { kind: it.kind, proposed_date: date, via: "whatsapp" } });
  await say("ack", it.id, SERVICE_TEXT.ack(business));
  return "proposed";
}

// ------------------------------------------------------------------- STOP
async function stopWhatsApp(tx: Tx, mm: Membership, user: { id: string }, r: Routed, msg: WaMessage, sim: boolean) {
  // 1. The client's WhatsApp opt-out, with its evidence (when, and which message). Email is left alone.
  //    Every contact of this business with the number (D83); a simulated STOP concerns only the contact on the on-screen phone.
  const customers = new Set([r.customer_id]);
  {
    const { rows } = await tx.query<{ id: string; customer_id: string }>(
      `update public.contacts set whatsapp_opted_out_at = now(), whatsapp_opted_out_source = 'customer_stop', whatsapp_opt_out_message_id = $2,
              preferred_channel = 'email'
        where business_id = $3 and (id = $1 or ($4::boolean = false and phone_e164 = $5))
          and (whatsapp_opted_out_at is null or ($4::boolean = false and whatsapp_opt_out_message_id like 'sim.%')) returning id, customer_id`,
      [r.contact_id, msg.id, r.business_id, sim, msg.phone]);
    for (const c of rows) {
      customers.add(c.customer_id);
      await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "contact", entityId: c.id, action: "whatsapp_opted_out",
        after: { source: "customer_stop", message_id: msg.id, customer_id: c.customer_id, via: "whatsapp" } });
    }
    const known = r.contact_id || rows.length || (await tx.query("select 1 from public.contacts where business_id = $1 and phone_e164 = $2 limit 1", [r.business_id, msg.phone])).rowCount;
    if (!known) await newItem(tx, r, msg, "other", "pending", [], "The client sent STOP, but no contact has this number. Check the contacts.");
  }
  // 2. Open questions to this number end.
  await closeOpenQuestions(tx, r, msg.phone, sim, "The client sent STOP", "the client then sent STOP");
  // 3. A WhatsApp reminder waiting to be sent will not go: approved ones are withdrawn (unless a send is in progress), drafts are rebuilt as email.
  const { rows: wait } = await tx.query<{ id: string }>(
    `select r.id from public.reminders r
      where r.business_id = $1 and r.customer_id = any($2::uuid[]) and r.channel = 'whatsapp' and r.status in ('approved', 'queued', 'failed')
        and not exists (select 1 from public.deliveries d where d.reminder_id = r.id and d.result::text in ('pending', 'unknown')) for update of r`, [r.business_id, [...customers]]);
  for (const w of wait) {
    await tx.query("update public.approvals set invalidated_at = now(), invalidated_reason = 'The client sent STOP' where reminder_id = $1 and invalidated_at is null", [w.id]);
    await tx.query("update public.reminders set status = 'cancelled', block_reason = 'The client sent STOP on WhatsApp. Prepare a new reminder by email.', updated_at = now() where id = $1", [w.id]);
    await writeAudit(tx, { businessId: r.business_id, actor: r.actor, entity: "reminder", entityId: w.id, action: "draft_cancelled",
      reason: "The client sent STOP on WhatsApp", after: { via: "whatsapp" } });
  }
  await recheckDrafts(tx, r.business_id, r.actor, { customerIds: [...customers] });
}

// =================================================================== delivery statuses
export async function handleStatus(env: FlowEnv, s: WaStatus): Promise<{ result: string }> {
  const res = await withTransaction(env.db, { sql: "select set_config('statement_timeout', '10s', true)" }, async (q) =>
    (await q.query<{ r: { applied: boolean; failed?: boolean; code?: number; business_id: string; reminder_id: string; recipient: string } | null }>(
      "select private.whatsapp_delivery_status($1, $2, $3, $4) as r", [s.id, s.status, s.code, s.title])).rows[0]?.r ?? null);
  if (!res) {
    const invSend = await withTransaction(env.db, null, async (q) =>
      (await q.query<{ id: string; business_id: string; invoice_id: string; recipient: string }>(
        "select id, business_id, invoice_id, recipient from public.invoice_sends where provider_message_id = $1 limit 1",
        [s.id],
      )).rows[0] ?? null);
    if (invSend) {
      const actor = await withTransaction(env.db, null, async (q) =>
        (await q.query<{ a: string | null }>("select private.daily_job_actor($1) as a", [invSend.business_id])).rows[0]?.a ?? null);
      if (actor) {
        await withUser(env.db, { sub: actor, role: "authenticated" }, async (tx) => {
          if (s.status === "failed") {
            const err = [s.code, s.title].filter(Boolean).join(": ") || "Delivery failed";
            await tx.query("update public.invoice_sends set error = left($2, 500) where id = $1 and business_id = $3",
              [invSend.id, err, invSend.business_id]);
          }
          await writeAudit(tx, {
            businessId: invSend.business_id,
            actor,
            entity: "invoice",
            entityId: invSend.invoice_id,
            action: "invoice_send_delivery_status",
            after: { delivery_status: s.status, channel: "whatsapp", recipient: invSend.recipient, provider_message_id: s.id },
            reason: s.status === "failed" ? ([s.code, s.title].filter(Boolean).join(": ") || undefined) : undefined,
          });
        });
      }
      return { result: s.status === "failed" ? "failed" : "status" };
    }
    // V13-04: a report can arrive before we have stored the message's id. Then Meta is asked to repeat it (500), so it isn't lost.
    const phone = normalisePhone(s.recipient ?? "");
    const early = phone ? await withTransaction(env.db, null, async (q) =>
      (await q.query<{ b: boolean }>("select private.whatsapp_send_in_progress($1, $2) as b", [phone, s.id])).rows[0]?.b) : false;
    if (early) throw new Error("status arrived before the message id was stored: asked Meta to repeat it");
    return { result: "not_ours" };
  }
  if (!res.applied) return { result: "repeat" };
  if (res.failed && res.code === 131026) {
    // "Not on WhatsApp": this contact can't be reached there. The next reminder is prepared by email.
    const actor = await withTransaction(env.db, null, async (q) =>
      (await q.query<{ a: string | null }>("select private.daily_job_actor($1) as a", [res.business_id])).rows[0]?.a ?? null);
    if (actor) {
      await withUser(env.db, { sub: actor, role: "authenticated" }, async (tx) => {
        const { rows } = await tx.query<{ id: string; customer_id: string }>(
          `update public.contacts set preferred_channel = 'email' where business_id = $1 and phone_e164 = $2 and preferred_channel = 'whatsapp'
            returning id, customer_id`, [res.business_id, res.recipient]);
        await tx.query(
          `update public.reminders set status = 'cancelled', block_reason = 'Not on WhatsApp (131026). Prepare the reminder by email.', updated_at = now()
            where id = $1 and business_id = $2 and status = 'failed'`, [res.reminder_id, res.business_id]);
        for (const c of rows) {
          await writeAudit(tx, { businessId: res.business_id, actor, entity: "contact", entityId: c.id, action: "whatsapp_unreachable",
            reason: "Not on WhatsApp (131026): the next reminder goes by email", after: { customer_id: c.customer_id, via: "whatsapp" } });
          await recheckDrafts(tx, res.business_id, actor, { customerIds: [c.customer_id] });
        }
      });
    }
  }
  return { result: res.failed ? "failed" : "status" };
}

// =================================================================== a person reviews (the API calls these as the signed-in user)
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const conflict = (code: string, message: string) => new ApiError(409, code, message);

/** D84: a question nobody answered in 24 hours is shown to a person like any other waiting reply; it is never hidden. */
const SHOWN_STATUS = "case when status = 'collecting' and expires_at <= now() then 'pending' else status end";

async function loadItem(tx: Tx, mm: Membership, actor: string, id: string): Promise<Item> {
  // explicit columns: a date column must come back as text ("2026-12-24"), not as a JavaScript Date
  const { rows } = await tx.query<Item>(
    `select id, business_id, customer_id, contact_id, reminder_id, from_phone, invoice_ids, kind, ${SHOWN_STATUS} as status, attempts, proposed_date::text as proposed_date,
            date_sure, detail, reference, hold_ids, response_id
       from public.whatsapp_reply_items where id = $1 and business_id = $2 for update`, [id, mm.businessId]);
  // Not ours: 404, and when the id belongs to ANOTHER business a security event is written first (project rule, FR-01 AC3; V13-11).
  if (!rows[0]) await notFoundLogged(tx, "whatsapp_item_business", id, mm.businessId, actor);
  return rows[0]!;
}

/** What the reply form's "recorded reply" log holds, so Replies shows the decision beside every other reply. */
async function logResponse(tx: Tx, mm: Membership, user: { id: string }, it: Item, category: string, note: string | null, actions: unknown[], receivedOn: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.customer_responses (business_id, customer_id, invoice_ids, received_on, category, note, actions, created_by, confirmed_by, confirmed_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $8, now()) returning id`,
    [mm.businessId, it.customer_id, it.invoice_ids, receivedOn, category, note, JSON.stringify(actions), user.id]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "customer", entityId: it.customer_id, action: "reply_recorded",
    after: { category, steps: actions, via: "whatsapp" } });
  return rows[0]!.id;
}

async function numbersOf(tx: Tx, mm: Membership, ids: string[]): Promise<Map<string, string>> {
  const { rows } = await tx.query<{ id: string; invoice_number: string }>("select id, invoice_number from public.invoices where business_id = $1 and id = any($2::uuid[])", [mm.businessId, ids]);
  return new Map(rows.map((x) => [x.id, x.invoice_number]));
}

/** Approve a promise or a time request: the same code as the reply form, so the same rules, holds and audit apply. */
export async function approveItem(tx: Tx, mm: Membership, user: { id: string }, id: string, b: { date?: string; note?: string; invoice_ids?: string[] }) {
  const it = await loadItem(tx, mm, user.id, id);
  if (it.status !== "pending") throw conflict("not_pending", "This reply was already handled.");
  if (it.kind !== "promise" && it.kind !== "more_time") throw conflict("not_approvable", "Only a promise or a time request is approved. Resolve this reply instead.");
  const date = b.date ?? it.proposed_date ?? undefined;
  if (!date || !isIsoDate(date)) throw bad(it.kind === "promise" ? "Give the promised date (YYYY-MM-DD)." : "Until when? (YYYY-MM-DD)", "date");
  let ids = it.invoice_ids;
  if (!ids.length) {
    // manual review: the person says which invoices; each must belong to this client
    ids = [...new Set(b.invoice_ids ?? [])].sort();
    if (!ids.length) throw bad("Pick the invoice(s) this reply is about.", "invoice_ids");
    const { rows } = await tx.query("select id from public.invoices where business_id = $1 and customer_id = $2 and id = any($3::uuid[])", [mm.businessId, it.customer_id, ids]);
    if (rows.length !== ids.length) throw bad("Every invoice must belong to this client.", "invoice_ids");
    it.invoice_ids = ids;
  }
  const ctx = await businessContext(tx, mm.businessId);
  const number = await numbersOf(tx, mm, ids);
  const actions: Array<{ invoice_id: string; action: string; ok: boolean }> = [];
  for (const iid of [...ids].sort((x, y) => (number.get(x) ?? "").localeCompare(number.get(y) ?? ""))) {
    try {
      if (it.kind === "promise") await recordPromise(tx, mm, user, iid, { date, channel: "whatsapp" });
      else await addHold(tx, mm, user, iid, { type: "manual", until: date, reason: `More time asked on WhatsApp${it.detail ? `: ${it.detail.slice(0, 200)}` : ""}` });
      actions.push({ invoice_id: iid, action: it.kind === "promise" ? "promise recorded" : `paused until ${date}`, ok: true });
    } catch (e) {
      if (e instanceof ApiError) throw new ApiError(e.statusCode, e.code, `${number.get(iid) ?? "Invoice"}: ${e.message} Nothing was saved.`, { invoice_id: iid });
      throw e;
    }
  }
  const responseId = await logResponse(tx, mm, user, it, it.kind === "promise" ? "promise" : "more_time", it.detail, actions, ctx.today);
  await tx.query(
    `update public.whatsapp_reply_items set status = 'approved', response_id = $2, proposed_date = $3, invoice_ids = $4::uuid[], decided_by = $5, decided_at = now(),
            decision_note = left($6, 500), updated_at = now() where id = $1`, [id, responseId, date, ids, user.id, b.note ?? null]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "whatsapp_reply", entityId: id, action: "whatsapp_reply_approved",
    after: { kind: it.kind, date, invoices: ids.map((i) => number.get(i)), via: "whatsapp" }, reason: b.note });
  return { id, status: "approved" as const, response_id: responseId, date };
}

export async function rejectItem(tx: Tx, mm: Membership, user: { id: string }, id: string, note: string | undefined) {
  const it = await loadItem(tx, mm, user.id, id);
  if (it.status !== "pending") throw conflict("not_pending", "This reply was already handled.");
  if (it.kind === "query" || it.kind === "payment_report") throw conflict("not_rejectable", "A query or a payment report is resolved, not rejected. Use Resolve.");
  await tx.query("update public.whatsapp_reply_items set status = 'rejected', decided_by = $2::uuid, decided_at = now(), decision_note = left($3::text, 500), updated_at = now() where id = $1",
    [id, user.id, note ?? null]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "whatsapp_reply", entityId: id, action: "whatsapp_reply_rejected",
    after: { kind: it.kind, via: "whatsapp" }, reason: note });
  return { id, status: "rejected" as const };
}

async function releaseItemHolds(tx: Tx, mm: Membership, user: { id: string }, it: Item, note: string) {
  for (const hid of it.hold_ids) {
    const { rows } = await tx.query<{ released: boolean }>("select released_at is not null as released from public.holds where id = $1 and business_id = $2", [hid, mm.businessId]);
    if (rows[0] && !rows[0].released) await releaseHold(tx, mm, user, hid, note);
  }
}

/**
 * Resolve a query or a payment report (or close an "other" note).
 *  - resume = true: the pause ends and follow-up resumes. For a payment report that means "I could not verify it", and the
 *    existing rule applies: a claim can be released only on or after its check date, with a note.
 *  - resume = false (a payment report): "verified" is allowed only once the payment is recorded (the claim has closed by itself).
 *  - resume = false (a query): resolved, but the pause stays until the person presses Resume.
 */
export async function resolveItem(tx: Tx, mm: Membership, user: { id: string }, id: string, b: { note?: string; resume?: boolean }) {
  const it = await loadItem(tx, mm, user.id, id);
  if (it.status !== "pending") throw conflict("not_pending", "This reply was already handled.");
  if (it.kind === "promise" || it.kind === "more_time") throw conflict("not_resolvable", "Approve or reject a promise or a time request.");
  const note = b.note?.trim();
  if ((it.kind === "payment_report" || it.kind === "query") && (!note || note.length < 3)) throw bad("Say what you found or did (3 to 300 characters).", "note");
  if (it.kind === "payment_report" && b.resume !== true) {
    const { rows } = await tx.query("select 1 from public.holds where id = any($1::uuid[]) and released_at is null", [it.hold_ids]);
    if (rows.length) throw conflict("payment_not_recorded", "Record the payment first (the check closes by itself), or choose \"I can't verify it: resume follow-up\" on or after the check date.");
  }
  if (b.resume === true) await releaseItemHolds(tx, mm, user, it, (note ?? "Resumed").slice(0, 300));
  await tx.query(
    `update public.whatsapp_reply_items set status = 'resolved', decided_by = $2::uuid, decided_at = now(), decision_note = left($3::text, 500),
            resumed_by = case when $4::boolean then $2::uuid end, resumed_at = case when $4::boolean then now() end, updated_at = now() where id = $1`,
    [id, user.id, note ?? null, b.resume === true]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "whatsapp_reply", entityId: id, action: "whatsapp_reply_resolved",
    after: { kind: it.kind, resumed: b.resume === true, via: "whatsapp" }, reason: note });
  return { id, status: "resolved" as const, resumed: b.resume === true };
}

/** A resolved query whose pause was kept: the person explicitly resumes follow-up. */
export async function resumeItem(tx: Tx, mm: Membership, user: { id: string }, id: string, note: string | undefined) {
  const it = await loadItem(tx, mm, user.id, id);
  if (it.kind !== "query" && it.kind !== "payment_report") throw conflict("not_resumable", "Only a query or a payment report pauses follow-up.");
  if (it.status === "collecting" || it.status === "dismissed") throw conflict("not_resumable", "This reply is not waiting for you.");
  const n = (note ?? "Resumed").trim().slice(0, 300) || "Resumed";
  await releaseItemHolds(tx, mm, user, it, n);
  await tx.query(
    `update public.whatsapp_reply_items set status = case when status in ('pending', 'collecting') then 'resolved' else status end, resumed_by = $2::uuid, resumed_at = now(),
            decided_by = coalesce(decided_by, $2::uuid), decided_at = coalesce(decided_at, now()), decision_note = coalesce(decision_note, left($3::text, 500)), updated_at = now() where id = $1`,
    [id, user.id, n]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "whatsapp_reply", entityId: id, action: "whatsapp_follow_up_resumed",
    after: { kind: it.kind, via: "whatsapp" }, reason: n });
  return { id, status: "resumed" as const };
}

/** The Replies list: open items first, then what was decided in the last 14 days. No secrets, no file content. */
export async function listItems(tx: Tx, mm: Membership) {
  const { rows } = await tx.query(
    `select w.id, w.kind, case when w.status = 'collecting' then 'pending' else w.status end as status, w.proposed_date::text, w.date_sure,
            case when w.status = 'collecting' then concat_ws(chr(10), w.detail, '(The client did not answer our question within 24 hours. Contact them yourself.)') else w.detail end as detail, w.reference, w.created_at::text, w.decided_at::text, w.decision_note,
            w.resumed_at::text, w.customer_id, c.name as customer_name, w.from_phone,
            coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'number', i.invoice_number, 'currency', i.currency::text,
                        'balance_minor', b.balance_minor::text, 'exponent', i.currency_exponent, 'due_date', i.due_date::text) order by i.invoice_number)
                        from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
                       where i.business_id = w.business_id and i.id = any(w.invoice_ids)), '[]'::jsonb) as invoices,
            exists (select 1 from public.holds h where h.id = any(w.hold_ids) and h.released_at is null) as pause_active,
            (select min(h.until_date)::text from public.holds h where h.id = any(w.hold_ids) and h.released_at is null and h.type = 'claimed_paid') as check_date
       from public.whatsapp_reply_items w join public.customers c on c.id = w.customer_id and c.business_id = w.business_id
      where w.business_id = $1 and (w.status <> 'collecting' or w.expires_at <= now())
        and (w.status in ('pending', 'collecting') or w.decided_at > now() - interval '14 days' or w.created_at > now() - interval '14 days')
      order by (w.status in ('pending', 'collecting')) desc, coalesce(w.decided_at, w.created_at) desc limit 100`, [mm.businessId]);
  return rows;
}

export { OPTION_TITLES };
export type { ReplyAction };
