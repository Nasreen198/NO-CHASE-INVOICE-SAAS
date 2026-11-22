import { PgBoss } from "pg-boss";

/**
 * Background jobs with pg-boss (decision D5, pending Razeen's sign-off).
 * Jobs are stored in Postgres, run once, retry on failure, and survive the free server sleeping.
 * Milestone 1 only proves the queue works with a no-op job; the daily job arrives in Milestone 6.
 */
export async function startJobs(databaseUrl: string, log: (msg: string) => void) {
  const boss = new PgBoss({ connectionString: databaseUrl, schema: "pgboss" });
  boss.on("error", (err: Error) => log(`pg-boss error: ${err.message}`));
  await boss.start();
  await boss.createQueue("noop");
  const done: string[] = [];
  await boss.work("noop", async (jobs) => {
    for (const job of jobs) {
      done.push(job.id);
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
