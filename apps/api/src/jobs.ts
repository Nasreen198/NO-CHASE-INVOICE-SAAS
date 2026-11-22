import { PgBoss } from "pg-boss";
import { sslFor } from "./db.js";

/**
 * Background jobs with pg-boss (decision D5, pending Razeen's sign-off).
 * Jobs are stored in Postgres, run once, retry on failure, and survive the free server sleeping.
 * Milestone 1 only proves the queue works with a no-op job; the daily job arrives in Milestone 6.
 */
export async function startJobs(databaseUrl: string, log: (msg: string) => void) {
  // Same TLS rules as the API (src/db.ts). Use the Supabase session pooler (port 5432) in the cloud.
  const boss = new PgBoss({
    connectionString: databaseUrl.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, ""),
    ssl: sslFor(databaseUrl),
    max: 3,
    schema: "pgboss",
  });
  boss.on("error", (err: Error) => log(`pg-boss error: ${err.message}`));
  await boss.start();
  await boss.createQueue("noop");
  const done: string[] = [];
  await boss.work("noop", async (jobs) => {
    for (const job of jobs) {
      done.push(job.id);
      if (done.length > 100) done.shift(); // keep memory bounded
      log(`noop job ${job.id} done`);
    }
  });
  return {
    boss,
    completed: done,
    enqueueNoop: () => boss.send("noop", { at: new Date().toISOString() }),
    stop: () => boss.stop({ graceful: true }),
  };
}
