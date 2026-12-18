import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

describe("M15 morning-only books sync", () => {
  const backoff = read("supabase/migrations/20261218000400_m15_sync_backoff.sql");
  const migration = read("supabase/migrations/20261218000500_m15_morning_sync_only.sql");

  it("keeps sync history and checks every active queue row in the legacy back-off path", () => {
    expect(backoff).not.toMatch(/delete\s+from\s+public\.sync_runs/i);
    expect(backoff).not.toMatch(/read_ct\s*=\s*0/i);
    expect(backoff).toContain("'24 hours'");
  });

  it("removes the extra hourly cron and keeps invoice sync ahead of the daily check", () => {
    expect(migration).toMatch(/cron\.job[\s\S]+jobname\s+in\s*\('nochase-books-sync',\s*'nochase-daily'\)/i);
    expect(migration).toMatch(/cron\.unschedule\(scheduled\.jobid\)/i);
    expect(migration.indexOf("'name', 'accounting_sync'")).toBeGreaterThan(-1);
    expect(migration.indexOf("'name', 'accounting_sync'")).toBeLessThan(migration.indexOf("'name', 'daily'"));
    expect(migration).toContain("'24 hours'");
    expect(migration).toContain("'running'");
    expect(migration).toContain("q.message->>'name' = 'accounting_sync'");
    expect(migration).not.toMatch(/read_ct\s*=\s*0/i);
    expect(migration).toContain("r.status = 'running'");
    expect(migration).toContain("latest.status = 'failed'");
    expect(migration).toContain("date_trunc('day', now() at time zone 'UTC') + interval '90 minutes'");
    expect(migration).not.toMatch(/cron\.schedule\s*\(\s*'nochase-books-sync'/i);
    expect(migration).toContain("command like '%private.enqueue_daily_jobs%'");
    expect(migration).toContain("command like '%private.enqueue_auto_sync%'");
    expect(migration).toContain("cron.schedule('nochase-daily', '30 1 * * *'");
    expect(migration).toContain("pg_advisory_xact_lock(hashtextextended");
    expect(migration).toContain("create or replace function private.enqueue_auto_sync()");
    expect(migration).toContain("return 0;");
  });

  it("does not enqueue a sync after an invoice push and keeps manual sync visible", () => {
    const push = read("apps/api/src/invoice-push.ts");
    const accounting = read("apps/web/src/components/Accounting.tsx");
    const xero = read("apps/web/src/pages/Xero.tsx").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
    expect(push).not.toContain("queueSyncSoon");
    expect(push).not.toContain("'name', 'accounting_sync'");
    expect(accounting).toContain("Synced every morning and on Sync now.");
    expect(accounting).not.toMatch(/every hour|15 minutes/i);
    expect(xero).toContain("Every morning, before the daily check");
    expect(xero).toContain("Sync now");
    const sync = read("apps/api/src/accounting-sync.ts");
    expect(sync).toContain('e.code === "accounting_unavailable") return;');
    expect(sync).not.toMatch(/ctx\.attempt\s*>=\s*2/);
    expect(sync).toContain("payments_recorded");
    expect(read("apps/api/src/accounting.ts")).toContain("XERO_LIST_PAYMENTS");
  });

  it("archives only visible legacy auto sync jobs after the hourly cron is gone", () => {
    const cleanup = read("supabase/migrations/20261218000600_m15_archive_legacy_auto_sync.sql");
    expect(cleanup).toContain("jobname = 'nochase-books-sync'");
    expect(cleanup).toContain("command like '%private.enqueue_auto_sync%'");
    expect(cleanup).toContain("jobname = 'nochase-daily' and schedule = '30 1 * * *'");
    expect(cleanup).toContain("q.message->>'name' = 'accounting_sync'");
    expect(cleanup).toContain("q.message->'payload'->>'trigger' = 'auto'");
    expect(cleanup).toContain("q.vt <= now()");
    expect(cleanup).toContain("for update of q skip locked");
    expect(cleanup).toContain("r.status = 'running'");
    expect(cleanup).toContain("d.status = 'running'");
    expect(cleanup).toContain("pgmq.archive('nochase_jobs', v_job.msg_id)");
    expect(cleanup).not.toMatch(/delete\s+from\s+pgmq\.q_nochase_jobs/i);
    expect(cleanup).not.toMatch(/delete\s+from\s+(public\.)?sync_runs/i);
  });
});
