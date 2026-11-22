/**
 * Test helpers for the LOCAL Supabase stack (`npx supabase start`, Docker).
 * Never point these at the cloud project: they create users and data.
 */
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import pg from "pg";

export interface LocalStack {
  apiUrl: string;
  dbUrl: string;
  anonKey: string;
  serviceKey: string;
}

let cached: LocalStack | undefined;

export function localStack(): LocalStack {
  if (cached) return cached;
  const root = resolve(import.meta.dirname, "../../..");
  const out = execSync("npx supabase status -o json", { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const s = JSON.parse(out.slice(out.indexOf("{"))) as Record<string, string>;
  const apiUrl = s.API_URL ?? "";
  const dbUrl = s.DB_URL ?? "";
  if (!apiUrl.includes("127.0.0.1") && !apiUrl.includes("localhost")) throw new Error("Refusing to run tests against a non-local Supabase");
  cached = { apiUrl, dbUrl, anonKey: s.ANON_KEY ?? s.PUBLISHABLE_KEY ?? "", serviceKey: s.SERVICE_ROLE_KEY ?? s.SECRET_KEY ?? "" };
  return cached;
}

export const runId = randomUUID().slice(0, 8);

/** Creates a confirmed user through the Auth admin API and returns a real access token (ES256, JWKS). */
export async function createUser(label: string): Promise<{ id: string; email: string; token: string }> {
  const st = localStack();
  const email = `${label}-${runId}@example.com`;
  const password = `pw-${randomUUID()}`;
  const admin = await fetch(`${st.apiUrl}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: st.serviceKey, Authorization: `Bearer ${st.serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  if (!admin.ok) throw new Error(`create user failed: ${admin.status} ${await admin.text()}`);
  const { id } = (await admin.json()) as { id: string };
  const login = await fetch(`${st.apiUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: st.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error(`login failed: ${login.status} ${await login.text()}`);
  const { access_token } = (await login.json()) as { access_token: string };
  return { id, email, token: access_token };
}

/** Owner connection (bypasses RLS) for seeding and inspection only. */
export function ownerPool(): pg.Pool {
  return new pg.Pool({ connectionString: localStack().dbUrl, max: 3 });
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
  await q("insert into ai_calls (business_id, purpose, status) values ($1,'reply_suggestion','ok')", [businessId]);
  await q("insert into audit_events (business_id, actor, entity, action) values ($1,$2,'seed','created')", [businessId, userId]);
}

export const SCOPED_TABLES = ["customers", "contacts", "invoices", "payments", "holds", "promises", "disputes",
  "customer_responses", "reminders", "reminder_invoices", "approvals", "deliveries", "followup_tasks",
  "import_batches", "ai_calls", "audit_events", "memberships"] as const;
export const VIEWS = ["invoice_balances"] as const;
