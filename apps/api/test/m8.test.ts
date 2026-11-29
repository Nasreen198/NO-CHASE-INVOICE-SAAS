/**
 * Milestone 8 (CHG-20, D57): display-only conversion into the home currency on the dashboard, and the daily rates job.
 * TEST project only, synthetic data. Rates come from a stand-in fetcher; nothing is fetched from the real source here.
 * public.fx_rates is shared reference data: these tests replace its rows (test project only).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { convertMinor, scaleRate } from "../src/fx.js";
import { makeFxRefresh, runJobs } from "../src/jobs.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U;
let biz = "";
let today = "";
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const call = (u: U, method: "GET" | "POST", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const RATES = { USD: 1, INR: 83.5, EUR: 0.92, JPY: 150 };
const setRates = async (day: string, rates: Record<string, number>) => {
  await owner.query("delete from fx_rates");
  await owner.query("select private.fx_save($1::date, $2::jsonb, 'test')", [day, JSON.stringify(rates)]);
};

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  admin = await createUser("m8-admin");
  biz = (await call(admin, "POST", "/businesses", { name: "Rupee Studio", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  today = (await owner.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
  const day = (n: number) => owner.query(`select ((now() at time zone 'Asia/Kolkata')::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  const [d40, d10, f20] = await Promise.all([day(40), day(10), day(-20)]);
  const csv = [HEAD,
    `R-1,Desi Co,AP,ap@desi.example.com,INR,10000.00,,${d40},,,`,
    `U-1,Yankee Co,AP,ap@yankee.example.com,USD,250.00,,${d10},,,`,
    `E-1,Euro Co,AP,ap@euro.example.com,EUR,100.00,,${f20},,,`,
    `K-1,Gulf Co,AP,ap@gulf.example.com,KWD,5.000,,${d10},,,`].join("\n");
  const p = await call(admin, "POST", "/imports/invoices", { csv });
  expect(p.json().errors ?? []).toEqual([]);
  expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
  const pay = await call(admin, "POST", "/imports/payments", { csv: `invoice_number,amount,currency,paid_on,reference\nU-1,10.00,USD,${today},P1` });
  expect((await call(admin, "POST", `/imports/${pay.json().batch_id}/commit`, {})).statusCode).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M8-T01: conversion maths (exact, half-up)", () => {
  const r = (x: string) => scaleRate(x);
  it("USD → INR, JPY (0 decimals) and KWD (3 decimals) → INR", () => {
    expect(convertMinor(10_000n, 2, 2, r("1"), r("83.5"))).toBe(835_000n);           // USD 100.00 → INR 8,350.00
    expect(convertMinor(1_000n, 0, 2, r("150"), r("83.5"))).toBe(55_667n);           // JPY 1,000 → INR 556.67 (556.666…)
    expect(convertMinor(1_234n, 3, 2, r("0.3075"), r("83.5"))).toBe(33_509n);        // KWD 1.234 → INR 335.09 (335.086…)
    expect(convertMinor(-10_000n, 2, 2, r("1"), r("83.5"))).toBe(-835_000n);         // a reversal stays negative
    expect(convertMinor(5n, 2, 0, r("1"), r("1"))).toBe(0n);                          // 0.05 → 0 (below half)
    expect(convertMinor(50n, 2, 0, r("1"), r("1"))).toBe(1n);                         // 0.50 → 1 (half up)
  });
  it("amounts beyond JavaScript's safe integers stay exact", () => {
    const big = 2n ** 60n;
    expect(convertMinor(big, 2, 2, r("1"), r("2"))).toBe(big * 2n);
  });
  it("rejects rates that aren't plain positive decimals", () => {
    for (const bad of ["0", "-1", "1e5", "abc", ""]) expect(() => scaleRate(bad)).toThrow();
  });
});

describe("M8-T02..T04: dashboard figures in the home currency", () => {
  it("one INR total from INR, USD and EUR; each currency's own total unchanged; KWD not converted", async () => {
    await setRates(today, RATES);
    const o = (await call(admin, "GET", "/dashboard/outstanding")).json();
    // own currencies untouched
    expect(Object.fromEntries(o.currencies.map((c: { currency: string; total_minor: string }) => [c.currency, c.total_minor])))
      .toEqual({ INR: "1000000", USD: "24000", EUR: "10000", KWD: "5000" });
    const c = o.converted;
    expect(c).toMatchObject({ available: true, home_currency: "INR", exponent: 2, rates_as_of: today, not_converted: ["KWD"], invoices: 3 });
    // INR 10,000.00 + USD 240.00 × 83.5 (20,040.00) + EUR 100.00 / 0.92 × 83.5 (9,076.09)
    expect(c.total_minor).toBe(String(1_000_000 + 2_004_000 + 907_609));
    const sum = Object.values(c.buckets as Record<string, string>).reduce((a, b) => a + BigInt(b), 0n);
    expect(sum.toString()).toBe(c.total_minor);
    expect(c.buckets.not_due).toBe("907609"); // the EUR invoice isn't due yet
  });

  it("M8-T07: money received is converted per day", async () => {
    const v = (await call(admin, "GET", "/dashboard/overview")).json();
    expect(v.received_converted).toMatchObject({ available: true, exponent: 2, total_minor: "83500", days: [{ date: today, amount_minor: "83500" }] });
  });

  it("M8-T03: no rates, or rates more than 7 days old → no conversion, with the reason", async () => {
    await owner.query("delete from fx_rates");
    expect((await call(admin, "GET", "/dashboard/outstanding")).json().converted).toEqual({ available: false, reason: "no_rates", rates_as_of: null });
    const old = (await owner.query("select ($1::date - 8)::text d", [today])).rows[0].d;
    await setRates(old, RATES);
    expect((await call(admin, "GET", "/dashboard/outstanding")).json().converted).toEqual({ available: false, reason: "stale_rates", rates_as_of: old });
    expect((await call(admin, "GET", "/dashboard/overview")).json().received_converted).toMatchObject({ available: false, reason: "stale_rates" });
    // per-currency figures are still there
    expect((await call(admin, "GET", "/dashboard/outstanding")).json().currencies).toHaveLength(4);
  });
});

describe("M8-T05/T06: the rates job and who can write rates", () => {
  it("saves a day's rates once (a repeat changes nothing); a bad answer saves nothing", async () => {
    await owner.query("delete from fx_rates");
    await owner.query("select pgmq.purge_queue('nochase_jobs')");
    const fake = makeFxRefresh(async () => ({ day: today, rates: RATES, source: "stand-in" }));
    for (let i = 0; i < 2; i++) {
      await owner.query("select private.enqueue_fx_refresh()");
      expect((await runJobs(db, { handlers: { fx_refresh: fake } })).done).toBe(1);
    }
    expect((await owner.query("select count(*)::int n, min(source) s from fx_rates where day = $1", [today])).rows[0]).toEqual({ n: 4, s: "stand-in" });

    const bad = makeFxRefresh(async () => ({ day: today, rates: { USD: 1, INR: -5 }, source: "stand-in-bad" }));
    await owner.query("select private.enqueue_fx_refresh()");
    const res = await runJobs(db, { handlers: { fx_refresh: bad } });
    expect(res.done).toBe(0);
    expect((await owner.query("select count(*)::int n from fx_rates where source = 'stand-in-bad'")).rows[0].n).toBe(0);
    expect((await owner.query("select per_usd::text r from fx_rates where day = $1 and currency = 'INR'", [today])).rows[0].r).toBe("83.5");
    await owner.query("select pgmq.purge_queue('nochase_jobs')");
  });

  it("a signed-in user can read rates but can't write them or call the save function", async () => {
    const as = (sql: string) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql)).then((r) => r.rows, (e: Error) => e.message);
    expect(((await as("select count(*)::int n from fx_rates")) as Array<{ n: number }>)[0]!.n).toBeGreaterThan(0);
    expect(await as("insert into fx_rates (day, currency, per_usd, source) values (current_date, 'ZZZ', 1, 'x')")).toMatch(/permission denied/);
    expect(await as("update fx_rates set per_usd = 1")).toMatch(/permission denied/);
    expect(await as("select private.fx_save(current_date, '{\"USD\":1}'::jsonb, 'x')")).toMatch(/permission denied/);
  });
});
