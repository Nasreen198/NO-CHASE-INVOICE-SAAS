#!/usr/bin/env node
/**
 * M12 route probe: evidence E3, E4, E5 and E6 in docs/implementation/milestone-12-xero-two-way-sync/next-steps.md §3.
 * By default sends READ-ONLY requests (GET only; the `e7` mode below sends one PUT that creates nothing) to Xero through
 * Composio's raw-request route, the one the push writer uses
 * (POST /api/v3.1/tools/execute/proxy). Run on the TEST project's Demo Company connection only.
 *
 * The key is never an argument and is never printed: set COMPOSIO_API_KEY in your own terminal first.
 * Prints only status codes, header names, Xero's rate-limit counts, invoice numbers and short error texts.
 *
 *   node scripts/m12-route-probe.mjs <connected_account_id> <business_id> <xero_tenant_id>
 *
 * E7 (Idempotency-Key reaches Xero), a request that can't create anything: PUT /Payments with an EMPTY payment list
 * and a 200-character Idempotency-Key. Passes when Xero itself says the key is too long.
 *   node scripts/m12-route-probe.mjs e7 <connected_account_id> <business_id> <xero_tenant_id>
 */
const BASE = "https://backend.composio.dev/api/v3.1";
const XERO = "https://api.xero.com/api.xro/2.0";
const e7 = process.argv[2] === "e7";
const [cid, bid, tenant] = process.argv.slice(e7 ? 3 : 2);
const key = process.env.COMPOSIO_API_KEY?.trim();
if (!cid || !bid || !tenant) { console.error("Usage: node scripts/m12-route-probe.mjs <connected_account_id> <business_id> <xero_tenant_id>"); process.exit(2); }
if (!key) { console.error("Set COMPOSIO_API_KEY in this terminal first (it is never printed)."); process.exit(2); }

const path = `/Invoices?where=${encodeURIComponent('Type=="ACCREC"')}&Statuses=AUTHORISED&order=InvoiceNumber&page=1&pageSize=5`;
const short = (s) => String(s ?? "").replace(/\s+/g, " ").slice(0, 160);

async function probe(label, account, headers, write) {
  const parameters = Object.entries({ Accept: "application/json", ...headers }).map(([name, value]) => ({ name, value, type: "header", in: "header" }));
  const t0 = Date.now();
  let res, text;
  try {
    res = await fetch(`${BASE}/tools/execute/proxy`, {
      method: "POST", signal: AbortSignal.timeout(30_000),
      headers: { "x-api-key": key, accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(write
        // E7 only: nothing to create (an empty list). The body is fixed here, never taken from the command line.
        ? { connected_account_id: account, user_id: bid, endpoint: `${XERO}/Payments?SummarizeErrors=false`, method: "PUT", parameters, body: { Payments: [] } }
        : { connected_account_id: account, user_id: bid, endpoint: `${XERO}${path}`, method: "GET", parameters }),
    });
    text = await res.text();
  } catch (e) { console.log(`\n${label}\n  no answer: ${short(e?.name)} ${short(e?.message)}`); return; }
  let j = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
  const d = j?.data && typeof j.data === "object" && "status" in j.data ? j.data : j;
  const xh = d?.headers && typeof d.headers === "object" ? d.headers : {};
  const hv = (n) => Object.entries(xh).find(([k]) => k.toLowerCase() === n.toLowerCase())?.[1];
  let body = d?.data ?? d?.body; if (typeof body === "string") { try { body = JSON.parse(body); } catch { /* text */ } }
  const invoices = Array.isArray(body?.Invoices) ? body.Invoices : null;
  console.log(`\n${label}  (${Date.now() - t0} ms)`);
  console.log(`  Composio HTTP status : ${res.status}`);
  console.log(`  top-level fields     : ${Object.keys(j ?? {}).join(", ") || "(not JSON)"}`);
  console.log(`  Xero status (status) : ${d?.status ?? "(none)"}`);
  console.log(`  Xero header names    : ${Object.keys(xh).sort().join(", ") || "(none)"}`);
  console.log(`  X-MinLimit-Remaining : ${hv("X-MinLimit-Remaining") ?? "(missing)"}   X-DayLimit-Remaining: ${hv("X-DayLimit-Remaining") ?? "(missing)"}`);
  console.log(`  Xero-Correlation-Id  : ${hv("Xero-Correlation-Id") ? "present" : "(missing)"}`);
  console.log(`  invoices             : ${invoices ? invoices.map((i) => `${i.InvoiceNumber} (${i.Status})`).join(", ") || "none" : "(no invoice list)"}`);
  if (!invoices) console.log(`  error text           : ${short(j?.error?.message ?? body?.Detail ?? body?.Message ?? body?.Title ?? (typeof body === "string" ? body : ""))} ${j?.error?.slug ? `[${j.error.slug}]` : ""}`);
  if (write) {
    const payments = Array.isArray(body?.Payments) ? body.Payments : [];
    console.log(`  payments in answer   : ${payments.length}${payments.some((p) => p?.PaymentID) ? "  <-- a PaymentID came back: tell Claude straight away" : ""}`);
    const all = JSON.stringify(body ?? "").toLowerCase();
    console.log(`  E7 verdict           : ${/idempotency/.test(all) && /too long|length/.test(all) ? "PASS (Xero read the key and refused it as too long)" : "not shown (see the status and error text)"}`);
  }
}

if (e7) {
  console.log("M12 route probe E7 (PUT /Payments with an empty list; creates nothing). Started", new Date().toISOString());
  await probe("E7     empty payment list + 200-character Idempotency-Key", cid, { "Xero-tenant-id": tenant, "Idempotency-Key": "n".repeat(200) }, true);
  console.log("\nDone.");
} else {
  // (no process.exit: on Windows it can end Node mid-close with "Assertion failed … async.c")
  console.log("M12 route probe (GET only). Started", new Date().toISOString());
  await probe("E3+E5  read with Xero-tenant-id", cid, { "Xero-tenant-id": tenant });
  await probe("E4     same read WITHOUT Xero-tenant-id", cid, {});
  await probe("E6     read through a connection that doesn't exist", "ca_nochase_probe_missing", { "Xero-tenant-id": tenant });
  console.log("\nDone. For E6, check Composio's logs show ONE call for the missing connection (no retries).");
}
