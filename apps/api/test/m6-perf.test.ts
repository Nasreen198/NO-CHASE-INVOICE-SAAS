/**
 * M6-T09 (NFR-PERF) guard: the dashboard's requests at 1,000 invoices, warm. The 2 s target itself is measured on the
 * DEPLOYED function next to the database (test-edge/load.ts: 0.25-0.65 s on 2026-11-27). From here every database
 * round trip crosses to Ireland (~0.15 s each), so this local guard allows 5 s: it catches a query-per-invoice slip.
 * TEST project only, synthetic data. Measured from the test machine to the EU database, so it includes network
 * round trips the deployed function (same region as the database) doesn't pay: a stricter check than production.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail } from "../src/email.js";
import { createUser, localStack } from "./local.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 900_000 }); // setup imports 1,000 invoices: slow when the whole suite runs at once
let app: FastifyInstance;
let db: Db;
let token = "";
const N = 1000;
const DASHBOARD = ["/dashboard/outstanding", "/dashboard/overview", "/needs-you-today", "/priority", "/dashboard/activity", "/nav-counts", "/tasks", "/jobs/daily/last"];
const get = (url: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000, email: { provider: new FakeEmail(), allowlist: [], dailyLimit: 1_000_000 } });
  await app.ready();
  const u = await createUser("m6-perf");
  token = u.token;
  const post = (url: string, payload: object) => app.inject({ method: "POST", url, headers: { authorization: `Bearer ${token}` }, payload });
  await post("/businesses", { name: "Perf Co", time_zone: "Asia/Kolkata", home_currency: "INR" });
  const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const cur = ["INR", "USD", "EUR", "GBP", "JPY", "KWD"];
  const rows = ["invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status"];
  for (let i = 0; i < N; i++) {
    const c = i % 150, k = cur[c % cur.length]!;
    rows.push(`P-${i},Client ${c},AP,ap${c}@client${c}.example.com,${k},${k === "JPY" ? 1000 + i : k === "KWD" ? `${10 + (i % 90)}.500` : `${100 + (i % 900)}.00`},,${day((i * 7) % 150 - 30)},,,`);
  }
  const p = await post("/imports/invoices", { csv: rows.join("\n") });
  expect((await post(`/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
  const pays = ["invoice_number,amount,currency,paid_on,reference"];
  for (let i = 0; i < N; i += 4) { const k = cur[(i % 150) % cur.length]!; pays.push(`P-${i},${k === "JPY" ? "100" : k === "KWD" ? "1.000" : "10.00"},${k},${day(i % 60)},R-${i}`); }
  const pp = await post("/imports/payments", { csv: pays.join("\n") });
  expect((await post(`/imports/${pp.json().batch_id}/commit`, {})).statusCode).toBe(200);
  // the daily job, so the activity card and tasks have something to read
  const cpu0 = process.cpuUsage(); const t0 = performance.now();
  const run = await post("/jobs/daily/run", {});
  const cpu = process.cpuUsage(cpu0);
  console.log("daily check at 1,000 invoices:", run.statusCode, JSON.stringify(run.json()), "cpu ms", Math.round((cpu.user + cpu.system) / 1000), "wall ms", Math.round(performance.now() - t0));
  expect(run.statusCode).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
});

describe("M6-T09: dashboard at 1,000 invoices (warm)", () => {
  it("every dashboard request stays well clear of slow (< 5 s locally; 2 s target checked on the deployed function)", async () => {
    for (const path of DASHBOARD) expect((await get(path)).statusCode, path).toBe(200); // warm-up
    const times: Record<string, number> = {};
    for (const path of DASHBOARD) {
      const t0 = performance.now();
      const r = await get(path);
      times[path] = Math.round(performance.now() - t0);
      expect(r.statusCode, path).toBe(200);
    }
    console.log("M6-T09 timings (ms):", JSON.stringify(times));
    for (const [path, ms] of Object.entries(times)) expect(ms, path).toBeLessThan(5000);
  });
});
