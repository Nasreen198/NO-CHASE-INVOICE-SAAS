/**
 * Milestone 11 (D69, D71): one sync of the books into NoChase. READ ONLY towards the books.
 *
 * Three steps, so no database connection is held while the books are read (as M10's V10-A1):
 *   1. a short transaction: check the connection, start a run (one running per business), work out "since" and
 *      which linked invoices NoChase still has open;
 *   2. read the books (Composio);
 *   3. one transaction: write invoices, clients and payments with the same rules as imports, then finish the run.
 *
 * Rules (D69 #4, D71, audit V11):
 *   - every link carries the company: "<company id>:<the tool's id>" (V11-A1), so another company never matches;
 *   - invoices are matched by the tool's id, else by invoice number (a CSV invoice gets linked, its history stays);
 *     a number used by an invoice made in NoChase is listed as a problem, never overwritten; a void invoice linked
 *     to the same tool gives its number to a re-issued one (V11-A4);
 *   - clients are matched by the tool's id, else by name (ignoring case, compared by the database, V11-A3);
 *   - the books win for amount, dates and client; NoChase's own items (holds, notes, promises, reminders) stay;
 *     an invoice a person voided in NoChase isn't reopened by the books (listed instead);
 *   - voided (zero total) or deleted in the books -> void here;
 *   - payments: the books' "received" (total - balance) against NoChase's: more → one "sync" payment dated with the
 *     books' latest payment date (never in the future); less → only payments the sync itself recorded are taken
 *     back; payments a person recorded in NoChase are never undone, the gap is listed (V11-A2);
 *   - anything that can't come in is listed with a reason; the rest still syncs.
 */
import { withUser, type Tx } from "./db.js";
import { enqueueJob, type JobHandler } from "./jobs.js";
import { ApiError, conflict } from "./errors.js";
import { applyPayments, businessToday, isIsoDate, syncLifecycle, type PlannedPayment } from "./imports.js";
import { checkCurrency, toDecimal, type Exponent } from "./money.js";
import { recheckDrafts } from "./reminders.js";
import { BooksServiceError, PROVIDER_NAMES, syncErrorSignInEnded, type AccountingConfig, type BookInvoice, type BooksProvider, type BooksSnapshot } from "./accounting.js";

export interface Problem { kind: string; ref: string; reason: string }
export interface SyncCounts { customers_added: number; invoices_added: number; invoices_updated: number; invoices_voided: number; payments_recorded: number }
type InTx = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;
const FIRST_SYNC_DAYS = 90; // D71 #5
const STALE_MINUTES = 30;   // longer than the slowest read (V11-A8)
const MAX_PROBLEMS = 200;

/** "362.07" in a currency -> minor units; null when it has more decimals than the currency allows. */
export function minorOf(dec: string, exponent: Exponent): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(dec);
  if (!m) return null;
  const frac = (m[3] ?? "").replace(/0+$/, "");
  if (frac.length > exponent) return null;
  const v = BigInt(m[2]!) * 10n ** BigInt(exponent) + (exponent ? BigInt(frac.padEnd(exponent, "0") || "0") : 0n);
  return m[1] ? -v : v;
}

export interface Row {
  ext: string; number: string; customerExt: string; customerName: string; email: string | null;
  currency: string; exponent: Exponent; total: bigint; received: bigint; issue: string | null; due: string; voided: boolean; deleted?: boolean;
  subtotal?: bigint | null; taxTotal?: bigint | null; taxRate?: string | null;
  lines?: Array<{ description: string; quantity: string; unitPrice: bigint; lineTotal: bigint; taxAmount: bigint | null }>;
}

/** Checks one invoice from the books; a Row (ids not yet prefixed with the company), or a Problem saying why it can't come in. */
export function checkBookInvoice(i: BookInvoice, provider: BooksProvider): Row | Problem {
  const label = PROVIDER_NAMES[provider];
  const ref = i.number ?? `${label} #${i.id}`;
  const p = (reason: string): Problem => ({ kind: "invoice", ref, reason });
  const number = (i.number ?? `${provider === "quickbooks" ? "QB" : provider === "xero" ? "XR" : "ZB"}-${i.id}`).trim();
  if (number.length > 100) return p("The invoice number is longer than 100 characters");
  if (!i.customerName) return p("No client name");
  if (i.customerName.length > 200) return p("The client name is longer than 200 characters");
  if (!i.currency) return p("No currency");
  const cur = checkCurrency(i.currency);
  if ("error" in cur) return p(`Currency: ${cur.error}`);
  if (!i.total || !i.balance) return p(`The ${!i.total ? "total" : "amount due"} can't be read`);
  const total = minorOf(i.total, cur.exponent);
  const balance = minorOf(i.balance, cur.exponent);
  if (total === null || balance === null) return p(`Amounts don't fit ${cur.code} (${cur.exponent} decimal places)`);
  const voided = i.voided || total === 0n;
  if (!voided && total < 0n) return p("The total is below zero (a credit note, not an invoice)");
  if (balance < 0n) return p("The balance is below zero");
  if (!voided && balance > total) return p("The balance is more than the total");
  if (i.issueDate && !isIsoDate(i.issueDate)) return p("The invoice date can't be read");
  if (i.dueDate && !isIsoDate(i.dueDate)) return p("The due date can't be read");
  const due = i.dueDate ?? i.issueDate;
  if (!due) return p("No due date or invoice date");
  if (i.issueDate && due < i.issueDate) return p("The due date is before the invoice date");
  const email = i.email && EMAIL.test(i.email) && i.email.length <= 254 ? i.email : null;
  const subtotal = i.subtotal ? minorOf(i.subtotal, cur.exponent) : null;
  const taxTotal = i.taxTotal ? minorOf(i.taxTotal, cur.exponent) : null;
  const lines = i.lines?.map((line) => {
    const quantity = /^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(line.quantity) ? Number(line.quantity).toFixed(3) : "";
    const unitPrice = minorOf(line.unitPrice, cur.exponent);
    const lineTotal = minorOf(line.lineTotal, cur.exponent);
    const taxAmount = line.taxAmount ? minorOf(line.taxAmount, cur.exponent) : null;
    return quantity && line.description.trim() && unitPrice !== null && lineTotal !== null && (!line.taxAmount || taxAmount !== null)
      ? { description: line.description.trim().slice(0, 500), quantity, unitPrice, lineTotal, taxAmount } : null;
  });
  const usableLines = lines?.every((line) => line !== null) ? lines as NonNullable<Row["lines"]> : undefined;
  const usableSubtotal = subtotal !== null && usableLines && usableLines.reduce((sum, line) => sum + line.lineTotal, 0n) === subtotal ? subtotal : null;
  const usableTax = taxTotal !== null && (!usableLines || usableLines.every((line) => line.taxAmount !== null)) &&
    (!usableLines || usableLines.reduce((sum, line) => sum + (line.taxAmount ?? 0n), 0n) === taxTotal) ? taxTotal : null;
  return {
    ext: i.id, number, customerExt: i.customerId, customerName: i.customerName, email, currency: cur.code, exponent: cur.exponent,
    total: voided ? 0n : total, received: voided ? 0n : total - balance, issue: i.issueDate, due, voided, ...(i.deleted ? { deleted: true } : {}),
    subtotal: usableSubtotal, taxTotal: usableTax, taxRate: i.taxRate ?? null,
    ...(usableLines && usableSubtotal !== null && usableTax !== null ? { lines: usableLines } : {}),
  };
}
const isProblem = (r: Row | Problem): r is Problem => "reason" in r;
const nameKey = (n: string) => n.trim().toLowerCase();

interface Existing {
  id: string; invoice_number: string; external_id: string | null; customer_id: string; currency: string; total_minor: string;
  issue_date: string | null; due_date: string; lifecycle: string; source: string; voided_reason: string | null;
  net_minor: string; sync_net_minor: string; subtotal_minor: string | null; tax_rate: string | null; tax_minor: string | null;
  details_edited_manually: boolean;
}

/** Step 3: writes one snapshot of the books. Exported for tests. `org` is the company id in the tool. */
export async function applySnapshot(tx: Tx, businessId: string, actor: string, provider: BooksProvider, org: string, snap: BooksSnapshot): Promise<{ counts: SyncCounts; problems: Problem[] }> {
  const label = PROVIDER_NAMES[provider];
  const problems: Problem[] = [];
  const counts: SyncCounts = { customers_added: 0, invoices_added: 0, invoices_updated: 0, invoices_voided: 0, payments_recorded: 0 };
  // M14: an issued invoice made in NoChase is frozen in the database, except for this sync once it's linked (its own transaction only)
  await tx.query("select set_config('nochase.books_sync', 'on', true)");
  const today = await businessToday(tx, businessId);
  const link = (id: string) => `${org}:${id}`;
  if (snap.truncated) problems.push({ kind: "sync", ref: label, reason: "More invoices than one sync reads; the rest come in at the next syncs" });

  // ---- check every invoice; with two rows for one number, a live one wins over a voided copy (V11-A4) ----
  const read: Row[] = [];
  for (const i of snap.invoices) {
    const c = checkBookInvoice(i, provider);
    if (isProblem(c)) { problems.push(c); continue; }
    read.push({ ...c, ext: link(c.ext), customerExt: link(c.customerExt) });
  }
  // The book invoice a live NoChase invoice is linked to always counts, also when its number was used again there:
  // dropping it left the invoice open here, and chased, for good (V14-03)
  const { rows: linkedLive } = await tx.query<{ external_id: string }>(
    "select external_id from public.invoices where business_id = $1 and external_provider = $2 and lifecycle <> 'void' and external_id = any($3::text[])", [businessId, provider, read.map((r) => r.ext)]);
  const linked = new Set(linkedLive.map((l) => l.external_id));
  const own = read.filter((r) => linked.has(r.ext));
  const ownLive = new Set(own.filter((r) => !r.voided).map((r) => r.number));
  const byNum = new Map<string, Row>();
  for (const r of read) {
    if (linked.has(r.ext)) continue;
    if (ownLive.has(r.number)) { if (!r.voided) problems.push({ kind: "invoice", ref: r.number, reason: `The number is used by two invoices in ${label}` }); continue; }
    const other = byNum.get(r.number);
    if (!other) { byNum.set(r.number, r); continue; }
    if (other.voided && !r.voided) byNum.set(r.number, r);
    else if (!other.voided && !r.voided) problems.push({ kind: "invoice", ref: r.number, reason: `The number is used by two invoices in ${label}` });
  }
  const rows = [...own, ...byNum.values()];
  const deleted = snap.deletedIds.map(link);

  // ---- existing invoices: lock first, then read balances (so a payment saved meanwhile is counted, V11-A9) ----
  const { rows: locked } = await tx.query<{ id: string }>(
    `select i.id from public.invoices i
      where i.business_id = $1
        and ((i.external_provider = $2 and i.external_id = any($3::text[]))
             or (i.invoice_number = any($4::text[]) and (i.external_id is null or (i.external_provider = $2 and i.lifecycle = 'void')))
             or (i.external_provider = $2 and i.external_id = any($5::text[])))
      order by i.id for update`,
    [businessId, provider, rows.map((r) => r.ext), rows.map((r) => r.number), deleted]);
  const { rows: existing } = await tx.query<Existing>(
    `select i.id, i.invoice_number, i.external_id, i.customer_id, i.currency, i.total_minor::text, i.issue_date::text, i.due_date::text,
            i.subtotal_minor::text, i.tax_rate::text, i.tax_minor::text, i.details_edited_manually,
            i.lifecycle::text, i.source::text, i.voided_reason, (i.total_minor - b.balance_minor)::text as net_minor,
            coalesce((select sum(case when p.kind = 'payment' then p.amount_minor when p.kind = 'reversal' then -p.amount_minor else 0 end)
                        from public.payments p where p.invoice_id = i.id and p.source = 'sync'), 0)::text as sync_net_minor
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where i.id = any($1::uuid[])`, [locked.map((l) => l.id)]);
  const { rows: storedLines } = await tx.query<{ invoice_id: string; description: string; quantity: string; unit_price_minor: string; line_total_minor: string; tax_minor: string | null }>(
    "select invoice_id, description, quantity::text, unit_price_minor::text, line_total_minor::text, tax_minor::text from public.invoice_lines where business_id = $1 and invoice_id = any($2::uuid[]) order by invoice_id, position",
    [businessId, existing.filter((e) => e.source !== "created").map((e) => e.id)]);
  const storedById = new Map<string, typeof storedLines>();
  for (const line of storedLines) storedById.set(line.invoice_id, [...(storedById.get(line.invoice_id) ?? []), line]);
  const liveExt = new Set(rows.filter((r) => !r.voided).map((r) => r.ext));
  const byExt = new Map(existing.filter((e) => e.external_id).map((e) => [e.external_id!, e]));
  const byNumber = new Map(existing.filter((e) => !e.external_id).map((e) => [e.invoice_number, e]));
  // a void NoChase invoice linked to this tool whose own book invoice is gone or void: its number can be re-used
  const takeover = new Map(existing.filter((e) => e.external_id && e.lifecycle === "void" && !liveExt.has(e.external_id)).map((e) => [e.invoice_number, e]));
  const { rows: taken } = await tx.query<{ invoice_number: string }>(
    "select invoice_number from public.invoices where business_id = $1 and invoice_number = any($2::text[])", [businessId, rows.map((r) => r.number)]);
  const numberTaken = new Set(taken.map((t) => t.invoice_number));

  const matched: Array<{ r: Row; e: Existing }> = [];
  const draftsGone: Existing[] = []; // M14: created in Xero by NoChase as a draft, then deleted there
  const fresh: Row[] = [];
  const usedIds = new Set<string>();
  for (const r of rows) {
    const e = byExt.get(r.ext) ?? byNumber.get(r.number) ?? (r.voided ? undefined : takeover.get(r.number));
    if (e && !usedIds.has(e.id)) {
      if (e.source === "created" && e.external_id !== r.ext) {
        // not the one NoChase sent (a void or deleted one is nothing to look at)
        if (!r.voided) problems.push({ kind: "invoice", ref: r.number, reason: "This number is used by an invoice made in NoChase; nothing was changed" });
        continue;
      }
      if (e.source === "created" && r.deleted) { usedIds.add(e.id); if (e.lifecycle !== "void") draftsGone.push(e); continue; }
      if (e.currency !== r.currency) { problems.push({ kind: "invoice", ref: r.number, reason: `The currency differs (${e.currency} in NoChase, ${r.currency} in ${label})` }); continue; }
      if (e.invoice_number !== r.number && numberTaken.has(r.number)) {
        problems.push({ kind: "invoice", ref: r.number, reason: `Renumbered in ${label}, but NoChase already has an invoice ${r.number}` }); continue;
      }
      if (e.lifecycle === "void" && e.voided_reason && !r.voided) {
        problems.push({ kind: "invoice", ref: r.number, reason: `Voided in NoChase, but still open in ${label}; nothing was changed` }); continue;
      }
      usedIds.add(e.id);
      matched.push({ r, e });
    } else {
      if (numberTaken.has(r.number)) {
        if (!r.voided) problems.push({ kind: "invoice", ref: r.number, reason: "NoChase already has this number for another invoice" });
        continue;
      }
      if (r.voided) continue; // nothing to chase
      fresh.push(r);
    }
  }

  // ---- clients: by the tool's id, else by name (compared by the database) ----
  const used = [...matched.map((m) => m.r), ...fresh];
  const { rows: custs } = await tx.query<{ id: string; name: string; external_id: string | null; matched_by: string | null }>(
    `select c.id, c.name, c.external_id,
            (select x from unnest($4::text[]) x where lower(x) = lower(c.name) limit 1) as matched_by
       from public.customers c
      where c.business_id = $1 and ((c.external_provider = $2 and c.external_id = any($3::text[]))
                                    or lower(c.name) in (select lower(x) from unnest($4::text[]) x))`,
    [businessId, provider, used.map((r) => r.customerExt), used.map((r) => r.customerName.trim())]);
  const custByExt = new Map(custs.filter((c) => c.external_id).map((c) => [c.external_id!, c.id]));
  const custByName = new Map<string, { id: string; external_id: string | null }>();
  for (const c of custs) for (const k of [nameKey(c.name), c.matched_by ? nameKey(c.matched_by) : null]) if (k && !custByName.has(k)) custByName.set(k, c);
  const custId = new Map<string, string>(); // customerExt -> id
  const toLink: Array<{ id: string; ext: string }> = [];
  const toCreate = new Map<string, { name: string; exts: string[] }>(); // name key -> one new client for every id with that name
  for (const r of used) {
    if (custId.has(r.customerExt)) continue;
    const byId = custByExt.get(r.customerExt);
    if (byId) { custId.set(r.customerExt, byId); continue; }
    const k = nameKey(r.customerName);
    const byName = custByName.get(k);
    if (byName) {
      custId.set(r.customerExt, byName.id);
      if (!byName.external_id) { toLink.push({ id: byName.id, ext: r.customerExt }); byName.external_id = r.customerExt; }
      continue;
    }
    const t = toCreate.get(k);
    if (t) { if (!t.exts.includes(r.customerExt)) t.exts.push(r.customerExt); } else toCreate.set(k, { name: r.customerName.trim(), exts: [r.customerExt] });
  }
  if (toLink.length) {
    await tx.query(`update public.customers c set external_provider = $2, external_id = x.ext
                      from unnest($3::uuid[], $4::text[]) as x(id, ext)
                     where c.id = x.id and c.business_id = $1 and c.external_id is null
                       and not exists (select 1 from public.customers o where o.business_id = $1 and o.external_provider = $2 and o.external_id = x.ext)`,
      [businessId, provider, toLink.map((l) => l.id), toLink.map((l) => l.ext)]);
  }
  for (const t of toCreate.values()) {
    // "on conflict do nothing": a name the database sees as the same (letter case) finds the existing client instead
    const { rows: made } = await tx.query<{ id: string }>(
      `insert into public.customers (business_id, name, external_provider, external_id) values ($1, $2, $3, $4)
       on conflict do nothing returning id`, [businessId, t.name, provider, t.exts[0]]);
    let id = made[0]?.id;
    if (id) counts.customers_added += 1;
    else id = (await tx.query<{ id: string }>("select id from public.customers where business_id = $1 and lower(name) = lower($2) limit 1", [businessId, t.name])).rows[0]?.id;
    if (!id) { problems.push({ kind: "client", ref: t.name, reason: "The client couldn't be saved" }); continue; }
    for (const e of t.exts) custId.set(e, id);
  }
  // billing email only for clients that have none (D71 #6)
  const ids = [...new Set(used.map((r) => custId.get(r.customerExt)).filter((x): x is string => Boolean(x)))];
  const { rows: hasBilling } = await tx.query<{ customer_id: string }>(
    "select customer_id from public.contacts where business_id = $1 and is_billing and customer_id = any($2::uuid[])", [businessId, ids]);
  const billed = new Set(hasBilling.map((h) => h.customer_id));
  const contacts = new Map<string, string>();
  for (const r of used) { const id = custId.get(r.customerExt); if (id && r.email && !billed.has(id) && !contacts.has(id)) contacts.set(id, r.email); }
  if (contacts.size) {
    await tx.query(`insert into public.contacts (business_id, customer_id, email, is_billing)
                    select $1, x.id, x.email, true from unnest($2::uuid[], $3::text[]) as x(id, email)`,
      [businessId, [...contacts.keys()], [...contacts.values()]]);
  }
  const ok = (r: Row) => custId.has(r.customerExt);

  // ---- new invoices ----
  const freshOk = fresh.filter(ok);
  let created: Array<{ id: string; external_id: string }> = [];
  if (freshOk.length) {
    const res = await tx.query<{ id: string; external_id: string }>(
      `insert into public.invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, issue_date, due_date,
                                    lifecycle, source, external_provider, external_id, subtotal_minor, tax_rate, tax_minor)
       select $1, x.cid, x.num, x.cur, x.exp, x.total, x.issue, x.due, 'open', 'sync', $2, x.ext, x.subtotal, x.tax_rate, x.tax
         from unnest($3::uuid[], $4::text[], $5::text[], $6::smallint[], $7::bigint[], $8::date[], $9::date[], $10::text[], $11::bigint[], $12::numeric[], $13::bigint[])
              as x(cid, num, cur, exp, total, issue, due, ext, subtotal, tax_rate, tax)
       returning id, external_id`,
      [businessId, provider, freshOk.map((r) => custId.get(r.customerExt)), freshOk.map((r) => r.number), freshOk.map((r) => r.currency),
       freshOk.map((r) => r.exponent), freshOk.map((r) => r.total.toString()), freshOk.map((r) => r.issue), freshOk.map((r) => r.due), freshOk.map((r) => r.ext),
       freshOk.map((r) => r.subtotal?.toString() ?? null), freshOk.map((r) => r.taxRate), freshOk.map((r) => r.taxTotal?.toString() ?? null)]);
    created = res.rows;
    counts.invoices_added = created.length;
    const byExtRow = new Map(freshOk.map((r) => [r.ext, r]));
    const lineRows = created.flatMap((c) => (byExtRow.get(c.external_id)?.lines ?? []).map((line, position) => ({ id: c.id, position: position + 1, line })));
    if (lineRows.length) await tx.query(
      `insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor, tax_minor)
       select $1, x.invoice_id, x.position, x.description, x.quantity::numeric, x.unit_price, x.total, x.tax
         from unnest($2::uuid[], $3::int[], $4::text[], $5::text[], $6::bigint[], $7::bigint[], $8::bigint[])
              as x(invoice_id, position, description, quantity, unit_price, total, tax)`,
      [businessId, lineRows.map((l) => l.id), lineRows.map((l) => l.position), lineRows.map((l) => l.line.description), lineRows.map((l) => l.line.quantity),
       lineRows.map((l) => l.line.unitPrice.toString()), lineRows.map((l) => l.line.lineTotal.toString()), lineRows.map((l) => l.line.taxAmount?.toString() ?? null)]);
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
       select $1, $2, 'invoice', x.id, 'synced_in', x.after from unnest($3::text[], $4::jsonb[]) as x(id, after)`,
      [businessId, actor, created.map((c) => c.id), created.map((c) => {
        const r = byExtRow.get(c.external_id)!;
        return JSON.stringify({ from: label, invoice_number: r.number, customer_name: r.customerName, currency: r.currency, total: toDecimal(r.total, r.exponent), issue_date: r.issue, due_date: r.due });
      })]);
  }

  // ---- changes to known invoices, in one statement (the books win, D71 #3/#4; V11-A6) ----
  const upd: Array<{ e: Existing; r: Row; cid: string; lifecycle: string; before: Record<string, unknown>; after: Record<string, unknown> }> = [];
  for (const { r, e } of matched.filter((m) => ok(m.r))) {
    const cid = custId.get(r.customerExt)!;
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const cmp = (k: string, from: unknown, to: unknown) => { if ((from ?? null) !== (to ?? null)) { before[k] = from ?? null; after[k] = to ?? null; } };
    cmp("invoice_number", e.invoice_number, r.number);
    cmp("customer_id", e.customer_id, cid);
    if (!r.voided) cmp("total", toDecimal(e.total_minor, r.exponent), toDecimal(r.total, r.exponent));
    cmp("issue_date", e.issue_date, r.issue);
    cmp("due_date", e.due_date, r.due);
    const existingLines = (storedById.get(e.id) ?? []).map((line) => ({ description: line.description, quantity: Number(line.quantity).toFixed(3), unitPrice: line.unit_price_minor, lineTotal: line.line_total_minor, taxAmount: line.tax_minor }));
    const nextLines = (r.lines ?? []).map((line) => ({ description: line.description, quantity: line.quantity, unitPrice: line.unitPrice.toString(), lineTotal: line.lineTotal.toString(), taxAmount: line.taxAmount?.toString() ?? null }));
    const hasIncomingDetails = Boolean(r.lines?.length && r.subtotal !== null && r.taxTotal !== null);
    const detailDiffers = e.source !== "created" && hasIncomingDetails && (e.subtotal_minor !== (r.subtotal?.toString() ?? null) ||
      e.tax_minor !== (r.taxTotal?.toString() ?? null) || e.tax_rate !== (r.taxRate ?? null) || JSON.stringify(existingLines) !== JSON.stringify(nextLines));
    if (e.details_edited_manually && detailDiffers) {
      problems.push({ kind: "invoice", ref: r.number, reason: "Line/tax details were manually corrected in NoChase and differ from the books; manual details were kept for review" });
    } else if (!e.details_edited_manually && detailDiffers) {
      before.invoice_detail = { subtotal_minor: e.subtotal_minor, tax_rate: e.tax_rate, tax_minor: e.tax_minor, lines: existingLines };
      after.invoice_detail = { subtotal_minor: r.subtotal?.toString() ?? null, tax_rate: r.taxRate ?? null, tax_minor: r.taxTotal?.toString() ?? null, lines: nextLines };
    }
    const lifecycle = r.voided ? "void" : e.lifecycle === "void" || e.lifecycle === "draft" ? "open" : e.lifecycle;
    cmp("status", e.lifecycle, lifecycle);
    if (!Object.keys(after).length && e.external_id === r.ext) continue;
    upd.push({ e, r, cid, lifecycle, before, after });
  }
  if (upd.length) {
    await tx.query(
      `update public.invoices i set invoice_number = x.num, customer_id = x.cid,
              total_minor = case when x.total > 0 then x.total else i.total_minor end, issue_date = x.issue, due_date = x.due,
              subtotal_minor = case when i.source <> 'created' and not i.details_edited_manually and x.has_detail then x.subtotal else i.subtotal_minor end,
              tax_rate = case when i.source <> 'created' and not i.details_edited_manually and x.has_detail then x.tax_rate else i.tax_rate end,
              tax_minor = case when i.source <> 'created' and not i.details_edited_manually and x.has_detail then x.tax else i.tax_minor end,
              lifecycle = x.lc::public.invoice_lifecycle, external_provider = $2, external_id = x.ext
         from unnest($3::uuid[], $4::text[], $5::uuid[], $6::bigint[], $7::date[], $8::date[], $9::text[], $10::text[], $11::bigint[], $12::numeric[], $13::bigint[], $14::boolean[])
              as x(id, num, cid, total, issue, due, lc, ext, subtotal, tax_rate, tax, has_detail)
        where i.id = x.id and i.business_id = $1`,
      [businessId, provider, upd.map((u) => u.e.id), upd.map((u) => u.r.number), upd.map((u) => u.cid), upd.map((u) => u.r.total.toString()),
       upd.map((u) => u.r.issue), upd.map((u) => u.r.due), upd.map((u) => u.lifecycle), upd.map((u) => u.r.ext),
       upd.map((u) => u.r.subtotal?.toString() ?? null), upd.map((u) => u.r.taxRate), upd.map((u) => u.r.taxTotal?.toString() ?? null),
       upd.map((u) => Boolean(u.r.lines?.length && u.r.subtotal !== null && u.r.taxTotal !== null))]);
    const detailChanges = upd.filter((u) => u.e.source !== "created" && !u.e.details_edited_manually && u.lifecycle !== "void" && Object.hasOwn(u.after, "invoice_detail"));
    if (detailChanges.length) {
      await tx.query("delete from public.invoice_lines where business_id = $1 and invoice_id = any($2::uuid[])", [businessId, detailChanges.map((u) => u.e.id)]);
      const lineRows = detailChanges.flatMap((u) => (u.r.lines ?? []).map((line, position) => ({ id: u.e.id, position: position + 1, line })));
      if (lineRows.length) await tx.query(
        `insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor, tax_minor)
         select $1, x.invoice_id, x.position, x.description, x.quantity::numeric, x.unit_price, x.total, x.tax
           from unnest($2::uuid[], $3::int[], $4::text[], $5::text[], $6::bigint[], $7::bigint[], $8::bigint[])
                as x(invoice_id, position, description, quantity, unit_price, total, tax)`,
        [businessId, lineRows.map((l) => l.id), lineRows.map((l) => l.position), lineRows.map((l) => l.line.description), lineRows.map((l) => l.line.quantity),
         lineRows.map((l) => l.line.unitPrice.toString()), lineRows.map((l) => l.line.lineTotal.toString()), lineRows.map((l) => l.line.taxAmount?.toString() ?? null)]);
    }
    const changed = upd.filter((u) => Object.keys(u.after).length);
    if (changed.length) {
      await tx.query(
        `insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after)
         select $1, $2, 'invoice', x.id, 'updated_by_sync', x.b, x.a from unnest($3::text[], $4::jsonb[], $5::jsonb[]) as x(id, b, a)`,
        [businessId, actor, changed.map((u) => u.e.id), changed.map((u) => JSON.stringify(u.before)), changed.map((u) => JSON.stringify({ ...u.after, from: label }))]);
    }
  }
  const voidedIds = upd.filter((u) => u.lifecycle === "void" && u.e.lifecycle !== "void").map((u) => u.e.id);
  counts.invoices_voided = voidedIds.length;
  counts.invoices_updated = upd.filter((u) => Object.keys(u.after).length && !(u.lifecycle === "void" && u.e.lifecycle !== "void")).length;
  const changedIds = upd.map((u) => u.e.id);

  // ---- deleted in the books -> void here ----
  const gone = existing.filter((e) => e.external_id && deleted.includes(e.external_id) && e.lifecycle !== "void" && e.source !== "created" && !usedIds.has(e.id));
  if (gone.length) {
    await tx.query("update public.invoices set lifecycle = 'void' where business_id = $1 and id = any($2::uuid[])", [businessId, gone.map((e) => e.id)]);
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after)
       select $1, $2, 'invoice', x.id, 'updated_by_sync', jsonb_build_object('status', x.was), jsonb_build_object('status', 'void', 'from', $4::text, 'reason', $5::text)
         from unnest($3::text[], $6::text[]) as x(id, was)`,
      [businessId, actor, gone.map((e) => e.id), label, `deleted in ${label}`, gone.map((e) => e.lifecycle)]);
    voidedIds.push(...gone.map((e) => e.id));
    counts.invoices_voided += gone.length;
  }

  // ---- M14: invoices NoChase created in Xero ----
  // the push keeps what Xero shows now (approved, voided, its total)
  const mine = matched.filter((m) => m.e.source === "created");
  if (mine.length) {
    await tx.query(
      `update public.accounting_invoice_pushes p set xero_status = x.st, xero_total_minor = coalesce(x.total, p.xero_total_minor)
         from unnest($2::uuid[], $3::text[], $4::bigint[]) as x(id, st, total)
        where p.business_id = $1 and p.invoice_id = x.id and p.status = 'sent' and (p.xero_status is distinct from x.st or p.xero_total_minor is distinct from coalesce(x.total, p.xero_total_minor))`,
      [businessId, mine.map((m) => m.e.id), mine.map((m) => (m.r.voided ? "VOIDED" : m.r.received === m.r.total ? "PAID" : "AUTHORISED")), mine.map((m) => (m.r.voided ? null : m.r.total.toString()))]);
  }
  // a draft deleted in Xero: nothing is voided here; the invoice is unlinked (it can be sent again) and listed for a person (D82 #12)
  for (const e of [...draftsGone, ...existing.filter((x) => x.source === "created" && x.external_id && deleted.includes(x.external_id) && x.lifecycle !== "void" && !usedIds.has(x.id))]) {
    if (BigInt(e.sync_net_minor) !== 0n) { problems.push({ kind: "invoice", ref: e.invoice_number, reason: `Not in ${label} any more, though payments came in from there; nothing was changed` }); continue; }
    await tx.query(`update public.accounting_invoice_pushes set status = 'deleted_in_xero', xero_status = 'DELETED', last_error = $3
                     where business_id = $1 and invoice_id = $2 and status = 'sent'`, [businessId, e.id, `Deleted in ${label}. The invoice is still open in NoChase: send it again, or void it`]);
    await tx.query("update public.invoices set external_provider = null, external_id = null, total_minor = subtotal_minor + tax_minor where business_id = $1 and id = $2", [businessId, e.id]);
    await tx.query(`insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after) values ($1, $2, 'invoice', $3, 'updated_by_sync', $4, $5)`,
      [businessId, actor, e.id, JSON.stringify({ in_books: true }), JSON.stringify({ in_books: false, from: label, reason: `deleted in ${label}` })]);
    problems.push({ kind: "invoice", ref: e.invoice_number, reason: `Deleted in ${label}. It's still open in NoChase: send it again, or void it` });
  }

  // ---- payments: the difference between the books and NoChase (V11-A2) ----
  const planned: PlannedPayment[] = [];
  let row = 0;
  const createdRow = new Map(freshOk.map((r) => [r.ext, r]));
  const target = [
    ...created.map((c) => ({ id: c.id, r: createdRow.get(c.external_id)!, have: null as Existing | null })),
    ...matched.filter((m) => ok(m.r) && !m.r.voided).map((m) => ({ id: m.e.id, r: m.r, have: m.e })),
  ];
  // M12 (audit V12-A01): on an invoice with pushes, the books are compared with what NoChase sent them.
  //  - more received there by exactly a pushed amount (or all of them) may be a duplicate of the push: listed for a
  //    person, never recorded; any other extra (a real later payment entered there) is recorded as usual
  //  - less received there while pushes are still on their way: the missing part is those pushes, not a reason to
  //    take back what an earlier sync recorded
  const { rows: pushRows } = await tx.query<{ invoice_id: string; amount_minor: string; status: string; sends: number }>(
    "select invoice_id, amount_minor::text, status, sends from public.accounting_push_items where business_id = $1 and status <> 'cancelled'", [businessId]);
  const pushes = new Map<string, { out: bigint[]; pending: bigint }>();
  for (const x of pushRows) {
    const e = pushes.get(x.invoice_id) ?? { out: [], pending: 0n };
    if (x.status === "sent" || x.sends > 0) e.out.push(BigInt(x.amount_minor));
    if (x.status !== "sent") e.pending += BigInt(x.amount_minor);
    pushes.set(x.invoice_id, e);
  }
  for (const t of target) {
    const have = t.have ? BigInt(t.have.net_minor) : 0n;
    let delta = t.r.received - have;
    if (delta === 0n) continue;
    const pu = pushes.get(t.id);
    if (delta > 0n && pu?.out.length && (pu.out.includes(delta) || pu.out.reduce((a, b) => a + b, 0n) === delta)) {
      problems.push({ kind: "payment", ref: t.r.number, reason: `Possible duplicate payment in ${label}: it shows more received than NoChase, by the amount NoChase pushed; check ${label}` });
      continue;
    }
    if (delta < 0n && pu && pu.pending > 0n) {
      delta = -delta <= pu.pending ? 0n : delta + pu.pending; // the pushes on their way cover the gap
      if (delta === 0n) continue;
    }
    const paidOn = [snap.lastPaid[t.r.ext.slice(org.length + 1)] ?? today, today].sort()[0]!; // never in the future
    const base = { invoice_id: t.id, invoice_number: t.r.number, currency: t.r.currency, exponent: t.r.exponent, paid_on: paidOn, reference: `${label} sync` };
    if (delta > 0n) { planned.push({ ...base, row: ++row, kind: "payment", amount_minor: delta }); continue; }
    // the books show less: only what the sync itself recorded is taken back; a person's own payments stay
    const syncNet = t.have ? BigInt(t.have.sync_net_minor) : 0n;
    const back = -delta < syncNet ? -delta : syncNet;
    if (back > 0n) planned.push({ ...base, row: ++row, kind: "reversal", amount_minor: back });
    if (-delta > back) problems.push({ kind: "payment", ref: t.r.number, reason: `NoChase has payments recorded that ${label} doesn't show yet; check they're entered there` });
  }
  if (planned.length) {
    await applyPayments(tx, businessId, actor, "sync", planned);
    counts.payments_recorded = planned.length;
  }

  // ---- balances, promises, holds and drafts follow as for imports ----
  const touched = [...new Set([...changedIds, ...created.map((c) => c.id)])];
  if (touched.length) await syncLifecycle(tx, businessId, actor, touched);
  const recheck = [...new Set([...created.map((c) => c.id), ...voidedIds])];
  if (recheck.length) await recheckDrafts(tx, businessId, actor, { invoiceIds: recheck });
  return { counts, problems: problems.slice(0, MAX_PROBLEMS) };
}

/** A whole sync (steps 1–3). `inTx` runs a transaction as the person (or, for the daily job, the earliest Admin). */
export async function runSync(cfg: AccountingConfig, inTx: InTx, businessId: string, actor: string, trigger: "daily" | "manual" | "auto") {
  // 1. start a run
  const start = await inTx(async (tx) => {
    const { rows: c } = await tx.query<{ provider: BooksProvider; connected_account_id: string; status: string; org_id: string | null }>(
      "select provider, connected_account_id, status, org_id from public.accounting_connections where business_id = $1", [businessId]);
    const conn = c[0];
    if (!conn || conn.status !== "connected") throw conflict("not_connected", "Connect an accounting tool first (Settings → Integrations).");
    if (!cfg.adapters[conn.provider]) throw new ApiError(503, "accounting_off", `${PROVIDER_NAMES[conn.provider]} isn't set up for NoChase yet.`);
    if (!conn.org_id) throw conflict("company_unknown", `NoChase couldn't read which ${PROVIDER_NAMES[conn.provider]} company is connected. An Admin presses "Check the connection" in Settings → Integrations.`);
    // a run left "running" by a stopped worker doesn't block forever
    await tx.query(`update public.sync_runs set status = 'failed', finished_at = now(), error = 'Stopped before finishing'
                     where business_id = $1 and status = 'running' and started_at < now() - make_interval(mins => $2)`, [businessId, STALE_MINUTES]);
    const { rows: last } = await tx.query<{ started_at: string }>(
      `select started_at::text from public.sync_runs where business_id = $1 and provider = $2 and org_id = $3 and status in ('ok', 'partial')
        order by started_at desc limit 1`, [businessId, conn.provider, conn.org_id]);
    const since = last[0] ? new Date(Date.parse(last[0].started_at) - 86_400_000) : new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000);
    // the tool's ids of the invoices NoChase still has open for this company (to notice deletions, V11-A5)
    const prefix = `${conn.org_id}:`;
    const { rows: open } = await tx.query<{ external_id: string }>(
      `select external_id from public.invoices where business_id = $1 and external_provider = $2 and lifecycle = 'open'
          and left(external_id, length($3)) = $3`, [businessId, conn.provider, prefix]);
    try {
      await tx.query("savepoint run");
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.sync_runs (business_id, provider, org_id, trigger, started_by, since) values ($1, $2, $3, $4, $5, $6) returning id`,
        [businessId, conn.provider, conn.org_id, trigger, actor, since.toISOString()]);
      return {
        runId: rows[0]!.id, provider: conn.provider, org: conn.org_id, accountId: conn.connected_account_id,
        since: since.toISOString().slice(0, 19) + "Z", knownOpen: open.map((o) => o.external_id.slice(prefix.length)),
      };
    } catch (e) {
      if ((e as { code?: string }).code === "23505") { await tx.query("rollback to savepoint run"); throw conflict("already_running", "A sync is running right now. Wait a moment."); }
      throw e;
    }
  });
  const finish = (error: string) => inTx((tx) =>
    tx.query("update public.sync_runs set status = 'failed', finished_at = now(), error = $2 where id = $1 and status = 'running'", [start.runId, error.slice(0, 300)]));

  // 2. read the books (no database connection held)
  let snap: BooksSnapshot;
  try {
    snap = await cfg.adapters[start.provider]!.snapshot(start.accountId, businessId, start.since, start.knownOpen, start.org);
  } catch (e) {
    const why = e instanceof BooksServiceError ? `${PROVIDER_NAMES[start.provider]} answered ${e.status}${e.reason ? `: ${e.reason}` : ""}` : `${PROVIDER_NAMES[start.provider]} couldn't be reached`;
    await finish(why);
    if (syncErrorSignInEnded(why)) throw new ApiError(502, "accounting_unavailable", `The ${PROVIDER_NAMES[start.provider]} sign-in has ended. Nothing was changed. An Admin signs in again on the Xero page, then syncs.`, { sign_in_ended: true });
    throw new ApiError(502, "accounting_unavailable", `${why}. Nothing was changed; try again later.`);
  }

  // 3. write everything at once
  try {
    return await inTx(async (tx) => {
      await tx.query("select set_config('statement_timeout', '60s', true)");
      // this run must still be the running one (not taken over as stale, V11-A8)
      const { rowCount } = await tx.query("select 1 from public.sync_runs where id = $1 and status = 'running' for update", [start.runId]);
      if (!rowCount) throw conflict("already_running", "This sync took too long and was replaced; nothing was changed.");
      const { counts, problems } = await applySnapshot(tx, businessId, actor, start.provider, start.org, snap);
      const status = problems.length ? "partial" : "ok";
      await tx.query(
        `update public.sync_runs set status = $2, finished_at = now(), customers_added = $3, invoices_added = $4, invoices_updated = $5,
                invoices_voided = $6, payments_recorded = $7, problems = $8 where id = $1`,
        [start.runId, status, counts.customers_added, counts.invoices_added, counts.invoices_updated, counts.invoices_voided, counts.payments_recorded, JSON.stringify(problems)]);
      // Legacy automatic runs stay quiet in history; the supported automatic run is the existing morning sync.
      const quiet = trigger === "auto" && status === "ok" && Object.values(counts).every((n) => n === 0);
      if (!quiet) await tx.query(`insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
                      values ($1, $2, 'accounting', $3, 'books_synced', $4)`,
        [businessId, actor, start.runId, JSON.stringify({ provider: start.provider, trigger, status, ...counts, problems: problems.length })]);
      // a safety net: something approved that no queued job is going to send (V14-24)
      if ((cfg as { push?: unknown }).push) {
        const { rowCount: waiting } = await tx.query(
          `select 1 from public.accounting_connections c where c.business_id = $1 and c.push_status = 'connected' and (
              (c.push_enabled and exists (select 1 from public.accounting_push_items p where p.business_id = $1 and p.status in ('approved', 'unknown') and (p.next_attempt_at is null or p.next_attempt_at <= now())))
           or (c.invoice_push_enabled and exists (select 1 from public.accounting_invoice_pushes p where p.business_id = $1 and p.status in ('approved', 'unknown') and (p.next_attempt_at is null or p.next_attempt_at <= now()))))`, [businessId]);
        if (waiting) await enqueueJob(tx, "accounting_push");
      }
      return { id: start.runId, status, ...counts, problems };
    });
  } catch (e) {
    await finish(e instanceof ApiError ? e.message : "Saving the sync failed; nothing was changed").catch(() => undefined);
    throw e;
  }
}

/**
 * The sync job for one business: once each morning before the daily check (D69 #3). Legacy queued "auto" jobs
 * are still understood while the queue drains, but no hourly or post-push sync is scheduled.
 * The nightly sync job for one business (queued before its daily check, D69 #3). Acts as the business's earliest
 * Admin, like the daily job. Not connected any more, or a sync already running: nothing to do.
 */
export function makeAccountingSyncJob(cfg: AccountingConfig): JobHandler {
  return async (payload, ctx) => {
    if (!ctx.businessId) throw new Error("accounting sync job without a business");
    const trigger = payload.trigger === "auto" ? "auto" : "daily";
    const { rows } = await ctx.db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [ctx.businessId]);
    const actor = rows[0]?.actor;
    if (!actor) throw new Error("accounting sync job: the business has no Admin");
    try {
      await runSync(cfg, (fn) => withUser(ctx.db, { sub: actor, role: "authenticated" }, fn), ctx.businessId, actor, trigger);
    } catch (e) {
      if (e instanceof ApiError && ["not_connected", "already_running", "accounting_off", "company_unknown"].includes(e.code)) return;
      // Provider failures are already recorded in sync_runs. Do not immediately retry them through
      // the queue; the next automatic attempt is the following morning after the 24-hour back-off.
      if (e instanceof ApiError && e.code === "accounting_unavailable") return;
      throw e;
    }
  };
}
