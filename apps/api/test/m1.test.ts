/**
 * Milestone 1 tests (docs/implementation/milestone-01-foundations/test.md).
 * Needs the local Supabase stack running: `npx supabase start` from the project folder.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { SignJWT, generateKeyPair } from "jose";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { runJobs } from "../src/jobs.js";
import { withUser } from "../src/db.js";
import { asBrowser, createUser, localStack, ownerPool, seedEverything, SCOPED_TABLES, VIEWS } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let adminA: U, adminB: U, viewerA: U, memberA: U, outsider: U;
let bizA = "", bizB = "";

const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [] });
  await app.ready();
  [adminA, adminB, viewerA, memberA, outsider] = await Promise.all(
    ["admin-a", "admin-b", "viewer-a", "member-a", "outsider"].map((l) => createUser(l)),
  ) as [U, U, U, U, U];
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M1-T01 / FR-01: a new user creates a business and becomes Admin", () => {
  it("creates business A and B with an admin membership and an audit event", async () => {
    for (const [u, name] of [[adminA, "Orbit Digital"], [adminB, "Kite Studio"]] as const) {
      const res = await app.inject({ method: "POST", url: "/businesses", headers: auth(u),
        payload: { name, time_zone: "Europe/London", home_currency: "USD" } });
      expect(res.statusCode).toBe(201);
      const id = res.json().business.id as string;
      if (u === adminA) bizA = id; else bizB = id;
      const settings = await app.inject({ method: "GET", url: "/settings", headers: auth(u) });
      expect(settings.json()).toMatchObject({ sending_enabled: true, whatsapp_auto_replies: true });
      const m = await owner.query("select role from memberships where user_id = $1", [u.id]);
      expect(m.rows[0]?.role).toBe("admin");
      const a = await owner.query("select action from audit_events where business_id = $1 and entity = 'business'", [id]);
      expect(a.rows[0]?.action).toBe("created");
    }
    // other roles for business A (added directly; invites come later)
    await owner.query("insert into memberships (user_id, business_id, role) values ($1,$2,'viewer'), ($3,$2,'member')", [viewerA.id, bizA, memberA.id]);
    await seedEverything(owner, bizA, adminA.id);
    await seedEverything(owner, bizB, adminB.id);
  });

  it("refuses a second business for the same user (one per user in the MVP)", async () => {
    const res = await app.inject({ method: "POST", url: "/businesses", headers: auth(adminA),
      payload: { name: "Second", time_zone: "UTC", home_currency: "EUR" } });
    expect(res.statusCode).toBe(409);
  });

  it("rejects an unknown time zone", async () => {
    const res = await app.inject({ method: "POST", url: "/businesses", headers: auth(outsider),
      payload: { name: "X", time_zone: "Mars/Olympus", home_currency: "USD" } });
    expect(res.statusCode).toBe(400);
  });

  it("GET /me returns role and business", async () => {
    const res = await app.inject({ method: "GET", url: "/me", headers: auth(viewerA) });
    expect(res.statusCode).toBe(200);
    expect(res.json().membership.role).toBe("viewer");
    expect(res.json().business.id).toBe(bizA);
  });
});

describe("M1-T02 / FR-01 AC2: a Viewer cannot import, draft, approve or send", () => {
  for (const url of ["/imports/invoices", "/reminders/generate", "/reminders/x/approve", "/reminders/x/send"]) {
    it(`403 on POST ${url}`, async () => {
      const res = await app.inject({ method: "POST", url, headers: auth(viewerA) });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe("forbidden");
    });
  }
  it("a Member passes the role guard (an empty upload is then a 400, not a 403)", async () => {
    const res = await app.inject({ method: "POST", url: "/imports/invoices", headers: auth(memberA) });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("validation_failed");
  });
});

describe("M1-T03 / T04 / REQ-SEC-001: tenant isolation through every table and view", () => {
  for (const table of [...SCOPED_TABLES, ...VIEWS]) {
    it(`user A sees 0 rows of business B in ${table} (and some of its own)`, async () => {
      const r = await asBrowser<{ business_id: string }>(owner, adminA.id, `select business_id from public.${table}`);
      expect(r.rows.some((x) => x.business_id === bizB)).toBe(false);
      expect(r.rows.some((x) => x.business_id === bizA)).toBe(true);
    });
  }
  it("businesses: user A sees only business A", async () => {
    const r = await asBrowser<{ id: string }>(owner, adminA.id, "select id from public.businesses");
    expect(r.rows.map((x) => x.id)).toEqual([bizA]);
  });
  it("every view in public is security_invoker", async () => {
    const r = await owner.query<{ relname: string; opts: string[] | null }>(
      "select c.relname, c.reloptions as opts from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v'");
    expect(r.rows.length).toBeGreaterThan(0);
    for (const v of r.rows) expect(v.opts ?? []).toContain("security_invoker=true");
  });
  it("an outsider with no business sees nothing at all", async () => {
    const r = await asBrowser(owner, outsider.id, "select * from public.invoices");
    expect(r.rowCount).toBe(0);
  });
  it("the balance view computes total - payments (100000 - 40000)", async () => {
    const r = await asBrowser<{ balance_minor: string }>(owner, adminA.id, "select balance_minor from public.invoice_balances");
    expect(r.rows.map((x) => Number(x.balance_minor))).toContain(60000);
  });
});

describe("Browser cannot write directly; audit is append-only", () => {
  it("role authenticated cannot insert invoices (writes go through the API)", async () => {
    await expect(asBrowser(owner, adminA.id, "insert into public.customers (business_id, name) values ($1, 'Sneaky')", [bizA]))
      .rejects.toThrow(/permission denied/);
  });
  it("role authenticated cannot update businesses (e.g. flip the kill switch)", async () => {
    await expect(asBrowser(owner, adminA.id, "update public.businesses set sending_enabled = true"))
      .rejects.toThrow(/permission denied/);
  });
  it("api_user cannot update or delete audit events", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("set local role api_user");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: adminA.id })]);
      await expect(c.query("update public.audit_events set action = 'x'")).rejects.toThrow(/permission denied/);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
  it("a user cannot add themselves to another business", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("set local role api_user");
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: outsider.id })]);
      await expect(c.query("insert into public.memberships (user_id, business_id, role) values ($1, $2, 'admin')", [outsider.id, bizA]))
        .rejects.toThrow(/row-level security/);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});

describe("M1-T05: a foreign ID returns 404 and is logged as a security event", () => {
  it("A asking for B's invoice gets 404, not 403, and an audit event in A", async () => {
    const { rows } = await owner.query<{ id: string }>("select id from invoices where business_id = $1 limit 1", [bizB]);
    const res = await app.inject({ method: "GET", url: `/invoices/${rows[0]!.id}`, headers: auth(adminA) });
    expect(res.statusCode).toBe(404);
    const a = await owner.query("select 1 from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [bizA]);
    expect(a.rowCount).toBe(1);
  });
  it("A can read its own invoice", async () => {
    const { rows } = await owner.query<{ id: string }>("select id from invoices where business_id = $1 limit 1", [bizA]);
    const res = await app.inject({ method: "GET", url: `/invoices/${rows[0]!.id}`, headers: auth(viewerA) });
    expect(res.statusCode).toBe(200);
  });
});

describe("M1-T06..T08 / FR-22: settings and kill switch", () => {
  it("T08: an Admin can use the emergency kill switch for a new business", async () => {
    const before = await app.inject({ method: "GET", url: "/settings", headers: auth(adminA) });
    expect(before.json().sending_enabled).toBe(true);
    const switchedOff = await app.inject({ method: "PATCH", url: "/settings", headers: auth(adminA), payload: { sending_enabled: false } });
    expect(switchedOff.statusCode).toBe(200);
    const res = await app.inject({ method: "GET", url: "/settings", headers: auth(adminA) });
    expect(res.json().sending_enabled).toBe(false);
    await app.inject({ method: "PATCH", url: "/settings", headers: auth(adminA), payload: { sending_enabled: true } });
  });
  it("T06: out-of-range values are rejected and nothing is saved", async () => {
    const res = await app.inject({ method: "PATCH", url: "/settings", headers: auth(adminA),
      payload: { grace_days: 15, min_gap_days: 2, freshness_days: 0 } });
    expect(res.statusCode).toBe(400);
    const s = await owner.query("select grace_days from businesses where id = $1", [bizA]);
    expect(s.rows[0]?.grace_days).toBe(3);
  });
  it("T07: a Member gets 403 on settings changes; a Viewer too", async () => {
    for (const u of [memberA, viewerA]) {
      const res = await app.inject({ method: "PATCH", url: "/settings", headers: auth(u), payload: { grace_days: 5 } });
      expect(res.statusCode).toBe(403);
    }
  });
  it("FR-22 AC1: an Admin change is saved and audited with before/after", async () => {
    const res = await app.inject({ method: "PATCH", url: "/settings", headers: auth(adminA), payload: { grace_days: 5, sending_enabled: true } });
    expect(res.statusCode).toBe(200);
    expect(res.json().grace_days).toBe(5);
    const a = await owner.query<{ before: { grace_days: number }; after: { grace_days: number } }>(
      "select before, after from audit_events where business_id = $1 and entity = 'settings' order by id desc limit 1", [bizA]);
    expect(a.rows[0]?.before.grace_days).toBe(3);
    expect(a.rows[0]?.after.grace_days).toBe(5);
  });
  it("unknown settings fields are rejected", async () => {
    const res = await app.inject({ method: "PATCH", url: "/settings", headers: auth(adminA), payload: { is_superuser: true } });
    expect(res.statusCode).toBe(400);
  });
});

describe("M1-T09: missing, expired or forged tokens get 401", () => {
  it("no token", async () => {
    expect((await app.inject({ method: "GET", url: "/me" })).statusCode).toBe(401);
  });
  it("token signed by another key", async () => {
    const { privateKey } = await generateKeyPair("ES256");
    const forged = await new SignJWT({ sub: adminA.id, role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid: "forged" }).setIssuer(`${localStack().apiUrl}/auth/v1`)
      .setAudience("authenticated").setExpirationTime("1h").sign(privateKey);
    expect((await app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${forged}` } })).statusCode).toBe(401);
  });
  it("a tampered real token", async () => {
    const parts = adminA.token.split(".");
    const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString());
    payload.sub = adminB.id;
    const tampered = [parts[0], Buffer.from(JSON.stringify(payload)).toString("base64url"), parts[2]].join(".");
    expect((await app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${tampered}` } })).statusCode).toBe(401);
  });
});

describe("M1-T10: health endpoint for the warm-up call", () => {
  it("answers without a token", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("ok");
  });
});

describe("M1-T11 / M4b-T07: pgmq jobs run once, retry, then fail safely (D42)", () => {
  const SECRET = `test-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  let jobsApp: FastifyInstance;
  beforeAll(async () => {
    jobsApp = await buildApp({ db, verify: createVerifier(localStack().apiUrl), corsOrigins: [], jobsSecret: SECRET });
    await jobsApp.ready();
  });
  afterAll(async () => { await jobsApp?.close(); });
  const archived = async (id: string) =>
    (await owner.query("select count(*)::int n from pgmq.a_nochase_jobs where msg_id = $1::bigint", [id])).rows[0].n as number;

  it("a queued no-op job is run exactly once through POST /jobs/run", async () => {
    const q = await jobsApp.inject({ method: "POST", url: "/jobs/noop", headers: auth(adminA) });
    expect(q.statusCode).toBe(200);
    const id = q.json().jobId as string;
    expect(id).toMatch(/^\d+$/);
    // Another runner (a dev API) may take the job: correct behaviour, so the check is the archive.
    const deadline = Date.now() + 20_000;
    while (!(await archived(id)) && Date.now() < deadline) {
      const r = await jobsApp.inject({ method: "POST", url: "/jobs/run", headers: { "x-nochase-job-secret": SECRET } });
      expect(r.statusCode).toBe(200);
    }
    expect(await archived(id)).toBe(1);
    const left = await owner.query("select count(*)::int n from pgmq.q_nochase_jobs where msg_id = $1::bigint", [id]);
    expect(left.rows[0].n).toBe(0);
  });

  it("only admins can queue; /jobs/run refuses a missing or wrong secret", async () => {
    expect((await jobsApp.inject({ method: "POST", url: "/jobs/noop", headers: auth(viewerA) })).statusCode).toBe(403);
    expect((await jobsApp.inject({ method: "POST", url: "/jobs/run" })).statusCode).toBe(401);
    expect((await jobsApp.inject({ method: "POST", url: "/jobs/run", headers: { "x-nochase-job-secret": "wrong" } })).statusCode).toBe(401);
  });

  it("a failing job is retried, then recorded in job_failures after 3 attempts", async () => {
    const { rows } = await owner.query("select pgmq.send('nochase_jobs', '{\"name\":\"no_such_job\",\"payload\":{}}'::jsonb)::text as id");
    const id = rows[0].id as string;
    const deadline = Date.now() + 40_000;
    while (!(await archived(id)) && Date.now() < deadline) {
      await runJobs(db, { visibilitySeconds: 1 });
      await new Promise((r) => setTimeout(r, 1200));
    }
    const f = await owner.query("select name, attempts, error from private.job_failures where msg_id = $1::bigint", [id]);
    expect(f.rows).toEqual([{ name: "no_such_job", attempts: 3, error: 'No handler for job type "no_such_job"' }]);
  });

  it("V4b-08: these job tests really run as the restricted nochase_api login (not the owner)", () => {
    expect(localStack().apiLoginConfigured).toBe(true);
  });

  it("V4b-08: the restricted login can only claim/finish jobs, not read the queue, failures, enqueue or tick", async () => {
    const err = (sql: string) => db.query(sql).then(() => "allowed", (e: Error) => e.message);
    expect(await err("select * from pgmq.q_nochase_jobs")).toMatch(/permission denied/);
    expect(await err("select * from private.job_failures")).toMatch(/permission denied/);
    expect(await err("select private.jobs_tick()")).toMatch(/permission denied/);
    expect(await err("select private.job_enqueue('noop')")).toMatch(/permission denied/);
    expect(await err("select private.jobs_cleanup()")).toMatch(/permission denied/);
  });

  it("V4b-02: a job whose worker died (never finished) is retired after 3 attempts, not retried forever", async () => {
    const { rows } = await owner.query("select pgmq.send('nochase_jobs', '{\"name\":\"noop\",\"payload\":{}}'::jsonb)::text as id");
    const id = rows[0].id as string;
    // as if three workers claimed it and died before job_done/job_failed
    await owner.query("update pgmq.q_nochase_jobs set read_ct = 3, vt = now() - interval '1 second' where msg_id = $1::bigint", [id]);
    await runJobs(db, { max: 1 });
    const f = await owner.query("select attempts, error from private.job_failures where msg_id = $1::bigint", [id]);
    expect(f.rows[0]).toMatchObject({ attempts: 3, error: expect.stringMatching(/repeated attempts/) });
    expect(await archived(id)).toBe(1);
  });

  it("V4b-06: every job carries the business of the user who queued it (a payload can't choose another)", async () => {
    const id = (await jobsApp.inject({ method: "POST", url: "/jobs/noop", headers: auth(adminA) })).json().jobId as string;
    const m = await owner.query(
      `select message from pgmq.q_nochase_jobs where msg_id = $1::bigint union all select message from pgmq.a_nochase_jobs where msg_id = $1::bigint`, [id]);
    expect(m.rows[0].message.payload.business_id).toBe(bizA);
    expect(m.rows[0].message.business_id).toBe(bizA);
  });

  it("M4b-T08: app roles can't touch the queue tables or the failures list", async () => {
    const tryAs = (sql: string) => withUser(db, { sub: adminA.id, role: "authenticated" }, (tx) => tx.query(sql)).then(() => "allowed", (e: Error) => e.message);
    expect(await tryAs("select * from pgmq.q_nochase_jobs")).toMatch(/permission denied/);
    expect(await tryAs("select * from private.job_failures")).toMatch(/permission denied/);
    expect(await tryAs("select private.job_claim(1, 1)")).toMatch(/permission denied/);
    expect(await tryAs("select private.job_enqueue('not_listed')")).toMatch(/Unknown job type/);
    for (const role of ["anon", "authenticated"]) {
      const r = await owner.query(`select has_schema_privilege('${role}', 'pgmq', 'USAGE') u, has_table_privilege('${role}', 'private.job_failures', 'SELECT') f`);
      expect(r.rows[0]).toEqual({ u: false, f: false });
    }
  });
});
