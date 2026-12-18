/**
 * Milestone 3 routes: holds, promises, disputes, contact opt-out and billing contact, payment-data confirmation,
 * "Needs you today". Roles are checked before the body is read. Every change writes an audit event that names
 * the invoice, so the invoice timeline (FR-07) can show it.
 * Hard stops (FR-18): there is no route that removes a dispute except resolving it, none that undoes an opt-out,
 * and a "client says paid" hold can be released by a person only after its check date.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { applyPayments, isIsoDate, planPayments, validatePaymentRecords } from "./imports.js";
import { toDecimal } from "./money.js";
import { addBusinessDays, addDays, DISPUTE_REASONS } from "./rules.js";
import { businessContext, evaluateInvoices, evaluationJson } from "./status.js";
import { notFoundLogged } from "./routes-m2.js";
import { recheckAllDrafts, recheckDrafts } from "./reminders.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
interface AuthUser { id: string }
export interface M3Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: AuthUser, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;
const HOLD_TYPES = ["manual", "claimed_paid", "missing_po", "awaiting_client_approval", "wrong_contact", "customer_query"] as const;
const HOLD_NAMES: Record<string, string> = {
  manual: "manual hold", claimed_paid: "client says paid", missing_po: "missing PO", awaiting_client_approval: "awaiting client approval",
  wrong_contact: "wrong contact", reopened_needs_review: "reopened, needs review", customer_query: "customer query",
};
const WRITE_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };

const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const conflict = (code: string, message: string) => new ApiError(409, code, message);

/** Reads a JSON object body with only the allowed string/boolean fields. */
function readBody(req: FastifyRequest, allowed: Record<string, "string" | "boolean">): Record<string, string | boolean | undefined> {
  const b = req.body as Record<string, unknown> | null | undefined;
  if (b !== undefined && b !== null && (typeof b !== "object" || Array.isArray(b))) throw bad("The request body must be a JSON object.");
  const out: Record<string, string | boolean | undefined> = {};
  for (const [k, v] of Object.entries(b ?? {})) {
    if (!(k in allowed)) throw bad(`Unknown field: ${k}.`, k);
    if (v === null || v === undefined) continue;
    if (typeof v !== allowed[k]) throw bad(`${k}: please check this value.`, k);
    out[k] = typeof v === "string" ? v.trim() : (v as boolean);
  }
  return out;
}
const str = (v: string | boolean | undefined) => (typeof v === "string" && v !== "" ? v : undefined);
function idParam(req: FastifyRequest, name = "id"): string {
  const id = (req.params as Record<string, string>)[name] ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", name);
  return id;
}

interface InvoiceRow { id: string; invoice_number: string; customer_id: string; lifecycle: string; balance_minor: string; currency: string; currency_exponent: number; issue_date: string | null }
/** Locks the invoice row first, then reads its state, so a concurrent payment can't change it in between (V3-07). */
async function loadInvoice(tx: Tx, id: string, m: Membership, actor: string, lock = true): Promise<InvoiceRow> {
  const { rows: found } = await tx.query(`select 1 from public.invoices where id = $1 and business_id = $2 ${lock ? "for update" : ""}`, [id, m.businessId]);
  if (!found.length) await notFoundLogged(tx, "invoice_business", id, m.businessId, actor);
  const { rows } = await tx.query<InvoiceRow>(
    `select i.id, i.invoice_number, i.customer_id, i.lifecycle::text, b.balance_minor::text, i.currency::text, i.currency_exponent, i.issue_date::text
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where i.id = $1 and i.business_id = $2`, [id, m.businessId]);
  return rows[0]!;
}

/** One audit event per invoice of a client, in a single statement, plus one for the client itself (V3-05). */
async function auditForClient(tx: Tx, businessId: string, actor: string, customerId: string, entityId: string, action: string,
  after: Record<string, unknown>, before?: Record<string, unknown>, reason?: string) {
  await writeAudit(tx, { businessId, actor, entity: "contact", entityId, action, before, after: { ...after, customer_id: customerId }, reason });
  await tx.query(
    `insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after, reason)
     select $1, $2, 'contact', $3, $4, $5::jsonb, $6::jsonb || jsonb_build_object('invoice_id', i.id::text), $7
       from public.invoices i where i.customer_id = $8 and i.business_id = $1`,
    [businessId, actor, entityId, action, before ? JSON.stringify(before) : null, JSON.stringify(after), reason ?? null, customerId]);
}
function requireOpenUnpaid(i: InvoiceRow, what: string) {
  if (i.lifecycle !== "open" || BigInt(i.balance_minor) <= 0n) throw conflict("not_open", `${what} is only possible on an issued invoice with money owed.`);
}

/** Plain-language timeline (FR-07 AC3): payments plus every audited change, in date order. */
async function timeline(tx: Tx, invoiceId: string, businessId: string) {
  const { rows } = await tx.query<{ at: string; entity: string; action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; actor: string | null }>(
    `select a.at::text as at, a.entity, a.action, a.before, a.after, a.reason, a.actor::text as actor
       from public.audit_events a
      where a.business_id = $2
        and ((a.entity = 'invoice' and a.entity_id = $1::text)
          or (a.entity in ('payment', 'hold', 'promise', 'dispute', 'contact') and a.after ->> 'invoice_id' = $1::text)
          or (a.entity = 'payment' and a.entity_id in (select p.id::text from public.payments p where p.invoice_id = $1::uuid)))
      order by a.at, a.id`, [invoiceId, businessId]);
  const KIND: Record<string, string> = { payment: "Payment", credit_note: "Credit note", reversal: "Payment reversed (bounced)", credit_reversal: "Credit note reversed" };
  return rows.map((r) => {
    const a = r.after ?? {};
    let text: string;
    switch (`${r.entity}:${r.action}`) {
      case "invoice:imported": text = "Imported"; break;
      case "invoice:updated_by_import": text = `Updated by import: ${Object.keys(a).map((k) => `${k} ${String((r.before ?? {})[k] ?? "–")} → ${String(a[k] ?? "–")}`).join(", ")}`; break;
      case "invoice:invoice_created": text = "Draft invoice made in NoChase"; break;
      case "invoice:invoice_draft_updated": text = "Draft invoice changed"; break;
      case "invoice:invoice_issued": text = "Invoice issued"; break;
      case "invoice:invoice_voided": text = "Invoice voided"; break;
      case "invoice:invoice_send_started": text = `Sending the invoice ${a.channel === "whatsapp" ? "on WhatsApp" : "by email"} to ${a.recipient}${a.send_again ? " (again)" : ""}`; break;
      case "invoice:invoice_send_sent": text = `Invoice ${a.simulated ? "shown on the WhatsApp simulator" : `sent ${a.channel === "whatsapp" ? "on WhatsApp" : "by email"}`} to ${a.recipient}`; break;
      case "invoice:invoice_send_failed": text = `Invoice not sent to ${a.recipient}: refused`; break;
      case "invoice:invoice_send_unknown": text = `Not sure the invoice reached ${a.recipient}`; break;
      case "invoice:invoice_copy_requested": text = `Client requested an invoice copy (${a.channel === "whatsapp" ? "WhatsApp" : "email"})`; break;
      case "invoice:invoice_copy_auto_sent": text = `Automatically sent invoice copy ${a.simulated ? "on the WhatsApp simulator" : `to ${a.recipient}`}`; break;
      case "invoice:invoice_copy_auto_blocked": text = `Automatic invoice-copy send blocked (${a.code})`; break;
      case "invoice:invoice_copy_auto_failed": text = `Automatic invoice-copy send failed`; break;
      case "invoice:invoice_send_delivery_status": text = `WhatsApp delivery status: ${a.delivery_status}`; break;
      case "invoice:imported_invoice_details_updated": text = "Invoice line and tax details updated"; break;
      case "invoice:synced_in": text = "Added by an accounting sync"; break;
      case "invoice:updated_by_sync": text = "Changed by an accounting sync"; break;
      case "invoice:settled": text = "Marked paid (balance reached zero)"; break;
      case "invoice:reopened": text = "Reopened (balance owed again)"; break;
      case "payment:recorded": text = `${KIND[String(a.kind)] ?? "Payment"}: ${a.currency} ${a.amount}${a.reference ? ` (ref ${a.reference})` : ""}, on ${a.paid_on}`; break;
      case "hold:hold_added": text = `Hold added: ${a.label}${a.until ? ` (until ${a.until})` : ""}`; break;
      case "hold:hold_released": text = `Hold released: ${a.label ?? HOLD_NAMES[String(a.type)] ?? a.type}${a.note ? `. ${a.note}` : ""}`; break;
      case "promise:promise_reopened": text = r.reason ? `Promise open again: ${r.reason.toLowerCase()}` : "Promise open again (the payment bounced)"; break;
      case "invoice:overpayment_reviewed": text = `Overpayment reviewed${a.note ? `: ${a.note}` : ""}`; break;
      case "promise:promise_recorded": text = `Promise recorded: ${a.amount ? `${a.currency} ${a.amount}` : "full balance"} by ${a.date}`; break;
      case "promise:promise_replaced": text = "Earlier promise replaced"; break;
      case "promise:promise_kept": text = "Promise kept"; break;
      case "promise:promise_broken": text = `Promise broken: not paid by ${a.promised_date} plus the grace days`; break;
      case "dispute:dispute_opened": text = `Dispute opened: ${a.reason_label}${a.note ? `. ${a.note}` : ""}`; break;
      case "dispute:dispute_resolved": text = `Dispute resolved: ${a.outcome === "upheld" ? "upheld (client was right)" : "rejected"}${a.note ? `. ${a.note}` : ""}`; break;
      case "contact:opted_out": text = "Contact opted out of reminders"; break;
      case "contact:billing_contact_changed": text = `Billing contact changed to ${a.email}`; break;
      default: text = `${r.entity}: ${r.action}`;
    }
    return { at: r.at, text, by: r.actor, reason: r.reason };
  });
}

type Body = Record<string, string | boolean | undefined>;

/** Shared by the invoice page route and POST /responses (one transaction for a reply and its next steps). */
export async function addHold(tx: Tx, mm: Membership, user: { id: string }, id: string, b: Body): Promise<Record<string, unknown>> {
  const type = str(b.type) as (typeof HOLD_TYPES)[number] | undefined;
  if (!type || !HOLD_TYPES.includes(type)) throw bad(`Type must be one of: ${HOLD_TYPES.join(", ")}.`, "type");
  const reason = str(b.reason);
  if (reason && reason.length > 300) throw bad("Reason is longer than 300 characters.", "reason");
  const inv = await loadInvoice(tx, id, mm, user.id);
  const ctx = await businessContext(tx, mm.businessId);
  if (type === "claimed_paid" && inv.lifecycle === "settled") {
    return { no_op: true, message: "This invoice is already paid. Nothing to do." }; // FR-10 edge case
  }
  requireOpenUnpaid(inv, "A hold");
  if (type === "manual") {
    const { rows: ended } = await tx.query<{ id: string }>(
      `update public.holds set released_at = now(), released_by = $2, release_note = 'Ended; replaced by a new hold'
        where invoice_id = $1 and type = 'manual' and released_at is null and until_date < $3::date returning id`, [id, user.id, ctx.today]);
    for (const e of ended) {
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "hold", entityId: e.id, action: "hold_released",
        after: { invoice_id: id, type: "manual", label: "manual hold", note: "Ended; replaced by a new hold" } });
    }
  }
  const { rows: same } = await tx.query("select 1 from public.holds where invoice_id = $1 and type = $2 and released_at is null", [id, type]);
  if (same.length) throw conflict("already_on_hold", "This invoice already has that hold.");
  let until: string | null = null;
  let holdReason = reason ?? null;
  if (type === "manual") {
    until = str(b.until) ?? null;
    if (!until) throw bad("A hold needs an end date.", "until"); // FR-08 AC1
    if (!isIsoDate(until) || until < ctx.today || until > addDays(ctx.today, 365)) throw bad("End date must be between today and one year from today.", "until");
    if (!reason) throw bad("Give a reason for the hold.", "reason");
  }
  if (type === "claimed_paid") {
    const on = str(b.claimed_on) ?? ctx.today;
    if (!isIsoDate(on) || on > ctx.today) throw bad("The date of the claim can't be in the future.", "claimed_on");
    const earliest = [addDays(ctx.today, -30), inv.issue_date ?? ""].sort().pop()!;
    if (on < earliest) throw bad(`The date of the claim can't be before ${earliest}.`, "claimed_on");
    const ref = str(b.reference);
    if (ref && ref.length > 200) throw bad("Reference is longer than 200 characters.", "reference");
    until = addBusinessDays(on, ctx.settings.claimCheckDays); // check date (FR-10)
    holdReason = [`Client says paid on ${on}`, ref ? `reference ${ref}` : null, reason].filter(Boolean).join("; ");
  }
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.holds (business_id, invoice_id, type, reason, until_date, created_by)
     values ($1, $2, $3, $4, $5, $6) returning id`, [mm.businessId, id, type, holdReason, until, user.id]);
  const label = { manual: "manual hold", claimed_paid: "client says paid", missing_po: "missing PO", awaiting_client_approval: "awaiting client approval", wrong_contact: "wrong contact", customer_query: "customer query" }[type];
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "hold", entityId: rows[0]!.id, action: "hold_added",
    after: { invoice_id: id, type, label, until, reason: holdReason }, reason: holdReason ?? undefined });
  await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [id] });
    return { hold_id: rows[0]!.id, until, ...evaluationJson((await evaluateInvoices(tx, mm.businessId, [id], ctx)).get(id)!) };
}

/** Shared by the invoice page route and POST /responses (one transaction for a reply and its next steps). */
export async function recordPromise(tx: Tx, mm: Membership, user: { id: string }, id: string, b: Body): Promise<Record<string, unknown>> {
  const inv = await loadInvoice(tx, id, mm, user.id);
  requireOpenUnpaid(inv, "A promise");
  const ctx = await businessContext(tx, mm.businessId);
  const date = str(b.date);
  if (!date || !isIsoDate(date) || date < ctx.today || date > addDays(ctx.today, 365)) throw bad("Promised date must be between today and one year from today.", "date");
  const channel = str(b.channel);
  if (channel && channel.length > 50) throw bad("Channel is longer than 50 characters.", "channel");
  const { rows: disputed } = await tx.query("select 1 from public.disputes where invoice_id = $1 and status = 'open'", [id]);
  if (disputed.length) throw conflict("disputed", "This invoice is disputed. Resolve the dispute before recording a promise."); // FR-09 edge
  let amount: bigint | null = null;
  if (str(b.amount)) {
    const v = validatePaymentRecords([{ row: 1, values: { invoice_number: inv.invoice_number, amount: str(b.amount)!, currency: inv.currency, paid_on: ctx.today } }], ctx.today);
    if (v.errors.length) throw bad(v.errors[0]!.message, "amount");
    amount = v.rows[0]!.amount_minor;
    if (amount > BigInt(inv.balance_minor)) throw bad(`The promise can't be more than the balance (${inv.currency} ${toDecimal(inv.balance_minor, inv.currency_exponent)}).`, "amount");
  }
  const { rows: old } = await tx.query<{ id: string }>(
    "update public.promises set status = 'cancelled', closed_at = now() where invoice_id = $1 and status = 'open' returning id", [id]);
  for (const o of old) {
    await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "promise", entityId: o.id, action: "promise_replaced", after: { invoice_id: id } });
  }
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.promises (business_id, invoice_id, amount_minor, promised_date, channel, recorded_by)
     values ($1, $2, $3, $4, $5, $6) returning id`, [mm.businessId, id, amount?.toString() ?? null, date, channel ?? null, user.id]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "promise", entityId: rows[0]!.id, action: "promise_recorded",
    after: { invoice_id: id, date, amount: amount === null ? null : toDecimal(amount, inv.currency_exponent), currency: inv.currency, channel: channel ?? null } });
  await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [id] });
    return { promise_id: rows[0]!.id, ...evaluationJson((await evaluateInvoices(tx, mm.businessId, [id], ctx)).get(id)!) };
}

/** Shared by the invoice page route and POST /responses (one transaction for a reply and its next steps). */
export async function openDispute(tx: Tx, mm: Membership, user: { id: string }, id: string, b: Body): Promise<Record<string, unknown>> {
  const reason = str(b.reason);
  if (!reason || !(reason in DISPUTE_REASONS)) throw bad(`Reason must be one of: ${Object.keys(DISPUTE_REASONS).join(", ")}.`, "reason");
  const note = str(b.note);
  if (note && note.length > 1000) throw bad("Note is longer than 1,000 characters.", "note");
  const inv = await loadInvoice(tx, id, mm, user.id);
  requireOpenUnpaid(inv, "A dispute");
  const { rows: open } = await tx.query("select 1 from public.disputes where invoice_id = $1 and status = 'open'", [id]);
  if (open.length) throw conflict("already_disputed", "This invoice already has an open dispute.");
  const { rows } = await tx.query<{ id: string }>(
    `insert into public.disputes (business_id, invoice_id, reason, note, opened_by) values ($1, $2, $3, $4, $5) returning id`,
    [mm.businessId, id, reason, note ?? null, user.id]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "dispute", entityId: rows[0]!.id, action: "dispute_opened",
    after: { invoice_id: id, reason, reason_label: DISPUTE_REASONS[reason], note: note ?? null } });
  await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [id] });
    return { dispute_id: rows[0]!.id, ...evaluationJson((await evaluateInvoices(tx, mm.businessId, [id])).get(id)!) };
}

/** Shared by the invoice page route and POST /responses (one transaction for a reply and its next steps). */
export async function optOutContact(tx: Tx, mm: Membership, user: { id: string }, id: string, b: Body): Promise<Record<string, unknown>> {
  if (b.opted_out !== true) throw bad("An opt-out can't be undone. An Admin assigns another billing contact instead.", "opted_out");
  const reason = str(b.reason);
  if (reason && reason.length > 300) throw bad("Reason is longer than 300 characters.", "reason");
  const { rows } = await tx.query<{ opted_out: boolean; customer_id: string }>(
    "select opted_out, customer_id from public.contacts where id = $1 and business_id = $2 for update", [id, mm.businessId]);
  if (!rows[0]) await notFoundLogged(tx, "contact_business", id, mm.businessId, user.id);
  const c = rows[0]!;
  if (c.opted_out) return { contact_id: id, opted_out: true, changed: false };
  await tx.query("update public.contacts set opted_out = true, opted_out_at = now(), opted_out_reason = $2 where id = $1", [id, reason ?? null]);
  await auditForClient(tx, mm.businessId, user.id, c.customer_id, id, "opted_out", { contact_id: id }, undefined, reason);
  await recheckDrafts(tx, mm.businessId, user.id, { customerIds: [c.customer_id] });
  return { contact_id: id, opted_out: true, changed: true };
}

/** Releases a hold (the invoice page and the WhatsApp review actions share this): a claim only after its check date, with a note. */
export async function releaseHold(tx: Tx, mm: Membership, user: { id: string }, id: string, note: string | undefined): Promise<Record<string, unknown>> {
  const { rows } = await tx.query<{ invoice_id: string; type: string; until: string | null; released: boolean }>(
    `select invoice_id, type::text, until_date::text as until, released_at is not null as released
       from public.holds where id = $1 and business_id = $2 for update`, [id, mm.businessId]);
  const hold = rows[0];
  if (!hold) await notFoundLogged(tx, "hold_business", id, mm.businessId, user.id);
  if (hold!.released) throw conflict("already_released", "This hold was already released.");
  const ctx = await businessContext(tx, mm.businessId);
  // FR-10 AC: a claim ends with a recorded payment, or by a person only after the check date.
  if (hold!.type === "claimed_paid" && hold!.until && ctx.today < hold!.until) {
    throw conflict("claim_check_pending", `The check date is ${hold!.until}. Record the payment if it arrived, or release the hold on or after that date.`);
  }
  if (hold!.type === "claimed_paid" && !note) throw bad("Say what you found (e.g. 'Client could not give a reference').", "note");
  await tx.query("update public.holds set released_at = now(), released_by = $2, release_note = $3 where id = $1", [id, user.id, note ?? null]);
  await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "hold", entityId: id, action: "hold_released",
    after: { invoice_id: hold!.invoice_id, type: hold!.type, label: HOLD_NAMES[hold!.type] ?? hold!.type, note: note ?? null } });
  await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [hold!.invoice_id] });
  return evaluationJson((await evaluateInvoices(tx, mm.businessId, [hold!.invoice_id], ctx)).get(hold!.invoice_id)!);
}

export function registerM3(app: FastifyInstance, h: M3Helpers) {
  const { asUser, requireRole } = h;

  // ---- invoice detail: facts, computed status, reason, next step, holds and timeline (FR-07) ----
  app.get("/invoices/:id/detail", async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = idParam(req);
      const inv = await loadInvoice(tx, id, mm, user.id, false);
      const { rows } = await tx.query(
        `select i.id, i.invoice_number, i.customer_id, c.name as customer_name, i.currency::text, i.currency_exponent,
                b.total_minor::text, b.paid_minor::text, b.credit_minor::text, b.reversed_minor::text, b.credit_reversed_minor::text,
                b.balance_minor::text, i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text,
                i.source::text, i.subtotal_minor::text, i.tax_rate::text, i.tax_minor::text, i.notes, i.issued_at::text, i.voided_reason,
                i.external_provider, c.address as customer_address, doc.file_name as original_pdf_name
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
           left join public.invoice_documents doc on doc.invoice_id = i.id and doc.business_id = i.business_id
          where i.id = $1`, [id]);
      // M9: lines of an invoice made in NoChase (imported invoices have a total only).
      const { rows: lines } = await tx.query(
        `select position, description, quantity::text, unit_price_minor::text, line_total_minor::text
           from public.invoice_lines where invoice_id = $1 and business_id = $2 order by position`, [id, mm.businessId]);
      const [holds, dispute, promise, contact, ev] = await Promise.all([
        tx.query(`select id, type::text, reason, until_date::text as until, created_at::text from public.holds
                   where invoice_id = $1 and released_at is null order by created_at`, [id]),
        tx.query(`select id, reason, note, created_at::text from public.disputes where invoice_id = $1 and status = 'open'`, [id]),
        // the open promise, else the newest one when it was saved as broken (A8), as the status reads it
        tx.query(`select id, date, amount_minor, channel, status from (
                    select id, promised_date::text as date, amount_minor::text, channel, status::text from public.promises
                     where invoice_id = $1 order by (status = 'open') desc, created_at desc limit 1) p
                   where p.status in ('open', 'broken')`, [id]),
        tx.query(`select id, name, email, phone_e164, is_billing, opted_out, opted_out_at::text, preferred_channel::text, whatsapp_opt_in_at::text,
                         whatsapp_opted_out_at::text, whatsapp_opt_in_source, whatsapp_opt_in_wording, whatsapp_opted_out_source,
                         coalesce(whatsapp_opt_out_message_id, '') like 'sim.%' as whatsapp_opt_out_simulated from public.contacts
                   where customer_id = $1 and business_id = $2 and is_billing`, [inv.customer_id, mm.businessId]),
        evaluateInvoices(tx, mm.businessId, [id]),
      ]);
      return {
        ...rows[0], ...evaluationJson(ev.get(id)!), lines,
        holds: holds.rows, dispute: dispute.rows[0] ?? null, promise: promise.rows[0] ?? null, contact: contact.rows[0] ?? null,
        timeline: await timeline(tx, id, mm.businessId),
      };
    }),
  );

  // ---- add a hold (FR-08, FR-10) ----
  app.post("/invoices/:id/holds", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { type: "string", reason: "string", until: "string", claimed_on: "string", reference: "string" });
      const out = await addHold(tx, mm, user, id, b);
      if (!out.no_op && !("changed" in out && out.changed === false)) reply.status(201);
      return out;
    }),
  );

  // ---- release a hold ----
  app.post("/holds/:id/release", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { note: "string" });
      const note = str(b.note);
      if (note && note.length > 300) throw bad("Note is longer than 300 characters.", "note");
      return releaseHold(tx, mm, user, id, note);
    }),
  );

  // ---- promise to pay (FR-09) ----
  app.post("/invoices/:id/promises", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { date: "string", amount: "string", channel: "string" });
      const out = await recordPromise(tx, mm, user, id, b);
      if (!out.no_op && !("changed" in out && out.changed === false)) reply.status(201);
      return out;
    }),
  );

  // ---- dispute (FR-18): opens with a reason; ends only by resolution ----
  app.post("/invoices/:id/disputes", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { reason: "string", note: "string" });
      const out = await openDispute(tx, mm, user, id, b);
      if (!out.no_op && !("changed" in out && out.changed === false)) reply.status(201);
      return out;
    }),
  );

  app.post("/disputes/:id/resolve", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { outcome: "string", note: "string", credit_amount: "string" });
      const outcome = str(b.outcome);
      if (outcome !== "upheld" && outcome !== "rejected") throw bad("Outcome must be upheld or rejected.", "outcome");
      const note = str(b.note);
      if (note && note.length > 1000) throw bad("Note is longer than 1,000 characters.", "note");
      if (outcome === "rejected" && !note) throw bad("Say why the dispute is rejected.", "note"); // FR-18
      const { rows } = await tx.query<{ invoice_id: string; status: string }>(
        "select invoice_id, status::text from public.disputes where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      const d0 = rows[0];
      if (!d0) await notFoundLogged(tx, "dispute_business", id, mm.businessId, user.id);
      const d = d0!;
      if (d.status !== "open") throw conflict("already_resolved", "This dispute was already resolved.");
      const inv = await loadInvoice(tx, d.invoice_id, mm, user.id);
      const ctx = await businessContext(tx, mm.businessId);
      let creditMinor: string | null = null;
      if (outcome === "upheld") {
        // FR-18: an upheld dispute ends with a credit note (recorded here, in the same step).
        const amt = str(b.credit_amount);
        if (!amt) throw bad("An upheld dispute needs the credit note amount.", "credit_amount");
        const v = validatePaymentRecords([{ row: 1, values: { invoice_number: inv.invoice_number, amount: amt, currency: inv.currency, paid_on: ctx.today, kind: "credit_note", reference: `Dispute ${id.slice(0, 8)}` } }], ctx.today);
        const plan = await planPayments(tx, mm.businessId, v.rows, v.errors, [], 1, true);
        if (plan.errors.length) throw bad(plan.errors[0]!.message, "credit_amount");
        await applyPayments(tx, mm.businessId, user.id, "manual", plan.payments);
        creditMinor = plan.payments[0]!.amount_minor.toString();
      }
      await tx.query(
        `update public.disputes set status = $2, resolved_by = $3, resolution_note = $4, resolved_at = now() where id = $1`,
        [id, outcome === "upheld" ? "resolved_upheld" : "resolved_rejected", user.id, note ?? null]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "dispute", entityId: id, action: "dispute_resolved",
        after: { invoice_id: d.invoice_id, outcome, note: note ?? null, credit: creditMinor === null ? null : toDecimal(creditMinor, inv.currency_exponent) } });
      await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [d.invoice_id] });
      return evaluationJson((await evaluateInvoices(tx, mm.businessId, [d.invoice_id], ctx)).get(d.invoice_id)!);
    }),
  );

  // ---- contact opt-out (FR-18): one way only ----
  app.patch("/contacts/:id", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { opted_out: "boolean", reason: "string" });
      return optOutContact(tx, mm, user, id, b);
    }),
  );

  // ---- an Admin assigns another billing contact (ends an opt-out for the client; audited) ----
  app.post("/customers/:id/billing-contact", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const id = idParam(req);
      const b = readBody(req, { name: "string", email: "string", phone: "string" });
      const email = str(b.email);
      if (!email || !EMAIL.test(email) || email.length > 254) throw bad("Give a valid email address.", "email");
      const name = str(b.name);
      if (name && name.length > 200) throw bad("Name is longer than 200 characters.", "name");
      const phone = str(b.phone);
      if (phone && !/^\+[1-9][0-9]{6,14}$/.test(phone)) throw bad("Give the contact number with its country code, e.g. +919876543210.", "phone");
      const { rows: cust } = await tx.query("select 1 from public.customers where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      if (!cust.length) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      // FR-18 / V3-01: the person who opted out can't be brought back as a "new" contact (also enforced by the database).
      const { rows: out } = await tx.query("select 1 from public.contacts where customer_id = $1 and opted_out and lower(email) = lower($2)", [id, email]);
      if (out.length) throw conflict("opted_out_email", "This person opted out of reminders. Choose a different contact.");
      const { rows: old } = await tx.query<{ id: string; email: string | null; opted_out: boolean }>(
        "update public.contacts set is_billing = false where customer_id = $1 and business_id = $2 and is_billing returning id, email, opted_out", [id, mm.businessId]);
      const { rows } = await tx.query<{ id: string }>(
        "insert into public.contacts (business_id, customer_id, name, email, phone_e164, is_billing) values ($1, $2, $3, $4, $5, true) returning id",
        [mm.businessId, id, name ?? null, email, phone ?? null]);
      await auditForClient(tx, mm.businessId, user.id, id, rows[0]!.id, "billing_contact_changed", { email },
        old[0] ? { email: old[0].email, opted_out: old[0].opted_out } : undefined);
      await recheckDrafts(tx, mm.businessId, user.id, { customerIds: [id] });
      reply.status(201);
      return { contact_id: rows[0]!.id };
    }),
  );

  // ---- an overpaid invoice was reviewed (refunded or credited elsewhere): it leaves Needs you today (V3-11) ----
  app.post("/invoices/:id/overpayment-reviewed", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = readBody(req, { note: "string" });
      const note = str(b.note);
      if (!note) throw bad("Say what was done (e.g. 'Refunded USD 50 on 24 Nov').", "note");
      if (note.length > 300) throw bad("Note is longer than 300 characters.", "note");
      await loadInvoice(tx, id, mm, user.id);
      const { rowCount } = await tx.query(
        `update public.followup_tasks set done_at = now(), done_by = $2, note = coalesce(note, '') || ' Reviewed: ' || $3
          where invoice_id = $1 and business_id = $4 and kind = 'overpaid_review' and done_at is null`, [id, user.id, note, mm.businessId]);
      if (!rowCount) throw conflict("nothing_to_review", "There is no open overpayment review for this invoice.");
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "overpayment_reviewed", after: { note } });
      return evaluationJson((await evaluateInvoices(tx, mm.businessId, [id])).get(id)!);
    }),
  );

  // ---- "payments are up to date" (gate G9, D29) ----
  app.post("/payments/up-to-date", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      readBody(req, {});
      // Recorded as an empty, committed payments import: Members may create imports (but not change business
      // settings), and it shows in the import history like any other payments update.
      await tx.query(
        `insert into public.import_batches (business_id, type, file_name, rows, accepted, rejected, status, created_by, committed_by, committed_at)
         values ($1, 'payments', '(confirmed up to date, no file)', 0, 0, 0, 'committed', $2, $2, now())`,
        [mm.businessId, user.id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "business", entityId: mm.businessId, action: "payments_confirmed_up_to_date" });
      await recheckAllDrafts(tx, mm.businessId, user.id);
      const ctx = await businessContext(tx, mm.businessId);
      return { payments_fresh_on: ctx.paymentsFreshOn };
    }),
  );

  // ---- Needs you today (FR-08): computed from the rules for every invoice of the business ----
  app.get("/needs-you-today", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);
      const ids = [...ev.entries()].filter(([, e]) => e.needsYouToday).map(([id]) => id);
      const { rows } = ids.length
        ? await tx.query<{ id: string; invoice_number: string; customer_name: string; currency: string; currency_exponent: number; balance_minor: string }>(
          `select i.id, i.invoice_number, c.name as customer_name, i.currency::text, i.currency_exponent, b.balance_minor::text
             from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
             join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
            where i.id = any($1::uuid[])`, [ids])
        : { rows: [] };
      const items = rows.map((r) => ({ ...r, ...evaluationJson(ev.get(r.id)!) }))
        .sort((a, b) => b.days_late - a.days_late || a.invoice_number.localeCompare(b.invoice_number));
      return { today: ctx.today, payments_fresh_on: ctx.paymentsFreshOn, count: items.length, items };
    }),
  );
}
