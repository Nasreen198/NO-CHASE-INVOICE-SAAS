import { buildApp } from "./app.js";
import { createVerifier } from "./auth.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { startJobs } from "./jobs.js";

const config = loadConfig();
const db = createPool(config.databaseUrl);
const jobs = config.startJobs ? await startJobs(config.databaseUrl, (m) => console.log(m)) : undefined;

const app = buildApp({
  db,
  verify: createVerifier(config.supabaseUrl),
  corsOrigins: config.corsOrigins,
  enqueueNoop: jobs?.enqueueNoop,
});

const shutdown = async () => {
  await app.close();
  await jobs?.stop();
  await db.end();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

await app.listen({ port: config.port, host: "0.0.0.0" });
