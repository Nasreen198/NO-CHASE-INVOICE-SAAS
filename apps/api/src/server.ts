import { createFlagCoreClient } from "flagcore-sdk";
import { buildApp } from "./app.js";
import { createVerifier } from "./auth.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { safeErr } from "./errors.js";
import { runJobs } from "./jobs.js";
import { emailConfigFromEnv } from "./email.js";
import { aiConfigFromEnv } from "./ai.js";
import { mailConfigFromEnv } from "./mail.js";
import { whatsappConfigFromEnv } from "./whatsapp.js";
import { accountingConfigFromEnv } from "./accounting.js";
import { withPushFromEnv } from "./accounting-push.js";

const config = loadConfig();
const db = createPool(config.databaseUrl);
// FlagCore (feature flags): off without both settings. Only here, never in app.ts: the SDK needs a server that keeps
// running, and the Edge Function (which doesn't load this file) has none.
const { FLAGCORE_SDK_KEY: sdkKey, FLAGCORE_BASE_URL: baseUrl } = process.env;
const flags = sdkKey && baseUrl ? createFlagCoreClient({ sdkKey, baseUrl }) : undefined;
let stopping = false;
let poller: ReturnType<typeof setInterval> | undefined;
let running: Promise<unknown> | undefined;

const app = await buildApp({
  db,
  verify: createVerifier(config.supabaseUrl),
  corsOrigins: config.corsOrigins,
  clientIpHeader: config.clientIpHeader,
  jobsSecret: process.env.JOBS_SECRET || undefined,
  email: emailConfigFromEnv((k) => process.env[k]),
  ai: aiConfigFromEnv((k) => process.env[k]), // OPENROUTER_API_KEY, OPENROUTER_MODEL
  // WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, WHATSAPP_ALLOWLIST, WHATSAPP_TEMPLATE_REMINDER (WhatsApp is off without them)
  whatsapp: whatsappConfigFromEnv((k) => process.env[k]),
  mail: mailConfigFromEnv((k) => process.env[k]), // COMPOSIO_API_KEY, COMPOSIO_GMAIL_AUTH_CONFIG_ID, COMPOSIO_WEBHOOK_SECRET, WEB_APP_URL
  // M12: push to Xero only with ACCOUNTING_PUSH_ENABLED=true and COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID (both unset by default)
  accounting: withPushFromEnv(accountingConfigFromEnv((k) => process.env[k]), (k) => process.env[k]), // COMPOSIO_API_KEY, COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID, COMPOSIO_XERO_AUTH_CONFIG_ID, WEB_APP_URL (each tool is offered only when its setting is there)
  flags,
});

// D17 guard: the API's own database login must not be able to bypass row-level security.
try {
  const { rows } = await db.query<{ bypass: boolean; superuser: boolean; user: string }>(
    "select r.rolbypassrls as bypass, r.rolsuper as superuser, current_user as user from pg_roles r where r.rolname = current_user",
  );
  const me = rows[0];
  if (me && (me.bypass || me.superuser)) {
    app.log.error(`DATABASE_URL logs in as "${me.user}", which can bypass row-level security. Use the restricted nochase_api login (decision D17).`);
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_OWNER_DB_LOGIN !== "true") process.exit(1);
  } else if (me) {
    app.log.info(`API database login: ${me.user} (restricted)`);
  }
} catch (err) {
  app.log.error({ error: safeErr(err) }, "could not check the API database login");
}

// Listen FIRST, so a job-queue problem can never keep the API (and /health) down (finding V1-19).
await app.listen({ port: config.port, host: config.host });

// Background jobs (D42): on Supabase, pg_cron calls POST /jobs/run every minute. When this Node server runs
// (local development, or Render until the switch), it polls the queue itself so queued jobs still run.
if (config.startJobs) {
  let busy = false;
  poller = setInterval(() => {
    if (busy || stopping) return;
    busy = true;
    running = runJobs(db, { log: (m) => app.log.info(m) })
      .catch((err) => app.log.error({ error: safeErr(err) }, "job run failed"))
      .finally(() => { busy = false; running = undefined; });
  }, 30_000);
}

const shutdown = async (signal: string) => {
  if (stopping) return;
  stopping = true;
  app.log.info(`${signal} received: shutting down`);
  const force = setTimeout(() => process.exit(1), 15_000);
  force.unref();
  if (poller) clearInterval(poller);
  flags?.close();
  await running; // let an in-flight job finish before the pool closes (audit V4b-07)
  for (const step of [() => app.close(), () => db.end()]) {
    try {
      await step();
    } catch (err) {
      app.log.error({ error: safeErr(err) }, "shutdown step failed");
    }
  }
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
