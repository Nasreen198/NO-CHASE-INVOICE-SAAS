/**
 * Payments list (Phase 2 plan step B2; approved by the coordinator 2026-12-08). Read-only: every payment, credit note
 * and reversal recorded against the business's invoices, newest first, with where it came from (typed in, CSV import,
 * or the accounting sync). Every role can read it; RLS keeps each business to its own rows.
 *
 * GET /payments?from=YYYY-MM-DD&to=YYYY-MM-DD&q=&kind=&limit=50&offset=0
 * - from / to: paid_on, inclusive (both optional; from <= to).
 * - q: matches the invoice number or the client name (a bound parameter, never built into the SQL).
 * - kind: payment | credit_note | reversal | credit_reversal (optional).
 * - limit 1–200 (default 50), offset >= 0.
 * Amounts are minor units as text with the currency and its exponent; totals are per currency, never added across them.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface PaymentsHelpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

export const PAYMENT_KINDS = ["payment", "credit_note", "reversal", "credit_reversal"] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function bad(field: string, message: string): never {
  throw new ApiError(400, "validation_failed", message, { field });
}
/** A real calendar date in YYYY-MM-DD (2026-02-30 is refused). */
function date(v: unknown, field: string): string | null {
  if (v === undefined || v === "") return null;
  if (typeof v !== "string" || !ISO_DATE.test(v)) bad(field, `${field} must be a date like 2026-12-08.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) bad(field, `${field} isn't a real date.`);
  return v;
}
function int(v: unknown, field: string, min: number, max: number, fallback: number): number {
  if (v === undefined || v === "") return fallback;
  if (typeof v !== "string" || !/^\d+$/.test(v)) bad(field, `${field} must be a whole number from ${min} to ${max}.`);
  const n = Number(v);
  if (n < min || n > max) bad(field, `${field} must be a whole number from ${min} to ${max}.`);
  return n;
}

export interface PaymentRow {
  id: string; kind: (typeof PAYMENT_KINDS)[number]; source: "manual" | "csv" | "sync";
  amount_minor: string; currency: string; currency_exponent: number; paid_on: string; reference: string | null; created_at: string;
  invoice_id: string; invoice_number: string; customer_id: string; customer_name: string;
}

export function registerPayments(app: FastifyInstance, h: PaymentsHelpers) {
  const { asUser, requireRole } = h;

  app.get("/payments", async (req) => {
    const query = (req.query ?? {}) as Record<string, unknown>;
    const allowed = new Set(["from", "to", "q", "kind", "limit", "offset"]);
    for (const k of Object.keys(query)) if (!allowed.has(k)) bad(k, `Unknown filter: ${k}.`);
    const from = date(query.from, "from");
    const to = date(query.to, "to");
    if (from && to && from > to) bad("from", "from must be on or before to.");
    const limit = int(query.limit, "limit", 1, 200, 50);
    const offset = int(query.offset, "offset", 0, 1_000_000, 0);
    const kind = query.kind === undefined || query.kind === "" ? null : String(query.kind);
    if (kind !== null && !(PAYMENT_KINDS as readonly string[]).includes(kind)) bad("kind", `kind must be one of ${PAYMENT_KINDS.join(", ")}.`);
    if (query.q !== undefined && typeof query.q !== "string") bad("q", "q must be text.");
    const q = typeof query.q === "string" && query.q.trim() ? query.q.trim().slice(0, 100) : null;
    // LIKE wildcards in the words are matched literally
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;

    return asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const where = `p.business_id = $1
          and ($2::date is null or p.paid_on >= $2::date) and ($3::date is null or p.paid_on <= $3::date)
          and ($4::text is null or i.invoice_number ilike $4 or c.name ilike $4)
          and ($5::text is null or p.kind::text = $5)`;
      const from_ = `from public.payments p
           join public.invoices i on i.id = p.invoice_id and i.business_id = p.business_id
           join public.customers c on c.id = i.customer_id and c.business_id = i.business_id`;
      const args = [mm.businessId, from, to, like, kind];
      const { rows: items } = await tx.query<PaymentRow>(
        `select p.id::text, p.kind::text as kind, p.source, p.amount_minor::text, p.currency::text, i.currency_exponent,
                p.paid_on::text, p.reference, p.created_at::text, i.id::text as invoice_id, i.invoice_number,
                c.id::text as customer_id, c.name as customer_name
           ${from_}
          where ${where}
          order by p.paid_on desc, p.created_at desc, p.id
          limit $6 offset $7`, [...args, limit, offset]);
      // the whole filtered set, per currency: money in (payments less reversals) and credits (credit notes less undone ones)
      const { rows: totals } = await tx.query<{ currency: string; currency_exponent: number; count: number; payments_minor: string; reversals_minor: string; credit_notes_minor: string; credit_reversals_minor: string }>(
        `select p.currency::text, i.currency_exponent, count(*)::int as count,
                coalesce(sum(p.amount_minor) filter (where p.kind = 'payment'), 0)::text as payments_minor,
                coalesce(sum(p.amount_minor) filter (where p.kind = 'reversal'), 0)::text as reversals_minor,
                coalesce(sum(p.amount_minor) filter (where p.kind = 'credit_note'), 0)::text as credit_notes_minor,
                coalesce(sum(p.amount_minor) filter (where p.kind::text = 'credit_reversal'), 0)::text as credit_reversals_minor
           ${from_}
          where ${where}
          group by 1, 2 order by 1`, args);
      const total = totals.reduce((n, t) => n + t.count, 0);
      return {
        items, total, limit, offset,
        totals: totals.map((t) => ({
          ...t,
          received_minor: (BigInt(t.payments_minor) - BigInt(t.reversals_minor)).toString(),
          credited_minor: (BigInt(t.credit_notes_minor) - BigInt(t.credit_reversals_minor)).toString(),
        })),
      };
    });
  });
}
