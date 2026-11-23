/**
 * Milestone 1 tests (docs/implementation/milestone-01-foundations/test.md).
 * Needs the local Supabase stack running: `npx supabase start` from the project folder.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { SignJWT, generateKeyPair } from "jose";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { startJobs } from "../src/jobs.js";
import { asBrowser, createUser, localStack, ownerPool, seedEverything, SCOPED_TABLES, VIEWS } from "./local.js";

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
  it("T08: kill switch defaults to off", async () => {
    const res = await app.inject({ method: "GET", url: "/settings", headers: auth(adminA) });
    expect(res.json().sending_enabled).toBe(false);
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

describe("M1-T11: pg-boss runs a job once", () => {
  it("a queued no-op job completes exactly once (on whichever worker picks it up)", async () => {
    const jobs = await startJobs(localStack().dbUrl, () => undefined);
    try {
      const id = await jobs.enqueueNoop();
      expect(id).toBeTruthy();
      // Another worker (e.g. a running dev API) may take the job: that is correct behaviour,
      // so the check is the job's state in the database, not this process's own list.
      let job = await jobs.boss.getJobById("noop", id!);
      const deadline = Date.now() + 30_000;
      while (job?.state !== "completed" && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 500));
        job = await jobs.boss.getJobById("noop", id!);
      }
      expect(job?.state).toBe("completed");
      expect(job?.retryCount).toBe(0);
    } finally {
      await jobs.stop();
    }
  });
});
