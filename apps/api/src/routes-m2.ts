/**
 * Milestone 2 routes: CSV import preview/commit, manual payments, invoice list and export.
 * Role checks run BEFORE the body is validated, so a Viewer always gets 403 (FR-01 AC2).
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { homeConversion } from "./fx-home.js";
import { FX_SOURCE_URL } from "./fx.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { csvCell } from "./csv.js";
import { toDecimal } from "./money.js";
import { evaluateInvoices, evaluationJson } from "./status.js";
import {
  applyInvoicePlan, applyPayments, businessToday, planInvoiceImport, planPayments, readInvoiceCsv, readPaymentCsv,
  validatePaymentRecords, type InvoicePlan, type PaymentPlan, type RowError,
} from "./imports.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
interface AuthUser { id: string }
export interface M2Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: AuthUser, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  /** the server can push to Xero (ACCOUNTING_PUSH_ENABLED=true and a write auth config, M12) */
  pushAvailable?: boolean;
}

const LIST_CAP = 1000; // preview lists shown to the browser; counts are always complete
const IMPORT_LIMITS = { bodyLimit: 4 * 1024 * 1024, config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
const PREVIEW_HOURS = 24;      // an uncommitted preview expires after this (V2-03)
const PREVIEWS_KEPT = 20;      // at most this many open previews per business; older ones expire
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function bad(message: string, field?: string): ApiError {
  return new ApiError(400, "validation_failed", message, field ? { field } : undefined);
}

/** Body of an import preview: { csv: string, file_name?: string }. */
function readUpload(body: unknown): { csv: string; fileName: string | null } {
  const b = body as Record<string, unknown> | null;
  if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("Send the file as { csv, file_name }.");
  for (const k of Object.keys(b)) if (k !== "csv" && k !== "file_name") throw bad(`Unknown field: ${k}.`, k);
  if (typeof b.csv !== "string" || b.csv.trim() === "") throw bad("The file is empty.", "csv");
  if (b.file_name !== undefined && b.file_name !== null && (typeof b.file_name !== "string" || b.file_name.length > 200)) throw bad("File name: please check this value.", "file_name");
  return { csv: b.csv, fileName: (b.file_name as string | undefined) ?? null };
}

function rejectedRows(errors: RowError[]): number {
  return new Set(errors.map((e) => e.row)).size;
}

function invoicePreview(batchId: string, fileName: string | null, plan: InvoicePlan) {
  const show = (r: InvoicePlan["newInvoices"][number]) => ({
    row: r.row, invoice_number: r.invoice_number, customer_name: r.customer_name, contact_email: r.contact_email,
    currency: r.currency, total: toDecimal(r.total_minor, r.exponent), issue_date: r.issue_date, due_date: r.due_date,
    po_number: r.po_number, status: r.status,
  });
  return {
    batch_id: batchId, type: "invoices", file_name: fileName, rows: plan.rows,
    can_commit: plan.errors.length === 0 && plan.newInvoices.length + plan.changes.length > 0,
    summary: {
      new_invoices: plan.newInvoices.length, changes: plan.changes.length, unchanged: plan.unchanged,
      new_customers: plan.newCustomers.length, errors: plan.errors.length, rejected_rows: rejectedRows(plan.errors), warnings: plan.warnings.length,
    },
    new_invoices: plan.newInvoices.slice(0, LIST_CAP).map(show),
    changes: plan.changes.slice(0, LIST_CAP).map((c) => ({ row: c.row, invoice_number: c.invoice_number, fields: c.fields })),
    new_customers: plan.newCustomers.slice(0, LIST_CAP),
    errors: plan.errors.slice(0, LIST_CAP),
    warnings: plan.warnings.slice(0, LIST_CAP),
  };
}

function paymentPreview(batchId: string, fileName: string | null, plan: PaymentPlan) {
  return {
    batch_id: batchId, type: "payments", file_name: fileName, rows: plan.rows,
    can_commit: plan.errors.length === 0 && plan.payments.length > 0,
    summary: { payments: plan.payments.length, errors: plan.errors.length, rejected_rows: rejectedRows(plan.errors), warnings: plan.warnings.length },
    payments: plan.payments.slice(0, LIST_CAP).map((p) => ({
      row: p.row, invoice_number: p.invoice_number, kind: p.kind, amount: toDecimal(p.amount_minor, p.exponent),
      currency: p.currency, paid_on: p.paid_on, reference: p.reference,
    })),
    errors: plan.errors.slice(0, LIST_CAP),
    warnings: plan.warnings.slice(0, LIST_CAP),
  };
}

async function saveBatch(tx: Tx, businessId: string, actor: string, type: "invoices" | "payments", fileName: string | null,
  rows: number, accepted: number, errors: RowError[], records: unknown): Promise<string> {
  // Old or surplus previews expire and lose their stored file content (V2-03).
  await tx.query(
    `update public.import_batches set status = 'expired', payload = null
      where business_id = $1 and status = 'previewed'
        and (created_at < now() - make_interval(hours => $2)
             or id not in (select id from public.import_batches where business_id = $1 and status = 'previewed'
                            order by created_at desc limit $3))`,
    [businessId, PREVIEW_HOURS, PREVIEWS_KEPT - 1],
  );
  const { rows: r } = await tx.query<{ id: string }>(
    `insert into public.import_batches (business_id, type, file_name, rows, accepted, rejected, errors, payload, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [businessId, type, fileName, rows, accepted, rejectedRows(errors), JSON.stringify(errors), JSON.stringify({ records }), actor],
  );
  return r[0]!.id;
}

const LIST_SQL = `
  select i.id, i.invoice_number, i.customer_id, c.name as customer_name, k.email as contact_email, i.currency, i.currency_exponent,
         i.total_minor::text, b.paid_minor::text, b.credit_minor::text, b.reversed_minor::text, b.credit_reversed_minor::text, b.balance_minor::text,
         i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text as lifecycle, i.external_provider
    from public.invoices i
    join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
    join public.invoice_balances b on b.invoice_id = i.id
    left join public.contacts k on k.customer_id = c.id and k.business_id = c.business_id and k.is_billing
   where i.business_id = $1
     and ($2::text is null or i.invoice_number ilike $2 or c.name ilike $2)
     and ($3::text is null or i.lifecycle::text = $3)`;

/** A foreign id gives 404 like an unknown one, and is logged as a security event (FR-01 AC3; V2-16). */
export type OwnerLookup = "invoice_business" | "batch_business" | "hold_business" | "dispute_business" | "contact_business" | "customer_business" | "reminder_business" | "mail_message_business" | "whatsapp_item_business" | "invoice_push_business";
export async function notFoundLogged(tx: Tx, fn: OwnerLookup, id: string, businessId: string, actor: string): Promise<never> {
  const { rows } = await tx.query<{ business_id: string | null }>(`select private.${fn}($1) as business_id`, [id]);
  if (rows[0]?.business_id && rows[0].business_id !== businessId) {
    await writeAudit(tx, {
      businessId, actor, entity: "security", entityId: id, action: "cross_tenant_access_refused",
      reason: `${fn === "batch_business" ? "import" : fn.replace("_business", "")} belongs to another business`,
    });
    // Commit the event, then answer 404 (the route turns this marker into the reply).
    throw new LoggedNotFound();
  }
  throw new ApiError(404, "not_found", "Not found");
}
export class LoggedNotFound extends Error {}

export function registerM2(app: FastifyInstance, h: M2Helpers) {
  const { asUser, requireRole } = h;

  // ---- invoice CSV: preview (FR-02, FR-03) ----
  app.post("/imports/invoices", IMPORT_LIMITS, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { csv, fileName } = readUpload(req.body);
      const read = readInvoiceCsv(csv);
      const plan = await planInvoiceImport(tx, mm.businessId, read.records, read.errors, read.warnings);
      const id = await saveBatch(tx, mm.businessId, user.id, "invoices", fileName, plan.rows,
        plan.newInvoices.length + plan.changes.length, plan.errors, read.records);
      return invoicePreview(id, fileName, plan);
    }),
  );

  // ---- payments CSV: preview (FR-04) ----
  app.post("/imports/payments", IMPORT_LIMITS, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { csv, fileName } = readUpload(req.body);
      const read = readPaymentCsv(csv);
      const today = await businessToday(tx, mm.businessId);
      const v = read.errors.length ? { rows: [], errors: [] } : validatePaymentRecords(read.records, today);
      const plan = await planPayments(tx, mm.businessId, v.rows, [...read.errors, ...v.errors], read.warnings, read.records.length, false, true);
      const id = await saveBatch(tx, mm.businessId, user.id, "payments", fileName, plan.rows, plan.payments.length, plan.errors, read.records);
      return paymentPreview(id, fileName, plan);
    }),
  );

  // ---- commit a preview: re-checked inside this transaction, refused while any error exists (D8) ----
  app.post("/imports/:id/commit", IMPORT_LIMITS, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { id } = req.params as { id: string };
      if (!UUID.test(id)) throw bad("Import id: please check this value.", "id");
      const body = (req.body ?? {}) as { reasons?: unknown };
      const reasons = (body.reasons ?? {}) as Record<string, unknown>;
      if (typeof reasons !== "object" || Array.isArray(reasons) || Object.values(reasons).some((r) => typeof r !== "string" || r.length > 500)) {
        throw bad("Reasons: please check these values.", "reasons");
      }
      const { rows } = await tx.query<{ type: "invoices" | "payments"; status: string; rejected: number; expired: boolean; payload: { records: never[] } }>(
        `select type, status, rejected, payload, created_at < now() - make_interval(hours => $3) as expired
           from public.import_batches where id = $1 and business_id = $2 for update`,
        [id, mm.businessId, PREVIEW_HOURS],
      );
      const batch = rows[0];
      if (!batch) await notFoundLogged(tx, "batch_business", id, mm.businessId, user.id);
      if (batch!.status === "committed") throw new ApiError(409, "already_committed", "This import was already committed.");
      if (batch!.status === "expired" || batch!.expired) throw new ApiError(409, "preview_expired", "This preview has expired. Upload the file again.");
      if (batch!.rejected > 0) throw new ApiError(409, "has_errors", "Fix the errors in the file and preview it again. Nothing was imported.");

      const done = "update public.import_batches set status = 'committed', payload = null, committed_by = $2, committed_at = now() where id = $1";
      if (batch!.type === "invoices") {
        // Locks the existing invoices it will change, in id order, before checking them (V2-01).
        const plan = await planInvoiceImport(tx, mm.businessId, batch!.payload.records, [], [], true);
        if (plan.errors.length) throw new ApiError(409, "has_errors", "The data changed since the preview. Preview the file again.", { errors: plan.errors.slice(0, LIST_CAP) });
        const missing = plan.changes.filter((c) => !String(reasons[c.invoice_number] ?? "").trim()).map((c) => c.invoice_number);
        if (missing.length) throw new ApiError(400, "reasons_required", "Give a reason for every changed invoice.", { invoice_numbers: missing });
        const result = await applyInvoicePlan(tx, mm.businessId, user.id, plan,
          Object.fromEntries(Object.entries(reasons).map(([k, v]) => [k, String(v).trim()])));
        await tx.query(done, [id, user.id]);
        return { batch_id: id, type: "invoices", ...result };
      }
      const today = await businessToday(tx, mm.businessId);
      const v = validatePaymentRecords(batch!.payload.records, today);
      const plan = await planPayments(tx, mm.businessId, v.rows, v.errors, [], batch!.payload.records.length, true, true);
      if (plan.errors.length) throw new ApiError(409, "has_errors", "The data changed since the preview. Preview the file again.", { errors: plan.errors.slice(0, LIST_CAP) });
      const created = await applyPayments(tx, mm.businessId, user.id, "csv", plan.payments);
      await tx.query(done, [id, user.id]);
      return { batch_id: id, type: "payments", created: created.length };
    }),
  );

  // ---- manual payment, credit note or reversal (FR-04) ----
  app.post("/invoices/:id/payments", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { id } = req.params as { id: string };
      if (!UUID.test(id)) throw bad("Invoice id: please check this value.", "id");
      const b = req.body as Record<string, unknown> | null;
      if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("Send { amount, currency, paid_on, kind?, reference? }.");
      const allowed = ["amount", "currency", "paid_on", "kind", "reference"];
      for (const k of Object.keys(b)) if (!allowed.includes(k)) throw bad(`Unknown field: ${k}.`, k);
      for (const k of allowed) if (b[k] !== undefined && b[k] !== null && typeof b[k] !== "string") throw bad(`${k}: please check this value.`, k);
      const { rows: inv } = await tx.query<{ invoice_number: string }>("select invoice_number from public.invoices where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!inv[0]) await notFoundLogged(tx, "invoice_business", id, mm.businessId, user.id);
      const values = Object.fromEntries(allowed.map((k) => [k, String(b[k] ?? "")]));
      values.invoice_number = inv[0]!.invoice_number;
      const today = await businessToday(tx, mm.businessId);
      const v = validatePaymentRecords([{ row: 1, values }], today);
      // on a Xero invoice only while push to Xero is live: it goes there once an Admin approves it
      const plan = await planPayments(tx, mm.businessId, v.rows, v.errors, [], 1, true, true, h.pushAvailable === true);
      if (plan.errors.length) {
        const e = plan.errors[0]!;
        throw new ApiError(400, "validation_failed", e.message, { field: e.column, errors: plan.errors });
      }
      const [created] = await applyPayments(tx, mm.businessId, user.id, "manual", plan.payments);
      const { rows: bal } = await tx.query(
        `select b.balance_minor::text, b.paid_minor::text, b.credit_minor::text, b.reversed_minor::text, i.lifecycle::text as lifecycle
           from public.invoice_balances b join public.invoices i on i.id = b.invoice_id where b.invoice_id = $1`, [id]);
      reply.status(201);
      return { payment_id: created!.id, warnings: plan.warnings, invoice: { id, ...bal[0] } };
    }),
  );

  // ---- invoice list with exact balances, each in its own currency (FR-05) ----
  app.get("/invoices", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      // A repeated parameter (?q=a&q=b) arrives as an array: use the first (V2-15).
      const raw = req.query as Record<string, string | string[] | undefined>;
      const q = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;
      const limit = Math.min(Math.max(Number.parseInt(q.limit ?? "100", 10) || 100, 1), 500);
      const offset = Math.max(Number.parseInt(q.offset ?? "0", 10) || 0, 0);
      const search = q.q?.trim() ? `%${q.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
      const status = q.status && ["draft", "open", "settled", "void"].includes(q.status) ? q.status : null;
      const { rows } = await tx.query<{ id: string }>(`${LIST_SQL} order by i.due_date nulls last, i.invoice_number limit $4 offset $5`, [mm.businessId, search, status, limit, offset]);
      // Milestone 3: each row carries its computed status, reason and next step (FR-06, FR-07).
      const ev = await evaluateInvoices(tx, mm.businessId, rows.map((r) => r.id));
      const items = rows.map((r) => ({ ...r, ...evaluationJson(ev.get(r.id)!) }));
      const { rows: count } = await tx.query<{ n: number }>(`select count(*)::int as n from (${LIST_SQL}) x`, [mm.businessId, search, status]);
      return { items, total: count[0]!.n, limit, offset };
    }),
  );

  // ---- dashboard: outstanding by age, per currency; plus a display-only conversion into the home currency (M8) ----
  // Open invoices with a positive balance; age = days past due in the business's time zone (due today = not due).
  app.get("/dashboard/outstanding", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<{ today: string; home_currency: string; currency: string; currency_exponent: number; bucket: string; total: string; n: number }>(
        `with t as (select (now() at time zone time_zone)::date as today, home_currency from public.businesses where id = $1)
         select t.today::text, t.home_currency::text, i.currency::text, i.currency_exponent,
                case when i.due_date >= t.today then 'not_due'
                     when t.today - i.due_date <= 30 then 'd1_30'
                     when t.today - i.due_date <= 60 then 'd31_60'
                     when t.today - i.due_date <= 90 then 'd61_90'
                     else 'd90_plus' end as bucket,
                sum(b.balance_minor)::text as total, count(*)::int as n
           from t, public.invoices i join public.invoice_balances b on b.invoice_id = i.id
          where i.business_id = $1 and i.lifecycle = 'open' and b.balance_minor > 0
          group by t.today, t.home_currency, i.currency, i.currency_exponent, 5`,
        [mm.businessId],
      );
      const { rows: biz } = await tx.query<{ today: string; home_currency: string }>(
        "select (now() at time zone time_zone)::date::text as today, home_currency::text from public.businesses where id = $1", [mm.businessId]);
      const BUCKETS = ["not_due", "d1_30", "d31_60", "d61_90", "d90_plus"] as const;
      const byCur = new Map<string, { currency: string; exponent: number; total: bigint; invoices: number; buckets: Record<string, { total: bigint; invoices: number }> }>();
      for (const r of rows) {
        const c = byCur.get(r.currency) ?? {
          currency: r.currency, exponent: r.currency_exponent, total: 0n, invoices: 0,
          buckets: Object.fromEntries(BUCKETS.map((k) => [k, { total: 0n, invoices: 0 }])),
        };
        c.total += BigInt(r.total);
        c.invoices += r.n;
        c.buckets[r.bucket]!.total += BigInt(r.total);
        c.buckets[r.bucket]!.invoices += r.n;
        byCur.set(r.currency, c);
      }
      const home = biz[0]!.home_currency;
      const list = [...byCur.values()]
        .sort((a, b) => (a.currency === home ? -1 : b.currency === home ? 1 : b.invoices - a.invoices || a.currency.localeCompare(b.currency)))
        .map((c) => ({
          currency: c.currency, exponent: c.exponent, total_minor: c.total.toString(), invoices: c.invoices,
          buckets: Object.fromEntries(Object.entries(c.buckets).map(([k, v]) => [k, { total_minor: v.total.toString(), invoices: v.invoices }])),
        }));
      const { rows: count } = await tx.query<{ n: number }>("select count(*)::int as n from public.invoices where business_id = $1", [mm.businessId]);
      // M8 (CHG-20): the same figures converted into the home currency, for display only (each bucket converted on its
      // own, the total is the sum of the converted buckets so they always add up). Without usable rates: null + reason.
      const conv = await homeConversion(tx, home, biz[0]!.today);
      let converted: Record<string, unknown>;
      if (!conv.ok) converted = { available: false, reason: conv.reason, rates_as_of: conv.day };
      else {
        const buckets = Object.fromEntries(BUCKETS.map((k) => [k, 0n])) as Record<string, bigint>;
        const notConverted: string[] = [];
        let invoices = 0;
        for (const c of byCur.values()) {
          const parts = BUCKETS.map((k) => conv.to(c.buckets[k]!.total, c.currency, c.exponent));
          if (parts.some((x) => x === null)) { notConverted.push(c.currency); continue; }
          BUCKETS.forEach((k, i) => { buckets[k]! += parts[i]!; });
          invoices += c.invoices;
        }
        converted = {
          available: true, home_currency: home, exponent: conv.exponent, rates_as_of: conv.day, source: conv.source, source_url: FX_SOURCE_URL,
          total_minor: Object.values(buckets).reduce((a, b) => a + b, 0n).toString(), invoices,
          buckets: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.toString()])),
          not_converted: notConverted.sort(),
        };
      }
      return { today: biz[0]!.today, home_currency: home, invoice_count: count[0]!.n, currencies: list, converted };
    }),
  );

  // ---- CSV export: formulas neutralised (FR-03, M2-T05) ----
  app.get("/invoices/export.csv", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<Record<string, string | number | null>>(`${LIST_SQL} order by i.invoice_number`, [mm.businessId, null, null]);
      const head = ["invoice_number", "customer_name", "contact_email", "currency", "total", "paid", "credits", "reversals", "balance", "issue_date", "due_date", "po_number", "status"];
      const lines = rows.map((r) => {
        const e = Number(r.currency_exponent);
        return [r.invoice_number, r.customer_name, r.contact_email, r.currency, toDecimal(String(r.total_minor), e),
          toDecimal(String(r.paid_minor), e), toDecimal(String(r.credit_minor), e), toDecimal(String(r.reversed_minor), e),
          toDecimal(String(r.balance_minor), e), r.issue_date, r.due_date, r.po_number, r.lifecycle].map(csvCell).join(",");
      });
      reply.header("Content-Type", "text/csv; charset=utf-8");
      reply.header("Content-Disposition", 'attachment; filename="nochase-invoices.csv"');
      return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
    }),
  );
}
