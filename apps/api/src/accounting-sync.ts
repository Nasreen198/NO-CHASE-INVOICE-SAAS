/**
 * Milestone 11 (D69, D71): one sync of the books into NoChase. READ ONLY towards the books.
 *
 * Three steps, so no database connection is held while the books are read (as M10's V10-A1):
 *   1. a short transaction: check the connection, start a run (one running per business), work out "since";
 *   2. read the books (Composio);
 *   3. one transaction: write invoices, clients and payments with the same rules as imports, then finish the run.
 *
 * Rules (D69 #4, D71):
 *   - invoices are matched by the tool's id, else by invoice number (a CSV invoice gets linked, its history stays);
 *     a number used by an invoice made in NoChase is listed as a problem, never overwritten;
 *   - clients are matched by the tool's id, else by name (ignoring case); a billing email is added only when the
 *     client has none;
 *   - the books win for amount, dates and client; NoChase's own items (holds, notes, promises, reminders) stay;
 *   - voided (zero total) or deleted in the books -> void here;
 *   - payments: NoChase records the difference between what the books say was received (total - balance) and
 *     what NoChase has, as one "sync" payment (or a reversal when the books show less); dated with the books'
 *     latest payment date for that invoice, else today. Balances, settling, promises and holds then follow as usual;
 *   - anything that can't come in is listed with a reason; the rest still syncs.
 */
import { withUser, type Tx } from "./db.js";
import type { JobHandler } from "./jobs.js";
import { ApiError, conflict } from "./errors.js";
import { applyPayments, businessToday, isIsoDate, syncLifecycle, type PlannedPayment } from "./imports.js";
import { checkCurrency, toDecimal, type Exponent } from "./money.js";
import { recheckDrafts } from "./reminders.js";
import { BooksServiceError, PROVIDER_NAMES, type AccountingConfig, type BookInvoice, type BooksProvider, type BooksSnapshot } from "./accounting.js";

export interface Problem { kind: string; ref: string; reason: string }
export interface SyncCounts { customers_added: number; invoices_added: number; invoices_updated: number; invoices_voided: number; payments_recorded: number }
type InTx = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>;

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;
const FIRST_SYNC_DAYS = 90; // D71 #5
const STALE_MINUTES = 15;

/** "362.07" in a currency -> minor units; null when it has more decimals than the currency allows. */
export function minorOf(dec: string, exponent: Exponent): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(dec);
  if (!m) return null;
  const frac = (m[3] ?? "").replace(/0+$/, "");
  if (frac.length > exponent) return null;
  const v = BigInt(m[2]!) * 10n ** BigInt(exponent) + (exponent ? BigInt(frac.padEnd(exponent, "0") || "0") : 0n);
  return m[1] ? -v : v;
}

interface Row {
  ext: string; number: string; customerExt: string; customerName: string; email: string | null;
  currency: string; exponent: Exponent; total: bigint; received: bigint; issue: string | null; due: string; voided: boolean;
}

/** Checks one invoice from the books; a Row, or a Problem saying why it can't come in. */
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
  return {
    ext: i.id, number, customerExt: i.customerId, customerName: i.customerName, email, currency: cur.code, exponent: cur.exponent,
    total: voided ? 0n : total, received: voided ? 0n : total - balance, issue: i.issueDate, due, voided,
  };
}
const isProblem = (r: Row | Problem): r is Problem => "reason" in r;

interface Existing {
  id: string; invoice_number: string; external_id: string | null; customer_id: string; currency: string; total_minor: string;
  issue_date: string | null; due_date: string; lifecycle: string; source: string; net_minor: string; paid_minor: string;
  reversed_minor: string; credit_minor: string; credit_reversed_minor: string;
}

/** Step 3: writes one snapshot of the books. Exported for tests. */
export async function applySnapshot(tx: Tx, businessId: string, actor: string, provider: BooksProvider, snap: BooksSnapshot): Promise<{ counts: SyncCounts; problems: Problem[] }> {
  const label = PROVIDER_NAMES[provider];
  const problems: Problem[] = [];
  const counts: SyncCounts = { customers_added: 0, invoices_added: 0, invoices_updated: 0, invoices_voided: 0, payments_recorded: 0 };
  const today = await businessToday(tx, businessId);

  const rows: Row[] = [];
  const seenNumbers = new Map<string, string>();
  for (const i of snap.invoices) {
    const r = checkBookInvoice(i, provider);
    if (isProblem(r)) { problems.push(r); continue; }
    const other = seenNumbers.get(r.number);
    if (other && other !== r.ext) { problems.push({ kind: "invoice", ref: r.number, reason: `The number is used by two invoices in ${label}` }); continue; }
    seenNumbers.set(r.number, r.ext);
    rows.push(r);
  }

  // ---- existing invoices: by the tool's id, else by number (not yet linked) ----
  const { rows: existing } = await tx.query<Existing>(
    `select i.id, i.invoice_number, i.external_id, i.customer_id, i.currency, i.total_minor::text, i.issue_date::text, i.due_date::text,
            i.lifecycle::text, i.source::text, (i.total_minor - b.balance_minor)::text as net_minor, b.paid_minor::text, b.reversed_minor::text,
            b.credit_minor::text, b.credit_reversed_minor::text
       from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
      where i.business_id = $1
        and ((i.external_provider = $2 and i.external_id = any($3::text[]))
             or (i.external_id is null and i.invoice_number = any($4::text[]))
             or (i.external_provider = $2 and i.external_id = any($5::text[])))
      order by i.id for update of i`,
    [businessId, provider, rows.map((r) => r.ext), rows.map((r) => r.number), snap.deletedIds],
  );
  const byExt = new Map(existing.filter((e) => e.external_id).map((e) => [e.external_id!, e]));
  const byNumber = new Map(existing.filter((e) => !e.external_id).map((e) => [e.invoice_number, e]));
  // numbers taken by other invoices (another tool's link, or a NoChase invoice linked elsewhere)
  const { rows: taken } = await tx.query<{ invoice_number: string; external_id: string | null; external_provider: string | null }>(
    `select invoice_number, external_id, external_provider from public.invoices where business_id = $1 and invoice_number = any($2::text[])`,
    [businessId, rows.map((r) => r.number)]);
  const numberOwner = new Map(taken.map((t) => [t.invoice_number, t]));

  const matched: Array<{ r: Row; e: Existing }> = [];
  const fresh: Row[] = [];
  for (const r of rows) {
    const e = byExt.get(r.ext) ?? byNumber.get(r.number);
    if (e) {
      if (e.source === "created") { problems.push({ kind: "invoice", ref: r.number, reason: "This number is used by an invoice made in NoChase; nothing was changed" }); continue; }
      if (e.currency !== r.currency) { problems.push({ kind: "invoice", ref: r.number, reason: `The currency differs (${e.currency} in NoChase, ${r.currency} in ${label})` }); continue; }
      if (e.external_id && e.invoice_number !== r.number && numberOwner.has(r.number)) {
        problems.push({ kind: "invoice", ref: r.number, reason: `Renumbered in ${label}, but NoChase already has an invoice ${r.number}` }); continue;
      }
      matched.push({ r, e });
    } else {
      if (numberOwner.has(r.number)) { problems.push({ kind: "invoice", ref: r.number, reason: "NoChase already has this number for another invoice" }); continue; }
      if (r.voided) continue; // nothing to chase
      fresh.push(r);
    }
  }

  // ---- clients: by the tool's id, else by name ----
  const used = [...matched.map((m) => m.r), ...fresh];
  const { rows: custs } = await tx.query<{ id: string; lname: string; external_id: string | null }>(
    `select id, lower(name) as lname, external_id from public.customers
      where business_id = $1 and ((external_provider = $2 and external_id = any($3::text[])) or lower(name) = any($4::text[]))`,
    [businessId, provider, used.map((r) => r.customerExt), used.map((r) => r.customerName.toLowerCase())]);
  const custByExt = new Map(custs.filter((c) => c.external_id).map((c) => [c.external_id!, c.id]));
  const custByName = new Map(custs.map((c) => [c.lname, c]));
  const custId = new Map<string, string>(); // customerExt -> id
  const toLink: Array<{ id: string; ext: string }> = [];
  const toCreate = new Map<string, string>(); // ext -> name
  for (const r of used) {
    if (custId.has(r.customerExt) || toCreate.has(r.customerExt)) continue;
    const byId = custByExt.get(r.customerExt);
    if (byId) { custId.set(r.customerExt, byId); continue; }
    const byName = custByName.get(r.customerName.toLowerCase());
    if (byName) {
      custId.set(r.customerExt, byName.id);
      if (!byName.external_id) { toLink.push({ id: byName.id, ext: r.customerExt }); byName.external_id = r.customerExt; }
      continue;
    }
    toCreate.set(r.customerExt, r.customerName);
  }
  if (toLink.length) {
    await tx.query(`update public.customers c set external_provider = $2, external_id = x.ext
                      from unnest($3::uuid[], $4::text[]) as x(id, ext) where c.id = x.id and c.business_id = $1 and c.external_id is null`,
      [businessId, provider, toLink.map((l) => l.id), toLink.map((l) => l.ext)]);
  }
  if (toCreate.size) {
    const exts = [...toCreate.keys()];
    const { rows: made } = await tx.query<{ id: string; external_id: string }>(
      `insert into public.customers (business_id, name, external_provider, external_id)
       select $1, x.name, $2, x.ext from unnest($3::text[], $4::text[]) as x(name, ext)
       returning id, external_id`, [businessId, provider, exts.map((e) => toCreate.get(e)!), exts]);
    for (const m of made) custId.set(m.external_id, m.id);
    counts.customers_added = made.length;
  }
  // billing email only for clients that have none (D71 #6)
  const ids = [...new Set(used.map((r) => custId.get(r.customerExt)!))];
  const { rows: hasBilling } = await tx.query<{ customer_id: string }>(
    "select customer_id from public.contacts where business_id = $1 and is_billing and customer_id = any($2::uuid[])", [businessId, ids]);
  const billed = new Set(hasBilling.map((h) => h.customer_id));
  const contacts = new Map<string, string>();
  for (const r of used) { const id = custId.get(r.customerExt)!; if (r.email && !billed.has(id) && !contacts.has(id)) contacts.set(id, r.email); }
  if (contacts.size) {
    await tx.query(`insert into public.contacts (business_id, customer_id, email, is_billing)
                    select $1, x.id, x.email, true from unnest($2::uuid[], $3::text[]) as x(id, email)`,
      [businessId, [...contacts.keys()], [...contacts.values()]]);
  }

  // ---- new invoices ----
  let created: Array<{ id: string; external_id: string }> = [];
  if (fresh.length) {
    const res = await tx.query<{ id: string; external_id: string }>(
      `insert into public.invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, issue_date, due_date,
                                    lifecycle, source, external_provider, external_id)
       select $1, x.cid, x.num, x.cur, x.exp, x.total, x.issue, x.due, 'open', 'sync', $2, x.ext
         from unnest($3::uuid[], $4::text[], $5::text[], $6::smallint[], $7::bigint[], $8::date[], $9::date[], $10::text[])
              as x(cid, num, cur, exp, total, issue, due, ext)
       returning id, external_id`,
      [businessId, provider, fresh.map((r) => custId.get(r.customerExt)), fresh.map((r) => r.number), fresh.map((r) => r.currency),
       fresh.map((r) => r.exponent), fresh.map((r) => r.total.toString()), fresh.map((r) => r.issue), fresh.map((r) => r.due), fresh.map((r) => r.ext)]);
    created = res.rows;
    counts.invoices_added = created.length;
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
       select $1, $2, 'invoice', x.id, 'synced_in', x.after from unnest($3::text[], $4::jsonb[]) as x(id, after)`,
      [businessId, actor, created.map((c) => c.id), created.map((c) => {
        const r = fresh.find((f) => f.ext === c.external_id)!;
        return JSON.stringify({ from: label, invoice_number: r.number, customer_name: r.customerName, currency: r.currency, total: toDecimal(r.total, r.exponent), issue_date: r.issue, due_date: r.due });
      })]);
  }

  // ---- changes to known invoices (the books win, D71 #3/#4) ----
  const changedIds: string[] = [];
  const voidedIds: string[] = [];
  for (const { r, e } of matched) {
    const cid = custId.get(r.customerExt)!;
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const cmp = (k: string, from: unknown, to: unknown) => { if ((from ?? null) !== (to ?? null)) { before[k] = from ?? null; after[k] = to ?? null; } };
    cmp("invoice_number", e.invoice_number, r.number);
    cmp("customer_id", e.customer_id, cid);
    if (!r.voided) cmp("total", toDecimal(e.total_minor, r.exponent), toDecimal(r.total, r.exponent));
    cmp("issue_date", e.issue_date, r.issue);
    cmp("due_date", e.due_date, r.due);
    const lifecycle = r.voided ? "void" : e.lifecycle === "void" || e.lifecycle === "draft" ? "open" : e.lifecycle;
    cmp("status", e.lifecycle, lifecycle);
    const link = !e.external_id;
    if (!Object.keys(after).length && !link) continue;
    await tx.query(
      `update public.invoices set invoice_number = $3, customer_id = $4, total_minor = case when $5::bigint > 0 then $5::bigint else total_minor end,
              issue_date = $6, due_date = $7, lifecycle = $8::public.invoice_lifecycle, external_provider = $9, external_id = $10
        where id = $1 and business_id = $2`,
      [e.id, businessId, r.number, cid, r.total.toString(), r.issue, r.due, lifecycle, provider, r.ext]);
    if (Object.keys(after).length) {
      await tx.query(`insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after)
                      values ($1, $2, 'invoice', $3, 'updated_by_sync', $4, $5)`,
        [businessId, actor, e.id, JSON.stringify(before), JSON.stringify({ ...after, from: label })]);
    }
    if (lifecycle === "void" && e.lifecycle !== "void") { voidedIds.push(e.id); counts.invoices_voided += 1; }
    else if (Object.keys(after).length) { changedIds.push(e.id); counts.invoices_updated += 1; }
    else changedIds.push(e.id); // linked only
  }

  // ---- deleted in the books -> void here ----
  const gone = existing.filter((e) => e.external_id && snap.deletedIds.includes(e.external_id) && e.lifecycle !== "void" && e.source !== "created");
  for (const e of gone) {
    await tx.query("update public.invoices set lifecycle = 'void' where id = $1 and business_id = $2", [e.id, businessId]);
    await tx.query(`insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after)
                    values ($1, $2, 'invoice', $3, 'updated_by_sync', $4, $5)`,
      [businessId, actor, e.id, JSON.stringify({ status: e.lifecycle }), JSON.stringify({ status: "void", from: label, reason: `deleted in ${label}` })]);
    voidedIds.push(e.id);
    counts.invoices_voided += 1;
  }

  // ---- payments: the difference between the books and NoChase ----
  const net = new Map(existing.map((e) => [e.id, e]));
  const planned: PlannedPayment[] = [];
  let row = 0;
  const target = [
    ...created.map((c) => ({ id: c.id, r: fresh.find((f) => f.ext === c.external_id)!, have: null as Existing | null })),
    ...matched.filter((m) => !m.r.voided).map((m) => ({ id: m.e.id, r: m.r, have: net.get(m.e.id) ?? null })),
  ];
  for (const t of target) {
    const have = t.have ? BigInt(t.have.net_minor) : 0n;
    const delta = t.r.received - have;
    if (delta === 0n) continue;
    const paidOn = [snap.lastPaid[t.r.ext] ?? today, today].sort()[0]!; // never in the future
    const base = { invoice_id: t.id, invoice_number: t.r.number, currency: t.r.currency, exponent: t.r.exponent, paid_on: paidOn, reference: `${label} sync` };
    if (delta > 0n) { planned.push({ ...base, row: ++row, kind: "payment", amount_minor: delta }); continue; }
    // the books show less than NoChase has: undo payments first, then credit notes
    let left = -delta;
    const paid = t.have ? BigInt(t.have.paid_minor) - BigInt(t.have.reversed_minor) : 0n;
    const credit = t.have ? BigInt(t.have.credit_minor) - BigInt(t.have.credit_reversed_minor) : 0n;
    const rev = left < paid ? left : paid;
    if (rev > 0n) { planned.push({ ...base, row: ++row, kind: "reversal", amount_minor: rev }); left -= rev; }
    const crev = left < credit ? left : credit;
    if (crev > 0n) { planned.push({ ...base, row: ++row, kind: "credit_reversal", amount_minor: crev }); left -= crev; }
    if (left > 0n) problems.push({ kind: "payment", ref: t.r.number, reason: `${label} shows less received than NoChase can undo; check it` });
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
  return { counts, problems: problems.slice(0, 200) };
}

/** A whole sync (steps 1–3). `inTx` runs a transaction as the person (or, for the daily job, the earliest Admin). */
export async function runSync(cfg: AccountingConfig, inTx: InTx, businessId: string, actor: string, trigger: "daily" | "manual") {
  // 1. start a run
  const start = await inTx(async (tx) => {
    const { rows: c } = await tx.query<{ provider: BooksProvider; connected_account_id: string; status: string }>(
      "select provider, connected_account_id, status from public.accounting_connections where business_id = $1", [businessId]);
    const conn = c[0];
    if (!conn || conn.status !== "connected") throw conflict("not_connected", "Connect an accounting tool first (Settings → Integrations).");
    if (!cfg.adapters[conn.provider]) throw new ApiError(503, "accounting_off", `${PROVIDER_NAMES[conn.provider]} isn't set up for NoChase yet.`);
    // a run left "running" by a stopped worker doesn't block forever
    await tx.query(`update public.sync_runs set status = 'failed', finished_at = now(), error = 'Stopped before finishing'
                     where business_id = $1 and status = 'running' and started_at < now() - make_interval(mins => $2)`, [businessId, STALE_MINUTES]);
    const { rows: last } = await tx.query<{ started_at: string }>(
      `select started_at::text from public.sync_runs where business_id = $1 and provider = $2 and status in ('ok', 'partial')
        order by started_at desc limit 1`, [businessId, conn.provider]);
    const since = last[0] ? new Date(Date.parse(last[0].started_at) - 86_400_000) : new Date(Date.now() - FIRST_SYNC_DAYS * 86_400_000);
    try {
      await tx.query("savepoint run");
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.sync_runs (business_id, provider, trigger, started_by, since) values ($1, $2, $3, $4, $5) returning id`,
        [businessId, conn.provider, trigger, actor, since.toISOString()]);
      return { runId: rows[0]!.id, provider: conn.provider, accountId: conn.connected_account_id, since: since.toISOString().slice(0, 19) + "Z" };
    } catch (e) {
      if ((e as { code?: string }).code === "23505") { await tx.query("rollback to savepoint run"); throw conflict("already_running", "A sync is running right now. Wait a moment."); }
      throw e;
    }
  });
  const finish = (status: "failed", error: string) => inTx((tx) =>
    tx.query("update public.sync_runs set status = $2, finished_at = now(), error = $3 where id = $1 and status = 'running'", [start.runId, status, error.slice(0, 300)]));

  // 2. read the books (no database connection held)
  let snap: BooksSnapshot;
  try {
    snap = await cfg.adapters[start.provider]!.snapshot(start.accountId, businessId, start.since);
  } catch (e) {
    const why = e instanceof BooksServiceError ? `${PROVIDER_NAMES[start.provider]} answered ${e.status}${e.reason ? `: ${e.reason}` : ""}` : `${PROVIDER_NAMES[start.provider]} couldn't be reached`;
    await finish("failed", why);
    throw new ApiError(502, "accounting_unavailable", `${why}. Nothing was changed; try again later.`);
  }

  // 3. write everything at once
  try {
    return await inTx(async (tx) => {
      await tx.query("select set_config('statement_timeout', '60s', true)");
      const { counts, problems } = await applySnapshot(tx, businessId, actor, start.provider, snap);
      const status = problems.length ? "partial" : "ok";
      await tx.query(
        `update public.sync_runs set status = $2, finished_at = now(), customers_added = $3, invoices_added = $4, invoices_updated = $5,
                invoices_voided = $6, payments_recorded = $7, problems = $8 where id = $1`,
        [start.runId, status, counts.customers_added, counts.invoices_added, counts.invoices_updated, counts.invoices_voided, counts.payments_recorded, JSON.stringify(problems)]);
      await tx.query(`insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
                      values ($1, $2, 'accounting', $3, 'books_synced', $4)`,
        [businessId, actor, start.runId, JSON.stringify({ provider: start.provider, trigger, status, ...counts, problems: problems.length })]);
      return { id: start.runId, status, ...counts, problems };
    });
  } catch (e) {
    await finish("failed", e instanceof ApiError ? e.message : "Saving the sync failed; nothing was changed").catch(() => undefined);
    throw e;
  }
}

/**
 * The nightly sync job for one business (queued before its daily check, D69 #3). Acts as the business's earliest
 * Admin, like the daily job. Not connected any more, or a sync already running: nothing to do.
 */
export function makeAccountingSyncJob(cfg: AccountingConfig): JobHandler {
  return async (_payload, ctx) => {
    if (!ctx.businessId) throw new Error("accounting sync job without a business");
    const { rows } = await ctx.db.query<{ actor: string | null }>("select private.daily_job_actor($1) as actor", [ctx.businessId]);
    const actor = rows[0]?.actor;
    if (!actor) throw new Error("accounting sync job: the business has no Admin");
    try {
      await runSync(cfg, (fn) => withUser(ctx.db, { sub: actor, role: "authenticated" }, fn), ctx.businessId, actor, "daily");
    } catch (e) {
      if (e instanceof ApiError && ["not_connected", "already_running", "accounting_off"].includes(e.code)) return;
      // the run is already recorded as failed with its reason; one retry by the queue is enough
      if (e instanceof ApiError && e.code === "accounting_unavailable" && ctx.attempt >= 2) return;
      throw e;
    }
  };
}
