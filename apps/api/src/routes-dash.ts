/**
 * Dashboard overview (design v7, approved 2026-11-24). Read-only.
 * - invoice counts by status group (counts, so currencies never mix);
 * - average days late across overdue open invoices;
 * - money received per day for the last 90 days, per currency (payments minus reversals; credit notes are not money).
 * Amounts stay in minor units per currency and are never summed across currencies or converted.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { businessContext, evaluateInvoices } from "./status.js";
import { addDays, daysBetween } from "./rules.js";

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
/** Days of payment history the chart can show (the slider goes from 7 to 90). */
export const RECEIVED_DAYS = 90;

export function registerDashboard(app: FastifyInstance, h: DashHelpers) {
  const { asUser, requireRole } = h;

  app.get("/dashboard/overview", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);

      const counts: Record<StatusGroup, number> = { overdue: 0, not_due: 0, on_hold: 0, paid: 0, draft_void: 0 };
      let lateSum = 0;
      let lateN = 0;
      for (const e of ev.values()) {
        const g = STATUS_GROUP[e.status.code] ?? "not_due";
        counts[g] += 1;
        if (e.position === "overdue" && g !== "paid" && g !== "draft_void") { lateSum += e.daysLate; lateN += 1; }
      }

      const from = addDays(ctx.today, -(RECEIVED_DAYS - 1));
      const { rows } = await tx.query<{ currency: string; exponent: number; paid_on: string; amount: string }>(
        `select p.currency::text, i.currency_exponent as exponent, p.paid_on::text,
                sum(case when p.kind = 'reversal' then -p.amount_minor else p.amount_minor end)::text as amount
           from public.payments p join public.invoices i on i.id = p.invoice_id
          where p.business_id = $1 and p.kind in ('payment', 'reversal') and p.paid_on between $2::date and $3::date
          group by 1, 2, 3 order by 1, 3`,
        [mm.businessId, from, ctx.today],
      );
      const byCur = new Map<string, { currency: string; exponent: number; total_minor: bigint; days: Array<{ date: string; amount_minor: string }> }>();
      for (const r of rows) {
        const c = byCur.get(r.currency) ?? { currency: r.currency, exponent: r.exponent, total_minor: 0n, days: [] };
        c.total_minor += BigInt(r.amount);
        c.days.push({ date: r.paid_on, amount_minor: r.amount });
        byCur.set(r.currency, c);
      }
      const home = ctx.homeCurrency;
      const received = [...byCur.values()]
        .sort((a, b) => (a.currency === home ? -1 : b.currency === home ? 1 : a.currency.localeCompare(b.currency)))
        .map((c) => ({ ...c, total_minor: c.total_minor.toString() }));

      return {
        today: ctx.today,
        home_currency: home,
        status_counts: counts,
        avg_days_late: lateN ? Math.round(lateSum / lateN) : null,
        overdue_invoices: lateN,
        received_from: from,
        received,
      };
    }),
  );

  // ---- sidebar counts (design v7): small numbers beside the menu items. Read-only. ----
  app.get("/nav-counts", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const ctx = await businessContext(tx, mm.businessId);
      const ev = await evaluateInvoices(tx, mm.businessId, null, ctx);
      let needsYou = 0;
      const readyIds: string[] = [];
      for (const [id, e] of ev) {
        if (e.needsYouToday) needsYou += 1;
        if (e.chase.allowed) readyIds.push(id);
      }
      const { rows } = await tx.query<{ open_invoices: number; ready_clients: number; drafts_open: number; drafts_blocked: number }>(
        `select (select count(*)::int from public.invoices where business_id = $1 and lifecycle = 'open') as open_invoices,
                (select count(distinct customer_id)::int from public.invoices where business_id = $1 and id = any($2::uuid[])) as ready_clients,
                (select count(*)::int from public.reminders where business_id = $1 and status in ('draft', 'blocked')) as drafts_open,
                (select count(*)::int from public.reminders where business_id = $1 and status = 'blocked') as drafts_blocked`,
        [mm.businessId, readyIds],
      );
      const fresh = ctx.paymentsFreshOn;
      return {
        needs_you_today: needsYou,
        ...rows[0]!,
        payments_stale: !fresh || daysBetween(fresh, ctx.today) > ctx.settings.freshnessDays,
        payments_fresh_on: fresh,
      };
    }),
  );
}
