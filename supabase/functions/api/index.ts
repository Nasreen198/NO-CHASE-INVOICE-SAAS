/**
 * The NoChase API as one Supabase Edge Function (Milestone 4b, decision D42).
 * The Fastify app from apps/api/src runs unchanged (copied to ./_app by scripts/prepare-edge.mjs); each request is
 * handed to it with `app.inject`. URL: https://<ref>.supabase.co/functions/v1/api/<route>
 *
 * Function secrets (`supabase secrets set`, never in git):
 *   DATABASE_URL     the restricted nochase_api login (D17) through the TRANSACTION pooler (port 6543)
 *   CORS_ORIGINS     the web app's public address(es), comma-separated
 *   JOBS_SECRET      shared with pg_cron through Vault (nochase_jobs_secret) for POST /jobs/run
 *   CLIENT_IP_HEADER the header Supabase's edge sets with the caller's IP (for per-client rate limits)
 * SUPABASE_URL is provided by Supabase.
 */
import { buildApp } from "./_app/app.ts";
import { createVerifier } from "./_app/auth.ts";
import { createPool } from "./_app/db.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const db = createPool(env("DATABASE_URL"), 2); // small pool per worker; the pooler does the real pooling

const app = await buildApp({
  db,
  verify: createVerifier(env("SUPABASE_URL").replace(/\/$/, "")),
  corsOrigins: env("CORS_ORIGINS").split(",").map((s) => s.trim()).filter(Boolean),
  clientIpHeader: env("CLIENT_IP_HEADER").toLowerCase() || undefined,
  jobsSecret: env("JOBS_SECRET") || undefined,
});
await app.ready();

// D17 guard, as in server.ts: refuse to serve if the database login could bypass row-level security.
const { rows } = await db.query<{ bypass: boolean; superuser: boolean }>(
  "select r.rolbypassrls as bypass, r.rolsuper as superuser from pg_roles r where r.rolname = current_user");
const unsafe = !!(rows[0]?.bypass || rows[0]?.superuser);
if (unsafe) console.error("DATABASE_URL can bypass row-level security: use the restricted nochase_api login (D17). Refusing requests.");

const PREFIX = /^\/(functions\/v1\/)?api(?=\/|$)/;

export async function handle(req: Request): Promise<Response> {
  if (unsafe) return Response.json({ code: "misconfigured", message: "Service misconfigured.", details: null }, { status: 503 });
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
  return new Response(r.rawPayload.length ? new Uint8Array(r.rawPayload) : null, { status: r.statusCode, headers: out });
}

Deno.serve(handle);
