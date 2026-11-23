/**
 * Priority list that explains itself (FR-11, F7). Pure and deterministic: no AI, the same inputs give the same order.
 * Clients are ranked (a reminder covers all of a client's ready invoices). Order (D34):
 *   1. a broken promise first;
 *   2. most days late (oldest ready invoice);
 *   3. larger amount owed, by its band within its own currency (never compared across currencies, no FX);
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
  const money = f.totals.map((t) => formatAmount(t.balance_minor, t.currency, t.exponent)).join(" and ");
  const parts = [`${money}${c.invoices.length > 1 ? ` across ${c.invoices.length} invoices` : ""}`,
    `${f.days_late} day${f.days_late === 1 ? "" : "s"} late${c.invoices.length > 1 ? " (oldest)" : ""}`];
  const missed = c.invoices.map((i) => i.broken_promise_date).filter((d): d is string => !!d).sort()[0];
  if (missed) parts.push(`promise missed ${formatDate(missed)}`);
  parts.push(f.reminders_sent ? `${f.reminders_sent} reminder${f.reminders_sent === 1 ? "" : "s"} sent` : "no reminder sent yet");
  return parts.join(" · ");
}

/**
 * Amount band per currency (audit V4-05): for each currency, clients are ordered by what they owe in it, and a
 * client's band is its position from the top (0 = owes the most in that currency). Amounts are never compared
 * across currencies, and the band is a plain number, so the sort is a total order whatever the input order.
 * A client owing in several currencies takes its best (lowest) band.
 */
function amountBands(list: Array<{ c: PriorityClient; f: RankedClient["factors"] }>): Map<string, number> {
  const band = new Map<string, number>();
  const currencies = new Set(list.flatMap((x) => x.f.totals.map((t) => t.currency)));
  for (const cur of currencies) {
    const owing = list.flatMap((x) => x.f.totals.filter((t) => t.currency === cur).map((t) => ({ id: x.c.customer_id, amt: BigInt(t.balance_minor) })));
    const distinct = [...new Set(owing.map((o) => o.amt))].sort((a, b) => (a === b ? 0 : a > b ? -1 : 1));
    for (const o of owing) {
      const pos = distinct.indexOf(o.amt) / Math.max(1, distinct.length);
      band.set(o.id, Math.min(band.get(o.id) ?? 1, pos));
    }
  }
  return band;
}

export function rank(clients: PriorityClient[]): RankedClient[] {
  const withF = clients.filter((c) => c.invoices.length).map((c) => ({ c, f: factors(c) }));
  const band = amountBands(withF);
  withF.sort((a, b) =>
    Number(b.f.broken_promise) - Number(a.f.broken_promise)
    || b.f.days_late - a.f.days_late
    || band.get(a.c.customer_id)! - band.get(b.c.customer_id)!
    || a.f.reminders_sent - b.f.reminders_sent
    || a.f.earliest_due.localeCompare(b.f.earliest_due)
    || a.c.customer_name.localeCompare(b.c.customer_name)
    || a.c.customer_id.localeCompare(b.c.customer_id));
  return withF.map(({ c, f }, i) => ({ ...c, rank: i + 1, factors: f, reason: reasonSentence(c, f) }));
}
