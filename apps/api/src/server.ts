import { buildApp } from "./app.js";
import { createVerifier } from "./auth.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { startJobs } from "./jobs.js";
import { ApiError } from "./errors.js";

const config = loadConfig();
const db = createPool(config.databaseUrl);
let jobs: Awaited<ReturnType<typeof startJobs>> | undefined;
let stopping = false;

const app = await buildApp({
  db,
  verify: createVerifier(config.supabaseUrl),
  corsOrigins: config.corsOrigins,
  clientIpHeader: config.clientIpHeader,
  enqueueNoop: async () => {
    if (!jobs) throw new ApiError(503, "jobs_off", "Background jobs are starting. Try again shortly.");
    return jobs.enqueueNoop();
  },
});

// Listen FIRST, so a job-queue problem can never keep the API (and /health) down (finding V1-19).
await app.listen({ port: config.port, host: config.host });

// Then start background jobs, retrying with back-off.
if (config.startJobs) {
  (async () => {
    for (let attempt = 1; !jobs && !stopping; attempt++) {
      try {
        jobs = await startJobs(config.databaseUrl, (m) => app.log.info(m));
        app.log.info("background jobs started");
      } catch (err) {
        const wait = Math.min(60_000, 2_000 * attempt);
        app.log.error({ err }, `background jobs failed to start (attempt ${attempt}); retrying in ${wait / 1000}s`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }
  })();
}

const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  app.log.info(`${signal} received: shutting down`);
  const force = setTimeout(() => process.exit(1), 15_000);
  force.unref();
  for (const step of [() => app.close(), () => jobs?.stop(), () => db.end()]) {
    try {
      await step();
    } catch (err) {
      app.log.error({ err }, "shutdown step failed");
    }
  }
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
