/**
 * Milestone 14 (D82, Razeen 2026-12-15 via Nasreen): create invoices made in NoChase in Xero, as DRAFTs.
 * Plan: docs/implementation/milestone-14-xero-invoice-push/milestone.md (section 4). Routes: routes-m14.ts.
 *
 * A person prepares, an Admin approves exactly what is shown, and the push job sends it. Off unless the server flag
 * ACCOUNTING_PUSH_ENABLED=true is set and an Admin switched "Send invoices to Xero" on (its own switch, D82 #13).
 * The calls to Xero are in accounting-push.ts (the only file that may make them).
 *
 * Guards against creating it twice: one live row per invoice; one run at a time per row (claim token); the invoice
 * number is looked up before every new send; Xero's Idempotency-Key (kept 6 minutes there, reused here for 5); no cancel
 * once a send was attempted; and Xero itself refuses a number it already has (E11). Xero refuses with HTTP 200 (E11, E12,
 * E14), so only an answer with a real InvoiceID and no validation errors counts as created.
 */
import { createHash } from "node:crypto";
import { withUser, type Db, type Tx } from "./db.js";
import type { JobHandler } from "./jobs.js";
import { writeAudit } from "./audit.js";
import { toDecimal } from "./money.js";
import { minorOf } from "./accounting-sync.js";
import { quantityText } from "./invoice-math.js";
import {
  newIdempotencyKey, pushConnection, runPushJob,
  type BooksWriter, type ConfigWithPush, type NewInvoice, type PushConfig, type PushConn, type PushRunSummary, type XeroContact, type XeroResult, type XeroSalesInvoice,
} from "./accounting-push.js";

const halfUp = (n: bigint, d: bigint) => (n * 2n + d) / (2n * d);

// ---------------------------------------------------------------------------------------------------------------
// What goes to Xero, read from NoChase
// ---------------------------------------------------------------------------------------------------------------
export interface InvoiceContent {
  number: string; reference: string | null; issue_date: string; due_date: string; currency: string; exponent: number;
  lines: Array<{ description: string; quantity: string; unit_price: string; line_total: string }>;
  subtotal: string; tax: string; total: string;
  tax_rate: string; tax_type: string; tax_name: string; account_code: string; account_name: string | null;
  client: { name: string; email: string | null; address: string | null };
}
/** What is saved with the row: the content plus the Xero contact it goes to (shown to the Admin, so a wrong match is seen). */
export type SavedContent = InvoiceContent & { contact: { name: string; email: string | null; address: string | null } };
/** The total Xero is expected to work out, in hundredths: line amounts and the tax on each line rounded to 2 decimals (E13). */
export function xeroCents(lineTotals: bigint[], rate: bigint, exponent: number): bigint {
  return lineTotals.reduce((a, l) => {
    const net = exponent <= 2 ? l * 10n ** BigInt(2 - exponent) : halfUp(l, 10n ** BigInt(exponent - 2));
    return a + net + halfUp(net * rate, 10_000n);
  }, 0n);
}
export interface LocalInvoice {
  invoiceId: string; number: string; customerId: string; contactLink: string | null; content: InvoiceContent | null; hash: string; totalMinor: bigint; expectedMinor: bigint; reasons: string[];
}
/** "18.00" -> "18", "7.25" -> "7.25" */
export const rateText = (r: string) => r.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
export const hashOf = (c: InvoiceContent) => createHash("sha256").update(JSON.stringify(c)).digest("hex");

/**
 * The invoice as NoChase would send it now, and every reason on NoChase's side why it can't be sent. Null when it isn't
 * this business's. `lock` holds the invoice until the transaction ends, so a void can't slip in between.
 */
export async function localInvoice(tx: Tx, businessId: string, invoiceId: string, conn: Pick<PushConn, "org_id" | "sales_account_code" | "sales_account_name">, lock = false): Promise<LocalInvoice | null> {
  if (lock) await tx.query("select 1 from public.invoices where id = $1 and business_id = $2 for update", [invoiceId, businessId]);
  const { rows } = await tx.query<{
    invoice_number: string; customer_id: string; currency: string; exponent: number; total: string; subtotal: string | null; tax: string | null; tax_rate: string | null;
    issue_date: string | null; due_date: string | null; po_number: string | null; lifecycle: string; source: string; external_id: string | null;
    client: string; address: string | null; email: string | null; link: string | null; tax_type: string | null; tax_name: string | null;
  }>(
    `select i.invoice_number, i.customer_id, i.currency, i.currency_exponent as exponent, i.total_minor::text as total, i.subtotal_minor::text as subtotal, i.tax_minor::text as tax,
            i.tax_rate::text, i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text, i.source::text, i.external_id, c.name as client, c.address,
            (select ct.email from public.contacts ct where ct.customer_id = c.id and ct.is_billing order by ct.created_at limit 1) as email,
            case when c.external_provider = 'xero' and left(c.external_id, length($3) + 1) = $3 || ':' then substr(c.external_id, length($3) + 2) end as link,
            t.tax_type, t.tax_name
       from public.invoices i join public.customers c on c.id = i.customer_id
       left join public.accounting_tax_map t on t.business_id = i.business_id and t.org_id = $3 and t.tax_rate = i.tax_rate
      where i.id = $1 and i.business_id = $2`, [invoiceId, businessId, conn.org_id ?? ""]);
  const i = rows[0];
  if (!i) return null;
  const reasons: string[] = [];
  const base = { invoiceId, number: i.invoice_number, customerId: i.customer_id, contactLink: i.link, totalMinor: BigInt(i.total) };
  if (i.source !== "created") reasons.push("Only invoices made in NoChase are sent; this one was imported or came from the accounting tool");
  else if (i.external_id) reasons.push("It is already in Xero");
  else if (i.lifecycle === "draft") reasons.push("It is still a draft: issue it first");
  else if (i.lifecycle === "void") reasons.push("It was voided");
  else if (i.lifecycle !== "open") reasons.push("It is already paid; only open invoices are sent");
  if (reasons.length) return { ...base, content: null, hash: "", expectedMinor: 0n, reasons };
  if (!conn.sales_account_code) reasons.push("No Xero sales account is chosen yet (an Admin chooses it on the Xero page)");
  if (!i.tax_type) reasons.push(`The ${rateText(i.tax_rate ?? "0")}% tax rate isn't matched to a Xero tax rate yet (an Admin matches it on the Xero page)`);
  if (!i.issue_date || !i.due_date) reasons.push("It has no issue date or due date");
  const { rows: lines } = await tx.query<{ description: string; milli: string; price: string; total: string }>(
    "select description, (quantity * 1000)::bigint::text as milli, unit_price_minor::text as price, line_total_minor::text as total from public.invoice_lines where invoice_id = $1 and business_id = $2 order by position", [invoiceId, businessId]);
  if (!lines.length) reasons.push("It has no lines");
  if (reasons.length) return { ...base, content: null, hash: "", expectedMinor: 0n, reasons };
  const dec = (m: string | bigint) => toDecimal(m.toString(), i.exponent);
  const rate = BigInt(Math.round(Number(i.tax_rate ?? "0") * 100));
  const content: InvoiceContent = {
    number: i.invoice_number, reference: i.po_number, issue_date: i.issue_date!, due_date: i.due_date!, currency: i.currency, exponent: i.exponent,
    lines: lines.map((l) => ({ description: l.description, quantity: quantityText(BigInt(l.milli)), unit_price: dec(l.price), line_total: dec(l.total) })),
    subtotal: dec(i.subtotal ?? "0"), tax: dec(i.tax ?? "0"), total: dec(i.total),
    tax_rate: rateText(i.tax_rate ?? "0"), tax_type: i.tax_type!, tax_name: i.tax_name!, account_code: conn.sales_account_code!, account_name: conn.sales_account_name,
    client: { name: i.client, email: i.email, address: i.address },
  };
  // Xero rounds tax on every line, NoChase once on the subtotal (E13): what Xero's total is expected to be
  const xero = xeroCents(lines.map((l) => BigInt(l.total)), rate, i.exponent);
  // Xero keeps every amount in 2 decimals: a yen total that isn't whole there could never come back in (V14-04)
  const fits = i.exponent !== 0 || xero % 100n === 0n;
  if (!fits) reasons.push(`Xero works this out with 2 decimals (${toDecimal(xero, 2)} ${i.currency}), and ${i.currency} has none, so NoChase couldn't follow it`);
  const expectedMinor = i.exponent === 0 ? xero / 100n : xero * 10n ** BigInt(i.exponent - 2);
  return { ...base, content, hash: hashOf(content), expectedMinor, reasons };
}

export type ContactChoice = { mode: "existing"; contact: XeroContact } | { mode: "create" } | { blocked: string } | { error: XeroResult<unknown> };
/** D82 #8: the client's own Xero link, else the one active contact with the same name, else a new contact. Several: a person decides. */
export async function chooseContact(w: BooksWriter, cid: string, bid: string, tenant: string, link: string | null, name: string, log: (r: XeroResult<unknown>) => void = () => undefined): Promise<ContactChoice> {
  if (link) {
    const r = await w.readContact(cid, bid, tenant, link);
    log(r);
    if (r.kind === "ok" && r.value.status === "ACTIVE") return { mode: "existing", contact: r.value };
    if (r.kind !== "ok" && r.kind !== "not_found") return { error: r };
    // archived, merged or gone in Xero: look by name instead
  }
  const r = await w.contactsByName(cid, bid, tenant, name);
  log(r);
  if (r.kind !== "ok") return { error: r };
  if (r.value.length > 1) return { blocked: `Xero has ${r.value.length} contacts named "${name.slice(0, 80)}". Merge or rename them in Xero, then prepare this again` };
  return r.value[0] ? { mode: "existing", contact: r.value[0] } : { mode: "create" };
}

// ---------------------------------------------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------------------------------------------
export interface InvoicePushRow {
  id: string; business_id: string; org_id: string; invoice_id: string; content: SavedContent; content_hash: string; total_minor: string; expected_total_minor: string;
  contact_mode: "existing" | "create"; contact_external_id: string | null; status: string; prepared_by: string; approved_by: string | null; sends: number; last_send_at: string | null;
  next_attempt_at: string | null; idempotency_key: string | null; key_first_used_at: string | null; external_id: string | null; match_external_id: string | null;
  xero_total_minor: string | null; xero_status: string | null; last_error: string | null; prepared_at: string; contact_create_tried_at: string | null;
}
const iso = (c: string) => `to_char(${c} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ${c}`;
export const INVOICE_PUSH_COLS = `id, business_id, org_id, invoice_id, content, content_hash, total_minor::text, expected_total_minor::text, contact_mode, contact_external_id, status, prepared_by, approved_by,
  sends, ${iso("last_send_at")}, ${iso("next_attempt_at")}, idempotency_key, ${iso("key_first_used_at")}, external_id, match_external_id, xero_total_minor::text, xero_status, last_error, ${iso("prepared_at")}, ${iso("contact_create_tried_at")}`;

/** Everything needed to send invoices: both switches on, write access working, a sales account (and the same organisation). */
export const invoicesReady = (c: PushConn | null, orgId?: string): c is PushConn => Boolean(c && c.status === "connected" && c.provider === "xero" && c.invoice_push_enabled
  && c.push_status === "connected" && c.push_connected_account_id && c.sales_account_code && c.org_id && (orgId === undefined || c.org_id === orgId));

export type InvoiceAttempt = { step: "lookup" | "contact" | "send"; r: XeroResult<unknown> };
export async function saveInvoiceAttempts(tx: Tx, businessId: string, itemId: string, attempts: InvoiceAttempt[]) {
  for (const { step, r } of attempts) {
    const detail = r.kind === "refused" || r.kind === "no_answer" || r.kind === "auth" ? r.message : r.kind === "rate_limited" ? `retry after ${r.retryAfter} s${r.problem ? ` (${r.problem} limit)` : ""}` : null;
    await tx.query("insert into public.accounting_invoice_push_attempts (business_id, item_id, step, http_status, outcome, detail) values ($1, $2, $3, $4, $5, $6)",
      [businessId, itemId, step, r.status, r.kind, detail?.slice(0, 300) ?? null]);
  }
}
export const invoiceAudit = (tx: Tx, actor: string, action: string, row: Pick<InvoicePushRow, "id" | "business_id" | "invoice_id" | "content">, extra: Record<string, unknown> = {}) =>
  writeAudit(tx, { businessId: row.business_id, actor, entity: "accounting_push", entityId: row.id, action,
    after: { invoice_id: row.invoice_id, invoice_number: row.content.number, amount: row.content.total, currency: row.content.currency, ...extra } });

export function payloadOf(c: InvoiceContent, contactId: string): NewInvoice {
  return {
    contactId, number: c.number, reference: c.reference, date: c.issue_date, dueDate: c.due_date, currency: c.currency, exponent: c.exponent,
    lines: c.lines.map((l) => ({ description: l.description, quantity: l.quantity, unitPrice: l.unit_price, accountCode: c.account_code, taxType: c.tax_type })),
  };
}
const minor = (dec: string, exponent: number) => (dec ? minorOf(dec, exponent as 0 | 2 | 3) : null);
/**
 * Is this Xero invoice the one NoChase sent (plan 4.4)? Same number, contact, currency and dates, and a total that can
 * only differ from the expected one by rounding (at most 0.01 per line). Anything else is for a person.
 */
export function isOurs(row: InvoicePushRow, contactId: string | null, x: XeroSalesInvoice): boolean {
  const c = row.content;
  const total = minor(x.total, c.exponent);
  if (total === null || !contactId || x.contactId !== contactId || x.currency !== c.currency || x.date !== c.issue_date || x.dueDate !== c.due_date) return false;
  const gap = total - BigInt(row.expected_total_minor);
  return (gap < 0n ? -gap : gap) <= BigInt(c.lines.length) * (c.exponent > 2 ? 10n ** BigInt(c.exponent - 2) : 1n);
}

/** Saves "it's in Xero": the row, the invoice's link and the client's link, in one transaction of the caller. */
export async function linkSent(tx: Tx, row: InvoicePushRow, x: XeroSalesInvoice, from: "sending" | "blocked", token: string | null, linkClient = true): Promise<boolean> {
  const total = minor(x.total, row.content.exponent);
  const { rowCount } = await tx.query(
    `update public.accounting_invoice_pushes set status = 'sent', external_id = $2, contact_external_id = coalesce($3, contact_external_id), xero_total_minor = $4, xero_status = $5, claim_token = null,
            finished_at = now(), last_error = null, next_attempt_at = null
      where id = $1 and status = $6 and claim_token is not distinct from $7::uuid`, [row.id, x.id, x.contactId || null, total?.toString() ?? null, x.status.slice(0, 20) || "DRAFT", from, token]);
  if (!rowCount) return false;
  await tx.query("update public.invoices set external_provider = 'xero', external_id = $3 where id = $1 and business_id = $2 and external_id is null", [row.invoice_id, row.business_id, `${row.org_id}:${x.id}`]);
  if (x.contactId && linkClient) {
    // the client is linked too; a link that pointed at a contact Xero no longer has is replaced, another client's link never
    await tx.query(
      `update public.customers c set external_provider = 'xero', external_id = $3
         from public.invoices i where i.id = $1 and i.business_id = $2 and c.id = i.customer_id and c.external_id is distinct from $3
          and (c.external_provider is null or c.external_provider = 'xero')
          and not exists (select 1 from public.customers o where o.business_id = $2 and o.external_provider = 'xero' and o.external_id = $3)`, [row.invoice_id, row.business_id, `${row.org_id}:${x.contactId}`]);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------------------------------------------
type Outcome = "sent" | "waiting" | "failed" | "blocked";
type RowResult = { outcome: Outcome; sentCall: boolean } | "stop" | "skipped";
const SIGN_IN = "Xero refused NoChase's permission to create invoices or contacts. An Admin sets up push access again on the Xero page, then presses Retry";

/** One job run for a business's invoices: the same shape as runPushJob (accounting-push.ts), on its own tables and switch. */
export async function runInvoicePushJob(cfg: ConfigWithPush, db: Db, businessId: string, now = () => Date.now()): Promise<PushRunSummary> {
  const out: PushRunSummary = { processed: 0, sent: 0, waiting: 0, failed: 0, blocked: 0 };
  const push = cfg.push;
  if (!push) return out; // the server switch is off: approved rows wait
  const { rows: a } = await db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [businessId]);
  const admin = a[0]?.actor;
  if (!admin) throw new Error("invoice push job: the business has no Admin");
  const asAdmin = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: admin, role: "authenticated" }, fn);
  const later = (s: number) => asAdmin((tx) => tx.query("select private.job_enqueue_later('accounting_push', $1)", [Math.round(s)]));
  const scan = await asAdmin(async (tx) => {
    const conn = await pushConnection(tx, businessId);
    const { rows: stale } = await tx.query<InvoicePushRow>(
      `update public.accounting_invoice_pushes set status = case when sends > 0 then 'unknown' else 'approved' end, claim_token = null, next_attempt_at = now(),
              last_error = 'The sending stopped part-way; checking Xero before anything else'
        where business_id = $1 and status = 'sending' and updated_at < now() - make_interval(secs => $2) returning ${INVOICE_PUSH_COLS}`, [businessId, push.timing.staleSendingMs / 1000]);
    for (const r of stale) await invoiceAudit(tx, admin, "invoice_push_unknown", r, { reason: "the sending stopped part-way", by: "push job" });
    if (!invoicesReady(conn)) {
      await tx.query("update public.accounting_invoice_pushes set last_error = 'Sending invoices to Xero is switched off or not set up; it waits' where business_id = $1 and status in ('approved', 'unknown')", [businessId]);
      return { ready: false, due: [] as InvoicePushRow[], syncing: false, sentToday: 0 };
    }
    const { rowCount: syncing } = await tx.query("select 1 from public.sync_runs where business_id = $1 and status = 'running' and started_at > now() - interval '30 minutes'", [businessId]);
    const { rows: sent } = await tx.query<{ n: number }>(`select count(*)::int as n from public.accounting_invoice_push_attempts where business_id = $1 and step = 'send'
                                                            and outcome not in ('rate_limited', 'auth') and at > now() - interval '24 hours'`, [businessId]);
    const { rows: due } = await tx.query<InvoicePushRow>(
      `select ${INVOICE_PUSH_COLS} from public.accounting_invoice_pushes where business_id = $1 and status in ('approved', 'unknown')
          and (next_attempt_at is null or next_attempt_at <= now()) order by approved_at nulls last, prepared_at limit 5`, [businessId]);
    return { ready: true, due, syncing: Boolean(syncing), sentToday: sent[0]?.n ?? 0 };
  });
  if (!scan.ready) return out;
  if (scan.syncing) { await later(60); return out; } // never alongside a pull
  let sentToday = scan.sentToday;
  for (const row of scan.due) {
    if (sentToday >= push.dailyCap) {
      await asAdmin((tx) => tx.query("update public.accounting_invoice_pushes set last_error = $2 where business_id = $1 and status in ('approved', 'unknown')",
        [businessId, `The daily limit of ${push.dailyCap} invoices is reached; it continues later`]));
      await later(3600);
      return out;
    }
    const r = await processInvoice(push, db, row, admin, now);
    if (r === "stop") break;
    if (r === "skipped") continue;
    out.processed += 1;
    out[r.outcome] += 1;
    if (r.sentCall) sentToday += 1;
  }
  const next = await asAdmin(async (tx) => {
    if (!invoicesReady(await pushConnection(tx, businessId))) return null;
    const { rows } = await tx.query<{ due_now: number; secs: number | null }>(
      `select count(*) filter (where status <> 'sending' and (next_attempt_at is null or next_attempt_at <= now()))::int as due_now,
              extract(epoch from (least(min(next_attempt_at) filter (where next_attempt_at > now()), min(updated_at) filter (where status = 'sending') + make_interval(secs => $2)) - now()))::int as secs
         from public.accounting_invoice_pushes where business_id = $1 and status in ('approved', 'unknown', 'sending')`, [businessId, push.timing.staleSendingMs / 1000 + 5]); // a stopped worker's row is looked at once it's stale (V14-02)
    return rows[0]?.due_now ? 30 : rows[0]?.secs ?? null;
  });
  if (next !== null) await later(Math.max(30, next));
  return out;
}

async function processInvoice(push: PushConfig, db: Db, row0: InvoicePushRow, actor: string, now: () => number): Promise<RowResult> {
  const asActor = <T>(fn: (tx: Tx) => Promise<T>) => withUser(db, { sub: actor, role: "authenticated" }, fn);
  const t = push.timing;
  const w = push.writer;
  const before = row0.status as "approved" | "unknown";
  /** NoChase's side: still open, not linked, and exactly what the Admin approved. */
  const ourSide = async (tx: Tx, conn: PushConn): Promise<string | null> => {
    const l = await localInvoice(tx, row0.business_id, row0.invoice_id, conn, true);
    if (!l) return "The invoice isn't in NoChase any more";
    if (l.reasons.length) return l.reasons.join(". ");
    return l.hash === row0.content_hash ? null : "Something on it changed after it was approved (client details, sales account or tax rate). Prepare it again";
  };
  // 1. claim, with the switches and NoChase's side checked in the same transaction
  type Claim = { stop: true } | { blocked: boolean } | { row: InvoicePushRow & { claim_token: string }; conn: PushConn; link: string | null } | { none: true };
  const claim: Claim = await asActor(async (tx): Promise<Claim> => {
    const conn = await pushConnection(tx, row0.business_id, true);
    if (!invoicesReady(conn)) return { stop: true };
    const block = async (reason: string) => {
      const { rowCount } = await tx.query("update public.accounting_invoice_pushes set status = 'blocked', next_attempt_at = null, last_error = $2 where id = $1 and status in ('approved', 'unknown')", [row0.id, reason.slice(0, 300)]);
      if (rowCount) await invoiceAudit(tx, actor, "invoice_push_blocked", row0, { reason, by: "push job" });
      return { blocked: Boolean(rowCount) };
    };
    if (conn.org_id !== row0.org_id) return block("Prepared for another Xero organisation than the one connected now");
    // once a send was attempted it may be in Xero already: find out first, whatever changed here since
    const reason = row0.sends > 0 ? null : await ourSide(tx, conn);
    if (reason) return block(reason);
    const { rows } = await tx.query<InvoicePushRow & { claim_token: string }>(
      `update public.accounting_invoice_pushes set status = 'sending', claim_token = gen_random_uuid(), last_error = null where id = $1 and status in ('approved', 'unknown')
         and (next_attempt_at is null or next_attempt_at <= now()) returning ${INVOICE_PUSH_COLS}, claim_token::text`, [row0.id]);
    if (!rows[0]) return { none: true };
    const l = await localInvoice(tx, row0.business_id, row0.invoice_id, conn);
    return { row: rows[0], conn, link: l?.contactLink ?? null };
  });
  if ("stop" in claim) return "stop";
  if ("blocked" in claim) return claim.blocked ? { outcome: "blocked", sentCall: false } : "skipped";
  if ("none" in claim) return "skipped";
  const { row, conn } = claim;
  const token = row.claim_token;
  const cid = conn.push_connected_account_id!;
  const bid = row.business_id;
  let contactId = row.contact_external_id;
  let sentCall = false;
  const attempts: InvoiceAttempt[] = [];
  const log = (step: InvoiceAttempt["step"]) => (r: XeroResult<unknown>) => { attempts.push({ step, r }); };
  const done = (o: Outcome, ok: boolean): RowResult => (ok ? { outcome: o, sentCall } : "skipped");
  const finish = (status: string, set: Record<string, unknown>, audit?: { action: string; extra?: Record<string, unknown> }) => asActor(async (tx) => {
    const cols = Object.keys(set);
    const { rowCount } = await tx.query(`update public.accounting_invoice_pushes set status = $2, claim_token = null${cols.map((c, k) => `, ${c} = $${k + 4}`).join("")}
                                          where id = $1 and status = 'sending' and claim_token = $3::uuid`, [row.id, status, token, ...cols.map((c) => set[c])]);
    if (!rowCount) return false; // the claim was lost: another run decides
    await saveInvoiceAttempts(tx, bid, row.id, attempts);
    if (audit) await invoiceAudit(tx, actor, audit.action, row, { approved_by: row.approved_by, by: "push job", ...audit.extra });
    return true;
  });
  const waitAgain = async (reason: string, ms: number, sends = row.sends) => done("waiting", await finish(sends > 0 ? "unknown" : "approved",
    { sends, next_attempt_at: new Date(now() + ms).toISOString(), last_error: reason.slice(0, 300) }));
  const fail = async (reason: string, sends = row.sends) => done("failed", await finish("failed", { sends, last_error: reason.slice(0, 300), next_attempt_at: null, finished_at: new Date(now()).toISOString() },
    { action: "invoice_push_failed", extra: { reason } }));
  const block = async (reason: string, match: string | null = null) => done("blocked", await finish("blocked", { last_error: reason.slice(0, 300), next_attempt_at: null, match_external_id: match },
    { action: "invoice_push_blocked", extra: { reason } }));
  const linked = async (x: XeroSalesInvoice, foundBy?: string) => done("sent", await asActor(async (tx) => {
    if (!(await linkSent(tx, row, x, "sending", token))) return false;
    await saveInvoiceAttempts(tx, bid, row.id, attempts);
    const differs = minor(x.total, row.content.exponent)?.toString() !== row.total_minor;
    await invoiceAudit(tx, actor, "invoice_push_sent", row, { approved_by: row.approved_by, by: "push job", xero_invoice_id: x.id, xero_total: x.total, total_differs: differs, ...(foundBy ? { found_by: foundBy } : {}) });
    return true;
  }));
  /** a read that gave no usable answer: nothing was created by it */
  const unclear = (r: XeroResult<unknown>): Promise<RowResult> => {
    if (r.kind === "auth") return row.sends > 0 ? waitAgain(SIGN_IN, 3600_000) : fail(SIGN_IN);
    if (r.kind === "rate_limited") return waitAgain(r.problem === "day" ? "Xero's daily limit is reached; it continues later" : "Xero asked NoChase to slow down", r.retryAfter * 1000);
    return waitAgain("Xero couldn't be read; checking again later", 2 * 60_000);
  };

  // 2. decide
  const nowMs = now();
  if (row.sends > 0) {
    const keyFirst = row.key_first_used_at ? Date.parse(row.key_first_used_at) : null;
    const lastSend = row.last_send_at ? Date.parse(row.last_send_at) : null;
    if (before === "unknown" && row.idempotency_key && contactId && keyFirst !== null && nowMs - keyFirst < t.sameKeyWindowMs) return send(row.idempotency_key, false, contactId);
    if (lastSend !== null && nowMs - lastSend < t.waitOutMs) return waitAgain("Waiting until Xero's retry window has passed, then checking Xero", lastSend + t.waitOutMs - nowMs);
  }
  const seen = await w.invoicesByNumber(cid, bid, row.org_id, row.content.number);
  log("lookup")(seen);
  if (seen.kind !== "ok") return unclear(seen);
  if (seen.value.length) {
    const mine = row.sends > 0 ? seen.value.filter((x) => isOurs(row, contactId, x)) : [];
    if (seen.value.length === 1 && mine[0]) return linked(mine[0], "number");
    return row.sends > 0
      ? block(`Xero has an invoice ${row.content.number}, but it isn't the same as the one NoChase sent. Check it in Xero`, seen.value.length === 1 ? seen.value[0]!.id : null)
      : block(`Xero already has an invoice ${row.content.number}`);
  }
  if (row.sends >= t.maxSends) return fail("Xero didn't answer clearly several times. An Admin's Retry checks Xero and asks for a new approval");
  // 3. the contact: the one approved, or (when the approval said so) a new one, looked up again first
  if (!contactId) {
    const name = row.content.client.name;
    const choice = await chooseContact(w, cid, bid, row.org_id, claim.link, name, log("contact"));
    if ("error" in choice) return unclear(choice.error);
    if ("blocked" in choice) return block(choice.blocked);
    // approved as a new contact, and no try of ours added this one: someone else did, so a person looks first (V14-10)
    const NOT_SEEN = "A contact for this client appeared in Xero after this was approved. Prepare it again to check it";
    if (choice.mode === "existing" && !row.contact_create_tried_at) return block(NOT_SEEN);
    if (choice.mode === "existing") contactId = choice.contact.id;
    else {
      const go = await stillOn();
      if (go !== true) return go;
      const made = await w.createContact(cid, bid, row.org_id, { name: name.trim(), email: row.content.client.email, address: row.content.client.address }, newIdempotencyKey());
      log("contact")(made);
      if (made.kind === "ok") contactId = made.value.contactId;
      else if (made.kind === "refused") {
        // "already assigned" (E12): an earlier try added it, or someone did meanwhile: look once more, never a second contact
        const again = await w.contactsByName(cid, bid, row.org_id, name);
        log("contact")(again);
        if (again.kind !== "ok") return unclear(again);
        if (again.value.length !== 1) return block(`Xero refused to add the client: ${made.message}`);
        if (!row.contact_create_tried_at) return block(NOT_SEEN);
        contactId = again.value[0]!.id;
      } else if (made.kind === "not_found") return waitAgain("Xero couldn't be reached to add the client", 2 * 60_000);
      else return unclear(made); // no answer: the next run looks the name up before anything else
    }
  }
  return send(newIdempotencyKey(), true, contactId);

  /** just before something is created: this run still holds the row, the switches are on, and nothing changed */
  async function stillOn(save?: { key: string; fresh: boolean; contactId: string; at: string }): Promise<true | RowResult> {
    type Go = { ok: true } | { lost: true } | { stop: string } | { block: string };
    const go: Go = await asActor(async (tx): Promise<Go> => {
      const c = await pushConnection(tx, bid, true);
      if (!invoicesReady(c, row.org_id)) return { stop: "Sending invoices to Xero was switched off or disconnected; it waits" };
      const reason = await ourSide(tx, c);
      if (reason) return { block: reason };
      const { rowCount } = save
        ? await tx.query(
          `update public.accounting_invoice_pushes set idempotency_key = $3, key_first_used_at = case when $4 then $5::timestamptz else key_first_used_at end, sends = sends + 1,
                  last_send_at = $5::timestamptz, contact_external_id = $6 where id = $1 and status = 'sending' and claim_token = $2::uuid`, [row.id, token, save.key, save.fresh, save.at, save.contactId])
        : await tx.query("update public.accounting_invoice_pushes set contact_create_tried_at = coalesce(contact_create_tried_at, now()) where id = $1 and status = 'sending' and claim_token = $2::uuid", [row.id, token]);
      return rowCount ? { ok: true } : { lost: true };
    });
    if ("ok" in go) return true;
    if ("lost" in go) return "skipped";
    if ("block" in go) return block(go.block);
    await finish(row.sends > 0 ? "unknown" : "approved", { last_error: go.stop });
    return "stop";
  }

  async function send(k: string, fresh: boolean, contact: string): Promise<RowResult> {
    const prev = row.sends;
    // the key and the attempt are saved BEFORE the call, so a crash mid-call still shows "may exist in Xero"
    const go = await stillOn({ key: k, fresh, contactId: contact, at: new Date(now()).toISOString() });
    if (go !== true) return go;
    row.sends = prev + 1;
    sentCall = true;
    const r = await w.createInvoice(cid, bid, row.org_id, payloadOf(row.content, contact), k);
    log("send")(r);
    if (r.kind === "ok") return linked(r.value);
    // a clear refusal made nothing in Xero (an earlier unclear send still counts)
    if (r.kind === "refused") return fail(/must be unique/i.test(r.message) && prev === 0 ? `Xero already has an invoice ${row.content.number}` : `Xero refused it: ${r.message}`, prev);
    if (r.kind === "not_found") return fail("Xero couldn't be found for this request", prev);
    if (r.kind === "auth") return prev > 0 ? waitAgain(SIGN_IN, 3600_000, prev) : fail(SIGN_IN, prev);
    if (r.kind === "rate_limited") return waitAgain(r.problem === "day" ? "Xero's daily limit is reached; it continues later" : "Xero asked NoChase to slow down", r.retryAfter * 1000, prev);
    return waitAgain(`No clear answer from Xero (${r.message}); checking before anything else`, t.backoffMs[Math.min(prev, t.backoffMs.length - 1)] ?? 60_000);
  }
}

/** The push job: approved invoices first (a payment may wait for its invoice), then approved payments. */
/** One light sync of the books in a minute, unless one is already waiting. */
export async function queueSyncSoon(db: Db, businessId: string) {
  await db.query(
    `select pgmq.send('nochase_jobs', jsonb_build_object('name', 'accounting_sync', 'business_id', $1::uuid,
            'payload', jsonb_build_object('business_id', $1::uuid, 'trigger', 'auto')), 60)
      where not exists (select 1 from pgmq.q_nochase_jobs q where q.message->>'name' = 'accounting_sync'
                          and q.message->>'business_id' = $1::text and q.read_ct = 0)`, [businessId]);
}

export function makePushJob(cfg: ConfigWithPush): JobHandler {
  return async (_payload, ctx) => {
    if (!ctx.businessId) throw new Error("push job without a business");
    // A server without the push settings (a local one, say) must not finish the job: what was approved would wait for
    // nothing. Back in the queue, for a server that can do it (found in M14-L01, V14-24).
    if (!cfg.push) throw new Error("push to Xero is off on this server; left for one where it is on");
    let failed: unknown;
    let sent = 0;
    try { sent += (await runInvoicePushJob(cfg, ctx.db, ctx.businessId)).sent; } catch (e) { failed = e; } // never in the way of payments
    sent += (await runPushJob(cfg, ctx.db, ctx.businessId)).sent;
    // M15 (D89): something reached the books, so read them back a minute later rather than at the next 15-minute run
    if (sent > 0) await queueSyncSoon(ctx.db, ctx.businessId);
    if (failed) throw failed;
  };
}
