/**
 * The daily check (FR-19): keeps everything moving WITHOUT EVER SENDING.
 *   - re-evaluates every open invoice (rules engine);
 *   - for each client with invoices ready to chase and no open reminder: prepares one draft (a person approves and sends);
 *   - after N sent reminders (Settings, "Escalate after"; default 3) with no reply and no payment since: creates a "needs a person" task instead of a 4th draft;
 *   - records what it did (job_runs, audit).
 * Idempotent: a second run the same day finds the open drafts and open tasks and adds nothing.
 *
 * Works in BATCHES of clients (rollout fix V6-08-R): a draft costs about 60 ms of CPU, and an Edge Function request may
 * use 2 s, so one long run failed at 1,000 invoices (error 546). Each call handles up to DAILY_BATCH clients (in
 * customer-id order, after the previous batch's last one), saves, and queues the next batch on the job queue
 * (private.daily_continue, inside this transaction: the next batch is queued only if this one is saved). The run's
 * job_runs row adds up the counts; the run is "finished" (and audited once) after the last batch.
 *
 * Runs inside the caller's transaction (RLS applies): a person's session ("Run it now": first batch straight away, the
 * rest in the background) or, on schedule, the business's earliest Admin (private.daily_job_actor).
 */
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { writeAudit } from "./audit.js";
import { generateDraft, unansweredReminders } from "./reminders.js";
import { businessContext, evaluateInvoices } from "./status.js";

/**
 * Gap report A8: an open promise is broken once today is past the promised date plus the grace days and the invoice still
 * owes money. It is saved as broken (with an audit entry); the status still follows the date and the grace days as
 * before (status "Broken promise", first in Priority), and raising the grace days opens it again (reopenPromisesForGrace). Nothing is sent: the next reminder is
 * still a draft for a person to approve. A promise kept in time was already closed when the payment came in.
 */
export async function markBrokenPromises(tx: Tx, businessId: string, actor: string, today: string, graceDays: number): Promise<number> {
  const { rows } = await tx.query<{ id: string; invoice_id: string; promised_date: string; invoice_number: string }>(
    `update public.promises pr set status = 'broken', closed_at = now()
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where pr.invoice_id = i.id and pr.business_id = $1 and i.business_id = $1 and pr.status = 'open'
        and i.lifecycle = 'open' and b.balance_minor > 0 and pr.promised_date + $2::int < $3::date
      returning pr.id, pr.invoice_id, pr.promised_date::text, i.invoice_number`, [businessId, graceDays, today]);
  for (const r of rows) {
    await writeAudit(tx, { businessId, actor, entity: "promise", entityId: r.id, action: "promise_broken",
      reason: `Not paid by ${r.promised_date} plus ${graceDays} grace day${graceDays === 1 ? "" : "s"}`,
      after: { invoice_id: r.invoice_id, invoice_number: r.invoice_number, promised_date: r.promised_date } });
  }
  return rows.length;
}

/**
 * More grace days (Settings → Promise grace) can put a saved broken promise back inside its grace period. It is then
 * open again, so the saved status keeps matching the date rule. Only the newest promise of an invoice that still owes
 * money, and only when no other promise is open. Fewer grace days need nothing here: the next daily check saves it.
 */
export async function reopenPromisesForGrace(tx: Tx, businessId: string, actor: string, graceDays: number): Promise<number> {
  const { rows } = await tx.query<{ id: string; invoice_id: string }>(
    `update public.promises pr set status = 'open', closed_at = null
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id, public.businesses bz
      where pr.invoice_id = i.id and pr.business_id = $1 and i.business_id = $1 and bz.id = $1 and pr.status = 'broken'
        and i.lifecycle = 'open' and b.balance_minor > 0
        and pr.promised_date + $2::int >= (now() at time zone bz.time_zone)::date
        and pr.created_at = (select max(created_at) from public.promises q where q.invoice_id = pr.invoice_id)
        and not exists (select 1 from public.promises q where q.invoice_id = pr.invoice_id and q.status = 'open')
      returning pr.id, pr.invoice_id`, [businessId, graceDays]);
  for (const r of rows) {
    await writeAudit(tx, { businessId, actor, entity: "promise", entityId: r.id, action: "promise_reopened",
      reason: `The promise grace changed to ${graceDays} day${graceDays === 1 ? "" : "s"}`, after: { invoice_id: r.invoice_id } });
  }
  return rows.length;
}

/** Escalation threshold when the business has none set (FR-19, AC-14). Admins change it in Settings ("Escalate after"). */
export const ESCALATE_AFTER = 3;
/** Clients per batch: about 0.6 s of CPU at ~60 ms per draft, well inside the Edge limit of 2 s. */
export const DAILY_BATCH = 10;
const batchSize = () => {
  const n = Number(process.env.DAILY_BATCH ?? DAILY_BATCH); // tests use a small batch to exercise the continuation
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : DAILY_BATCH;
};

export interface DailySummary {
  today: string; evaluated: number; ready_clients: number; drafted: number; escalated: number;
  skipped_open: number; skipped_other: number; failed: number; payments_stale: boolean;
  /** true while later batches are still to run (in the background) */
  continuing: boolean;
}
type Counts = Pick<DailySummary, "drafted" | "escalated" | "skipped_open" | "skipped_other" | "failed">;

export async function runDaily(tx: Tx, businessId: string, actor: string, trigger: "schedule" | "manual",
  cont?: { runId: string; after: string }): Promise<DailySummary & { run_id: string }> {
  // One batch per business at a time (audit V6-08): a second one (cron retry, "Run it now" twice) is told a run is going.
  const { rows: lock } = await tx.query<{ ok: boolean }>("select pg_try_advisory_xact_lock(hashtext('nochase_daily:' || $1::text)) as ok", [businessId]);
  if (!lock[0]!.ok) throw new ApiError(409, "already_running", "The daily check is already running for this business. Try again in a minute.");
  const via = trigger === "schedule" ? "Daily check (scheduled)" : "Daily check (run by a person)";
  const ctx = await businessContext(tx, businessId);
  const { rows: setting } = await tx.query<{ n: number | null }>("select escalation_after as n from public.businesses where id = $1", [businessId]);
  const escalateAfter = setting[0]?.n ?? ESCALATE_AFTER;

  let runId: string;
  let prev: Partial<DailySummary> = {};
  if (cont) {
    const { rows } = await tx.query<{ summary: Partial<DailySummary> }>(
      "select summary from public.job_runs where id = $1 and business_id = $2 and finished_at is null for update", [cont.runId, businessId]);
    if (!rows[0]) return { ...(await lastSummary(tx, cont.runId)), run_id: cont.runId }; // already finished: nothing to do
    runId = cont.runId;
    prev = rows[0].summary;
  } else {
    const { rows } = await tx.query<{ id: string }>(
      "insert into public.job_runs (business_id, kind, trigger, run_on, started_by) values ($1, 'daily', $2, $3, $4) returning id",
      [businessId, trigger, ctx.today, actor]);
    runId = rows[0]!.id;
  }

  // Gap report A8: promises past their date plus the grace days, on invoices still owing, are saved as broken (first batch only).
  if (!cont) await markBrokenPromises(tx, businessId, actor, ctx.today, ctx.settings.graceDays);
  const ev = await evaluateInvoices(tx, businessId, null, ctx);
  const readyIds = [...ev.entries()].filter(([, e]) => e.chase.allowed).map(([id]) => id);
  // Nothing ready is most often stale payment data (G9), or nothing overdue past the grace days.
  const paymentsStale = !ctx.paymentsFreshOn || (!readyIds.length && [...ev.values()].some((e) => e.chase.reason === "Payment data stale"));
  const { rows: all } = await tx.query<{ customer_id: string }>(
    "select distinct customer_id from public.invoices where business_id = $1 and id = any($2::uuid[]) order by customer_id", [businessId, readyIds]);
  const after = cont?.after ?? null;
  const pending = after ? all.filter((c) => c.customer_id > after) : all;
  const batch = pending.slice(0, batchSize());
  const more = pending.length > batch.length;

  const n: Counts = { drafted: 0, escalated: 0, skipped_open: 0, skipped_other: 0, failed: 0 };
  for (const { customer_id } of batch) {
    // One open reminder per client (V5-05): leave it for the person.
    const { rows: open } = await tx.query(
      "select 1 from public.reminders where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked', 'approved', 'queued', 'failed')", [businessId, customer_id]);
    if (open.length) { n.skipped_open += 1; continue; }

    // Escalation (D47): reminders sent since the last reply, payment or closed "call them" task.
    const esc = await unansweredReminders(tx, businessId, customer_id);
    if (esc.unanswered >= escalateAfter) {
      const { rowCount } = await tx.query(
        `insert into public.followup_tasks (business_id, customer_id, kind, note, due_date)
         values ($1, $2, 'needs_person', $3, $4)
         on conflict (business_id, customer_id, kind) where done_at is null and customer_id is not null do nothing`,
        [businessId, customer_id, `${esc.unanswered} reminders sent with no reply or payment: call or email them yourself before anything else is sent.`, ctx.today]);
      if (rowCount) {
        n.escalated += 1;
        await writeAudit(tx, { businessId, actor, entity: "customer", entityId: customer_id, action: "escalated_to_person", reason: via, after: { unanswered: esc.unanswered } });
      } else {
        n.skipped_open += 1;
      }
      continue;
    }

    try {
      await tx.query("savepoint daily_one");
      await generateDraft(tx, businessId, actor, customer_id, via);
      await tx.query("release savepoint daily_one");
      n.drafted += 1;
    } catch (e) {
      await tx.query("rollback to savepoint daily_one");
      if (e instanceof ApiError && e.statusCode === 409) n.skipped_other += 1; else n.failed += 1;
    }
  }

  const add = (k: keyof Counts) => (prev[k] ?? 0) + n[k];
  const s: DailySummary = {
    today: prev.today ?? ctx.today, evaluated: prev.evaluated ?? ev.size, ready_clients: prev.ready_clients ?? all.length,
    drafted: add("drafted"), escalated: add("escalated"), skipped_open: add("skipped_open"), skipped_other: add("skipped_other"), failed: add("failed"),
    payments_stale: prev.payments_stale ?? paymentsStale, continuing: more,
  };
  if (more) {
    await tx.query("update public.job_runs set summary = $2 where id = $1", [runId, JSON.stringify(s)]);
    await tx.query("select private.daily_continue($1, $2)", [runId, batch.at(-1)!.customer_id]);
  } else {
    await tx.query("update public.job_runs set finished_at = now(), summary = $2 where id = $1", [runId, JSON.stringify(s)]);
    await writeAudit(tx, { businessId, actor, entity: "job", entityId: runId, action: "daily_job_ran", reason: via, after: s as unknown as Record<string, unknown> });
  }
  return { ...s, run_id: runId };
}

async function lastSummary(tx: Tx, runId: string): Promise<DailySummary> {
  const { rows } = await tx.query<{ summary: DailySummary }>("select summary from public.job_runs where id = $1", [runId]);
  return { ...(rows[0]?.summary ?? ({} as DailySummary)), continuing: false };
}
