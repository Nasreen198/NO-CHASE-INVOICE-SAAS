/**
 * Test helpers. Tests run against a Supabase project used ONLY for tests:
 *   - preferred (no Docker): a free cloud project "nochase-test", configured in apps/api/.env.test
 *     (copy apps/api/env.test.example; that file is git-ignored and holds the test project's keys);
 *   - alternative: the local Docker stack (`npx supabase start`) when no .env.test exists.
 * Guards: the test project must be named explicitly and must not be the demo project.
 * These helpers create users and data, so never point them at a project with real data.
 */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { createPool } from "../src/db.js";

export interface LocalStack {
  apiUrl: string;
  /** Owner connection: seeding and inspection only. */
  dbUrl: string;
  /** Restricted nochase_api login used by the API under test (decision D17). Falls back to the owner URL if not configured. */
  apiDbUrl: string;
  apiLoginConfigured: boolean;
  anonKey: string;
  serviceKey: string;
}

let cached: LocalStack | undefined;

function fromEnvFile(): LocalStack | undefined {
  const file = resolve(import.meta.dirname, "../.env.test");
  if (!existsSync(file)) return undefined;
  // process.loadEnvFile is missing on older Deno (e.g. 2.1, the Edge Runtime's version): read the file by hand there.
  if (typeof process.loadEnvFile === "function") process.loadEnvFile(file);
  else for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }

  const e = process.env;
  const ref = e.TEST_PROJECT_REF ?? "";
  const apiUrl = (e.TEST_SUPABASE_URL ?? "").replace(/\/$/, "");
  if (e.TEST_DATA_ALLOWED !== "yes") throw new Error("Set TEST_DATA_ALLOWED=yes in .env.test to confirm this is a test-only project");
  if (!ref || !apiUrl.includes(ref)) throw new Error("TEST_SUPABASE_URL must contain TEST_PROJECT_REF");
  if (e.DEMO_PROJECT_REF && e.DEMO_PROJECT_REF === ref) throw new Error("Refusing to run tests against the demo project");
  for (const k of ["TEST_DATABASE_URL", "TEST_ANON_KEY", "TEST_SERVICE_ROLE_KEY"]) {
    if (!e[k]) throw new Error(`Missing ${k} in .env.test`);
  }
  if (!e.TEST_DATABASE_URL!.includes(ref)) throw new Error("TEST_DATABASE_URL must belong to the test project");
  const apiDb = e.TEST_API_DATABASE_URL;
  if (apiDb && !apiDb.includes(ref)) throw new Error("TEST_API_DATABASE_URL must belong to the test project");
  return { apiUrl, dbUrl: e.TEST_DATABASE_URL!, apiDbUrl: apiDb ?? e.TEST_DATABASE_URL!, apiLoginConfigured: !!apiDb,
           anonKey: e.TEST_ANON_KEY!, serviceKey: e.TEST_SERVICE_ROLE_KEY! };
}

function fromDocker(): LocalStack {
  const root = resolve(import.meta.dirname, "../../..");
  const out = execSync("npx supabase status -o json", { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const s = JSON.parse(out.slice(out.indexOf("{"))) as Record<string, string>;
  const apiUrl = s.API_URL ?? "";
  if (!apiUrl.includes("127.0.0.1") && !apiUrl.includes("localhost")) throw new Error("Refusing: Docker stack is not local");
  return { apiUrl, dbUrl: s.DB_URL ?? "", apiDbUrl: s.DB_URL ?? "", apiLoginConfigured: false,
           anonKey: s.ANON_KEY ?? s.PUBLISHABLE_KEY ?? "", serviceKey: s.SERVICE_ROLE_KEY ?? s.SECRET_KEY ?? "" };
}

export function localStack(): LocalStack {
  cached ??= fromEnvFile() ?? fromDocker();
  return cached;
}

/** Same TLS rules as the app (see src/db.ts). */
export function poolFor(url: string, max = 3): pg.Pool {
  return createPool(url, max);
}

export const runId = randomUUID().slice(0, 8);

/** Creates a confirmed user through the Auth admin API and returns a real access token (ES256, JWKS). */
/** fetch with a few retries for passing failures (network errors, 429, 5xx) on the shared remote test project. */
async function fetchRetry(url: string, init: RequestInit, tries = 4): Promise<Response> {
  for (let k = 1; ; k++) {
    try {
      const r = await fetch(url, init);
      if ((r.status === 429 || r.status >= 500) && k < tries) { await new Promise((res) => setTimeout(res, 500 * k * k)); continue; }
      return r;
    } catch (e) {
      if (k >= tries) throw e;
      await new Promise((res) => setTimeout(res, 500 * k * k));
    }
  }
}

export async function createUser(label: string): Promise<{ id: string; email: string; token: string; password: string }> {
  const st = localStack();
  const email = `${label}-${runId}@example.com`;
  const password = `pw-${randomUUID()}`;
  const admin = await fetchRetry(`${st.apiUrl}/auth/v1/admin/users`, {
    method: "POST",
    // New-style secret keys (sb_secret_...) go only in `apikey`; legacy service_role JWTs also as Bearer.
    headers: {
      apikey: st.serviceKey,
      ...(st.serviceKey.startsWith("sb_") ? {} : { Authorization: `Bearer ${st.serviceKey}` }),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!admin.ok) throw new Error(`create user failed: ${admin.status} ${await admin.text()}`);
  const { id } = (await admin.json()) as { id: string };
  const login = await fetchRetry(`${st.apiUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: st.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error(`login failed: ${login.status} ${await login.text()}`);
  const { access_token } = (await login.json()) as { access_token: string };
  return { id, email, token: access_token, password }; // password: test-only, for the browser tests (e2e)
}

/** Owner connection (bypasses RLS) for seeding and inspection only. */
export function ownerPool(): pg.Pool {
  return poolFor(localStack().dbUrl);
}

/** Run a query as the browser would: role `authenticated` with the user's claims. */
export async function asBrowser<T extends pg.QueryResultRow>(pool: pg.Pool, userId: string, sql: string, params: unknown[] = []) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("set local role authenticated");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role: "authenticated" })]);
    const r = await c.query<T>(sql, params);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

/** Seeds one row in every business-scoped table for a business (owner connection). */
export async function seedEverything(pool: pg.Pool, businessId: string, userId: string): Promise<void> {
  const q = (sql: string, p: unknown[]) => pool.query(sql, p);
  const cust = randomUUID(), inv = randomUUID(), rem = randomUUID();
  await q("insert into customers (id, business_id, name) values ($1,$2,$3)", [cust, businessId, `Client ${cust.slice(0, 6)}`]);
  await q("insert into contacts (business_id, customer_id, name, email, is_billing) values ($1,$2,'AP','ap@client.example.com',true)", [businessId, cust]);
  await q(`insert into invoices (id, business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, issue_date, due_date)
           values ($1,$2,$3,$4,'USD',2,100000,'2026-10-01','2026-10-31')`, [inv, businessId, cust, `INV-${inv.slice(0, 6)}`]);
  await q("insert into payments (business_id, invoice_id, amount_minor, currency, paid_on, source) values ($1,$2,40000,'USD','2026-11-01','manual')", [businessId, inv]);
  await q("insert into holds (business_id, invoice_id, type, until_date) values ($1,$2,'manual','2026-12-01')", [businessId, inv]);
  await q("insert into promises (business_id, invoice_id, promised_date) values ($1,$2,'2026-12-05')", [businessId, inv]);
  await q("insert into disputes (business_id, invoice_id, reason) values ($1,$2,'rate')", [businessId, inv]);
  await q("insert into customer_responses (business_id, invoice_ids, received_on, category) values ($1,$2,'2026-11-20','promise')", [businessId, [inv]]);
  await q(`insert into reminders (id, business_id, customer_id, recipient, facts_snapshot, content_hash)
           values ($1,$2,$3,'ap@client.example.com','{}','hash')`, [rem, businessId, cust]);
  await q("insert into reminder_invoices (reminder_id, invoice_id, business_id) values ($1,$2,$3)", [rem, inv, businessId]);
  await q("insert into approvals (business_id, reminder_id, approved_by, content_hash, expires_at) values ($1,$2,$3,'hash', now() + interval '48 hours')", [businessId, rem, userId]);
  await q("insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result) values ($1,$2,'email','fake',$3,'sent')", [businessId, rem, `${rem}:hash`]);
  await q("insert into followup_tasks (business_id, invoice_id, kind) values ($1,$2,'needs_person')", [businessId, inv]);
  await q("insert into import_batches (business_id, type, rows) values ($1,'invoices',1)", [businessId]);
  await q("insert into ai_calls (business_id, purpose, status, day) values ($1,'reply_suggestion','ok',current_date)", [businessId]); // `day` required since M7 (migration 2200)
  await q("insert into audit_events (business_id, actor, entity, action) values ($1,$2,'seed','created')", [businessId, userId]);
}

export const SCOPED_TABLES = ["customers", "contacts", "invoices", "payments", "holds", "promises", "disputes",
  "customer_responses", "reminders", "reminder_invoices", "approvals", "deliveries", "followup_tasks",
  "import_batches", "ai_calls", "audit_events", "memberships"] as const;
export const VIEWS = ["invoice_balances"] as const;
