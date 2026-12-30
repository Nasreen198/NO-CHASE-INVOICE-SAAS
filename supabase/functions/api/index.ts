/**
 * The NoChase API as one Supabase Edge Function (Milestone 4b, decision D42).
 * The Fastify app from apps/api/src runs unchanged (copied to ./_app by scripts/prepare-edge.mjs) and listens like a
 * normal server; the Edge Runtime routes requests to it. (`app.inject` loses response bodies on the Deno version the
 * Edge Runtime uses, found on the first deploy, so it is not used.) URL: https://<ref>.supabase.co/functions/v1/api/<route>
 *
 * Function secrets (`supabase secrets set`, never in git):
 *   DATABASE_URL     the restricted nochase_api login (D17) through the TRANSACTION pooler (port 6543)
 *   CORS_ORIGINS     the web app's public address(es), comma-separated
 *   JOBS_SECRET      shared with pg_cron through Vault (nochase_jobs_secret) for POST /jobs/run
 *   CLIENT_IP_HEADER cf-connecting-ip (set by Cloudflare in front of Supabase; callers can't forge it)
 *   FLAGCORE_SDK_KEY, FLAGCORE_BASE_URL  feature flags (optional; without both, every feature is on, as before)
 * SUPABASE_URL is provided by Supabase.
 */
import { buildApp } from "./_app/app.ts";
import { createVerifier } from "./_app/auth.ts";
import { createPool } from "./_app/db.ts";
import { emailConfigFromEnv } from "./_app/email.ts";
import { aiConfigFromEnv } from "./_app/ai.ts";
import { mailConfigFromEnv } from "./_app/mail.ts";
import { whatsappConfigFromEnv } from "./_app/whatsapp.ts";
import { accountingConfigFromEnv } from "./_app/accounting.ts";
import { withPushFromEnv } from "./_app/accounting-push.ts";
// @ts-types="./_app/flagcore-sdk/index.d.ts"
import { createFlagCoreClient } from "./_app/flagcore-sdk/index.js";

const env = (k: string) => Deno.env.get(k) ?? "";
const port = Number(env("PORT") || 8000);
// Small pool per worker (the pooler does the real pooling); 25 s to connect, because a cold worker's first
// pooler connection can be slow (M4b test: intermittent 503s at the old 10 s limit).
const db = createPool(env("DATABASE_URL"), 2, 25_000);

// Rate limits need the caller's real IP. Supabase's edge sets cf-connecting-ip (Cloudflare; callers can't forge it).
// Without a header every caller would share one bucket (audit V4b-04b), so this is the default.
const clientIpHeader = (env("CLIENT_IP_HEADER") || "cf-connecting-ip").toLowerCase();

// FlagCore (feature flags): off without both settings. The SDK asks nothing until the first check, so the job tick,
// which wakes a worker every minute, never calls FlagCore. Users are shown there by their random Supabase ID only.
const [sdkKey, baseUrl] = [env("FLAGCORE_SDK_KEY"), env("FLAGCORE_BASE_URL")];
const flags = sdkKey && baseUrl ? createFlagCoreClient({ sdkKey, baseUrl, shareUserIds: true }) : undefined;

const app = await buildApp({
  db,
  verify: createVerifier(env("SUPABASE_URL").replace(/\/$/, "")),
  corsOrigins: env("CORS_ORIGINS").split(",").map((s) => s.trim()).filter(Boolean),
  clientIpHeader,
  jobsSecret: env("JOBS_SECRET") || undefined,
  email: emailConfigFromEnv((k) => Deno.env.get(k)), // RESEND_API_KEY, EMAIL_ALLOWLIST, EMAIL_FROM_ADDRESS, DAILY_EMAIL_LIMIT
  ai: aiConfigFromEnv((k) => Deno.env.get(k)), // OPENROUTER_API_KEY, OPENROUTER_MODEL (AI help is off without them)
  // WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_APP_SECRET, WHATSAPP_VERIFY_TOKEN, WHATSAPP_ALLOWLIST, WHATSAPP_TEMPLATE_REMINDER (WhatsApp is off without them)
  whatsapp: whatsappConfigFromEnv((k) => Deno.env.get(k)),
  mail: mailConfigFromEnv((k) => Deno.env.get(k)), // COMPOSIO_API_KEY, COMPOSIO_GMAIL_AUTH_CONFIG_ID, COMPOSIO_WEBHOOK_SECRET, WEB_APP_URL (email is off without them)
  // M12: push to Xero only with ACCOUNTING_PUSH_ENABLED=true and COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID (both unset by default)
  accounting: withPushFromEnv(accountingConfigFromEnv((k) => Deno.env.get(k)), (k) => Deno.env.get(k)), // COMPOSIO_API_KEY, COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID, COMPOSIO_XERO_AUTH_CONFIG_ID, WEB_APP_URL (each tool is offered only when its setting is there)
  flags,
  stripPrefix: /^\/(functions\/v1\/)?api(?=\/|\?|$)/,
});

// D17 guard, as in server.ts: never serve if the database login could bypass row-level security. Checked on the
// first request (and re-tried until it succeeds), so a slow cold-start connection can't crash the worker (V4b-10).
let guard: Promise<boolean> | undefined;
const loginIsSafe = () => (guard ??= db.query<{ bypass: boolean; superuser: boolean }>(
  "select r.rolbypassrls as bypass, r.rolsuper as superuser from pg_roles r where r.rolname = current_user",
).then(({ rows }) => {
  const ok = !(rows[0]?.bypass || rows[0]?.superuser);
  if (!ok) console.error("DATABASE_URL can bypass row-level security: use the restricted nochase_api login (D17). Refusing requests.");
  return ok;
}, (err) => { guard = undefined; throw err; }));
app.addHook("onRequest", async (_req, reply) => {
  let ok: boolean;
  try { ok = await loginIsSafe(); } catch { return reply.status(503).send({ code: "unavailable", message: "Starting up. Try again shortly.", details: null }); }
  if (!ok) return reply.status(503).send({ code: "misconfigured", message: "Service misconfigured.", details: null });
});
await app.listen({ port, host: "0.0.0.0" });
