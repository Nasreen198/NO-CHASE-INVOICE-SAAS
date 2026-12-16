/**
 * Reminder drafts (FR-12, FR-13): one draft per client covering all its ready invoices, from the approved templates,
 * with a facts snapshot, a content hash, and fact and policy checks. Drafts are re-checked whenever money, holds,
 * disputes or contacts change: a draft whose facts changed is cancelled and rebuilt; one with nothing left to chase
 * is cancelled (FR-05, FR-18, M4-T08).
 */
import { createHash } from "node:crypto";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { runChecks } from "./checks.js";
import { render, renderWhatsApp, type FactsSnapshot, type SnapshotInvoice, type TemplateName } from "./templates.js";
import { businessContext, evaluateInvoices, type BusinessContext } from "./status.js";

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;

export type Candidate =
  | { ok: true; snapshot: FactsSnapshot; warnings: string[] }
  | { ok: false; reason: string };

interface InvRow {
  id: string; invoice_number: string; currency: string; currency_exponent: number; total_minor: string;
  paid_minor: string; reversed_minor: string; credit_minor: string; credit_reversed_minor: string; balance_minor: string;
  issue_date: string | null; due_date: string | null; reminder_count: number; promise_date: string | null;
}

/** What a draft for this client would contain right now (or why there can't be one). */
export async function buildCandidate(tx: Tx, businessId: string, customerId: string, ctx?: BusinessContext): Promise<Candidate> {
  const c = ctx ?? (await businessContext(tx, businessId));
  const { rows: cust } = await tx.query<{ name: string; business_name: string }>(
    `select c.name, b.name as business_name from public.customers c join public.businesses b on b.id = c.business_id
      where c.id = $1 and c.business_id = $2`, [customerId, businessId]);
  if (!cust[0]) return { ok: false, reason: "Client not found" };
  const { rows: invs } = await tx.query<InvRow>(
    `select i.id, i.invoice_number, i.currency::text, i.currency_exponent, b.total_minor::text, b.paid_minor::text, b.reversed_minor::text,
            b.credit_minor::text, b.credit_reversed_minor::text, b.balance_minor::text, i.issue_date::text, i.due_date::text, i.reminder_count,
            (select p.promised_date::text from (select q.promised_date, q.status from public.promises q where q.invoice_id = i.id
                   order by (q.status = 'open') desc, q.created_at desc limit 1) p where p.status in ('open', 'broken')) as promise_date
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where i.business_id = $1 and i.customer_id = $2 and i.lifecycle = 'open'
      order by i.due_date, i.invoice_number`, [businessId, customerId]);
  if (!invs.length) return { ok: false, reason: "This client has no open invoices" };
  const ev = await evaluateInvoices(tx, businessId, invs.map((i) => i.id), c);
  const ready = invs.filter((i) => ev.get(i.id)?.chase.allowed);
  const po = invs.filter((i) => ev.get(i.id)?.chase.reason === "Missing PO");

  // ---- FR-13: the right recipient ----
  const { rows: contacts } = await tx.query<{ id: string; name: string | null; email: string | null; opted_out: boolean; customer_id: string;
    phone_e164: string | null; preferred_channel: string; wa_opt_in: boolean; wa_opted_out: boolean }>(
    `select id, name, email, opted_out, customer_id, phone_e164, preferred_channel::text as preferred_channel,
            whatsapp_opt_in_at is not null as wa_opt_in, (whatsapp_opted_out_at is not null or private.whatsapp_phone_suppressed(phone_e164)) as wa_opted_out
       from public.contacts where business_id = $1 and customer_id = $2 and is_billing`, [businessId, customerId]);
  const k = contacts[0];
  if (!k) return { ok: false, reason: "No billing contact" };
  const email = (k.email ?? "").trim().toLowerCase();
  if (!email || !EMAIL.test(email)) return { ok: false, reason: "The billing contact has no valid email" };
  if (k.opted_out) return { ok: false, reason: "Contact opted out" };
  const warnings: string[] = [];
  const { rows: shared } = await tx.query<{ name: string }>(
    `select distinct c.name from public.contacts k join public.customers c on c.id = k.customer_id and c.business_id = k.business_id
      where k.business_id = $1 and k.customer_id <> $2 and lower(trim(k.email)) = $3`, [businessId, customerId, email]);
  if (shared.length) warnings.push(`CONFIRM RECIPIENT: ${email} is also the contact for ${shared.map((s) => s.name).join(", ")}. Check it is the right person before approving.`);

  let chosen: InvRow[];
  let template: TemplateName;
  if (ready.length) {
    chosen = ready;
    const isBroken = ready.some((i) => ev.get(i.id)?.status.code === "broken_promise");
    const partial = ready.some((i) => BigInt(i.paid_minor) - BigInt(i.reversed_minor) > 0n);
    const reminded = ready.some((i) => i.reminder_count > 0);
    template = isBroken ? "broken_promise" : partial ? "partial" : reminded ? "follow_up" : "first";
    for (const p of po) warnings.push(`${p.invoice_number} is waiting for a PO number and is not in this reminder. Ask for the PO once this one is dealt with.`);
  } else if (po.length) {
    chosen = po; // AC-12: ask for the PO, not for payment
    template = "po_request";
  } else {
    const reasons = [...new Set(invs.map((i) => ev.get(i.id)?.chase.reason).filter(Boolean))];
    return { ok: false, reason: `Nothing is ready to chase for this client (${reasons.join("; ")})` };
  }

  // M13: WhatsApp only when the person chose it, there is a phone and a recorded opt-in, the contact has not said STOP,
  // and this is a payment reminder (a PO request needs a typed answer). Otherwise: email, the default and the fallback.
  const viaWhatsApp = k.preferred_channel === "whatsapp" && !!k.phone_e164 && k.wa_opt_in && !k.wa_opted_out && template !== "po_request";
  const invoices: SnapshotInvoice[] = chosen.map((i) => ({
    id: i.id, number: i.invoice_number, currency: i.currency, exponent: i.currency_exponent, total_minor: i.total_minor,
    received_minor: (BigInt(i.paid_minor) - BigInt(i.reversed_minor)).toString(),
    credit_minor: (BigInt(i.credit_minor) - BigInt(i.credit_reversed_minor)).toString(),
    balance_minor: i.balance_minor, issue_date: i.issue_date, due_date: i.due_date, days_late: ev.get(i.id)!.daysLate,
    promise_date: ev.get(i.id)!.status.code === "broken_promise" ? i.promise_date : null,
  }));
  const totals = new Map<string, { currency: string; exponent: number; balance: bigint }>();
  for (const i of invoices) {
    const t = totals.get(i.currency) ?? { currency: i.currency, exponent: i.exponent, balance: 0n };
    t.balance += BigInt(i.balance_minor);
    totals.set(i.currency, t);
  }
  return {
    ok: true, warnings,
    snapshot: {
      business: { id: businessId, name: cust[0].business_name },
      customer: { id: customerId, name: cust[0].name },
      recipient: { contact_id: k.id, name: k.name, email, ...(viaWhatsApp ? { channel: "whatsapp" as const, phone: k.phone_e164! } : {}) },
      template, today: c.today, invoices,
      // FR-12: one total per currency, never summed across currencies
      totals: [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency))
        .map((t) => ({ currency: t.currency, exponent: t.exponent, balance_minor: t.balance.toString() })),
    },
  };
}

/** What must be identical for a draft to stay valid. */
export function factsKey(s: FactsSnapshot): string {
  // WhatsApp words say how many days overdue it is, so a new day means new words (V13-07); email keys are unchanged
  const wa = s.recipient.channel === "whatsapp" ? [s.recipient.channel, s.recipient.phone, s.invoices.map((i) => i.days_late)] : [];
  return JSON.stringify([s.template, s.recipient.email, s.invoices.map((i) => [i.id, i.balance_minor, i.received_minor, i.credit_minor, i.due_date, i.promise_date]), ...wa]);
}
export function contentHash(recipient: string, subject: string, body: string, s: FactsSnapshot): string {
  return createHash("sha256").update(JSON.stringify([recipient, subject, body, s.invoices.map((i) => [i.id, i.balance_minor])])).digest("hex");
}

/** The business's invoice numbers that are not part of this draft (for the fact check). */
async function otherNumbers(tx: Tx, businessId: string, s: FactsSnapshot): Promise<string[]> {
  const { rows } = await tx.query<{ invoice_number: string }>(
    "select invoice_number from public.invoices where business_id = $1 and not (id = any($2::uuid[]))", [businessId, s.invoices.map((i) => i.id)]);
  return rows.map((r) => r.invoice_number);
}

export async function checkDraft(tx: Tx, businessId: string, s: FactsSnapshot, subject: string, body: string) {
  return runChecks(s, subject, body, await otherNumbers(tx, businessId, s), { needsSubject: s.recipient.channel !== "whatsapp" });
}

async function audit(tx: Tx, businessId: string, actor: string, id: string, action: string, after: Record<string, unknown>, reason?: string) {
  await tx.query(
    `insert into public.audit_events (business_id, actor, entity, entity_id, action, after, reason) values ($1, $2, 'reminder', $3, $4, $5, $6)`,
    [businessId, actor, id, action, JSON.stringify(after), reason ?? null]);
}

export async function cancelDraft(tx: Tx, businessId: string, actor: string, id: string, reason: string) {
  await tx.query("update public.reminders set status = 'cancelled', block_reason = $2, updated_at = now() where id = $1", [id, reason]);
  await audit(tx, businessId, actor, id, "draft_cancelled", { reason }, reason);
}

export async function insertDraft(tx: Tx, businessId: string, actor: string, cand: Extract<Candidate, { ok: true }>, action: string, note?: string): Promise<string> {
  const s = cand.snapshot;
  const wa = s.recipient.channel === "whatsapp";
  const out = wa ? renderWhatsApp(s) : { ...render(s), vars: {} };
  const { subject, body } = out;
  // the recipient column holds the address (email) or the E.164 number (WhatsApp); the hash binds it, so editing it voids the approval
  const recipient = wa ? s.recipient.phone! : s.recipient.email;
  const checks = await checkDraft(tx, businessId, s, subject, body);
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.reminders (business_id, customer_id, channel, recipient, subject, body, template_name, template_vars, source,
                                   facts_snapshot, content_hash, status, block_reason, checks, created_by)
     values ($1, $2, $13::public.channel, $3, $4, $5, $6, $14::jsonb, 'template', $7, $8, $9, $10, $11, $12) returning id`,
    [businessId, s.customer.id, recipient, subject, body, s.template, JSON.stringify(s), contentHash(recipient, subject, body, s),
     checks.ok ? "draft" : "blocked", checks.ok ? null : checks.problems[0], JSON.stringify({ ...checks, warnings: cand.warnings }), actor,
     wa ? "whatsapp" : "email", JSON.stringify(out.vars)]);
  const id = rows[0]!.id;
  await tx.query(
    "insert into public.reminder_invoices (reminder_id, invoice_id, business_id) select $1, x, $2 from unnest($3::uuid[]) as x",
    [id, businessId, s.invoices.map((i) => i.id)]);
  await audit(tx, businessId, actor, id, action, {
    customer_id: s.customer.id, template: s.template, recipient, channel: wa ? "whatsapp" : "email", invoices: s.invoices.map((i) => i.number),
  }, note);
  return id;
}

/** POST /reminders/generate: one draft for the client (replacing an open one). */
/**
 * Escalation count (FR-19, D47): reminders sent to the client, counted by the business's date, after the latest of
 *   - the day the client last replied (any recorded reply),
 *   - the day of the client's last payment that wasn't bounced (money still received on that invoice), and
 *   - the day a person closed the last "call or email them yourself" task (closing it restarts the count; D47 b).
 * threshold: the business's "Escalate after" setting (default 3).
 */
export async function unansweredReminders(tx: Tx, businessId: string, customerId: string): Promise<{ unanswered: number; threshold: number }> {
  const { rows } = await tx.query<{ unanswered: number; threshold: number | null }>(
    `with b as (select time_zone, escalation_after from public.businesses where id = $1),
     since as (
       select greatest(
         coalesce((select max(cr.received_on) from public.customer_responses cr where cr.business_id = $1 and cr.customer_id = $2), '-infinity'::date),
         coalesce((select max(p.paid_on) from public.payments p
                     join public.invoices i on i.id = p.invoice_id and i.business_id = p.business_id
                     join public.invoice_balances ib on ib.invoice_id = i.id
                    where p.business_id = $1 and i.customer_id = $2 and p.kind = 'payment' and ib.paid_minor > ib.reversed_minor), '-infinity'::date),
         coalesce((select max((t.done_at at time zone (select time_zone from b))::date) from public.followup_tasks t
                    where t.business_id = $1 and t.customer_id = $2 and t.kind = 'needs_person' and t.done_at is not null), '-infinity'::date)) as d)
     select (select count(*)::int
               from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id, since
              where d.business_id = $1 and r.customer_id = $2 and d.result::text = 'sent'
                and (d.attempted_at at time zone (select time_zone from b))::date > since.d) as unanswered,
            (select escalation_after from b) as threshold`,
    [businessId, customerId]);
  return { unanswered: rows[0]!.unanswered, threshold: rows[0]!.threshold ?? 3 };
}

/** via: who asked, for the audit reason (e.g. "Daily check (scheduled)"); a person's own action leaves it empty. */
export async function generateDraft(tx: Tx, businessId: string, actor: string, customerId: string, via?: string): Promise<string> {
  await tx.query("select 1 from public.customers where id = $1 and business_id = $2 for update", [customerId, businessId]);
  // One open reminder per client: an approved, waiting or failed one must be sent or discarded first (V5-05).
  const { rows: waiting } = await tx.query<{ id: string }>(
    "select id from public.reminders where business_id = $1 and customer_id = $2 and status in ('approved', 'queued', 'failed')", [businessId, customerId]);
  if (waiting[0]) throw new ApiError(409, "reminder_waiting", "This client already has an approved reminder waiting. Send it or discard it first.", { reminder_id: waiting[0].id });
  const cand = await buildCandidate(tx, businessId, customerId);
  if (!cand.ok) throw new ApiError(409, "nothing_to_draft", cand.reason);
  // D47 (a): a person may still prepare a reminder after the client was handed to a person, but with a warning
  // (a draft with a warning is approved on its own, never in bulk).
  if (!via) {
    const esc = await unansweredReminders(tx, businessId, customerId);
    if (esc.unanswered >= esc.threshold) {
      cand.warnings.push(`${esc.unanswered} reminders were sent with no reply or payment, so someone was asked to call or email this client. Check that has happened before sending another reminder.`);
    }
  }
  const { rows: open } = await tx.query<{ id: string }>(
    "select id from public.reminders where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked')", [businessId, customerId]);
  for (const o of open) await cancelDraft(tx, businessId, actor, o.id, via ? `Replaced by a new draft (${via})` : "Replaced by a new draft");
  return insertDraft(tx, businessId, actor, cand, "draft_created", via);
}

/** Read-only: would this draft still be made the same way today? (GET routes never write; audit V4-08.) */
export async function draftStaleness(tx: Tx, businessId: string, customerId: string, snapshot: FactsSnapshot): Promise<string | null> {
  const cand = await buildCandidate(tx, businessId, customerId);
  if (!cand.ok) return cand.reason;
  return factsKey(cand.snapshot) === factsKey(snapshot) ? null : whatChanged(snapshot, cand.snapshot);
}

/** Re-checks every open draft of the business (after a settings or payment-freshness change). */
export async function recheckAllDrafts(tx: Tx, businessId: string, actor: string) {
  const { rows } = await tx.query<{ customer_id: string }>(
    "select customer_id from public.reminders where business_id = $1 and status in ('draft', 'blocked')", [businessId]);
  if (rows.length) await recheckDrafts(tx, businessId, actor, { customerIds: rows.map((r) => r.customer_id) });
}

/** Explains what changed between the draft and today's facts. */
function whatChanged(old: FactsSnapshot, now: FactsSnapshot): string {
  if ((old.recipient.channel ?? "email") !== (now.recipient.channel ?? "email")) return `Channel changed (${old.recipient.channel ?? "email"} → ${now.recipient.channel ?? "email"})`;
  if (old.recipient.phone !== now.recipient.phone) return "The WhatsApp number changed";
  if (old.recipient.email !== now.recipient.email) return `Recipient changed (${old.recipient.email} → ${now.recipient.email})`;
  const o = new Map(old.invoices.map((i) => [i.id, i]));
  const n = new Map(now.invoices.map((i) => [i.id, i]));
  const gone = old.invoices.filter((i) => !n.has(i.id)).map((i) => i.number);
  const added = now.invoices.filter((i) => !o.has(i.id)).map((i) => i.number);
  const bal = now.invoices.filter((i) => o.has(i.id) && o.get(i.id)!.balance_minor !== i.balance_minor).map((i) => i.number);
  const parts = [];
  if (bal.length) parts.push(`Balance changed on ${bal.join(", ")}`);
  if (gone.length) parts.push(`No longer ready: ${gone.join(", ")}`);
  if (added.length) parts.push(`Now also ready: ${added.join(", ")}`);
  if (!parts.length) parts.push(old.template !== now.template ? "The right template changed" : "The facts changed");
  return parts.join("; ");
}

/**
 * Re-checks the open drafts of the given clients, or of the clients of the given invoices.
 * Unchanged facts: kept. Changed facts: cancelled and rebuilt (edits are lost; the reason says why).
 * Nothing left to chase: cancelled with the reason.
 */
export async function recheckDrafts(tx: Tx, businessId: string, actor: string, opts: { invoiceIds?: string[]; customerIds?: string[] }) {
  // A reminder whose earlier send has an unknown outcome is left for the person (check the inbox, then discard it):
  // a rebuilt draft gets new text and a new key, and could go out as a second email (M12 review).
  const where = `r.business_id = $1 and r.status in ('draft', 'blocked')
        and not exists (select 1 from public.deliveries dl where dl.reminder_id = r.id and dl.result::text = 'unknown')
        and (r.customer_id = any($2::uuid[])
             or r.customer_id in (select i.customer_id from public.invoices i where i.business_id = $1 and i.id = any($3::uuid[]))
             or r.id in (select ri.reminder_id from public.reminder_invoices ri where ri.business_id = $1 and ri.invoice_id = any($3::uuid[])))`;
  const params = [businessId, opts.customerIds ?? [], opts.invoiceIds ?? []];
  // Lock the clients in a fixed order first (as generateDraft does), so two re-checks can't both rebuild a draft.
  await tx.query(`select 1 from public.customers where id in (select r.customer_id from public.reminders r where ${where}) order by id for update`, params);
  const { rows: drafts } = await tx.query<{ id: string; customer_id: string; facts_snapshot: FactsSnapshot }>(
    `select r.id, r.customer_id, r.facts_snapshot from public.reminders r where ${where} order by r.customer_id for update of r`, params);
  if (!drafts.length) return;
  const ctx = await businessContext(tx, businessId);
  for (const d of drafts) {
    const cand = await buildCandidate(tx, businessId, d.customer_id, ctx);
    if (!cand.ok) { await cancelDraft(tx, businessId, actor, d.id, cand.reason); continue; }
    if (factsKey(cand.snapshot) === factsKey(d.facts_snapshot)) continue;
    const reason = whatChanged(d.facts_snapshot, cand.snapshot);
    await cancelDraft(tx, businessId, actor, d.id, reason);
    await insertDraft(tx, businessId, actor, cand, "draft_regenerated", reason);
  }
}
