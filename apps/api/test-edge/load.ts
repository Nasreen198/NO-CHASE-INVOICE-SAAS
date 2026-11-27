/**
 * M4b-T05: CPU per request at 5,000 invoices on the DEPLOYED test function, read from the Server-Timing header.
 *   deno run -A --unstable-sloppy-imports apps/api/test-edge/load.ts https://<test-ref>.supabase.co/functions/v1/api
 * Test project only (guards in test/local.ts); synthetic data. Fails if any request uses 1 s CPU or more.
 */
import { createUser, localStack } from "../test/local.ts";
localStack();
const base = (Deno.args[0] ?? "").replace(/\/$/, "");
if (!base.includes(".supabase.co/functions/v1/api")) throw new Error("Give the deployed test function URL");
const N = Number(Deno.args[1] ?? 5000);
const u = await createUser("edge-load");
const H = { authorization: `Bearer ${u.token}`, "content-type": "application/json", ...(Deno.env.get("API_REGION") ? { "x-region": Deno.env.get("API_REGION")! } : {}) };
let worst = 0;
async function timed(label: string, path: string, method = "GET", body?: unknown) {
  const t0 = performance.now();
  const r = await fetch(`${base}${path}`, { method, headers: H, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  const cpu = Number(/cpu;dur=([\d.]+)/.exec(r.headers.get("server-timing") ?? "")?.[1] ?? NaN);
  worst = Math.max(worst, cpu || 0);
  if (r.status >= 300) console.log(`  ${label}: ${text.slice(0, 200)}`);
  console.log(`${label.padEnd(36)} ${r.status}  cpu ${Number.isNaN(cpu) ? "?" : Math.round(cpu)} ms  wall ${Math.round(performance.now() - t0)} ms`);
  return text ? JSON.parse(text) : {};
}
await timed("POST /businesses", "/businesses", "POST", { name: "Edge Load", time_zone: "UTC", home_currency: "USD" });
const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const cur = ["USD", "EUR", "GBP", "JPY", "KWD", "INR"];
const rows = ["invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status"];
for (let i = 0; i < N; i++) {
  const c = i % 400, k = cur[c % cur.length]!;
  rows.push(`L-${i},Client ${c},AP,ap${c}@client${c}.example.com,${k},${k === "JPY" ? 1000 + i : k === "KWD" ? `${10 + (i % 90)}.500` : `${100 + (i % 900)}.00`},,${day((i * 7) % 150 - 30)},,,`);
}
const p = await timed(`POST /imports/invoices (${N} rows)`, "/imports/invoices", "POST", { csv: rows.join("\n") });
await timed("POST /imports/:id/commit", `/imports/${p.batch_id}/commit`, "POST", {});
const pays = ["invoice_number,amount,currency,paid_on,reference"];
for (let i = 0; i < N; i += 5) { const k = cur[(i % 400) % cur.length]!; pays.push(`L-${i},${k === "JPY" ? "100" : k === "KWD" ? "1.000" : "10.00"},${k},${day(i % 80)},P-${i}`); }
const pp = await timed(`POST /imports/payments (${pays.length - 1} rows)`, "/imports/payments", "POST", { csv: pays.join("\n") });
await timed("POST /imports/:id/commit (payments)", `/imports/${pp.batch_id}/commit`, "POST", {});
const dr = await timed("POST /jobs/daily/run", "/jobs/daily/run", "POST", {});
console.log(`  daily check run ${dr.run_id}: drafted ${dr.drafted} of ${dr.ready_clients} ready clients so far; continuing in the background: ${dr.continuing}`);
for (const path of ["/dashboard/outstanding", "/dashboard/overview", "/nav-counts", "/needs-you-today", "/priority", "/invoices?limit=100", "/dashboard/activity", "/tasks", "/clients", "/audit?limit=100"]) await timed(`GET ${path}`, path);
console.log(worst && worst < 1000 ? `PASS  worst CPU ${Math.round(worst)} ms (< 1000 ms; Supabase limit 2000 ms)` : `FAIL  worst CPU ${worst} ms`);
Deno.exit(worst && worst < 1000 ? 0 : 1);
