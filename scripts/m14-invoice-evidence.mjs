#!/usr/bin/env node
/**
 * M14 evidence E10-E15 (docs/implementation/milestone-14-xero-invoice-push/milestone.md §6): how Xero answers when
 * invoices and contacts are created through Composio's raw-request route. Not part of the app; nothing in NoChase changes.
 *
 * Fixed here, never taken from the command line: the organisation must be a "Demo Company"; every invoice is a DRAFT
 * (never approved, never emailed) with a number starting "NC-E1"; the contact's name starts "NoChase M14 Test" and has
 * no email address. The key is never an argument and is never printed: set COMPOSIO_API_KEY in your own terminal first.
 *
 *   node scripts/m14-invoice-evidence.mjs check   <connected_account_id> <user_id> <xero_tenant_id>   (read only)
 *   node scripts/m14-invoice-evidence.mjs run     <connected_account_id> <user_id> <xero_tenant_id>   (1 contact, up to 4 drafts)
 *   node scripts/m14-invoice-evidence.mjs e13     <connected_account_id> <user_id> <xero_tenant_id>   (E13 only: 1 draft, after "run")
 *   node scripts/m14-invoice-evidence.mjs cleanup <connected_account_id> <user_id> <xero_tenant_id>   (deletes the drafts, archives the contact)
 */
import { randomBytes } from "node:crypto";

const BASE = "https://backend.composio.dev/api/v3.1";
const XERO = "https://api.xero.com/api.xro/2.0";
const CONTACT = "NoChase M14 Test";
const NUMBERS = { e10: "NC-E10-TEST", e13: "NC-E13-TEST", e14: "NC-E14-TEST" }; // E11 uses E10's number again
const [mode, cid, uid, tenant] = process.argv.slice(2);
const key = process.env.COMPOSIO_API_KEY?.trim();
const short = (s) => String(s ?? "").replace(/\s+/g, " ").slice(0, 240);
const cents = (v) => Math.round(Number(v) * 100);
const money = (c) => (c / 100).toFixed(2);
const line = (label, text) => console.log(`  ${label.padEnd(24)}: ${text}`);
const newKey = (t) => `nochase-m14-${t}-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${randomBytes(4).toString("hex")}`;
class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };

/** One Xero request through Composio; returns Xero's status and body, or stops when Composio itself refuses. */
async function xero(method, path, body, idem) {
  const headers = { "Xero-tenant-id": tenant, Accept: "application/json", ...(idem ? { "Idempotency-Key": idem } : {}) };
  const parameters = Object.entries(headers).map(([name, value]) => ({ name, value, type: "header", in: "header" }));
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
/** Xero's own words for a refusal, wherever it put them. */
function why(r, list) {
  const items = [...(r.body?.[list] ?? []), ...(r.body?.Elements ?? [])];
  const msgs = items.flatMap((i) => (i?.ValidationErrors ?? []).map((e) => e.Message));
  return short(msgs.length ? [...new Set(msgs)].join("; ") : r.body?.Detail ?? r.body?.Message ?? (r.status >= 400 ? JSON.stringify(r.body) : ""));
}
async function read(path, list) {
  const r = await xero("GET", path);
  if (r.status !== 200 || !Array.isArray(r.body?.[list])) stop(`Couldn't read ${list} (Xero ${r.status}: ${why(r, list)}). Is the permission for it on this connection?`);
  return r.body[list];
}
/** Reads that mustn't be allowed on this connection (E15). */
async function refused(path) { const r = await xero("GET", path); return { ok: r.status === 401 || r.status === 403, status: r.status }; }

const contacts = async () => (await read(`/Contacts?where=${encodeURIComponent(`Name.StartsWith("${CONTACT}")`)}`, "Contacts"))
  .filter((c) => String(c.Name).startsWith(CONTACT) && c.ContactStatus !== "ARCHIVED");
const ours = new Set(Object.values(NUMBERS));
const drafts = async () => (await read(`/Invoices?InvoiceNumbers=${[...ours].join(",")}`, "Invoices"))
  .filter((i) => ours.has(i.InvoiceNumber) && i.Type === "ACCREC" && !["DELETED", "VOIDED"].includes(i.Status));

async function setup() {
  const org = (await read("/Organisation", "Organisations"))[0];
  const name = String(org?.Name ?? "");
  if (!/^Demo Company/i.test(name)) stop(`The organisation is "${name}", not a Demo Company. Nothing was done.`);
  line("organisation", `${name}, base currency ${org.BaseCurrency}`);
  const currencies = (await read("/Currencies", "Currencies")).map((c) => c.Code);
  line("currencies", currencies.join(", "));
  const account = (await read(`/Accounts?where=${encodeURIComponent('Class=="REVENUE"&&Status=="ACTIVE"')}`, "Accounts"))
    .filter((a) => a.Code).sort((a, b) => (b.Type === "SALES" || b.Type === "REVENUE" ? 1 : 0) - (a.Type === "SALES" || a.Type === "REVENUE" ? 1 : 0))[0];
  if (!account) stop("No active sales account with a code. Nothing was done.");
  line("sales account", `${short(account.Name)} (${account.Code})`);
  const rates = (await read("/TaxRates", "TaxRates")).filter((t) => t.Status === "ACTIVE" && t.CanApplyToRevenue);
  line("tax rates for sales", rates.map((t) => `${short(t.Name)} ${Number(t.EffectiveRate)}% [${t.TaxType}]`).join("; "));
  // Fewest parts first: a combined rate (state + city, CGST + SGST) may round each part. E13 prints the parts.
  const parts = (t) => (t.TaxComponents ?? []).length;
  const above = rates.filter((t) => Number(t.EffectiveRate) > 0).sort((a, b) => parts(a) - parts(b) || (b.TaxType === "OUTPUT") - (a.TaxType === "OUTPUT"));
  const taxed = above.find((t) => Number(t.EffectiveRate) === 18) ?? above[0];
  const zero = rates.find((t) => Number(t.EffectiveRate) === 0);
  return { base: org.BaseCurrency, currencies, account: account.Code, taxed, zero };
}

/** Three lines whose tax differs by a cent or more when rounded per line instead of once on the subtotal (M9's way). */
function roundingLines(rate) {
  for (let c = 101; c < 400; c += 1) {
    const perLine = 3 * Math.round((c * rate) / 100), once = Math.round((3 * c * rate) / 100);
    if (perLine !== once) return { price: c, perLine: 3 * c + perLine, once: 3 * c + once };
  }
  return null;
}
const draftBody = (s, number, contactId, currency, lines, tax) => ({ Invoices: [{
  Type: "ACCREC", Status: "DRAFT", InvoiceNumber: number, Reference: "NoChase M14 evidence", Contact: { ContactID: contactId },
  Date: new Date().toISOString().slice(0, 10), DueDate: new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10),
  CurrencyCode: currency, LineAmountTypes: "Exclusive",
  LineItems: lines.map((p, i) => ({ Description: `Test line ${i + 1}`, Quantity: 1, UnitAmount: p / 100, AccountCode: s.account, TaxType: tax.TaxType })),
}] });
async function create(body, idem) {
  const r = await xero("PUT", "/Invoices?SummarizeErrors=false", body, idem);
  const i = r.body?.Invoices?.[0];
  const bad = r.status >= 400 || i?.HasErrors === true || i?.StatusAttributeString === "ERROR" || (i?.ValidationErrors ?? []).length > 0;
  const id = !bad && i?.InvoiceID && !/^0{8}-/.test(i.InvoiceID) ? i.InvoiceID : null;
  return { status: r.status, id, inv: i, why: why(r, "Invoices") };
}
const told = (r) => `Xero ${r.status}, ${r.id ? `InvoiceID ${r.id} (${r.inv.Status}, total ${r.inv.Total})` : "nothing created"}${r.why ? `: ${r.why}` : ""}`;

async function e13(s, contactId) {
  console.log("\nE13: tax rounding");
  const rate = Number(s.taxed?.EffectiveRate ?? 0), p = rate > 0 ? roundingLines(rate) : null;
  if (!p) { line("skipped", "no sales tax rate above 0% that rounds differently"); return "NOT RUN"; }
  line("tax rate", `${short(s.taxed.Name)} ${rate}%, parts: ${(s.taxed.TaxComponents ?? []).map((c) => `${short(c.Name)} ${c.Rate}%${c.IsCompound ? " compound" : ""}`).join(" + ") || "one"}`);
  line("lines", `3 x ${money(p.price)}${rate === 18 ? "" : " (this organisation has no 18% sales rate)"}`);
  const r = await create(draftBody(s, NUMBERS.e13, contactId, s.base, [p.price, p.price, p.price], s.taxed), newKey("e13")); line("request", told(r));
  if (!r.id) return "FAIL: not created";
  const t = cents(r.inv.Total);
  line("Xero's tax", `per line ${(r.inv.LineItems ?? []).map((l) => l.TaxAmount).join(", ")}; in all ${r.inv.TotalTax}`);
  line("totals", `NoChase ${money(p.once)}, rounded per line ${money(p.perLine)}, Xero ${money(t)}`);
  return t === p.once ? "ANSWER: same total as NoChase" : t === p.perLine ? `ANSWER: Xero rounds per line, ${money(Math.abs(t - p.once))} apart` : "ANSWER: another total, tell Claude";
}

/** Only E13, with the contact "run" made: one more draft. */
async function only13() {
  const s = await setup();
  const [c, i] = [await contacts(), await drafts()];
  if (c.length !== 1) stop(`Expected the one test contact from "run", found ${c.length}. Nothing was sent.`);
  if (i.some((x) => x.InvoiceNumber === NUMBERS.e13)) stop(`${NUMBERS.e13} already exists. Nothing was sent.`);
  const v = await e13(s, c[0].ContactID);
  console.log("\nResult"); line("E13", v);
}

async function run() {
  const s = await setup();
  if (!s.zero) stop("No 0% sales tax rate found. Nothing was sent.");
  const [oldC, oldI] = [await contacts(), await drafts()];
  if (oldC.length || oldI.length) stop(`Test data from an earlier run exists (${oldC.length} contacts, ${oldI.length} invoices). Run "cleanup" first. Nothing was sent.`);
  const verdicts = {};

  console.log("\nE12: a contact, then the same name again");
  const cname = `${CONTACT} ${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
  const put = () => xero("PUT", "/Contacts?SummarizeErrors=false", { Contacts: [{ Name: cname }] }, newKey("e12"));
  const c1 = await put(); const contactId = c1.body?.Contacts?.[0]?.ContactID;
  line("first", `Xero ${c1.status}, ContactID ${contactId ?? "(none)"} ${why(c1, "Contacts")}`);
  if (c1.status !== 200 || !contactId || (c1.body.Contacts[0].ValidationErrors ?? []).length) stop("The contact wasn't created, so the rest can't run.");
  const c2 = await put();
  line("same name, new key", `Xero ${c2.status}, ContactID ${c2.body?.Contacts?.[0]?.ContactID ?? "(none)"} ${why(c2, "Contacts")}`);
  const nC = (await contacts()).filter((c) => c.Name === cname).length;
  line("contacts with the name", nC);
  verdicts.E12 = nC === 1 ? "PASS: never a second contact" : `NOTE: ${nC} contacts with one name`;

  console.log("\nE10: the same Idempotency-Key twice");
  const same = draftBody(s, NUMBERS.e10, contactId, s.base, [10000], s.zero), k = newKey("e10");
  const a = await create(same, k); line("request 1", told(a));
  if (!a.id) stop("The first draft wasn't created. Tell Claude.");
  const b = await create(same, k); line("request 2, same key", told(b));
  const n10 = (await drafts()).filter((i) => i.InvoiceNumber === NUMBERS.e10).length;
  line("invoices with the number", n10);
  verdicts.E10 = b.id === a.id && n10 === 1 ? "PASS: one invoice" : "FAIL";

  console.log("\nE11: the same invoice number again, with a new key");
  const d = await create(same, newKey("e11")); line("request", told(d));
  const n11 = (await drafts()).filter((i) => i.InvoiceNumber === NUMBERS.e10).length;
  line("invoices with the number", n11);
  verdicts.E11 = n11 === 1 ? (d.id === a.id ? "NOTE: Xero changed the existing invoice instead of refusing" : "ANSWER: refused, still one invoice") : `ANSWER: accepted, now ${n11} invoices with one number`;

  verdicts.E13 = await e13(s, contactId);

  console.log("\nE14: a currency the organisation doesn't have");
  const missing = ["KWD", "ISK", "XOF", "PYG"].find((x) => !s.currencies.includes(x));
  const e = await create(draftBody(s, NUMBERS.e14, contactId, missing, [10000], s.zero), newKey("e14")); line(`request in ${missing}`, told(e));
  verdicts.E14 = e.id ? `ANSWER: accepted, invoice currency ${e.inv.CurrencyCode}` : "ANSWER: refused";

  console.log("\nE15: what else this connection may read");
  const no = {}; for (const x of ["BankTransactions", "ManualJournals"]) { no[x] = await refused(`/${x}?page=1`); line(x, no[x].ok ? `refused (${no[x].status})` : `NOT refused (${no[x].status})`); }
  verdicts.E15 = Object.values(no).every((x) => x.ok) ? "PASS: invoice and contact created, the others refused" : "NOTE: more access than expected";

  console.log("\nResults");
  for (const id of ["E10", "E11", "E12", "E13", "E14", "E15"]) line(id, verdicts[id]);
  console.log('\nThe test drafts and contact are still in the Demo Company. Next: run "cleanup".');
}

async function cleanup() {
  await setup();
  for (const i of await drafts()) {
    if (i.Status !== "DRAFT") { line(i.InvoiceNumber, `is ${i.Status}, not a draft: left alone, tell Claude`); continue; }
    const r = await xero("POST", `/Invoices/${encodeURIComponent(i.InvoiceID)}`, { Invoices: [{ InvoiceID: i.InvoiceID, Status: "DELETED" }] });
    line(`delete ${i.InvoiceNumber}`, `Xero ${r.status}, ${r.body?.Invoices?.[0]?.Status ?? "(no status)"} ${why(r, "Invoices")}`);
  }
  for (const c of await contacts()) {
    const r = await xero("POST", `/Contacts/${encodeURIComponent(c.ContactID)}`, { Contacts: [{ ContactID: c.ContactID, ContactStatus: "ARCHIVED" }] });
    line("archive contact", `${c.Name}: Xero ${r.status}, ${r.body?.Contacts?.[0]?.ContactStatus ?? "(no status)"} ${why(r, "Contacts")}`);
  }
  const [c, i] = [await contacts(), await drafts()];
  line("left over", c.length || i.length ? `${i.length} invoices, ${c.length} contacts: tell Claude` : "nothing");
}

async function check() {
  await setup();
  line("test contacts", (await contacts()).length);
  line("test invoices", (await drafts()).length);
}

const modes = { check, run, e13: only13, cleanup };
if (!Object.hasOwn(modes, mode ?? "") || !cid || !uid || !tenant) {
  console.error("Usage: node scripts/m14-invoice-evidence.mjs check|run|e13|cleanup <connected_account_id> <user_id> <xero_tenant_id>");
  process.exitCode = 2;
} else if (!key) {
  console.error("Set COMPOSIO_API_KEY in this terminal first (it is never printed).");
  process.exitCode = 2;
} else {
  console.log(`M14 evidence (${mode}). Started ${new Date().toISOString()}`);
  try { await modes[mode](); console.log("\nDone."); }
  catch (e) { console.log(`\nSTOPPED: ${e instanceof Stop ? e.message : `${short(e?.name)} ${short(e?.message)}`}`); process.exitCode = 1; }
}
