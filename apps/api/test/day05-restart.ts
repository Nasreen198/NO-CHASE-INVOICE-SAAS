/**
 * Day 5 check: records survive a restart, amounts are exact, and another business can't see them.
 * Runs against the TEST project only (apps/api/.env.test; local.ts refuses the demo project). Synthetic data only.
 *
 *   npx tsx test/day05-restart.ts write   # process 1: two synthetic users and businesses, one client + invoice for A, then exits
 *   npx tsx test/day05-restart.ts read    # process 2: a NEW app and database pool read the same records back
 *
 * Between the two runs nothing is kept in memory: the only link is a small state file in the system temp folder
 * (ids and the synthetic test logins), which the read step deletes. Nothing is written inside the repository.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

const STATE = join(tmpdir(), "nochase-day05-restart.json");
interface State { a: { email: string; password: string }; b: { email: string; password: string }; invoiceId: string; customerId: string; pid: number }

// Amounts chosen to catch float rounding: 0.10 + 0.20 is 0.30000000000000004 in floating point.
const LINES = [
  { description: "Synthetic item A", quantity: "1", unit_price: "0.10" },
  { description: "Synthetic item B", quantity: "1", unit_price: "0.20" },
  { description: "Synthetic design work", quantity: "2.5", unit_price: "1234.56" },
];
// Expected in paise, worked out with integers only: 10 + 20 + 2.5 x 123456 = 308670.
const EXPECTED_TOTAL = (10n + 20n + (5n * 123456n) / 2n).toString();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}${detail ? ` -- ${detail}` : ""}`);
};

async function login(email: string, password: string): Promise<string> {
  const st = localStack();
  const r = await fetch(`${st.apiUrl}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: st.anonKey, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`login failed: ${r.status}`);
  return ((await r.json()) as { access_token: string }).access_token;
}

async function startApp() {
  const st = localStack();
  const db = createPool(st.apiDbUrl);
  const app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [] });
  await app.ready();
  return { app, close: async () => { await app.close(); await db.end(); } };
}

async function write() {
  const [ua, ub] = await Promise.all([createUser("day05-a"), createUser("day05-b")]);
  const { app, close } = await startApp();
  const call = (token: string, method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
  const tag = Math.random().toString(36).slice(2, 8);
  const ba = await call(ua.token, "POST", "/businesses", { name: `Day5 Studio A ${tag}`, time_zone: "Asia/Kolkata", home_currency: "INR" });
  const bb = await call(ub.token, "POST", "/businesses", { name: `Day5 Studio B ${tag}`, time_zone: "Europe/London", home_currency: "GBP" });
  check("business A created (201)", ba.statusCode === 201, String(ba.statusCode));
  check("business B created (201)", bb.statusCode === 201, String(bb.statusCode));
  const today = new Date().toISOString().slice(0, 10);
  const inv = await call(ua.token, "POST", "/invoices", {
    new_client: { name: `Synthetic Client ${tag}`, email: `ap-${tag}@example.com`, contact_name: "Accounts Team", phone: "+91 98765 43210" },
    currency: "INR", issue_date: today, terms_days: 30, tax_rate: "0", lines: LINES,
  });
  check("invoice created by A (201)", inv.statusCode === 201, String(inv.statusCode));
  const body = inv.json() as { id: string; total_minor: string };
  check(`total is exactly ${EXPECTED_TOTAL} paise when saved`, body.total_minor === EXPECTED_TOTAL, `got ${body.total_minor}`);
  const detail = (await call(ua.token, "GET", `/invoices/${body.id}/detail`)).json() as { customer_id: string };
  await close();
  writeFileSync(STATE, JSON.stringify({ a: { email: ua.email, password: ua.password }, b: { email: ub.email, password: ub.password },
    invoiceId: body.id, customerId: detail.customer_id, pid: process.pid } satisfies State));
  console.log(`write step done in process ${process.pid}; app and database pool closed`);
}

async function read() {
  if (!existsSync(STATE)) throw new Error("Run the write step first");
  const s = JSON.parse(readFileSync(STATE, "utf8")) as State;
  check("this is a different process from the write step", s.pid !== process.pid, `write ${s.pid}, read ${process.pid}`);
  const [ta, tb] = [await login(s.a.email, s.a.password), await login(s.b.email, s.b.password)];
  const { app, close } = await startApp();
  const call = (token: string, url: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}` } });
  const owner = ownerPool();
  try {
    const a = await call(ta, `/invoices/${s.invoiceId}`);
    check("A reads its invoice after the restart (200)", a.statusCode === 200, String(a.statusCode));
    check(`total still exactly ${EXPECTED_TOTAL} paise`, (a.json() as { total_minor: string }).total_minor === EXPECTED_TOTAL);
    const lines = ((await call(ta, `/invoices/${s.invoiceId}/detail`)).json() as { lines: Array<{ unit_price_minor: string }> }).lines;
    check("the three lines are back with exact unit prices (10, 20, 123456)", lines.map((l) => l.unit_price_minor).join(",") === "10,20,123456",
      lines.map((l) => l.unit_price_minor).join(","));
    const clientA = await call(ta, `/clients/${s.customerId}`);
    check("A reads its client after the restart (200)", clientA.statusCode === 200, String(clientA.statusCode));
    const bInv = await call(tb, `/invoices/${s.invoiceId}`);
    check("B asking for A's invoice gets 404 (not 403, so it can't tell the id exists)", bInv.statusCode === 404, String(bInv.statusCode));
    const bClient = await call(tb, `/clients/${s.customerId}`);
    check("B asking for A's client gets 404", bClient.statusCode === 404, String(bClient.statusCode));
    const bList = (await call(tb, "/clients")).json() as unknown;
    check("B's client list doesn't contain A's client", !JSON.stringify(bList).includes(s.customerId));
    const noToken = await app.inject({ method: "GET", url: `/invoices/${s.invoiceId}` });
    check("no sign-in token gets 401", noToken.statusCode === 401, String(noToken.statusCode));
    const types = (await owner.query(
      `select table_name || '.' || column_name as col, data_type from information_schema.columns
        where table_schema = 'public' and column_name in ('total_minor', 'unit_price_minor', 'amount_minor', 'line_total_minor')
        order by 1`)).rows as Array<{ col: string; data_type: string }>;
    check("every money column in public is bigint (whole minor units, no float)", types.length > 0 && types.every((t) => t.data_type === "bigint"),
      types.map((t) => `${t.col}=${t.data_type}`).join(", "));
  } finally {
    await close();
    await owner.end();
    rmSync(STATE, { force: true });
  }
}

const step = process.argv[2];
if (step === "write") await write();
else if (step === "read") await read();
else throw new Error("Usage: npx tsx test/day05-restart.ts write|read");
console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);
