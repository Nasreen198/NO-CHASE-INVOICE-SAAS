#!/usr/bin/env node
/**
 * M12 evidence E8 (docs/implementation/milestone-12-xero-two-way-sync/next-steps.md §3): the same Idempotency-Key sent
 * twice gives ONE payment in Xero. Approved by Nasreen on 2026-12-14 for the Xero Demo Company only: 1.00 on INV-0012.
 * Goes through Composio's raw-request route, the one the push writer uses. Push in NoChase stays off; this script
 * is not part of the app.
 *
 * Fixed here, never taken from the command line: the organisation must be a "Demo Company", the invoice is INV-0012,
 * the amount is 1.00, the reference starts "NoChase E8". The key is never an argument and is never printed:
 * set COMPOSIO_API_KEY in your own terminal first.
 *
 *   node scripts/m12-e8-idempotency.mjs check  <connected_account_id> <user_id> <xero_tenant_id>   (read only)
 *   node scripts/m12-e8-idempotency.mjs run    <connected_account_id> <user_id> <xero_tenant_id>   (two PUTs, one key)
 *   node scripts/m12-e8-idempotency.mjs delete <connected_account_id> <user_id> <xero_tenant_id>   (deletes the E8 payment)
 */
import { randomBytes } from "node:crypto";

const BASE = "https://backend.composio.dev/api/v3.1";
const XERO = "https://api.xero.com/api.xro/2.0";
const INVOICE_NUMBER = "INV-0012";
const AMOUNT_CENTS = 100;
const REF = "NoChase E8";
const [mode, cid, uid, tenant] = process.argv.slice(2);
const key = process.env.COMPOSIO_API_KEY?.trim();
if (!["check", "run", "delete"].includes(mode) || !cid || !uid || !tenant) {
  console.error("Usage: node scripts/m12-e8-idempotency.mjs check|run|delete <connected_account_id> <user_id> <xero_tenant_id>");
  process.exit(2);
}
if (!key) { console.error("Set COMPOSIO_API_KEY in this terminal first (it is never printed)."); process.exit(2); }
const short = (s) => String(s ?? "").replace(/\s+/g, " ").slice(0, 200);
const cents = (v) => Math.round(Number(v) * 100);
const money = (c) => (c / 100).toFixed(2);
class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };

/** One Xero request through Composio; returns Xero's status and body, or stops on anything else. */
async function xero(method, path, body, extra = {}) {
  const parameters = Object.entries({ "Xero-tenant-id": tenant, Accept: "application/json", ...extra }).map(([name, value]) => ({ name, value, type: "header", in: "header" }));
  const res = await fetch(`${BASE}/tools/execute/proxy`, {
    method: "POST", signal: AbortSignal.timeout(30_000),
    headers: { "x-api-key": key, accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ connected_account_id: cid, user_id: uid, endpoint: `${XERO}${path}`, method, parameters, ...(body === undefined ? {} : { body }) }),
  });
  const text = await res.text();
  let j = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) stop(`Composio answered ${res.status}: ${short(j?.error?.message ?? text)} ${j?.error?.slug ? `[${j.error.slug}]` : ""}`);
  if (typeof j.status !== "number") stop(`Composio's answer has no Xero status (fields: ${Object.keys(j).join(", ")})`);
  let b = j.data; if (typeof b === "string") { try { b = JSON.parse(b); } catch { /* text */ } }
  return { status: j.status, body: b };
}

async function organisation() {
  const r = await xero("GET", "/Organisation");
  const name = String(r.body?.Organisations?.[0]?.Name ?? "");
  if (r.status !== 200 || !name) stop(`Couldn't read the organisation (Xero ${r.status})`);
  if (!/^Demo Company/i.test(name)) stop(`The organisation is "${name}", not a Demo Company. Nothing was done.`);
  return name;
}
async function invoice() {
  const r = await xero("GET", `/Invoices?InvoiceNumbers=${encodeURIComponent(INVOICE_NUMBER)}`);
  const list = (r.body?.Invoices ?? []).filter((i) => i.InvoiceNumber === INVOICE_NUMBER && i.Type === "ACCREC");
  if (r.status !== 200 || list.length !== 1) stop(`Expected one sales invoice ${INVOICE_NUMBER}, found ${list.length} (Xero ${r.status})`);
  const i = list[0];
  return { id: i.InvoiceID, status: i.Status, currency: i.CurrencyCode, total: cents(i.Total), due: cents(i.AmountDue), paid: cents(i.AmountPaid) };
}
async function payments(invoiceId) {
  const where = encodeURIComponent(`Invoice.InvoiceID==guid("${invoiceId}")`);
  const r = await xero("GET", `/Payments?where=${where}&page=1&pageSize=1000`);
  if (r.status !== 200 || !Array.isArray(r.body?.Payments)) stop(`Couldn't list the invoice's payments (Xero ${r.status})`);
  return r.body.Payments.map((p) => ({ id: p.PaymentID, status: p.Status, amount: cents(p.Amount), ref: String(p.Reference ?? ""), date: p.Date }));
}
const e8Of = (list) => list.filter((p) => p.ref.startsWith(REF) && p.status !== "DELETED");
const show = (label, i) => console.log(`  ${label.padEnd(22)}: ${INVOICE_NUMBER} ${i.status}, ${i.currency} total ${money(i.total)}, paid ${money(i.paid)}, due ${money(i.due)}`);

async function main() {
  console.log(`M12 E8 (${mode}). Started ${new Date().toISOString()}`);
  console.log(`  organisation          : ${await organisation()}`);
  const before = await invoice();
  show("invoice", before);
  const existing = e8Of(await payments(before.id));
  console.log(`  E8 payments in Xero   : ${existing.length}${existing.map((p) => ` [${p.id}, ${money(p.amount)}, ${p.status}]`).join("")}`);
  if (mode === "check") return;

  if (mode === "run") {
    if (before.status !== "AUTHORISED") stop(`${INVOICE_NUMBER} is ${before.status}, not open. Nothing was sent.`);
    if (before.due < AMOUNT_CENTS) stop(`${INVOICE_NUMBER} has only ${money(before.due)} due. Nothing was sent.`);
    if (existing.length) stop("An E8 payment already exists. Delete it first (mode delete). Nothing was sent.");
    const acc = await xero("GET", `/Accounts?where=${encodeURIComponent('Type=="BANK"&&Status=="ACTIVE"')}`);
    const bank = (acc.body?.Accounts ?? []).find((a) => !a.CurrencyCode || a.CurrencyCode === before.currency);
    if (acc.status !== 200 || !bank) stop(`No active ${before.currency} bank account found (Xero ${acc.status}). Nothing was sent.`);
    console.log(`  bank account          : ${short(bank.Name)}${bank.Code ? ` (${bank.Code})` : ""}`);

    const idem = `nochase-e8-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${randomBytes(4).toString("hex")}`;
    const today = new Date().toISOString().slice(0, 10);
    const body = { Payments: [{ Invoice: { InvoiceID: before.id }, Account: { AccountID: bank.AccountID }, Date: today, Amount: AMOUNT_CENTS / 100, Reference: `${REF} idempotency test ${today}` }] };
    console.log(`  Idempotency-Key       : ${idem}  (the same for both requests)`);
    const ids = [];
    for (const n of [1, 2]) {
      const r = await xero("PUT", "/Payments?SummarizeErrors=false", body, { "Idempotency-Key": idem });
      const p = r.body?.Payments?.[0];
      const errs = (p?.ValidationErrors ?? []).map((e) => e.Message).join("; ");
      console.log(`  request ${n}             : Xero ${r.status}, PaymentID ${p?.PaymentID ?? "(none)"}${errs ? `, errors: ${short(errs)}` : ""}${r.status >= 400 ? `, ${short(r.body?.Message ?? r.body?.Detail ?? JSON.stringify(r.body))}` : ""}`);
      ids.push(p?.PaymentID ?? null);
      if (r.status !== 200 || !p?.PaymentID || errs) stop(`Request ${n} didn't create the payment cleanly. Run "check" and tell Claude.`);
    }
    await new Promise((r) => setTimeout(r, 2000));
    const after = await invoice();
    const now = e8Of(await payments(before.id));
    show("invoice after", after);
    console.log(`  E8 payments in Xero   : ${now.length}${now.map((p) => ` [${p.id}, ${money(p.amount)}]`).join("")}`);
    const same = ids[0] === ids[1];
    const one = now.length === 1 && now[0].id === ids[0] && now[0].amount === AMOUNT_CENTS;
    const dropped = before.due - after.due === AMOUNT_CENTS;
    console.log(`  same PaymentID        : ${same ? "yes" : "NO"}`);
    console.log(`  exactly one payment   : ${one ? "yes" : "NO"}`);
    console.log(`  due dropped by 1.00   : ${dropped ? "yes" : `NO (${money(before.due)} -> ${money(after.due)})`}`);
    console.log(`  E8 verdict            : ${same && one && dropped ? "PASS" : "FAIL: tell Claude before doing anything else"}`);
    return;
  }

  // delete: only a payment this test made (reference "NoChase E8", 1.00, on INV-0012)
  if (existing.length === 0) { console.log("  nothing to delete"); return; }
  for (const p of existing) {
    if (p.amount !== AMOUNT_CENTS) stop(`Payment ${p.id} is ${money(p.amount)}, not 1.00. Not deleted.`);
    const r = await xero("POST", `/Payments/${encodeURIComponent(p.id)}`, { Payments: [{ PaymentID: p.id, Status: "DELETED" }] });
    const st = r.body?.Payments?.[0]?.Status;
    console.log(`  delete ${p.id}: Xero ${r.status}, status ${st ?? "(none)"}${r.status >= 400 ? `, ${short(r.body?.Message ?? r.body?.Detail ?? JSON.stringify(r.body))}` : ""}`);
  }
  await new Promise((r) => setTimeout(r, 2000));
  const after = await invoice();
  const left = e8Of(await payments(before.id));
  show("invoice after delete", after);
  console.log(`  E8 payments left      : ${left.length}`);
  console.log(`  balance restored      : ${after.due - before.due === AMOUNT_CENTS * existing.length && left.length === 0 ? `yes (due ${money(before.due)} -> ${money(after.due)})` : "NO: tell Claude"}`);
}

try { await main(); console.log("\nDone."); }
catch (e) { console.log(`\nSTOPPED: ${e instanceof Stop ? e.message : `${short(e?.name)} ${short(e?.message)}`}`); process.exitCode = 1; }
