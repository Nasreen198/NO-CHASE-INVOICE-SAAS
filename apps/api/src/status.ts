/**
 * Loads the facts the rules engine needs from the database, for many invoices at once (a fixed number of queries,
 * no per-invoice round trips), and evaluates them. "today" is the business's own date (its time zone).
 */
import type { Tx } from "./db.js";
import { evaluate, type Evaluation, type HoldType, type InvoiceFacts, type RuleSettings } from "./rules.js";

export interface BusinessContext { today: string; settings: RuleSettings; paymentsFreshOn: string | null; homeCurrency: string }

export async function businessContext(tx: Tx, businessId: string): Promise<BusinessContext> {
  const { rows } = await tx.query<{
    today: string; grace_days: number; min_gap_days: number; claim_check_days: number; freshness_days: number;
    fresh_on: string | null; home_currency: string;
  }>(
    `select (now() at time zone b.time_zone)::date::text as today, b.grace_days, b.min_gap_days, b.claim_check_days, b.freshness_days,
            b.home_currency::text,
            (greatest(
              (select max(ib.committed_at) from public.import_batches ib
                where ib.business_id = b.id and ib.type = 'payments' and ib.status = 'committed'),
              b.payments_confirmed_at
            ) at time zone b.time_zone)::date::text as fresh_on
       from public.businesses b where b.id = $1`,
    [businessId],
  );
  const r = rows[0]!;
  return {
    today: r.today, homeCurrency: r.home_currency, paymentsFreshOn: r.fresh_on,
    settings: { graceDays: r.grace_days, minGapDays: r.min_gap_days, claimCheckDays: r.claim_check_days, freshnessDays: r.freshness_days },
  };
}

interface Row {
  id: string; customer_id: string; lifecycle: InvoiceFacts["lifecycle"]; currency: string; currency_exponent: number;
  total_minor: string; paid_minor: string; credit_minor: string; reversed_minor: string; credit_reversed_minor: string; balance_minor: string;
  due_date: string | null;
}

/** Evaluates the given invoices (or all of the business's when ids is null). Returns a map by invoice id. */
export async function evaluateInvoices(tx: Tx, businessId: string, ids: string[] | null, ctx?: BusinessContext): Promise<Map<string, Evaluation>> {
  const c = ctx ?? (await businessContext(tx, businessId));
  const { rows: inv } = await tx.query<Row>(
    `select i.id, i.customer_id, i.lifecycle::text as lifecycle, i.currency::text, i.currency_exponent,
            b.total_minor::text, b.paid_minor::text, b.credit_minor::text, b.reversed_minor::text, b.credit_reversed_minor::text,
            b.balance_minor::text, i.due_date::text
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where i.business_id = $1 and ($2::uuid[] is null or i.id = any($2::uuid[]))`,
    [businessId, ids],
  );
  if (!inv.length) return new Map();
  const invIds = inv.map((r) => r.id);
  const custIds = [...new Set(inv.map((r) => r.customer_id))];
  const tz = "(select time_zone from public.businesses where id = $1)";
  const [disputes, holds, promises, contacts, reminders, overpaid] = await Promise.all([
    tx.query<{ invoice_id: string; reason: string; opened_on: string }>(
      `select invoice_id, reason, (created_at at time zone ${tz})::date::text as opened_on
         from public.disputes where business_id = $1 and status = 'open' and invoice_id = any($2::uuid[])`, [businessId, invIds]),
    tx.query<{ id: string; invoice_id: string; type: HoldType; until_date: string | null; reason: string | null; created_on: string }>(
      `select id, invoice_id, type::text, until_date::text, reason, (created_at at time zone ${tz})::date::text as created_on
         from public.holds where business_id = $1 and released_at is null and invoice_id = any($2::uuid[]) order by created_at`, [businessId, invIds]),
    // the open promise, else the newest promise if it was saved as broken (gap report A8); kept or cancelled: none
    tx.query<{ invoice_id: string; promised_date: string; amount_minor: string | null; created_on: string; status: string }>(
      `select * from (
         select distinct on (invoice_id) invoice_id, promised_date::text, amount_minor::text,
                (created_at at time zone ${tz})::date::text as created_on, status::text
           from public.promises where business_id = $1 and invoice_id = any($2::uuid[])
          order by invoice_id, (status = 'open') desc, created_at desc) p
        where p.status in ('open', 'broken')`, [businessId, invIds]),
    tx.query<{ customer_id: string; email: string | null; opted_out: boolean }>(
      `select customer_id, email, opted_out from public.contacts
        where business_id = $1 and is_billing and customer_id = any($2::uuid[])`, [businessId, custIds]),
    tx.query<{ customer_id: string; last_on: string }>(
      `select r.customer_id, (max(d.attempted_at) at time zone ${tz})::date::text as last_on
         from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id
        where d.business_id = $1 and d.result = 'sent' and r.customer_id = any($2::uuid[]) group by r.customer_id`, [businessId, custIds]),
    tx.query<{ invoice_id: string }>(
      `select distinct invoice_id from public.followup_tasks
        where business_id = $1 and kind = 'overpaid_review' and done_at is null and invoice_id = any($2::uuid[])`, [businessId, invIds]),
  ]);
  const overpaidOpen = new Set(overpaid.rows.map((r) => r.invoice_id));
  const by = <T extends { invoice_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.invoice_id, [...(m.get(r.invoice_id) ?? []), r]);
    return m;
  };
  const dMap = by(disputes.rows), hMap = by(holds.rows), pMap = by(promises.rows);
  const cMap = new Map(contacts.rows.map((r) => [r.customer_id, r]));
  const rMap = new Map(reminders.rows.map((r) => [r.customer_id, r.last_on]));

  const out = new Map<string, Evaluation>();
  for (const r of inv) {
    const d = dMap.get(r.id)?.[0];
    const p = pMap.get(r.id)?.[0];
    const k = cMap.get(r.customer_id);
    const facts: InvoiceFacts = {
      sameBusiness: true,
      lifecycle: r.lifecycle, currency: r.currency, exponent: r.currency_exponent,
      totalMinor: BigInt(r.total_minor), balanceMinor: BigInt(r.balance_minor),
      paidOrCreditedMinor: BigInt(r.paid_minor) - BigInt(r.reversed_minor) + BigInt(r.credit_minor) - BigInt(r.credit_reversed_minor),
      dueDate: r.due_date,
      dispute: d ? { reason: d.reason, openedOn: d.opened_on } : null,
      holds: (hMap.get(r.id) ?? []).map((h) => ({ id: h.id, type: h.type, until: h.until_date, reason: h.reason, createdOn: h.created_on })),
      promise: p ? { date: p.promised_date, amountMinor: p.amount_minor ? BigInt(p.amount_minor) : null, kept: false, createdOn: p.created_on } : null,
      contact: k ? { email: k.email, optedOut: k.opted_out } : null,
      paymentsFreshOn: c.paymentsFreshOn,
      lastReminderOn: rMap.get(r.customer_id) ?? null,
      overpaidReviewOpen: overpaidOpen.has(r.id),
    };
    out.set(r.id, evaluate(facts, c.today, c.settings));
  }
  return out;
}

/** JSON shape sent to the browser. */
export function evaluationJson(e: Evaluation) {
  return {
    status: e.status, reason: e.reason, next_step: e.nextStep, review_date: e.reviewDate, needs_you_today: e.needsYouToday,
    chase: e.chase, position: e.position, days_late: e.daysLate, active_holds: e.activeHolds,
  };
}
