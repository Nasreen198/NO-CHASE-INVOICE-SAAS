/**
 * Priority list that explains itself (FR-11, F7). Pure and deterministic: no AI, the same inputs give the same order.
 * Clients are ranked (a reminder covers all of a client's ready invoices). Order (D34):
 *   1. a broken promise first;
 *   2. most days late (oldest ready invoice);
 *   3. larger amount owed, compared only within the same currency (never across currencies, no FX);
 *   4. fewer reminders already sent;
 *   5. earlier due date;
 *   6. client name (stable order).
 */
import { formatAmount, formatDate } from "./templates.js";

export interface PriorityInvoice {
  id: string; number: string; currency: string; exponent: number; balance_minor: string; due_date: string;
  days_late: number; broken_promise_date: string | null; reminder_count: number;
}
export interface PriorityClient { customer_id: string; customer_name: string; invoices: PriorityInvoice[] }
export interface RankedClient extends PriorityClient {
  rank: number;
  reason: string;
  factors: { broken_promise: boolean; days_late: number; totals: Array<{ currency: string; exponent: number; balance_minor: string }>; reminders_sent: number; earliest_due: string };
}

function factors(c: PriorityClient): RankedClient["factors"] {
  const byCur = new Map<string, { currency: string; exponent: number; total: bigint }>();
  for (const i of c.invoices) {
    const t = byCur.get(i.currency) ?? { currency: i.currency, exponent: i.exponent, total: 0n };
    t.total += BigInt(i.balance_minor);
    byCur.set(i.currency, t);
  }
  return {
    broken_promise: c.invoices.some((i) => i.broken_promise_date),
    days_late: Math.max(...c.invoices.map((i) => i.days_late)),
    totals: [...byCur.values()].sort((a, b) => a.currency.localeCompare(b.currency))
      .map((t) => ({ currency: t.currency, exponent: t.exponent, balance_minor: t.total.toString() })),
    reminders_sent: Math.max(0, ...c.invoices.map((i) => i.reminder_count)),
    earliest_due: c.invoices.map((i) => i.due_date).sort()[0]!,
  };
}

/** The visible explanation, e.g. "$850.00 across 2 invoices · 20 days late (oldest) · promise missed 14 Nov 2026". */
export function reasonSentence(c: PriorityClient, f: RankedClient["factors"]): string {
  const money = f.totals.map((t) => formatAmount(t.balance_minor, t.currency, t.exponent)).join(" + ");
  const parts = [`${money}${c.invoices.length > 1 ? ` across ${c.invoices.length} invoices` : ""}`,
    `${f.days_late} day${f.days_late === 1 ? "" : "s"} late${c.invoices.length > 1 ? " (oldest)" : ""}`];
  const missed = c.invoices.map((i) => i.broken_promise_date).filter((d): d is string => !!d).sort()[0];
  if (missed) parts.push(`promise missed ${formatDate(missed)}`);
  parts.push(f.reminders_sent ? `${f.reminders_sent} reminder${f.reminders_sent === 1 ? "" : "s"} sent` : "no reminder sent yet");
  return parts.join(" · ");
}

/** Amount comparison only within one shared currency; otherwise "no opinion" (0). */
function amountCompare(a: RankedClient["factors"], b: RankedClient["factors"]): number {
  const shared = a.totals.map((t) => t.currency).filter((c) => b.totals.some((u) => u.currency === c));
  if (shared.length !== 1 || a.totals.length !== 1 || b.totals.length !== 1) return 0;
  const x = BigInt(a.totals[0]!.balance_minor), y = BigInt(b.totals[0]!.balance_minor);
  return x === y ? 0 : x > y ? -1 : 1;
}

export function rank(clients: PriorityClient[]): RankedClient[] {
  const withF = clients.filter((c) => c.invoices.length).map((c) => ({ c, f: factors(c) }));
  withF.sort((a, b) =>
    Number(b.f.broken_promise) - Number(a.f.broken_promise)
    || b.f.days_late - a.f.days_late
    || amountCompare(a.f, b.f)
    || a.f.reminders_sent - b.f.reminders_sent
    || a.f.earliest_due.localeCompare(b.f.earliest_due)
    || a.c.customer_name.localeCompare(b.c.customer_name)
    || a.c.customer_id.localeCompare(b.c.customer_id));
  return withF.map(({ c, f }, i) => ({ ...c, rank: i + 1, factors: f, reason: reasonSentence(c, f) }));
}
