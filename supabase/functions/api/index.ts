/**
 * SPIKE (2026-11-25), not in production: the NoChase API as one Supabase Edge Function.
 * The existing Fastify app runs unchanged; each incoming request is handed to it with `app.inject`
 * (no network server inside the function). URL: https://<ref>.supabase.co/functions/v1/api/<route>
 *
 * Secrets (set with `supabase secrets set`, never in git): DATABASE_URL = the restricted nochase_api login
 * (decision D17) through the TRANSACTION pooler (port 6543); CORS_ORIGINS. SUPABASE_URL is provided by Supabase.
 * Background jobs (pg-boss) don't run here: they would move to pg_cron + Supabase Queues.
 */
import { buildApp } from "../../../apps/api/src/app.ts";
import { createVerifier } from "../../../apps/api/src/auth.ts";
import { createPool } from "../../../apps/api/src/db.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
// One small pool per worker: Edge workers are many and short-lived; the pooler does the real pooling.
const db = createPool(env("DATABASE_URL"), 2);
const app = await buildApp({
  db,
  verify: createVerifier(supabaseUrl),
  corsOrigins: env("CORS_ORIGINS").split(",").map((s) => s.trim()).filter(Boolean),
  clientIpHeader: env("CLIENT_IP_HEADER") || undefined, // OPEN: which header Supabase's edge sets for the client IP
});
await app.ready();

const PREFIX = /^\/(functions\/v1\/)?api(?=\/|$)/;

Deno.serve(async (req: Request) => {
  const u = new URL(req.url);
  const path = (u.pathname.replace(PREFIX, "") || "/") + u.search;
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await req.text();
  const r = await app.inject({ method: req.method as "GET", url: path, headers, payload: body });
  const out = new Headers();
  for (const [k, v] of Object.entries(r.headers)) {
    if (v === undefined || k === "content-length" || k === "transfer-encoding" || k === "connection") continue;
    for (const one of Array.isArray(v) ? v : [String(v)]) out.append(k, one);
  }
  return new Response(r.rawPayload.length ? r.rawPayload : null, { status: r.statusCode, headers: out });
});
