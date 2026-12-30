/**
 * Security review 2026-12 (docs/implementation/security-review-2026-12/report.md): one test per fix.
 * TEST project only, synthetic data. Nothing reaches Resend, Composio or any real mailbox.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db, type Tx } from "../src/db.js";
import { csvCell } from "../src/csv.js";
import { asBrowser, createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const WEB = "https://nochase.pages.dev";
let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, other: U, member: U;
let biz = "", otherBiz = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
async function importCsv(u: U, rows: string[]) {
  const p = await call(u, "POST", "/imports/invoices", { csv: [HEAD, ...rows].join("\n") });
  expect(p.statusCode, p.body).toBe(200);
  const c = await call(u, "POST", `/imports/${p.json().batch_id}/commit`, {});
  expect(c.statusCode, c.body).toBe(200);
}

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [WEB], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, other, member] = (await Promise.all(["sec12-admin", "sec12-other", "sec12-member"].map((l) => createUser(l)))) as [U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Sec Review Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'member')", [member.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Sec Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("S-02: the browser may call DELETE routes (disconnect, remove a service, discard a draft)", () => {
  it("answers the preflight for DELETE from the web app, and not from another site", async () => {
    const ok = await app.inject({ method: "OPTIONS", url: "/mail/connection",
      headers: { origin: WEB, "access-control-request-method": "DELETE", "access-control-request-headers": "authorization" } });
    expect(ok.statusCode).toBeLessThan(300);
    expect(ok.headers["access-control-allow-origin"]).toBe(WEB);
    expect(String(ok.headers["access-control-allow-methods"])).toContain("DELETE");
    const evil = await app.inject({ method: "OPTIONS", url: "/mail/connection",
      headers: { origin: "https://evil.example.com", "access-control-request-method": "DELETE" } });
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("S-03: API responses can't run, load or be framed", () => {
  it("sends a deny-all CSP and X-Frame-Options on every answer, errors included", async () => {
    for (const r of [await app.inject({ method: "GET", url: "/health" }), await app.inject({ method: "GET", url: "/invoices" }), await app.inject({ method: "GET", url: "/nope" })]) {
      expect(r.headers["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
      expect(r.headers["x-frame-options"]).toBe("DENY");
      expect(r.headers["x-content-type-options"]).toBe("nosniff");
      expect(r.headers["cache-control"]).toBe("no-store");
    }
  });
});

describe("S-04: another business's id in a bulk approval is logged (FR-01 AC3)", () => {
  it("skips it as Not found and records a security event in the caller's business", async () => {
    await importCsv(other, ["S-1,Foreign Client,AP,ap-foreign@test.example.com,USD,100.00,2026-09-01,2026-10-01,,,"]);
    const cust = (await owner.query("select id from customers where business_id = $1 and name = 'Foreign Client'", [otherBiz])).rows[0].id;
    expect((await call(other, "POST", "/payments/up-to-date", {})).statusCode).toBe(200);
    const g = await call(other, "POST", "/reminders/generate", { customer_id: cust });
    expect(g.statusCode, g.body).toBe(201);
    const foreign = g.json().id as string;
    const r = await call(admin, "POST", "/reminders/approve-bulk", { ids: [foreign] });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().results).toEqual([{ id: foreign, status: "skipped", message: "Not found" }]);
    const { rows } = await owner.query("select business_id from audit_events where entity = 'security' and action = 'cross_tenant_access_refused' and entity_id = $1", [foreign]);
    expect(rows.map((x: J) => x.business_id)).toEqual([biz]);
    // the other business's draft is untouched
    expect((await owner.query("select status::text from reminders where id = $1", [foreign])).rows[0].status).not.toBe("approved");
    // an unknown id is skipped the same way, and nothing is logged for it
    const unknown = "00000000-0000-4000-8000-000000000001";
    const u = await call(admin, "POST", "/reminders/approve-bulk", { ids: [unknown] });
    expect(u.json().results).toEqual([{ id: unknown, status: "skipped", message: "Not found" }]);
    expect((await owner.query("select 1 from audit_events where entity_id = $1", [unknown])).rows).toHaveLength(0);
  });
});

describe("S-05: CSV exports neutralise every formula start", () => {
  it("csvCell prefixes = + - @ | tab CR LF (also after spaces) and leaves plain numbers alone", () => {
    for (const v of ["=1+1", "+1", "-1+cmd", "@SUM(A1)", "|calc", "\tx", "\rx", "\n=1", "  =1"]) expect(csvCell(v).replace(/^"/, "")).toMatch(/^'/);
    expect(csvCell("-12.50")).toBe("-12.50");
    expect(csvCell("Acme, Inc")).toBe('"Acme, Inc"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });
  it("the invoice export neutralises a client name starting with |", async () => {
    await importCsv(admin, ['X-1,"|cmd /c calc",AP,ap-x@test.example.com,USD,10.00,2026-09-01,2026-10-01,,,']);
    const r = await call(admin, "GET", "/invoices/export.csv");
    expect(r.statusCode).toBe(200);
    const line = r.body.split("\r\n").find((l) => l.startsWith("X-1,"))!;
    expect(line.split(",")[1]).toBe(`"'|cmd /c calc"`);
  });
});

describe("S-06: web security headers (apps/web/public/_headers)", () => {
  const text = readFileSync(resolve(import.meta.dirname, "../../web/public/_headers"), "utf8");
  const header = (name: string) => text.split(/\r?\n/).find((l) => l.trim().toLowerCase().startsWith(`${name.toLowerCase()}:`))?.split(/:(.*)/s)[1]?.trim() ?? "";
  it("pins connect-src to the demo project and FlagCore, allows no inline script, and denies framing", () => {
    const csp = header("Content-Security-Policy");
    const dir = (d: string) => csp.split(";").map((s) => s.trim()).find((s) => s.startsWith(`${d} `)) ?? "";
    expect(dir("connect-src")).toBe("connect-src 'self' https://ikaavqmrfbjlokujauag.supabase.co https://flagcore-app.vercel.app");
    expect(dir("script-src")).toBe("script-src 'self' https://flagcore-app.vercel.app");
    expect(dir("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(dir("object-src")).toBe("object-src 'none'");
    expect(csp).not.toMatch(/\*\.supabase\.co|'unsafe-eval'|wss:/);
    // fonts still load
    expect(dir("style-src")).toContain("https://fonts.googleapis.com");
    expect(dir("font-src")).toContain("https://fonts.gstatic.com");
  });
  it("sends HSTS, COOP, Permissions-Policy, nosniff and no framing", () => {
    expect(header("Strict-Transport-Security")).toMatch(/max-age=\d{8,}/);
    expect(header("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(header("Permissions-Policy")).toContain("camera=()");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("X-Frame-Options")).toBe("DENY");
  });
});

/** As the API's database role (api_user) with this person's claims, like every route. */
const asApi = <T>(u: U, fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: u.id, role: "authenticated", aud: "authenticated" }, fn);
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");

describe("migration 20261205000100: the database repeats the API's rules", () => {
  let reminder = "";
  beforeAll(async () => {
    await importCsv(admin, ["D-1,Db Client,AP,ap-db@test.example.com,USD,50.00,2026-09-01,2026-10-01,,,"]);
    const cust = (await owner.query("select id from customers where business_id = $1 and name = 'Db Client'", [biz])).rows[0].id;
    expect((await call(admin, "POST", "/payments/up-to-date", {})).statusCode).toBe(200);
    const g = await call(admin, "POST", "/reminders/generate", { customer_id: cust });
    expect(g.statusCode, g.body).toBe(201);
    reminder = g.json().id;
  });
  const approval = (by: string) => (tx: Tx) => tx.query(
    "insert into public.approvals (business_id, reminder_id, approved_by, content_hash, expires_at) values ($1, $2, $3, 'x', now() + interval '1 hour')",
    [biz, reminder, by]);

  it("S-07: an approval names the caller; with Admin-only approval a member can't approve; invalidated stays invalidated", async () => {
    expect(await code(asApi(member, approval(admin.id)))).toBe("42501"); // in someone else's name
    await owner.query("update businesses set admin_only_approval = true where id = $1", [biz]);
    expect(await code(asApi(member, approval(member.id)))).toBe("42501"); // Admin-only approval is on
    await owner.query("update businesses set admin_only_approval = false where id = $1", [biz]);
    expect(await code(asApi(member, async (tx) => {
      await approval(member.id)(tx);
      await tx.query("update public.approvals set invalidated_at = now(), invalidated_reason = 'test' where reminder_id = $1 and invalidated_at is null", [reminder]);
      await tx.query("update public.approvals set invalidated_at = null where reminder_id = $1", [reminder]); // bring it back
    }))).toBe("42501");
    expect(await code(asApi(member, (tx) => tx.query("update public.approvals set expires_at = now() + interval '9 days' where reminder_id = $1", [reminder])))).toBe("42501");
    // the normal way still works: approve through the API, recorded as the caller
    const a = await call(admin, "POST", `/reminders/${reminder}/approve`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect((await owner.query("select approved_by from approvals where reminder_id = $1 and invalidated_at is null", [reminder])).rows[0].approved_by).toBe(admin.id);
  });

  it("S-08: a sent delivery can't be rewritten, and an attempt is always claimed as the caller", async () => {
    const { rows } = await owner.query(
      `insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by, first_attempted_at, completed_at)
       values ($1, $2, 'email', 'fake', $3, 'sent', 'ap-db@test.example.com', 'h', $4, now(), now()) returning id`, [biz, reminder, `sec12-${reminder}`, admin.id]);
    const id = rows[0].id;
    const ins = (key: string, result: string, by: string) => (tx: Tx) => tx.query(
      `insert into public.deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by)
       values ($1, $2, 'email', 'fake', $3, $4, 'a@test.example.com', 'h', $5) returning id`, [biz, reminder, `${key}-${reminder}`, result, by]);
    expect(await code(asApi(member, (tx) => tx.query("update public.deliveries set result = 'failed' where id = $1", [id])))).toBe("42501");
    expect(await code(asApi(member, (tx) => tx.query("update public.deliveries set recipient = 'x@test.example.com' where id = $1", [id])))).toBe("42501");
    expect(await code(asApi(member, (tx) => tx.query("update public.deliveries set result = 'pending', claimed_by = $2 where id = $1", [id, member.id])))).toBe("42501");
    expect(await code(asApi(member, ins("sec12b", "pending", admin.id)))).toBe("42501"); // claimed in someone else's name
    expect(await code(asApi(member, ins("sec12c", "sent", member.id)))).toBe("42501"); // recorded as sent without sending
    // allowed (then undone, test only): claim as yourself, mark a stuck one unknown, retry it as yourself
    expect(await code(asApi(member, async (tx) => {
      const r = await ins("sec12d", "pending", member.id)(tx);
      const d = (r.rows[0] as { id: string }).id;
      await tx.query("update public.deliveries set result = 'unknown', completed_at = coalesce(completed_at, now()) where id = $1 and result::text = 'pending'", [d]);
      await tx.query("update public.deliveries set result = 'pending', attempted_at = now(), error = null, completed_at = null, claimed_by = $2 where id = $1", [d, member.id]);
      throw Object.assign(new Error("undo"), { code: "undo" });
    }))).toBe("undo");
    expect((await owner.query("select result::text from deliveries where id = $1", [id])).rows[0].result).toBe("sent");
  });

  it("S-09: audit events can't be backdated", async () => {
    expect(await code(asApi(admin, (tx) => tx.query(
      "insert into public.audit_events (business_id, actor, entity, action, at) values ($1, $2, 'x', 'x', now() - interval '1 year')", [biz, admin.id])))).toBe("42501");
    expect(await code(asApi(admin, (tx) => tx.query(
      "insert into public.audit_events (business_id, actor, entity, action) values ($1, $2, 'security_review', 'test')", [biz, admin.id])))).toBe("ok");
  });

  it("S-10: browsers see the mailbox status but not Composio's connection ids", async () => {
    await owner.query(`insert into mail_connections (business_id, provider, connected_account_id, status) values ($1, 'gmail', $2, 'connected')
                       on conflict (business_id) do nothing`, [biz, `ca_sec12_${biz.slice(0, 8)}`]);
    expect((await asBrowser(owner, member.id, "select status from public.mail_connections")).rows).toEqual([{ status: "connected" }]);
    expect(await code(asBrowser(owner, member.id, "select connected_account_id from public.mail_connections"))).toBe("42501");
    expect(await code(asBrowser(owner, member.id, "select pending_account_id from public.mail_connections"))).toBe("42501");
    // the API (api_user) still reads the connection
    const r = await call(admin, "GET", "/mail/connection");
    expect(r.statusCode).toBe(200);
    expect(r.json().connection.status).toBe("connected");
  });

  // Open (report S-11): pg_net's functions and its request/response tables stay open to PUBLIC. The grants belong to
  // supabase_admin, so migration 1400's revoke (run as postgres) changed nothing, and no migration can change them
  // ("grantor must be current user", checked on the test project in a rolled-back transaction).
  it.todo("S-11: net.http_* and net.http_request_queue / net._http_response closed to anon, authenticated, api_user, nochase_api");
});
