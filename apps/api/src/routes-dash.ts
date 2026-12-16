/**
 * Dashboard overview (design v7, approved 2026-11-24). Read-only.
 * - invoice counts by status group (counts, so currencies never mix);
 * - average days late across overdue open invoices;
 * - money received per day, per currency (payments minus reversals; credit notes are not money), for a chosen period
 *   (`?range=7d|30d|90d|month`, default 90d) and the period of the same length before it (UI redesign D77, 2026-12-04);
 * - `/dashboard/recent`: what happened in that period (counts, latest payments and invoice events). Read-only.
 * Amounts stay in minor units per currency; `received_converted` adds a display-only conversion into the home currency (M8, CHG-20).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { businessContext, evaluateInvoices } from "./status.js";
import { addDays, daysBetween } from "./rules.js";
import { homeConversion } from "./fx-home.js";
import { FX_SOURCE_URL } from "./fx.js";
import { ApiError } from "./errors.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface DashHelpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

export type StatusGroup = "overdue" | "not_due" | "on_hold" | "paid" | "draft_void";
export const STATUS_GROUP: Record<string, StatusGroup> = {
  overdue: "overdue", broken_promise: "overdue", partially_paid_overdue: "overdue",
  sent: "not_due", due_today: "not_due", partially_paid: "not_due",
  on_hold: "on_hold", disputed: "on_hold", promised: "on_hold",
  paid: "paid", overpaid: "paid",
  draft: "draft_void", void: "draft_void",
};
export interface StatusItem {
  id: string; invoice_number: string; customer_name: string; currency: string; exponent: number;
  amount_minor: string; status: string; days_late: number;
}
/** Invoices listed per status group on the dashboard (the full list is on the Invoices page). */
export const STATUS_LIST_MAX = 50;
/** Days of payment history the chart can show when no period is chosen (the old fixed window). */
export const RECEIVED_DAYS = 90;
/** At most this many days of payment history are read for one answer (a period plus the one before it). */
export const HISTORY_MAX_DAYS = 365;

/** The dashboard's date-range control (D77): last 7 / 30 / 90 days, or this month so far. */
/** Phase B: 180d (6 months) still fits the history limit: 180 days plus the 180 before = 360 <= 365. */
export const RANGES = ["7d", "30d", "90d", "180d", "month"] as const;
export type RangeKey = (typeof RANGES)[number];
export interface Period { key: RangeKey; from: string; to: string; days: number; previous_from: string; previous_to: string }

/** Reads `?range=`; anything other than the known values is refused (a repeated parameter uses the first). */
export function readRange(query: unknown): RangeKey {
  const raw = (query as Record<string, string | string[] | undefined> | undefined)?.range;
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v === undefined || v === "") return "90d";
  if (!(RANGES as readonly string[]).includes(v)) {
    throw new ApiError(400, "validation_failed", `range must be one of ${RANGES.join(", ")}.`, { field: "range" });
  }
  return v as RangeKey;
}

/** The period ending today (the business's date), and the period of the same length just before it. */
export function periodFor(key: RangeKey, today: string): Period {
  const from = key === "month" ? `${today.slice(0, 8)}01` : addDays(today, -(Number.parseInt(key, 10) - 1));
  const days = daysBetween(from, today) + 1;
  const previous_to = addDays(from, -1);
  return { key, from, to: today, days, previous_from: addDays(previous_to, -(days - 1)), previous_to };
}

/** Latest payments and events listed on the dashboard (the full trail is on the Audit page). */
export const RECENT_MAX = 8;
/** Invoice events shown as recent activity. */
export const RECENT_ACTIONS = [
  "invoice_created", "invoice_issued", "invoice_voided", "hold_added", "hold_released", "promise_recorded", "promise_kept",
  "dispute_opened", "dispute_resolved", "reminder_approved", "send_blocked", "promise_broken",
];

export function registerDashboard(app: FastifyInstance, h: DashHelpers) {
  const { asUser, requireRole } = h;

  app.get("/dashboard/overview", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);

      const counts: Record<StatusGroup, number> = { overdue: 0, not_due: 0, on_hold: 0, paid: 0, draft_void: 0 };
      const groupOf = new Map<string, StatusGroup>();
      let lateSum = 0;
      let lateN = 0;
      for (const [id, e] of ev) {
        const g = STATUS_GROUP[e.status.code] ?? "not_due";
        counts[g] += 1;
        groupOf.set(id, g);
        // the same invoices as the donut's "Overdue" (on-hold, disputed and promised invoices are counted there instead)
        if (g === "overdue") { lateSum += e.daysLate; lateN += 1; }
      }

      // Who is in each group (the donut's details): most days late first, then client and invoice number; at most STATUS_LIST_MAX each.
      const { rows: inv } = await tx.query<{ id: string; invoice_number: string; customer_name: string; currency: string; exponent: number; balance_minor: string; total_minor: string }>(
        `select i.id, i.invoice_number, c.name as customer_name, i.currency::text, i.currency_exponent as exponent,
                b.balance_minor::text, i.total_minor::text
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
          where i.business_id = $1`,
        [mm.businessId],
      );
      const status_items = Object.fromEntries((Object.keys(counts) as StatusGroup[]).map((g) => [g, [] as StatusItem[]])) as Record<StatusGroup, StatusItem[]>;
      for (const r of inv) {
        const e = ev.get(r.id);
        const g = groupOf.get(r.id);
        if (!e || !g) continue;
        status_items[g].push({
          id: r.id, invoice_number: r.invoice_number, customer_name: r.customer_name, currency: r.currency, exponent: r.exponent,
          // paid and draft/void show the invoice total; the others show what is still owed
          amount_minor: g === "paid" || g === "draft_void" ? r.total_minor : r.balance_minor,
          status: e.status.label, days_late: e.daysLate,
        });
      }
      for (const g of Object.keys(status_items) as StatusGroup[]) {
        status_items[g].sort((a, b) => b.days_late - a.days_late || a.customer_name.localeCompare(b.customer_name) || a.invoice_number.localeCompare(b.invoice_number));
        status_items[g] = status_items[g].slice(0, STATUS_LIST_MAX);
      }

      const period = periodFor(readRange(req.query), ctx.today);
      // the chosen period and the one before it (for "compared with the previous period"); never more than a year
      const from = period.previous_from;
      if (daysBetween(from, ctx.today) + 1 > HISTORY_MAX_DAYS) throw new ApiError(400, "validation_failed", "That period is too long.", { field: "range" });
      const inPeriod = (d: string) => d >= period.from;
      const { rows } = await tx.query<{ currency: string; exponent: number; paid_on: string; amount: string }>(
        `select p.currency::text, i.currency_exponent as exponent, p.paid_on::text,
                sum(case when p.kind = 'reversal' then -p.amount_minor else p.amount_minor end)::text as amount
           from public.payments p join public.invoices i on i.id = p.invoice_id
          where p.business_id = $1 and p.kind in ('payment', 'reversal') and p.paid_on between $2::date and $3::date
          group by 1, 2, 3 order by 1, 3`,
        [mm.businessId, from, ctx.today],
      );
      const byCur = new Map<string, { currency: string; exponent: number; total_minor: bigint; previous_total_minor: bigint; days: Array<{ date: string; amount_minor: string }> }>();
      for (const r of rows) {
        const c = byCur.get(r.currency) ?? { currency: r.currency, exponent: r.exponent, total_minor: 0n, previous_total_minor: 0n, days: [] };
        if (inPeriod(r.paid_on)) c.total_minor += BigInt(r.amount); else c.previous_total_minor += BigInt(r.amount);
        c.days.push({ date: r.paid_on, amount_minor: r.amount });
        byCur.set(r.currency, c);
      }
      const home = ctx.homeCurrency;
      const received = [...byCur.values()]
        .sort((a, b) => (a.currency === home ? -1 : b.currency === home ? 1 : a.currency.localeCompare(b.currency)))
        .map((c) => ({ ...c, total_minor: c.total_minor.toString(), previous_total_minor: c.previous_total_minor.toString() }));

      // M8 (CHG-20): money received per day converted into the home currency (display only).
      const conv = await homeConversion(tx, home, ctx.today);
      let received_converted: Record<string, unknown>;
      if (!conv.ok) received_converted = { available: false, reason: conv.reason, rates_as_of: conv.day };
      else {
        const perDay = new Map<string, bigint>();
        const notConverted = new Set<string>();
        for (const r of rows) {
          const v = conv.to(BigInt(r.amount), r.currency, r.exponent);
          if (v === null) { notConverted.add(r.currency); continue; }
          perDay.set(r.paid_on, (perDay.get(r.paid_on) ?? 0n) + v);
        }
        const days = [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date, amount_minor: v.toString() }));
        const sumWhere = (keep: (d: string) => boolean) => [...perDay.entries()].filter(([d]) => keep(d)).reduce((a, [, v]) => a + v, 0n).toString();
        received_converted = {
          available: true, home_currency: home, exponent: conv.exponent, rates_as_of: conv.day, source: conv.source, source_url: FX_SOURCE_URL,
          total_minor: sumWhere(inPeriod), previous_total_minor: sumWhere((d) => !inPeriod(d)), days, not_converted: [...notConverted].sort(),
        };
      }

      // Dashboard v2 (Nasreen, 2026-12-01): money expected in the next 4 weeks, by week: open promises by their date
      // (the promised amount, at most the balance), and invoices not yet due by their due date (not counted twice).
      // Shown in the home currency (converted when needed; display only), plus what was promised this week.
      // 2026-12-08: each week also lists what it's made of (the promise or invoice, in its own currency)
      const { rows: soon } = await tx.query<{ currency: string; exponent: number; on: string; amount: string; kind: string; customer_id: string; invoice_id: string; invoice_number: string; customer_name: string }>(
        `select i.currency::text, i.currency_exponent as exponent, pr.promised_date::text as on,
                least(coalesce(pr.amount_minor, b.balance_minor), b.balance_minor)::text as amount, 'promise' as kind, i.customer_id::text,
                i.id::text as invoice_id, i.invoice_number, c.name as customer_name
           from public.promises pr join public.invoices i on i.id = pr.invoice_id join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id
          where pr.business_id = $1 and pr.status = 'open' and i.lifecycle = 'open' and b.balance_minor > 0
            and pr.promised_date between $2::date and $3::date
         union all
         select i.currency::text, i.currency_exponent, i.due_date::text, b.balance_minor::text, 'due', i.customer_id::text,
                i.id::text, i.invoice_number, c.name
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id
          where i.business_id = $1 and i.lifecycle = 'open' and b.balance_minor > 0 and i.due_date between $2::date and $3::date
            and not exists (select 1 from public.promises pr where pr.invoice_id = i.id and pr.status = 'open')
          order by 3, 9, 8`,
        [mm.businessId, ctx.today, addDays(ctx.today, 27)]);
      const toHome = (amount: string, currency: string, exponent: number): bigint | null =>
        currency === home ? BigInt(amount) : conv.ok ? conv.to(BigInt(amount), currency, exponent) : null;
      type SoonItem = { kind: "promise" | "due"; on: string; invoice_id: string; invoice_number: string; customer_name: string; currency: string; exponent: number; amount_minor: string; counted: boolean };
      const weeks = Array.from({ length: 4 }, (_, k) => ({ from: addDays(ctx.today, k * 7), promised_minor: 0n, due_minor: 0n, items: [] as SoonItem[] }));
      const promisedClients = new Set<string>();
      let promisedWeek = 0n;
      const leftOut = new Set<string>();
      for (const r of soon) {
        const v = toHome(r.amount, r.currency, r.exponent);
        const k = Math.min(3, Math.floor(daysBetween(ctx.today, r.on) / 7));
        // listed in its own currency; `counted: false` when it has no rate and so isn't in the week's total
        weeks[k]!.items.push({ kind: r.kind === "promise" ? "promise" : "due", on: r.on, invoice_id: r.invoice_id, invoice_number: r.invoice_number,
          customer_name: r.customer_name, currency: r.currency, exponent: r.exponent, amount_minor: r.amount, counted: v !== null });
        if (v === null) { leftOut.add(r.currency); continue; }
        if (r.kind === "promise") weeks[k]!.promised_minor += v; else weeks[k]!.due_minor += v;
        if (r.kind === "promise" && k === 0) { promisedWeek += v; promisedClients.add(r.customer_id); }
      }
      const coming_in = {
        currency: home, exponent: conv.ok ? conv.exponent : ((await tx.query<{ e: number }>("select exponent as e from public.currencies where code = $1", [home])).rows[0]?.e ?? 2), approximate: soon.some((r) => r.currency !== home),
        promised_this_week_minor: promisedWeek.toString(), promised_clients: promisedClients.size,
        weeks: weeks.map((w) => ({ from: w.from, promised_minor: w.promised_minor.toString(), due_minor: w.due_minor.toString(), items: w.items })),
        not_converted: [...leftOut].sort(),
      };

      return {
        today: ctx.today,
        home_currency: home,
        coming_in,
        received_converted,
        status_counts: counts,
        status_items,
        avg_days_late: lateN ? Math.round(lateSum / lateN) : null,
        overdue_invoices: lateN,
        period,
        received_from: from,
        received,
      };
    }),
  );

  // ---- what happened in the chosen period (D77): counts, latest payments and invoice events. Read-only. ----
  app.get("/dashboard/recent", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const period = periodFor(readRange(req.query), ctx.today);
      const args = [mm.businessId, period.from, period.to];
      // timestamps are counted by the business's own date (its time zone), like everything else on the dashboard
      const day = (col: string) => `(${col} at time zone coalesce((select b.time_zone from public.businesses b where b.id = $1), 'UTC'))::date`;
      const local = (col: string) => `${day(col)} between $2::date and $3::date`;
      const { rows: counts } = await tx.query<{ payments: number; reminders_sent: number; replies: number; invoices_added: number }>(
        `select (select count(*)::int from public.payments p where p.business_id = $1 and p.kind = 'payment' and p.paid_on between $2::date and $3::date) as payments,
                (select count(*)::int from public.deliveries d where d.business_id = $1 and d.result::text = 'sent' and ${local("d.attempted_at")}) as reminders_sent,
                (select count(*)::int from public.customer_responses r where r.business_id = $1 and ${local("r.created_at")}) as replies,
                (select count(*)::int from public.invoices i where i.business_id = $1 and i.lifecycle::text <> 'draft' and ${local("i.created_at")}) as invoices_added`,
        args);
      // invoices reminded in the period, and how many of them are paid now
      const { rows: paid } = await tx.query<{ reminded: number; paid: number }>(
        `with reminded as (
           select distinct ri.invoice_id from public.deliveries d
             join public.reminder_invoices ri on ri.reminder_id = d.reminder_id and ri.business_id = d.business_id
            where d.business_id = $1 and d.result::text = 'sent' and ${local("d.attempted_at")})
         select count(*)::int as reminded, count(*) filter (where i.lifecycle = 'settled')::int as paid
           from reminded r join public.invoices i on i.id = r.invoice_id and i.business_id = $1`, args);
      const { rows: payments } = await tx.query(
        `select p.id, p.kind::text, p.amount_minor::text, p.currency::text, i.currency_exponent as exponent, p.paid_on::text,
                i.id as invoice_id, i.invoice_number, c.name as customer_name
           from public.payments p join public.invoices i on i.id = p.invoice_id and i.business_id = p.business_id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
          where p.business_id = $1 and p.paid_on between $2::date and $3::date
          order by p.paid_on desc, p.created_at desc limit $4`, [...args, RECENT_MAX]);
      // invoice events people care about (not every edit); the invoice comes from the event itself or its "after" record
      const { rows: events } = await tx.query(
        `select a.id::text, a.at::text, a.action, ${day("a.at")}::text as on,
                i.id as invoice_id, i.invoice_number, coalesce(c.name, rc.name) as customer_name
           from public.audit_events a
           left join public.invoices i on i.business_id = a.business_id
             and i.id::text = case when a.entity = 'invoice' then a.entity_id else a.after ->> 'invoice_id' end
           left join public.customers c on c.id = i.customer_id and c.business_id = a.business_id
           left join public.reminders rm on a.entity = 'reminder' and rm.id::text = a.entity_id and rm.business_id = a.business_id
           left join public.customers rc on rc.id = rm.customer_id and rc.business_id = a.business_id
          where a.business_id = $1 and a.action = any($5::text[]) and ${local("a.at")}
          order by a.at desc limit $4`, [...args, RECENT_MAX, RECENT_ACTIONS]);
      return { today: ctx.today, period, counts: counts[0], paid_after_reminder: paid[0], payments, events };
    }),
  );

  // ---- sidebar counts (design v7): small numbers beside the menu items. Read-only. ----
  app.get("/nav-counts", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);
      const readyIds = [...ev.entries()].filter(([, e]) => e.chase.allowed).map(([id]) => id);
      const { rows } = await tx.query<{ total_invoices: number; open_invoices: number; ready_clients: number; drafts_open: number; drafts_blocked: number }>(
        `select (select count(*)::int from public.invoices where business_id = $1) as total_invoices,
                (select count(*)::int from public.invoices where business_id = $1 and lifecycle = 'open') as open_invoices,
                (select count(distinct customer_id)::int from public.invoices where business_id = $1 and id = any($2::uuid[])) as ready_clients,
                (select count(*)::int from public.reminders where business_id = $1 and status in ('draft', 'blocked', 'approved', 'queued', 'failed')) as drafts_open,
                (select count(*)::int from public.reminders where business_id = $1 and status = 'blocked') as drafts_blocked`,
        [mm.businessId, readyIds],
      );
      const fresh = ctx.paymentsFreshOn;
      return {
        ...rows[0]!,
        payments_stale: !fresh || daysBetween(fresh, ctx.today) > ctx.settings.freshnessDays,
        payments_fresh_on: fresh,
      };
    }),
  );
}
