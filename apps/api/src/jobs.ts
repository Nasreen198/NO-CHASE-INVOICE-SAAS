import type { Db, Tx } from "./db.js";

/**
 * Background jobs on Supabase's pgmq queue (decision D42, replaces pg-boss / D5).
 * - Queue: `private.job_enqueue(name, payload)`, inside the user's request (role api_user). Only listed job names.
 * - Run: `runJobs` claims due jobs through `private.job_claim`, runs each handler, then `job_done` or `job_failed`.
 *   A failed job becomes visible again after its visibility timeout (a retry); after 3 attempts it is archived and
 *   recorded in `private.job_failures`. Nothing is lost.
 * - Who runs it: pg_cron calls POST /jobs/run every minute (Supabase); in local development `server.ts` polls.
 * The worker uses the API's own restricted login (nochase_api), which may only call those three functions.
 */
export type JobHandler = (payload: Record<string, unknown>, ctx: { msgId: string; attempt: number }) => Promise<void>;

export const HANDLERS: Record<string, JobHandler> = {
  // Proves the queue end to end (M1-T11). Real jobs arrive in M5 (sending) and M6 (daily run).
  noop: async () => undefined,
};

export async function enqueueJob(tx: Tx, name: string, payload: Record<string, unknown> = {}): Promise<string> {
  const { rows } = await tx.query<{ id: string }>("select private.job_enqueue($1, $2::jsonb)::text as id", [name, JSON.stringify(payload)]);
  return rows[0]!.id;
}

export interface RunResult { claimed: number; done: number; retry: number; failed: number }

export async function runJobs(db: Db, opts: { max?: number; visibilitySeconds?: number; handlers?: Record<string, JobHandler>; log?: (m: string) => void } = {}): Promise<RunResult> {
  const handlers = opts.handlers ?? HANDLERS;
  const log = opts.log ?? (() => undefined);
  const { rows } = await db.query<{ msg_id: string; read_ct: number; name: string; payload: Record<string, unknown> }>(
    "select msg_id::text, read_ct, name, payload from private.job_claim($1, $2)", [opts.max ?? 10, opts.visibilitySeconds ?? 60]);
  const out: RunResult = { claimed: rows.length, done: 0, retry: 0, failed: 0 };
  for (const job of rows) {
    try {
      const h = handlers[job.name];
      if (!h) throw new Error(`No handler for job type "${job.name}"`);
      await h(job.payload, { msgId: job.msg_id, attempt: job.read_ct });
      await db.query("select private.job_done($1::bigint)", [job.msg_id]);
      out.done += 1;
      log(`job ${job.name} ${job.msg_id} done`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const { rows: r } = await db.query<{ state: string }>("select private.job_failed($1::bigint, $2) as state", [job.msg_id, msg]);
      if (r[0]?.state === "failed") out.failed += 1; else out.retry += 1;
      log(`job ${job.name} ${job.msg_id} attempt ${job.read_ct} failed (${r[0]?.state}): ${msg}`);
    }
  }
  return out;
}
