/**
 * Regression tests for the Milestone 1 audit findings (2026-11-23):
 * V1-01 cross-business links, V1-02 pool deadlock, V1-04 rate limits, V1-06 home currency,
 * V1-07 error shapes, V1-11 audit precision, V1-16 browser privileges.
 * Runs against the TEST project (apps/api/.env.test).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { asBrowser, createUser, localStack, ownerPool, seedEverything } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let app: FastifyInstance;
let db: Db;
let owner: pg.Pool;
type U = Awaited<ReturnType<typeof createUser>>;
let x: U, y: U;
let bizX = "", bizY = "";
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });

/** Runs SQL as api_user with the given user's claims, always rolled back. Returns the error message or "ok". */
async function asApiUser(userId: string, sql: string, params: unknown[] = []): Promise<string> {
  const c = await owner.connect();
  try {
    await c.query("begin");
    await c.query("select set_config('role','api_user',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: userId })]);
    await c.query(sql, params);
    return "ok";
  } catch (e) {
    return (e as Error).message;
  } finally {
    await c.query("rollback").catch(() => undefined);
    c.release();
  }
}

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [] });
  await app.ready();
  [x, y] = (await Promise.all(["audit-x", "audit-y"].map((l) => createUser(l)))) as [U, U];
  for (const [u, name] of [[x, "Audit X"], [y, "Audit Y"]] as const) {
    const res = await app.inject({ method: "POST", url: "/businesses", headers: auth(u), payload: { name, time_zone: "UTC", home_currency: "USD" } });
    expect(res.statusCode).toBe(201);
    if (u === x) bizX = res.json().business.id; else bizY = res.json().business.id;
  }
  await seedEverything(owner, bizX, x.id);
  await seedEverything(owner, bizY, y.id);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

const one = async (sql: string, p: unknown[]) => (await owner.query<{ id: string }>(sql, p)).rows[0]!.id;

describe("V1-01: the database refuses links to another business's records", () => {
  it("payment in X on Y's invoice is refused", async () => {
    const yInv = await one("select id from invoices where business_id=$1 limit 1", [bizY]);
    const r = await asApiUser(x.id, "insert into payments (business_id, invoice_id, amount_minor, currency, paid_on, source) values ($1,$2,7,'USD','2026-11-20','manual')", [bizX, yInv]);
    expect(r).not.toBe("ok");
  });
  it("payment with an unknown currency on X's own invoice is refused (trigger fails closed)", async () => {
    const xInv = await one("select id from invoices where business_id=$1 limit 1", [bizX]);
    const r = await asApiUser(x.id, "insert into payments (business_id, invoice_id, amount_minor, currency, paid_on, source) values ($1,$2,7,'ZZZ','2026-11-20','manual')", [bizX, xInv]);
    expect(r).toMatch(/currency/i);
  });
  for (const table of ["holds", "disputes", "promises"]) {
    it(`${table} row in X pointing at Y's invoice is refused`, async () => {
      const yInv = await one("select id from invoices where business_id=$1 limit 1", [bizY]);
      const extra = table === "holds" ? ["type", "'manual'"] : table === "disputes" ? ["reason", "'rate'"] : ["promised_date", "'2026-12-30'"];
      const r = await asApiUser(x.id, `insert into ${table} (business_id, invoice_id, ${extra[0]}) values ($1,$2,${extra[1]})`, [bizX, yInv]);
      expect(r).not.toBe("ok");
    });
  }
  it("invoice in X for Y's customer is refused", async () => {
    const yCust = await one("select id from customers where business_id=$1 limit 1", [bizY]);
    const r = await asApiUser(x.id, "insert into invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, due_date) values ($1,$2,$3,'USD',2,100,'2026-12-01')", [bizX, yCust, `X-${randomUUID().slice(0, 6)}`]);
    expect(r).not.toBe("ok");
  });
  it("moving X's payment onto Y's invoice is refused", async () => {
    const yInv = await one("select id from invoices where business_id=$1 limit 1", [bizY]);
    const r = await asApiUser(x.id, "update payments set invoice_id=$1 where business_id=$2", [yInv, bizX]);
    expect(r).not.toBe("ok");
  });
  it("approval in X on Y's reminder is refused", async () => {
    const yRem = await one("select id from reminders where business_id=$1 limit 1", [bizY]);
    const r = await asApiUser(x.id, "insert into approvals (business_id, reminder_id, approved_by, content_hash, expires_at) values ($1,$2,$3,'h', now() + interval '1 day')", [bizX, yRem, x.id]);
    expect(r).not.toBe("ok");
  });
  it("customer response listing Y's invoice is refused", async () => {
    const yInv = await one("select id from invoices where business_id=$1 limit 1", [bizY]);
    const r = await asApiUser(x.id, "insert into customer_responses (business_id, invoice_ids, received_on, category) values ($1,$2,'2026-11-20','promise')", [bizX, [yInv]]);
    expect(r).not.toBe("ok");
  });
  it("balance view only counts payments of the same business", async () => {
    const r = await owner.query("select count(*)::int n from invoice_balances b join invoices i on i.id=b.invoice_id where b.business_id <> i.business_id");
    expect(r.rows[0].n).toBe(0);
  });
});

describe("V1-16: browser role has no MAINTAIN privilege", () => {
  it("authenticated cannot lock tables", async () => {
    await expect(asBrowser(owner, x.id, "lock table public.invoices in access exclusive mode")).rejects.toThrow(/permission denied/);
  });
});

describe("V1-02: unknown-invoice lookups never deadlock the pool", () => {
  it("8 parallel requests on a pool of 2 all answer 404", async () => {
    const small = createPool(localStack().apiDbUrl, 2);
    const a2 = await buildApp({ db: small, verify: createVerifier(localStack().apiUrl), corsOrigins: [] });
    try {
      const results = await Promise.race([
        Promise.all(Array.from({ length: 8 }, () => a2.inject({ method: "GET", url: `/invoices/${randomUUID()}`, headers: auth(x) }))),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("deadlock: no answer in 25 s")), 25_000)),
      ]);
      expect(results.map((r) => r.statusCode)).toEqual(Array(8).fill(404));
    } finally {
      await a2.close();
      await small.end();
    }
  });
});

describe("V1-04: rate limits are applied", () => {
  it("POST /businesses is limited to 10 per minute per client", async () => {
    const a3 = await buildApp({ db, verify: async () => { throw Object.assign(new Error("no"), { statusCode: 401 }); }, corsOrigins: [] });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push((await a3.inject({ method: "POST", url: "/businesses", payload: { name: "n", time_zone: "UTC", home_currency: "USD" } })).statusCode);
      expect(codes.at(-1)).toBe(429);
    } finally {
      await a3.close();
    }
  });
  it("the global per-client budget applies; /health is exempt", async () => {
    const a4 = await buildApp({ db, verify: async () => { throw Object.assign(new Error("no"), { statusCode: 401 }); }, corsOrigins: [], rateLimitPerMinute: 3 });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++) codes.push((await a4.inject({ method: "GET", url: "/me" })).statusCode);
      expect(codes.at(-1)).toBe(429);
      expect((await a4.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);
    } finally {
      await a4.close();
    }
  });
});

describe("V1-07: one error shape { code, message, details }", () => {
  it("invalid JSON is 400 invalid_json", async () => {
    const r = await app.inject({ method: "PATCH", url: "/settings", headers: { ...auth(x), "content-type": "application/json" }, payload: "{bad" });
    expect(r.statusCode).toBe(400);
    expect(r.json().code).toBe("invalid_json");
  });
  it("unknown route is 404 not_found", async () => {
    const r = await app.inject({ method: "GET", url: "/nope" });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ code: "not_found", message: "Not found", details: null });
  });
  it("a malformed invoice id is 400, not 500", async () => {
    const r = await app.inject({ method: "GET", url: `/invoices/${"-".repeat(36)}`, headers: auth(x) });
    expect(r.statusCode).toBe(400);
  });
  it("blank name, string numbers, bad email and unknown currency are 400", async () => {
    for (const payload of [{ name: "   " }, { grace_days: "5" }, { reply_to_email: "not-an-email" }, { home_currency: "ZZZ" }, { home_currency: "XAU" }]) {
      const r = await app.inject({ method: "PATCH", url: "/settings", headers: auth(x), payload });
      expect(r.statusCode, JSON.stringify(payload)).toBe(400);
      expect(r.json().code).toBe("validation_failed");
    }
  });
});

describe("V1-11: settings audit is precise", () => {
  it("records only the changed fields with stored values; no-op saves write nothing", async () => {
    const count = async () => (await owner.query("select count(*)::int n from audit_events where business_id=$1 and entity='settings'", [bizX])).rows[0].n as number;
    const before = await count();
    const r1 = await app.inject({ method: "PATCH", url: "/settings", headers: auth(x), payload: { grace_days: 6, min_gap_days: 7 } });
    expect(r1.statusCode).toBe(200);
    const ev = await owner.query("select before, after from audit_events where business_id=$1 and entity='settings' order by id desc limit 1", [bizX]);
    expect(ev.rows[0].before).toEqual({ grace_days: 3 });
    expect(ev.rows[0].after).toEqual({ grace_days: 6 });
    const r2 = await app.inject({ method: "PATCH", url: "/settings", headers: auth(x), payload: { grace_days: 6 } });
    expect(r2.statusCode).toBe(200);
    expect(await count()).toBe(before + 1);
  });
  it("deleting a business with audit history is refused (trail is kept)", async () => {
    await expect(owner.query("delete from businesses where id=$1", [bizY])).rejects.toThrow(/audit_events/);
  });
});

// ---------------- Re-audit findings (2026-11-23) ----------------
describe("V1R-01: rate limits key on the edge's client IP, not X-Forwarded-For", () => {
  it("fake X-Forwarded-For values do not reset the budget; a different real client gets its own", async () => {
    const a5 = await buildApp({
      db, verify: async () => { throw Object.assign(new Error("no"), { statusCode: 401 }); },
      corsOrigins: [], rateLimitPerMinute: 3, clientIpHeader: "cf-connecting-ip",
    });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 4; i++) {
        codes.push((await a5.inject({ method: "GET", url: "/me", headers: { "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": `203.0.113.${i}` } })).statusCode);
      }
      expect(codes.at(-1)).toBe(429);
      const other = await a5.inject({ method: "GET", url: "/me", headers: { "cf-connecting-ip": "198.51.100.8" } });
      expect(other.statusCode).toBe(401);
    } finally {
      await a5.close();
    }
  });
});

describe("V1R-02: invoice currency is locked once payments exist", () => {
  it("changing the currency of a paid invoice is refused", async () => {
    const xInv = await one("select id from invoices where business_id=$1 limit 1", [bizX]);
    const r = await asApiUser(x.id, "update invoices set currency='EUR' where id=$1", [xInv]);
    expect(r).toMatch(/currency cannot change/i);
  });
});

describe("V1R-04: new functions are not executable by browser roles by default", () => {
  it("a function created now is not executable by anon or authenticated", async () => {
    const c = await owner.connect();
    try {
      await c.query("begin");
      await c.query("create function public.zz_probe() returns int language sql as 'select 1'");
      const r = await c.query("select has_function_privilege('anon','public.zz_probe()','EXECUTE') a, has_function_privilege('authenticated','public.zz_probe()','EXECUTE') b");
      expect(r.rows[0]).toEqual({ a: false, b: false });
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});

describe("V1R-05 / V1R-06 / V1-06: jobs-off status, canonical and valid time zones", () => {
  it("/jobs/run answers 503 (not 500) when jobs aren't configured (D42; was: jobs starting)", async () => {
    const a6 = await buildApp({ db, verify: createVerifier(localStack().apiUrl), corsOrigins: [] });
    try {
      const r = await a6.inject({ method: "POST", url: "/jobs/run", headers: { "x-nochase-job-secret": "anything" } });
      expect(r.statusCode).toBe(503);
      expect(r.json().code).toBe("jobs_off");
    } finally {
      await a6.close();
    }
  });
  it("V4b-09: the Edge prefix is stripped only as a whole path segment, keeping a leading slash", async () => {
    const a7 = await buildApp({ db, verify: createVerifier(localStack().apiUrl), corsOrigins: [], stripPrefix: /^\/(functions\/v1\/)?api(?=\/|\?|$)/ });
    try {
      expect((await a7.inject({ method: "GET", url: "/functions/v1/api/health" })).statusCode).toBe(200);
      expect((await a7.inject({ method: "GET", url: "/api/health?x=1" })).statusCode).toBe(200);
      expect((await a7.inject({ method: "GET", url: "/apifoo/health" })).statusCode).toBe(404);
      expect((await a7.inject({ method: "GET", url: "/api?x=1" })).statusCode).toBe(404); // "/?x=1": no route, but a valid path
    } finally {
      await a7.close();
    }
  });
  it("a time zone like 'utc' is stored in its canonical form", async () => {
    const r = await app.inject({ method: "PATCH", url: "/settings", headers: auth(x), payload: { time_zone: "utc" } });
    expect(r.statusCode).toBe(200);
    expect(r.json().time_zone).toBe("UTC");
  });
  it("the database refuses an unknown time zone even without the API", async () => {
    await expect(owner.query("update businesses set time_zone='Mars/Olympus' where id=$1", [bizX])).rejects.toThrow(/time zone/i);
  });
});
