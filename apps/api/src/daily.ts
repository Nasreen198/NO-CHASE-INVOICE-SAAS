/**
 * The daily job (FR-19): keeps everything moving WITHOUT EVER SENDING.
 *   - re-evaluates every open invoice (rules engine);
 *   - for each client with invoices ready to chase and no open reminder: prepares one draft (a person approves and sends);
 *   - after N sent reminders (Settings, "Escalate after"; default 3) with no reply and no payment since: creates a "needs a person" task instead of a 4th draft;
 *   - records what it did (job_runs, audit).
 * Idempotent: a second run the same day finds the open drafts and open tasks and adds nothing.
 * Runs inside the caller's transaction (RLS applies): a person's session ("Run daily job now") or, on schedule,
 * the business's earliest Admin (private.daily_job_actor).
 */
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { generateDraft } from "./reminders.js";
import { businessContext, evaluateInvoices } from "./status.js";

/** Escalation threshold when the business has none set (FR-19, AC-14). Admins change it in Settings ("Escalate after"). */
export const ESCALATE_AFTER = 3;

export interface DailySummary {
  today: string; evaluated: number; ready_clients: number; drafted: number; escalated: number;
  skipped_open: number; skipped_other: number; failed: number; payments_stale: boolean;
}

export async function runDaily(tx: Tx, businessId: string, actor: string, trigger: "schedule" | "manual"): Promise<DailySummary & { run_id: string }> {
  const ctx = await businessContext(tx, businessId);
  const { rows: setting } = await tx.query<{ n: number | null }>("select escalation_after as n from public.businesses where id = $1", [businessId]);
  const escalateAfter = setting[0]?.n ?? ESCALATE_AFTER;
  const { rows: run } = await tx.query<{ id: string }>(
    "insert into public.job_runs (business_id, kind, trigger, run_on, started_by) values ($1, 'daily', $2, $3, $4) returning id",
    [businessId, trigger, ctx.today, actor]);
  const runId = run[0]!.id;

  const ev = await evaluateInvoices(tx, businessId, null, ctx);
  const s: DailySummary = { today: ctx.today, evaluated: ev.size, ready_clients: 0, drafted: 0, escalated: 0, skipped_open: 0, skipped_other: 0, failed: 0,
    payments_stale: !ctx.paymentsFreshOn };
  const readyIds = [...ev.entries()].filter(([, e]) => e.chase.allowed).map(([id]) => id);
  if (!readyIds.length) {
    // Nothing ready. Most often: payment data is stale (G9), or nothing is overdue past the grace days.
    s.payments_stale = [...ev.values()].some((e) => e.chase.reason === "Payment data stale");
  }
  const { rows: clients } = await tx.query<{ customer_id: string }>(
    "select distinct customer_id from public.invoices where business_id = $1 and id = any($2::uuid[]) order by customer_id", [businessId, readyIds]);
  s.ready_clients = clients.length;

  for (const { customer_id } of clients) {
    // One open reminder per client (V5-05): leave it for the person.
    const { rows: open } = await tx.query(
      "select 1 from public.reminders where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked', 'approved', 'queued', 'failed')", [businessId, customer_id]);
    if (open.length) { s.skipped_open += 1; continue; }

    // Escalation: sent reminders since the client's last reply and last payment.
    const { rows: esc } = await tx.query<{ unanswered: number }>(
      `with since as (
         select greatest(
           coalesce((select max(cr.created_at) from public.customer_responses cr where cr.business_id = $1 and cr.customer_id = $2), '-infinity'),
           coalesce((select max(p.created_at) from public.payments p join public.invoices i on i.id = p.invoice_id
                      where p.business_id = $1 and i.customer_id = $2 and p.kind = 'payment'), '-infinity')) as t)
       select count(*)::int as unanswered
         from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id, since
        where d.business_id = $1 and r.customer_id = $2 and d.result::text = 'sent' and d.attempted_at > since.t`, [businessId, customer_id]);
    if (esc[0]!.unanswered >= escalateAfter) {
      const { rowCount } = await tx.query(
        `insert into public.followup_tasks (business_id, customer_id, kind, note, due_date)
         values ($1, $2, 'needs_person', $3, $4)
         on conflict (business_id, customer_id, kind) where done_at is null and customer_id is not null do nothing`,
        [businessId, customer_id, `${esc[0]!.unanswered} reminders sent with no reply or payment: call or email them yourself before anything else is sent.`, ctx.today]);
      if (rowCount) {
        s.escalated += 1;
        await writeAudit(tx, { businessId, actor, entity: "customer", entityId: customer_id, action: "escalated_to_person",
          reason: trigger === "schedule" ? "Daily job" : "Daily job (run by a person)", after: { unanswered: esc[0]!.unanswered } });
      } else {
        s.skipped_open += 1;
      }
      continue;
    }

    try {
      await tx.query("savepoint daily_one");
      await generateDraft(tx, businessId, actor, customer_id);
      await tx.query("release savepoint daily_one");
      s.drafted += 1;
    } catch (e) {
      await tx.query("rollback to savepoint daily_one");
      if (e instanceof ApiError && e.statusCode === 409) s.skipped_other += 1; else s.failed += 1;
    }
  }

  await tx.query("update public.job_runs set finished_at = now(), summary = $2 where id = $1", [runId, JSON.stringify(s)]);
  await writeAudit(tx, { businessId, actor, entity: "job", entityId: runId, action: "daily_job_ran",
    reason: trigger === "schedule" ? "Daily job (scheduled)" : "Daily job (run by a person)", after: s as unknown as Record<string, unknown> });
  return { ...s, run_id: runId };
}
