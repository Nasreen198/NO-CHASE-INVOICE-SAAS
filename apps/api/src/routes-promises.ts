/**
 * Promises log (Task 8): every promise to pay in the business on one page, newest dates first within each group.
 * Read-only: it lists what was recorded on invoices (POST /invoices/:id/promises) and what the daily check saved
 * (kept on payment, broken after the date plus the grace days). It changes nothing and sends nothing.
 * Money stays per currency: the open totals are never added across currencies.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { businessContext } from "./status.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface PromisesHelpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

const STATUSES = ["open", "kept", "broken", "cancelled"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field: string) => new ApiError(400, "validation_failed", message, { field });

export interface PromiseRow {
  id: string; status: (typeof STATUSES)[number];
  /** For an open promise: "upcoming" (date not reached), "in_grace" (date passed, within the grace days),
   *  "past_grace" (grace over and still owing: the next daily check saves it as broken). Null otherwise. */
  timing: "upcoming" | "in_grace" | "past_grace" | null;
  promised_date: string; grace_until: string; amount_minor: string | null; channel: string | null;
  /** recorded_on: the day it was recorded, in the business's own time zone. */
  created_at: string; recorded_on: string; closed_at: string | null; recorded_by: string | null;
  invoice_id: string; invoice_number: string; customer_id: string; customer_name: string;
  currency: string; currency_exponent: number; balance_minor: string; lifecycle: string;
}

export function registerPromises(app: FastifyInstance, h: PromisesHelpers) {
  const { asUser, requireRole } = h;

  app.get("/promises", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const q = (req.query ?? {}) as Record<string, string | undefined>;
      const status = q.status ?? "all";
      if (status !== "all" && !(STATUSES as readonly string[]).includes(status)) throw bad(`Status must be one of: all, ${STATUSES.join(", ")}.`, "status");
      const customer = q.customer ?? null;
      if (customer !== null && !UUID.test(customer)) throw bad("Client: please check this value.", "customer");
      const ctx = await businessContext(tx, mm.businessId);
      const grace = ctx.settings.graceDays;

      const { rows } = await tx.query<PromiseRow>(
        `select pr.id, pr.status::text as status,
                case when pr.status <> 'open' then null
                     when pr.promised_date >= $2::date then 'upcoming'
                     when pr.promised_date + $3::int >= $2::date or b.balance_minor <= 0 or i.lifecycle <> 'open' then 'in_grace'
                     else 'past_grace' end as timing,
                pr.promised_date::text, (pr.promised_date + $3::int)::text as grace_until,
                pr.amount_minor::text, pr.channel, pr.created_at::text, (pr.created_at at time zone bz.time_zone)::date::text as recorded_on, pr.closed_at::text, pr.recorded_by,
                i.id as invoice_id, i.invoice_number, c.id as customer_id, c.name as customer_name,
                i.currency::text, i.currency_exponent, b.balance_minor::text, i.lifecycle::text
           from public.promises pr
           join public.invoices i on i.id = pr.invoice_id and i.business_id = pr.business_id
           join public.invoice_balances b on b.invoice_id = i.id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
           join public.businesses bz on bz.id = pr.business_id
          where pr.business_id = $1
            and ($4::text = 'all' or pr.status::text = $4::text)
            and ($5::uuid is null or c.id = $5::uuid)
          order by (pr.status = 'open') desc,
                   case when pr.status = 'open' then pr.promised_date end asc,
                   pr.promised_date desc, pr.created_at desc
          limit 500`,
        [mm.businessId, ctx.today, grace, status, customer]);

      // counts per status (unfiltered by status, so the filter buttons can show them)
      const { rows: counts } = await tx.query<{ status: string; n: number }>(
        `select pr.status::text as status, count(*)::int as n
           from public.promises pr join public.invoices i on i.id = pr.invoice_id and i.business_id = pr.business_id
          where pr.business_id = $1 and ($2::uuid is null or i.customer_id = $2::uuid) group by pr.status`, [mm.businessId, customer]);

      // open promises per currency: the promised amount, or the whole balance when no amount was given; never added across currencies
      const { rows: open } = await tx.query<{ currency: string; currency_exponent: number; amount_minor: string; promises: number }>(
        `select i.currency::text, i.currency_exponent, sum(coalesce(pr.amount_minor, greatest(b.balance_minor, 0)))::text as amount_minor,
                count(*)::int as promises
           from public.promises pr
           join public.invoices i on i.id = pr.invoice_id and i.business_id = pr.business_id
           join public.invoice_balances b on b.invoice_id = i.id
          where pr.business_id = $1 and pr.status = 'open' and ($2::uuid is null or i.customer_id = $2::uuid)
          group by i.currency, i.currency_exponent order by i.currency`, [mm.businessId, customer]);

      const byStatus = Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c.status === s)?.n ?? 0]));
      // who recorded it: team members' emails, as the audit log shows them
      const { rows: team } = await tx.query<{ user_id: string; email: string }>("select user_id, email from private.team_members()");
      const names = new Map(team.map((t) => [t.user_id, t.email]));
      const promises = rows.map(({ recorded_by, ...r }) => ({ ...r, recorded_by_email: recorded_by ? names.get(recorded_by) ?? null : null }));
      return { today: ctx.today, grace_days: grace, counts: byStatus, open_by_currency: open, promises };
    }),
  );
}
