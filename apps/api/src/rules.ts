/**
 * NoChase rules engine (FR-06 to FR-10, FR-18). Pure functions: no I/O, no clock. "today" is always passed in,
 * already in the business's time zone. A port of scripts/reference_rules.py (chase gate G1-G11) and
 * docs/research/02-invoice-state-machine.md (display precedence, holds, next steps).
 * Money is bigint minor units; nothing here uses floating point.
 */
import { toDecimal } from "./money.js";

export interface RuleSettings {
  graceDays: number;       // promise grace (D6: 3)
  minGapDays: number;      // minimum days between reminders to one client (D6: 7)
  claimCheckDays: number;  // "client says paid" check, in business days (D6: 5)
  freshnessDays: number;   // payment data freshness (D6: 3)
}
export const DEFAULT_SETTINGS: RuleSettings = { graceDays: 3, minGapDays: 7, claimCheckDays: 5, freshnessDays: 3 };

export type HoldType = "claimed_paid" | "manual" | "missing_po" | "awaiting_client_approval" | "wrong_contact" | "reopened_needs_review" | "customer_query";

export interface InvoiceFacts {
  /** false when the invoice belongs to another business (G11, checked first). */
  sameBusiness: boolean;
  lifecycle: "draft" | "open" | "settled" | "void";
  currency: string;
  exponent: number;
  totalMinor: bigint;
  /** money received net of reversals, plus credits net of credit reversals */
  paidOrCreditedMinor: bigint;
  balanceMinor: bigint;
  dueDate: string | null;
  dispute: { reason: string; openedOn: string } | null;
  /** unreleased holds (a manual hold may be past its end date; the rules decide) */
  holds: Array<{ id?: string; type: HoldType; until: string | null; reason: string | null; createdOn: string }>;
  /** the open promise, if any */
  promise: { date: string; amountMinor: bigint | null; kept: boolean; createdOn: string } | null;
  contact: { email: string | null; optedOut: boolean } | null;
  /** last day payment data was imported or confirmed up to date (business-wide) */
  paymentsFreshOn: string | null;
  /** last day a reminder was sent to this client */
  lastReminderOn: string | null;
  /** an overpaid invoice still waiting for a person's review (follow-up task not done); V3-11 */
  overpaidReviewOpen?: boolean;
}

export type StatusCode =
  | "void" | "draft" | "paid" | "overpaid" | "disputed" | "on_hold" | "promised"
  | "broken_promise" | "partially_paid_overdue" | "overdue" | "partially_paid" | "due_today" | "sent";
export type Tone = "neutral" | "accent" | "warn" | "ok";

export interface Evaluation {
  position: "not_due" | "due_today" | "overdue" | null;
  daysLate: number;
  status: { code: StatusCode; label: string; tone: Tone };
  chase: { allowed: boolean; reason: string };
  /** why it is unpaid, only from recorded data (FR-07) */
  reason: string;
  nextStep: string;
  /** when a person should look again (FR-08); weekends move to Monday */
  reviewDate: string | null;
  needsYouToday: boolean;
  /** every active hold, in precedence order (FR-07 edge case: show all) */
  activeHolds: Array<{ type: HoldType | "disputed" | "opted_out" | "promised"; label: string }>;
}

// ---------- dates (ISO strings, UTC arithmetic; no time zones here) ----------
const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) => new Date(ms(d) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((ms(to) - ms(from)) / DAY);
const weekday = (d: string) => new Date(ms(d)).getUTCDay(); // 0 Sun .. 6 Sat
/** Saturday or Sunday moves to the next Monday (FR-08 edge case). */
export function nextBusinessDay(d: string): string {
  const w = weekday(d);
  return w === 6 ? addDays(d, 2) : w === 0 ? addDays(d, 1) : d;
}
/** d + n business days (Mon-Fri), used for the "client says paid" check date (FR-10). */
export function addBusinessDays(d: string, n: number): string {
  let out = d;
  let left = n;
  while (left > 0) {
    out = addDays(out, 1);
    if (weekday(out) !== 0 && weekday(out) !== 6) left--;
  }
  return out;
}

export function position(due: string, today: string): { position: "not_due" | "due_today" | "overdue"; daysLate: number } {
  if (today < due) return { position: "not_due", daysLate: 0 };
  if (today === due) return { position: "due_today", daysLate: 0 };
  return { position: "overdue", daysLate: daysBetween(due, today) };
}

// ---------- labels ----------
export const DISPUTE_REASONS: Record<string, string> = {
  scope: "scope", rate: "rate/hours", po: "PO", wrong_amount: "wrong amount", quality: "quality", other: "other",
};
const HOLD_LABEL: Record<HoldType, string> = {
  claimed_paid: "client says paid", manual: "manual hold", missing_po: "missing PO",
  awaiting_client_approval: "awaiting client approval", wrong_contact: "wrong contact", reopened_needs_review: "reopened, needs review",
  customer_query: "customer query",
};
/** Block reasons for G5, exactly as in reference_rules.py. */
const HOLD_BLOCK: Partial<Record<HoldType, string>> = {
  missing_po: "Missing PO", awaiting_client_approval: "Awaiting client approval", wrong_contact: "Wrong contact",
  reopened_needs_review: "Reopened: needs review", customer_query: "Customer query",
};
const HOLD_NEXT: Partial<Record<HoldType, string>> = {
  missing_po: "Ask for PO number", awaiting_client_approval: "Check with the client about approval",
  wrong_contact: "Update the billing contact", reopened_needs_review: "Check the bounced payment, then release the hold",
  customer_query: "Answer the client's query, then resume follow-up",
};
const money = (m: bigint, f: InvoiceFacts) => `${f.currency} ${toDecimal(m, f.exponent)}`;

/** The chase gate, G11 first, then G1..G10; the first failure is the reason (reference_rules.chase_gate). */
export function chaseGate(f: InvoiceFacts, today: string, s: RuleSettings = DEFAULT_SETTINGS): { allowed: boolean; reason: string } {
  const no = (reason: string) => ({ allowed: false, reason });
  if (!f.sameBusiness) return no("Wrong tenant");                                              // G11
  if (f.lifecycle !== "open") return no(`Not open (${f.lifecycle === "settled" ? "paid" : f.lifecycle})`); // G1
  if (f.balanceMinor <= 0n) return no("Nothing owed");                                         // G2
  if (!f.dueDate || position(f.dueDate, today).position !== "overdue") return no("Not due");   // G3
  if (f.dispute) return no("Disputed");                                                        // G4
  for (const h of f.holds) {                                                                   // G5
    if (h.type === "manual" && h.until && today <= h.until) return no("On hold");
  }
  for (const h of f.holds) {
    const r = HOLD_BLOCK[h.type];
    if (r) return no(r);
  }
  if (f.promise && !f.promise.kept && today <= addDays(f.promise.date, s.graceDays)) return no("Promised"); // G6
  if (f.holds.some((h) => h.type === "claimed_paid")) return no("Client says paid: checking"); // G7
  if (!f.contact?.email) return no("Contact problem: no email");                               // G8
  if (f.contact.optedOut) return no("Contact opted out");
  if (!f.paymentsFreshOn || daysBetween(f.paymentsFreshOn, today) > s.freshnessDays) return no("Payment data stale"); // G9
  if (f.lastReminderOn && daysBetween(f.lastReminderOn, today) < s.minGapDays) return no("Reminded recently"); // G10
  return { allowed: true, reason: "" };
}

/** Status label, reason, next step and review date (display precedence from the state-machine doc, section 6). */
export function evaluate(f: InvoiceFacts, today: string, s: RuleSettings = DEFAULT_SETTINGS): Evaluation {
  const chase = chaseGate(f, today, s);
  const pos = f.dueDate ? position(f.dueDate, today) : null;
  const daysLate = pos?.daysLate ?? 0;
  const partially = f.paidOrCreditedMinor > 0n && f.balanceMinor > 0n;

  const activeManual = f.holds.find((h) => h.type === "manual" && h.until && today <= h.until);
  const endedManual = f.holds.find((h) => h.type === "manual" && h.until && today > h.until);
  const claim = f.holds.find((h) => h.type === "claimed_paid");
  const reasonHolds = f.holds.filter((h) => HOLD_BLOCK[h.type]);
  // A promise saved as broken (A8) follows the same date rule: raising the grace days reopens it (reopenPromisesForGrace).
  const promiseActive = f.promise && !f.promise.kept && today <= addDays(f.promise.date, s.graceDays) ? f.promise : null;
  const promiseBroken = f.promise && !f.promise.kept && today > addDays(f.promise.date, s.graceDays) ? f.promise : null;
  const optedOut = !!f.contact?.optedOut;

  // Every active hold, in precedence order: disputed > opted out > claimed paid > manual > promised > other reasons.
  const activeHolds: Evaluation["activeHolds"] = [];
  if (f.dispute) activeHolds.push({ type: "disputed", label: `Disputed: ${DISPUTE_REASONS[f.dispute.reason] ?? f.dispute.reason}` });
  if (optedOut) activeHolds.push({ type: "opted_out", label: "Contact opted out" });
  if (claim) activeHolds.push({ type: "claimed_paid", label: "Client says paid" });
  if (activeManual) activeHolds.push({ type: "manual", label: `On hold until ${activeManual.until}` });
  // FR-07: show every hold, the promise included (state-machine section 5 order).
  if (promiseActive) activeHolds.push({ type: "promised", label: `Promised by ${promiseActive.date}` });
  for (const h of reasonHolds) activeHolds.push({ type: h.type, label: HOLD_LABEL[h.type] });

  // ---- status label ----
  let status: Evaluation["status"];
  const open = f.lifecycle === "open";
  if (f.lifecycle === "void") status = { code: "void", label: "Void", tone: "neutral" };
  else if (f.lifecycle === "draft") status = { code: "draft", label: "Draft", tone: "neutral" };
  else if (f.lifecycle === "settled") {
    status = f.balanceMinor < 0n
      ? { code: "overpaid", label: "Paid: overpaid, needs review", tone: "warn" }
      : { code: "paid", label: "Paid", tone: "ok" };
  } else if (f.dispute) status = { code: "disputed", label: "Disputed", tone: "warn" };
  else if (optedOut) status = { code: "on_hold", label: "On hold: contact opted out", tone: "warn" };
  else if (claim) status = { code: "on_hold", label: "On hold: client says paid", tone: "warn" };
  else if (activeManual) status = { code: "on_hold", label: `On hold until ${activeManual.until}`, tone: "warn" };
  else if (reasonHolds[0]) status = { code: "on_hold", label: `On hold: ${HOLD_LABEL[reasonHolds[0].type]}`, tone: "warn" };
  else if (promiseActive) {
    const amt = promiseActive.amountMinor ?? f.balanceMinor;
    status = { code: "promised", label: `Promised: ${money(amt, f)} by ${promiseActive.date}`, tone: "warn" };
  } else if (pos?.position === "overdue" && promiseBroken) status = { code: "broken_promise", label: "Broken promise", tone: "accent" };
  else if (pos?.position === "overdue" && partially) status = { code: "partially_paid_overdue", label: "Partially paid: overdue", tone: "accent" };
  else if (pos?.position === "overdue") status = { code: "overdue", label: `Overdue (${daysLate} day${daysLate === 1 ? "" : "s"})`, tone: "accent" };
  else if (partially) status = { code: "partially_paid", label: "Partially paid", tone: "neutral" };
  else if (pos?.position === "due_today") status = { code: "due_today", label: "Due today", tone: "neutral" };
  else status = { code: "sent", label: `Sent: due ${f.dueDate}`, tone: "neutral" };

  // ---- reason (recorded data only) and next step (fixed per reason) ----
  let reason = "No reason recorded";
  let nextStep = "";
  let review: string | null = null;
  let needs = false;
  const claimCheck = claim ? claim.until ?? addBusinessDays(claim.createdOn, s.claimCheckDays) : null;

  if (!open) {
    reason = status.label;
    const overpaidOpen = f.lifecycle === "settled" && f.balanceMinor < 0n && f.overpaidReviewOpen !== false;
    nextStep = f.lifecycle === "settled"
      ? (f.balanceMinor < 0n ? (overpaidOpen ? "Review the overpayment (refund or credit)" : "Nothing to do (overpayment reviewed)") : "Nothing to do")
      : f.lifecycle === "draft" ? "Nothing to do until the invoice is issued" : "Nothing to do";
    needs = overpaidOpen;
    review = needs ? today : null;
  } else if (f.balanceMinor <= 0n) {
    reason = "Nothing owed"; nextStep = "Nothing to do";
  } else if (f.dispute) {
    reason = `Disputed: ${DISPUTE_REASONS[f.dispute.reason] ?? f.dispute.reason}`; nextStep = "Needs a person: resolve the dispute"; needs = true; review = today;
  } else if (optedOut) {
    reason = "Contact opted out"; nextStep = "Needs a person: an Admin assigns another billing contact"; needs = true; review = today;
  } else if (claim) {
    reason = `Client says paid (recorded ${claim.createdOn})`;
    if (today >= claimCheck!) { nextStep = "Payment not found: ask for the payment reference"; needs = true; review = today; }
    else { nextStep = `Wait for the payment to show (check on ${claimCheck})`; review = claimCheck; }
  } else if (activeManual) {
    reason = activeManual.reason ? `On hold: ${activeManual.reason}` : "On hold"; nextStep = `Wait until ${activeManual.until}`; review = addDays(activeManual.until!, 1);
  } else if (reasonHolds[0]) {
    const h = reasonHolds[0];
    reason = `On hold: ${HOLD_LABEL[h.type]}`; nextStep = HOLD_NEXT[h.type]!; needs = true; review = today;
  } else if (promiseActive) {
    const amt = promiseActive.amountMinor ?? f.balanceMinor;
    reason = `Promised ${money(amt, f)} by ${promiseActive.date}`; nextStep = `Wait for the promised payment (until ${addDays(promiseActive.date, s.graceDays)})`;
    review = addDays(promiseActive.date, s.graceDays + 1);
  } else if (promiseBroken && pos?.position === "overdue") {
    reason = `Promise broken (was due ${promiseBroken.date})`; nextStep = "Follow up on promised date"; needs = true; review = today;
  } else if (pos?.position !== "overdue") {
    reason = partially ? "Part-paid; the rest is not due yet" : "Not due yet";
    nextStep = `Nothing to do until ${addDays(f.dueDate!, 1)}`; review = addDays(f.dueDate!, 1);
  } else {
    // Overdue with no recorded reason: what the gate says decides the next step.
    reason = endedManual ? `Hold ended on ${endedManual.until}` : "No reason recorded";
    if (chase.allowed) { nextStep = endedManual ? "Hold ended: chase or hold again?" : "Ready to chase: draft a reminder"; needs = true; review = today; }
    else if (chase.reason === "Contact problem: no email") { nextStep = "Add a billing contact email"; needs = true; review = today; }
    else if (chase.reason === "Payment data stale") { nextStep = "Import payments or confirm they are up to date"; needs = true; review = today; }
    else if (chase.reason === "Reminded recently") { review = addDays(f.lastReminderOn!, s.minGapDays); nextStep = `Wait: reminded on ${f.lastReminderOn}`; }
    else { nextStep = chase.reason; }
  }
  if (review && review > today) review = nextBusinessDay(review);
  // FR-08: a review that falls on a weekend is listed on the next business day (V3-10).
  const w = new Date(ms(today)).getUTCDay();
  if (review && review <= today && (w === 0 || w === 6)) { review = nextBusinessDay(today); needs = false; }
  return { position: pos?.position ?? null, daysLate, status, chase, reason, nextStep, reviewDate: review, needsYouToday: needs, activeHolds };
}
