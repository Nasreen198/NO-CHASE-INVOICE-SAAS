import { withTransaction, withUser, type Db, type Tx } from "./db.js";
import { runDaily } from "./daily.js";
import { ApiError } from "./errors.js";
import { fetchOpenErApi, type RatesFetcher } from "./fx.js";

/**
 * Background jobs on Supabase's pgmq queue (decision D42, replaces pg-boss / D5).
 * - Queue: `private.job_enqueue(name, payload)` inside the user's request (role api_user). Only listed job names;
 *   the database stamps the user's business_id on every job (audit V4b-06).
 * - Run: `runJobs` claims ONE due job at a time (`private.job_claim`), runs its handler, then `job_done`/`job_failed`.
 *   A failed job becomes visible again after its visibility timeout (a retry); after 3 attempts it is recorded in
 *   `private.job_failures`. A job whose worker died is retired the same way on the next claim (V4b-02).
 * - DELIVERY IS AT-LEAST-ONCE (V4b-01): a job can run again if the worker stops after the handler but before
 *   `job_done`. Every handler must be idempotent; sending (M5) must check its own unique "sent" record first.
 * - Who runs it: pg_cron calls POST /jobs/run every minute (Supabase); in local development `server.ts` polls.
 * The worker uses the API's own restricted login (nochase_api), which may only call those job functions.
 */
export interface JobContext { msgId: string; attempt: number; businessId: string | null; db: Db }
export type JobHandler = (payload: Record<string, unknown>, ctx: JobContext) => Promise<void>;

export const HANDLERS: Record<string, JobHandler> = {
  // Proves the queue end to end (M1-T11). Real jobs arrive in M5 (sending) and M6 (daily run).
  noop: async () => undefined,
  // FR-19: the daily job for one business, acting as its earliest Admin so row-level security applies as for a person.
  // It prepares drafts and escalation tasks only; it never sends (AT-JOB-01).
  daily: async (_payload, ctx) => {
    if (!ctx.businessId) throw new Error("daily job without a business");
    const { rows } = await ctx.db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [ctx.businessId]);
    const actor = rows[0]?.actor;
    // No Admin (shouldn't happen): fail, so it is retried and then recorded in job_failures (shown to NoChase staff).
    if (!actor) throw new Error("daily job: the business has no Admin");
    // A later batch of a run (queued by the previous batch) carries run_id and after; its trigger stays the run's own.
    const runId = typeof _payload.run_id === "string" ? _payload.run_id : null;
    const after = typeof _payload.after === "string" ? _payload.after : null;
    const cont = runId && after ? { runId, after } : undefined;
    try {
      const trigger = _payload.trigger === "manual" ? "manual" : "schedule";
      await withUser(ctx.db, { sub: actor, role: "authenticated" }, async (tx) => {
        // M11: the books first. While this business's accounting sync runs, the check waits (retried later, V11-A6).
        const { rowCount } = await tx.query("select 1 from public.sync_runs where business_id = $1 and status = 'running' and started_at > now() - interval '30 minutes'", [ctx.businessId]);
        if (rowCount) throw new Error("waiting for the accounting sync to finish");
        return runDaily(tx, ctx.businessId!, actor, trigger, cont);
      });
    } catch (e) {
      // Another run for this business is going right now (e.g. "Run it now"): it does the same work, so this one is done.
      // Not for a later batch: the other run may be past these clients already, and nothing else would finish this run. It stays in
      // the queue and is tried again after its visibility timeout, when the other batch (seconds long) is over (M13-76).
      if (!cont && e instanceof ApiError && e.code === "already_running") return;
      throw e;
    }
  },
};

/**
 * M8 (D57): the daily exchange-rates job (no business). Fetches once and saves through private.fx_save (upsert,
 * so a repeat changes nothing). A bad or missing answer fails the job; the dashboard then keeps the last good rates.
 */
export function makeFxRefresh(fetchRates: RatesFetcher): JobHandler {
  return async (_payload, ctx) => {
    const r = await fetchRates();
    await q(ctx.db, "select private.fx_save($1::date, $2::jsonb, $3)", [r.day, JSON.stringify(r.rates), r.source]);
  };
}
HANDLERS.fx_refresh = makeFxRefresh(fetchOpenErApi);

export async function enqueueJob(tx: Tx, name: string, payload: Record<string, unknown> = {}): Promise<string> {
  const { rows } = await tx.query<{ id: string }>("select private.job_enqueue($1, $2::jsonb)::text as id", [name, JSON.stringify(payload)]);
  return rows[0]!.id;
}

/** One statement in its own short transaction with a time limit (the worker runs outside withUser; V4b-07). */
async function q<T extends Record<string, unknown>>(db: Db, sql: string, params: unknown[]): Promise<T[]> {
  return withTransaction(db, { sql: "select set_config('statement_timeout', '15s', true)" },
    async (c) => (await c.query<T>(sql, params)).rows);
}

export interface RunResult { claimed: number; done: number; retry: number; failed: number }

export async function runJobs(db: Db, opts: { max?: number; visibilitySeconds?: number; handlers?: Record<string, JobHandler>; log?: (m: string) => void } = {}): Promise<RunResult> {
  const handlers = opts.handlers ?? HANDLERS;
  const log = opts.log ?? (() => undefined);
  const max = Math.max(1, Math.min(opts.max ?? 10, 50));
  const out: RunResult = { claimed: 0, done: 0, retry: 0, failed: 0 };
  for (let i = 0; i < max; i++) {
    // One job per claim, so each job's visibility timeout covers only its own run (V4b-01).
    const [job] = await q<{ msg_id: string; read_ct: number; name: string; payload: Record<string, unknown> }>(db,
      "select msg_id::text, read_ct, name, payload from private.job_claim(1, $1)", [opts.visibilitySeconds ?? 300]); // longer than a sync (V11-A6)
    if (!job) break;
    out.claimed += 1;
    const businessId = typeof job.payload.business_id === "string" ? job.payload.business_id : null;
    try {
      const h = handlers[job.name];
      if (!h) throw new Error(`No handler for job type "${job.name}"`);
      await h(job.payload, { msgId: job.msg_id, attempt: job.read_ct, businessId, db });
      await q(db, "select private.job_done($1::bigint)", [job.msg_id]);
      out.done += 1;
      log(`job ${job.name} ${job.msg_id} done`);
      // A daily-check batch uses most of a request's CPU allowance: one per request; the next tick takes the next one.
      // An accounting sync (M11) reads the books for a while: also one per request.
      if (job.name === "daily" || job.name === "accounting_sync" || job.name === "accounting_push") break;
    } catch (err) {
      // Only the error's first line is kept: handlers must not put customer data in error messages (V4b-05).
      const msg = (err instanceof Error ? err.message : String(err)).split("\n")[0]!.slice(0, 300);
      const [r] = await q<{ state: string }>(db, "select private.job_failed($1::bigint, $2) as state", [job.msg_id, msg]);
      if (r?.state === "failed") out.failed += 1; else out.retry += 1;
      log(`job ${job.name} ${job.msg_id} attempt ${job.read_ct} failed (${r?.state}): ${msg}`);
    }
  }
  return out;
}
