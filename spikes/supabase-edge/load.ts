// Spike (2026-11-25): tenant separation and CPU time per request under Deno, at 5,000 invoices.
// TEST project only (guards in apps/api/test/local.ts). Synthetic data. Prints no secrets.
import process from "node:process";
import { buildApp } from "../../apps/api/src/app.ts";
import { createVerifier } from "../../apps/api/src/auth.ts";
import { createPool } from "../../apps/api/src/db.ts";
import { createUser, localStack } from "../../apps/api/test/local.ts";

const N = Number(Deno.args[0] ?? 5000);
const st = localStack();
const db = createPool(st.apiDbUrl);
const app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 100000, logger: false } as never);
await app.ready();
const [a, b] = await Promise.all([createUser("spike-a"), createUser("spike-b")]);
const H = (u: { token: string }) => ({ authorization: `Bearer ${u.token}` });

async function timed(label: string, u: { token: string }, method: "GET" | "POST", url: string, payload?: unknown) {
  const c0 = process.cpuUsage(); const w0 = performance.now();
  const r = await app.inject({ method, url, headers: H(u), ...(payload === undefined ? {} : { payload: payload as object }) });
  const c = process.cpuUsage(c0);
  console.log(`${label.padEnd(34)} status ${r.statusCode}  cpu ${Math.round((c.user + c.system) / 1000)} ms  wall ${Math.round(performance.now() - w0)} ms`);
  return r;
}

await app.inject({ method: "POST", url: "/businesses", headers: H(a), payload: { name: "Spike A", time_zone: "UTC", home_currency: "USD" } });
await app.inject({ method: "POST", url: "/businesses", headers: H(b), payload: { name: "Spike B", time_zone: "UTC", home_currency: "USD" } });

const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const cur = ["USD", "EUR", "GBP", "JPY", "KWD", "INR"];
const rows = ["invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status"];
for (let i = 0; i < N; i++) {
  const c = i % 400; const k = cur[c % cur.length];
  const amt = k === "JPY" ? String(1000 + i) : k === "KWD" ? `${10 + (i % 90)}.500` : `${100 + (i % 900)}.00`;
  rows.push(`S-${i},Client ${c},AP,ap${c}@client${c}.example.com,${k},${amt},,${day((i * 7) % 150 - 30)},,,`);
}
const prev = await timed(`POST /imports/invoices (${N} rows)`, a, "POST", "/imports/invoices", { csv: rows.join("\n") });
const p = prev.json();
console.log("  preview errors", p.errors?.length ?? p.message);
if (p.batch_id) await timed("POST /imports/:id/commit", a, "POST", `/imports/${p.batch_id}/commit`, {});
const pays = ["invoice_number,amount,currency,paid_on,reference"];
for (let i = 0; i < N; i += 5) { const k = cur[(i % 400) % cur.length]; pays.push(`S-${i},${k === "JPY" ? "100" : k === "KWD" ? "1.000" : "10.00"},${k},${day(i % 80)},P-${i}`); }
const pp = await timed(`POST /imports/payments (${pays.length - 1} rows)`, a, "POST", "/imports/payments", { csv: pays.join("\n") });
if (pp.json().batch_id) await timed("POST /imports/:id/commit (payments)", a, "POST", `/imports/${pp.json().batch_id}/commit`, {});

for (const url of ["/dashboard/outstanding", "/dashboard/overview", "/nav-counts", "/needs-you-today", "/priority", "/invoices?limit=100"]) await timed(`GET ${url}`, a, "GET", url);

// tenant separation: B must not see A's invoices
const one = (await app.inject({ method: "GET", url: "/invoices?limit=1", headers: H(a) })).json().items[0];
const cross = await timed("B reads A's invoice (expect 404)", b, "GET", `/invoices/${one.id}/detail`);
const bList = (await app.inject({ method: "GET", url: "/invoices?limit=5", headers: H(b) })).json();
console.log("  B sees invoices:", bList.total, "| A's invoice from B:", cross.statusCode);
await app.close(); await db.end();
