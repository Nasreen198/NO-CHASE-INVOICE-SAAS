/**
 * Milestone 8 audit (V8-A1..A4): the rates source's answers, the home-currency case, the 7-day boundary, the nightly
 * queue, the staff health line and write protection. TEST project only, synthetic data; fetch is stubbed.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { fetchOpenErApi, MIN_CURRENCIES } from "../src/fx.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U;
let today = "";
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const call = (u: U, method: "GET" | "POST", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const setRates = async (day: string, rates: Record<string, number>) => {
  await owner.query("delete from fx_rates");
  await owner.query("select private.fx_save($1::date, $2::jsonb, 'test')", [day, JSON.stringify(rates)]);
};
/** A full-looking answer: USD, INR, EUR plus enough filler codes. */
const fullRates = () => {
  const r: Record<string, number> = { USD: 1, INR: 83.5, EUR: 0.92 };
  for (let i = 0; Object.keys(r).length < MIN_CURRENCIES + 5; i++) r[`Q${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`] = 1 + i;
  return r;
};
const answer = (body: unknown, init: ResponseInit = { status: 200 }) => new Response(typeof body === "string" ? body : JSON.stringify(body), init);

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  admin = await createUser("m8a-admin");
  await call(admin, "POST", "/businesses", { name: "Audit Rupee Co", time_zone: "Asia/Kolkata", home_currency: "INR" });
  today = (await owner.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
  const d10 = (await owner.query("select ($1::date - 10)::text d", [today])).rows[0].d;
  const p = await call(admin, "POST", "/imports/invoices", { csv: `${HEAD}\nA-1,Rupee Client,AP,ap@rupee.example.com,INR,1000.00,,${d10},,,\nA-2,Dollar Client,AP,ap@dollar.example.com,USD,100.00,,${d10},,,` });
  await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
});

afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("V8-A4: the rates source's answer is checked before anything is saved", () => {
  const ok = { result: "success", base_code: "USD", time_last_update_unix: 1795824151, rates: fullRates() };
  it("a full answer gives the source's date and every rate", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(ok)));
    const r = await fetchOpenErApi();
    expect(r.day).toBe("2026-11-28");
    expect(r.rates.INR).toBe(83.5);
  });
  it.each([
    ["an error result", { ...ok, result: "error" }, /unexpected/],
    ["another base currency", { ...ok, base_code: "EUR" }, /unexpected/],
    ["no update time", { ...ok, time_last_update_unix: undefined }, /unexpected/],
    ["no USD rate", { ...ok, rates: { ...fullRates(), USD: undefined } }, /no USD/],
    ["too few currencies (V8-A2)", { ...ok, rates: { USD: 1, INR: 83.5 } }, /too few/],
  ])("refuses %s", async (_name, body, msg) => {
    vi.stubGlobal("fetch", vi.fn(async () => answer(body)));
    await expect(fetchOpenErApi()).rejects.toThrow(msg);
  });
  it("refuses a server error, text that isn't JSON, and an oversized answer (V8-A7)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer("down", { status: 503 })));
    await expect(fetchOpenErApi()).rejects.toThrow(/503/);
    vi.stubGlobal("fetch", vi.fn(async () => answer("<html>")));
    await expect(fetchOpenErApi()).rejects.toThrow(/unexpected/);
    vi.stubGlobal("fetch", vi.fn(async () => answer("x".repeat(1_000_001))));
    await expect(fetchOpenErApi()).rejects.toThrow(/too much/);
  });
  it("drops lowercase codes and bad numbers but keeps the rest", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => answer({ ...ok, rates: { ...fullRates(), usd: 1, ZZZ: -1, YYY: "2" } })));
    const r = await fetchOpenErApi();
    expect(r.rates).not.toHaveProperty("usd");
    expect(r.rates).not.toHaveProperty("ZZZ");
    expect(r.rates).not.toHaveProperty("YYY");
  });
});

describe("V8-A3 / boundaries: what the dashboard gets", () => {
  it("rates exactly 7 days old are still used; the home currency missing from the rates says so", async () => {
    const d7 = (await owner.query("select ($1::date - 7)::text d", [today])).rows[0].d;
    await setRates(d7, { USD: 1, INR: 83.5 });
    expect((await call(admin, "GET", "/dashboard/outstanding")).json().converted).toMatchObject({ available: true, rates_as_of: d7, total_minor: String(100_000 + 835_000) });
    await setRates(today, { USD: 1, EUR: 0.92 });
    expect((await call(admin, "GET", "/dashboard/outstanding")).json().converted).toEqual({ available: false, reason: "home_not_listed", rates_as_of: today });
  });
  it("fx_save refuses text, null and nested values with 'bad rate'", async () => {
    for (const bad of [{ USD: 1, INR: "83" }, { USD: 1, INR: null }, { USD: 1, INR: { v: 1 } }]) {
      await expect(owner.query("select private.fx_save(current_date, $1::jsonb, 'x')", [JSON.stringify(bad)])).rejects.toThrow(/bad rate/);
    }
    await expect(owner.query("select private.fx_save(current_date - 40, '{\"USD\":1}'::jsonb, 'x')")).rejects.toThrow(/bad day/);
  });
});

describe("V8-A1/A4: the nightly queue, staff health and write protection", () => {
  it("the nightly enqueue adds exactly one rates job, one daily job per business, and one accounting sync per connected tool (M11)", async () => {
    // only the messages this call adds are counted and removed: the shared queue may hold other test files' jobs
    const before = Number((await owner.query("select coalesce(max(msg_id), 0)::bigint as m from pgmq.q_nochase_jobs")).rows[0].m);
    const books = (await owner.query("select count(*)::int as n from accounting_connections where status = 'connected'")).rows[0].n as number;
    const n = (await owner.query("select private.enqueue_daily_jobs() as n")).rows[0].n;
    const { rows } = await owner.query("select message->>'name' as name, count(*)::int as c from pgmq.q_nochase_jobs where msg_id > $1 group by 1", [before]);
    expect(Object.fromEntries(rows.map((r: { name: string; c: number }) => [r.name, r.c]))).toEqual({ fx_refresh: 1, daily: n, ...(books ? { accounting_sync: books } : {}) });
    await owner.query("select pgmq.delete('nochase_jobs', array_agg(msg_id)) from pgmq.q_nochase_jobs where msg_id > $1", [before]);
  });
  it("the rates line is for NoChase staff only", async () => {
    const as = (sql: string) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql)).then((r) => r.rows, (e: Error) => e.message);
    expect(await as("select * from private.fx_status()")).toMatch(/staff only|permission denied/);
    expect((await call(admin, "GET", "/ops/health")).statusCode).toBe(403);
    // A person on the staff list sees the rates line on the health screen.
    const staff = await createUser("m8a-staff");
    await owner.query("insert into private.staff (user_id, note) values ($1, 'test') on conflict do nothing", [staff.id]);
    try {
      const r = await call(staff, "GET", "/ops/health");
      expect(r.statusCode).toBe(200);
      expect(r.json().fx).toMatchObject({ currencies: expect.any(Number), failures_7d: expect.any(Number) });
    } finally {
      await owner.query("delete from private.staff where user_id = $1", [staff.id]);
    }
  });
  it("neither the API's own login nor the browser role can write rates", async () => {
    await expect(db.query("insert into fx_rates (day, currency, per_usd, source) values (current_date, 'ZZZ', 1, 'x')")).rejects.toThrow(/permission denied/);
    const asApi = withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query("delete from fx_rates")).then(() => "allowed", (e: Error) => e.message);
    expect(await asApi).toMatch(/permission denied/);
  });
});
