/**
 * Milestone 2: invoice and payment import (FR-02, FR-03, FR-04) and balances (FR-05).
 *
 * Every import is two steps: PREVIEW (validate + compare with the database, store the batch) and COMMIT
 * (re-validate inside one transaction, then write). Commit is refused while any error exists (FR-03, D8).
 * Amounts are bigint minor units; nothing here uses floating point.
 */
import { randomUUID } from "node:crypto";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { recheckDrafts } from "./reminders.js";
import { parseCsv, type CsvRecord } from "./csv.js";
import { checkCurrency, parseAmount, toDecimal, type Exponent } from "./money.js";
import { PROVIDER_NAMES, type BooksProvider } from "./accounting.js";

/**
 * Gap report A2/A3: while the accounting tool is connected it is the source of truth for the invoices it brought in, so
 * a person's CSV can't change them and payments for them are recorded in the books (they come in at the next sync).
 * Returns the connected tool, or null.
 */
export async function connectedBooks(tx: Tx, businessId: string): Promise<BooksProvider | null> {
  const { rows } = await tx.query<{ provider: BooksProvider }>(
    "select provider from public.accounting_connections where business_id = $1 and status = 'connected'", [businessId]);
  return rows[0]?.provider ?? null;
}

/**
 * Is "Push to Xero" live for this business (D79 (Xero) #4, Nasreen 2026-12-15)? Then a payment typed on a Xero invoice is
 * recorded here and goes to Xero once an Admin approves it, so A3 doesn't refuse it. The caller checks the server flag.
 */
export async function pushLiveForXero(tx: Tx, businessId: string): Promise<boolean> {
  const { rowCount } = await tx.query(
    `select 1 from public.accounting_connections
      where business_id = $1 and provider = 'xero' and status = 'connected' and push_enabled
        and push_status = 'connected' and push_connected_account_id is not null and push_account_id is not null`, [businessId]);
  return Boolean(rowCount);
}

export const MAX_ROWS = 5000;

export interface RowError { row: number; column: string | null; message: string }
export interface RowWarning { row: number; message: string }

const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>".]+(\.[^\s@,;<>".]+)+$/;

/** A real calendar date in ISO form YYYY-MM-DD. */
export function isIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const year = Number(v.slice(0, 4));
  if (year < 1900 || year > 2999) return false; // Postgres has no year 0; anything outside this is a typo (V2-05)
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function checkColumns(headers: string[], known: readonly string[], required: readonly string[]) {
  const errors: RowError[] = [];
  const warnings: RowWarning[] = [];
  for (const c of required) {
    if (!headers.includes(c)) errors.push({ row: 1, column: c, message: `Missing column: ${c}` });
  }
  const seen = new Set<string>();
  for (const h of headers) {
    if (h && seen.has(h)) errors.push({ row: 1, column: h, message: `Column ${h} appears twice` });
    seen.add(h);
    if (h && !known.includes(h)) warnings.push({ row: 1, message: `Column "${h}" is not used and will be ignored` });
  }
  return { errors, warnings };
}

// ======================================================================================================
// Invoices
// ======================================================================================================

export const INVOICE_COLUMNS = ["invoice_number", "customer_name", "contact_name", "contact_email", "currency", "total",
  "issue_date", "due_date", "terms_days", "po_number", "status", "line_items", "subtotal", "tax_rate", "tax"] as const;
const INVOICE_REQUIRED = ["invoice_number", "customer_name", "currency", "total"] as const;
type InvoiceStatus = "open" | "draft" | "void";

export interface InvoiceRow {
  row: number;
  invoice_number: string;
  customer_name: string;
  contact_name: string | null;
  contact_email: string | null;
  currency: string;
  exponent: Exponent;
  total_minor: bigint;
  subtotal_minor: bigint | null;
  tax_rate: string | null;
  tax_minor: bigint | null;
  lines: Array<{ description: string; quantity: string; unit_price_minor: bigint; line_total_minor: bigint; tax_minor: bigint | null }>;
  issue_date: string | null;
  due_date: string | null;
  po_number: string | null;
  status: InvoiceStatus;
  /** false when the status column is missing or blank: existing invoices then keep their status (V2-11). */
  status_given: boolean;
}

/** FR-03: row-level checks that need no database. */
export function validateInvoiceRecords(records: CsvRecord[]) {
  const errors: RowError[] = [];
  const rows: InvoiceRow[] = [];
  const numbers = new Map<string, number>();
  const customerEmail = new Map<string, { email: string; row: number }>();

  for (const { row, values } of records) {
    const v = (k: string) => values[k] ?? "";
    const before = errors.length;
    const err = (column: string | null, message: string) => errors.push({ row, column, message });

    for (const c of INVOICE_REQUIRED) if (!v(c)) err(c, `${c} is required`);
    const number = v("invoice_number");
    if (number.length > 100) err("invoice_number", "invoice_number is longer than 100 characters");
    if (v("customer_name").length > 200) err("customer_name", "customer_name is longer than 200 characters");
    if (v("po_number").length > 100) err("po_number", "po_number is longer than 100 characters");
    if (v("contact_name").length > 200) err("contact_name", "contact_name is longer than 200 characters");

    const cur = v("currency") ? checkCurrency(v("currency")) : null;
    if (cur && "error" in cur) err("currency", cur.error);
    let total: bigint | null = null;
    if (cur && !("error" in cur) && v("total")) {
      const a = parseAmount(v("total"), cur.code, cur.exponent);
      if ("error" in a) err("total", a.error); else total = a.minor;
    }

    let subtotal: bigint | null = null;
    let taxMinor: bigint | null = null;
    let taxRate: string | null = null;
    let lines: InvoiceRow["lines"] = [];
    if (v("line_items")) {
      try {
        const raw = JSON.parse(v("line_items")) as unknown;
        if (!Array.isArray(raw) || raw.length < 1 || raw.length > 200) throw new Error();
        lines = raw.map((entry, index) => {
          if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error();
          const line = entry as Record<string, unknown>;
          if (Object.keys(line).some((k) => !["description", "quantity", "unit_price"].includes(k))) throw new Error();
          const description = typeof line.description === "string" ? line.description.trim() : "";
          const quantityText = typeof line.quantity === "string" || typeof line.quantity === "number" ? String(line.quantity) : "";
          const priceText = typeof line.unit_price === "string" || typeof line.unit_price === "number" ? String(line.unit_price) : "";
          const q = /^(?:0|[1-9]\d{0,5})(?:\.\d{1,3})?$/.test(quantityText) ? Math.round(Number(quantityText) * 1000) : 0;
          const price = cur && !("error" in cur) ? parseAmount(priceText, cur.code, cur.exponent) : null;
          if (!description || description.length > 500 || !q || !price || "error" in price) throw new Error();
          const lineTotal = (BigInt(q) * price.minor + 500n) / 1000n;
          return { description, quantity: (q / 1000).toFixed(3), unit_price_minor: price.minor, line_total_minor: lineTotal, tax_minor: null };
        });
        const sum = lines.reduce((n, line) => n + line.line_total_minor, 0n);
        subtotal = v("subtotal") && cur && !("error" in cur) ? (() => { const a = parseAmount(v("subtotal"), cur.code, cur.exponent); return "error" in a ? null : a.minor; })() : sum;
        if (subtotal === null || subtotal !== sum) throw new Error();
        if (v("tax_rate")) {
          if (!/^(?:100|\d{1,2})(?:\.\d{1,2})?$/.test(v("tax_rate"))) throw new Error();
          taxRate = Number(v("tax_rate")).toFixed(2);
        }
        if (v("tax")) {
          if (!cur || "error" in cur) throw new Error();
          const a = parseAmount(v("tax"), cur.code, cur.exponent);
          if ("error" in a) throw new Error();
          taxMinor = a.minor;
        } else if (taxRate !== null) {
          taxMinor = (subtotal * BigInt(Math.round(Number(taxRate) * 100)) + 5000n) / 10000n;
        } else if (total === subtotal) taxMinor = 0n;
        if (taxMinor !== null && total !== null && subtotal + taxMinor !== total) throw new Error();
      } catch {
        err("line_items", `Line items or tax details on row ${row} are invalid or don't add up to total`);
      }
    } else if (v("subtotal") || v("tax_rate") || v("tax")) {
      err("line_items", "Give valid line_items JSON when adding subtotal or tax details");
    }

    const status = (v("status").toLowerCase() || "open") as InvoiceStatus;
    if (!["open", "draft", "void"].includes(status)) err("status", "status must be open, draft or void (payments settle an invoice)");

    const issue = v("issue_date") || null;
    let due = v("due_date") || null;
    if (issue && !isIsoDate(issue)) err("issue_date", "Use a date like 2026-11-23 (YYYY-MM-DD)");
    if (due && !isIsoDate(due)) err("due_date", "Use a date like 2026-11-23 (YYYY-MM-DD)");
    let terms: number | null = null;
    if (v("terms_days")) {
      if (!/^\d{1,3}$/.test(v("terms_days")) || Number(v("terms_days")) > 365) err("terms_days", "terms_days must be a whole number from 0 to 365");
      else terms = Number(v("terms_days"));
    }
    if (terms !== null && !issue) err("terms_days", "terms_days needs issue_date");
    if (errors.length === before && issue && terms !== null) {
      const calc = addDays(issue, terms);
      if (due && due !== calc) err("due_date", `due_date and terms_days disagree (issue_date + ${terms} days is ${calc})`);
      due = due ?? calc;
    }
    if (errors.length === before && issue && due && due < issue) err("due_date", "due_date is before issue_date");
    if (status !== "draft" && !due && errors.length === before) err("due_date", "Give due_date, or issue_date with terms_days");

    const email = v("contact_email") || null;
    if (email && (!EMAIL.test(email) || email.length > 254)) err("contact_email", "Invalid email address");

    if (number) {
      const first = numbers.get(number);
      if (first !== undefined) err("invoice_number", `Duplicate invoice_number in this file (also on row ${first})`);
      else numbers.set(number, row);
    }
    const cust = v("customer_name").toLowerCase();
    if (cust && email) {
      const seen = customerEmail.get(cust);
      if (seen && seen.email.toLowerCase() !== email.toLowerCase()) {
        err("contact_email", `${v("customer_name")} has a different contact_email on row ${seen.row}`);
      } else if (!seen) customerEmail.set(cust, { email, row });
    }

    if (errors.length === before && cur && !("error" in cur) && total !== null) {
      rows.push({
        row, invoice_number: number, customer_name: v("customer_name"), contact_name: v("contact_name") || null,
        contact_email: email, currency: cur.code, exponent: cur.exponent, total_minor: total, subtotal_minor: subtotal,
        tax_rate: taxRate, tax_minor: taxMinor, lines, issue_date: issue,
        due_date: due, po_number: v("po_number") || null, status, status_given: v("status") !== "",
      });
    }
  }
  return { rows, errors };
}

interface ExistingInvoice {
  id: string; invoice_number: string; customer_id: string; customer_name: string; currency: string;
  total_minor: string; issue_date: string | null; due_date: string | null; po_number: string | null;
  lifecycle: string; paid_count: number; received_minor: string; source: string; external_provider: string | null;
}

export interface InvoiceChange {
  row: number; invoice_id: string; invoice_number: string;
  fields: Array<{ field: string; from: string | null; to: string | null }>;
  next: InvoiceRow;
}

export interface InvoicePlan {
  rows: number;
  newInvoices: InvoiceRow[];
  changes: InvoiceChange[];
  unchanged: number;
  newCustomers: string[];
  errors: RowError[];
  warnings: RowWarning[];
}

/** Parses + validates + compares with the business's existing invoices and customers. */
export async function planInvoiceImport(tx: Tx, businessId: string, records: CsvRecord[], headerErrors: RowError[], headerWarnings: RowWarning[], lock = false): Promise<InvoicePlan> {
  // With a broken header, row checks would only repeat the same problem on every row.
  const { rows, errors } = headerErrors.length ? { rows: [] as InvoiceRow[], errors: [] as RowError[] } : validateInvoiceRecords(records);
  const warnings = [...headerWarnings];
  errors.unshift(...headerErrors);

  if (lock) {
    // V2-01 (M12 audit): lock the rows in a statement of their own. Locked in the same statement as the payment counts
    // below, a payment committed while this waits for the lock was missed: the counts kept the statement's older view,
    // so an import could void an invoice that had just received a payment.
    await tx.query(
      "select i.id from public.invoices i where i.business_id = $1 and i.invoice_number = any($2::text[]) order by i.id for update of i",
      [businessId, rows.map((r) => r.invoice_number)],
    );
  }
  const { rows: existing } = await tx.query<ExistingInvoice>(
    `select i.id, i.invoice_number, i.customer_id, c.name as customer_name, i.currency, i.total_minor::text,
            i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text, i.source::text, i.external_provider,
            (select count(*)::int from public.payments p where p.invoice_id = i.id) as paid_count,
            (select coalesce(sum(case when p.kind = 'reversal' then -p.amount_minor else p.amount_minor end), 0)::text
               from public.payments p where p.invoice_id = i.id) as received_minor
       from public.invoices i join public.customers c on c.id = i.customer_id and c.business_id = i.business_id
      where i.business_id = $1 and i.invoice_number = any($2::text[])
      order by i.id`,
    [businessId, rows.map((r) => r.invoice_number)],
  );
  const byNumber = new Map(existing.map((e) => [e.invoice_number, e]));
  const books = await connectedBooks(tx, businessId);
  const { rows: customers } = await tx.query<{ name: string }>(
    "select name from public.customers where business_id = $1 and lower(name) = any($2::text[])",
    [businessId, [...new Set(rows.map((r) => r.customer_name.toLowerCase()))]],
  );
  const knownCustomers = new Set(customers.map((c) => c.name.toLowerCase()));

  const newInvoices: InvoiceRow[] = [];
  const changes: InvoiceChange[] = [];
  const newCustomers = new Map<string, string>();
  let unchanged = 0;

  for (const row of rows) {
    let r = row;
    if (!knownCustomers.has(r.customer_name.toLowerCase()) && !newCustomers.has(r.customer_name.toLowerCase())) {
      newCustomers.set(r.customer_name.toLowerCase(), r.customer_name);
    }
    const e = byNumber.get(r.invoice_number);
    if (!e) { newInvoices.push(r); continue; }
    // M9: an invoice made in NoChase is changed only in NoChase (draft edit, or void and re-issue), never by import.
    if (e.source === "created") {
      errors.push({ row: r.row, column: "invoice_number", message: `${r.invoice_number} was made in NoChase; it can't be changed by import. Use another number` });
      continue;
    }
    // A2: an invoice that comes from the connected accounting tool changes only there
    if (books && e.external_provider === books) {
      const tool = PROVIDER_NAMES[books];
      errors.push({ row: r.row, column: "invoice_number", message: `${r.invoice_number} comes from ${tool}; change it in ${tool} and it updates here at the next sync` });
      continue;
    }
    if (e.currency !== r.currency) {
      errors.push({ row: r.row, column: "currency", message: `Currency can't change on an existing invoice (${e.currency})` });
      continue;
    }
    const was = (e.lifecycle === "settled" ? "open" : e.lifecycle) as InvoiceStatus;
    if (!r.status_given) r = { ...r, status: was };
    const fields: InvoiceChange["fields"] = [];
    const cmp = (field: string, from: string | null, to: string | null) => { if ((from ?? null) !== (to ?? null)) fields.push({ field, from, to }); };
    if (e.customer_name.toLowerCase() !== r.customer_name.toLowerCase()) fields.push({ field: "customer_name", from: e.customer_name, to: r.customer_name });
    cmp("total", toDecimal(e.total_minor, r.exponent), toDecimal(r.total_minor, r.exponent));
    cmp("issue_date", e.issue_date, r.issue_date);
    cmp("due_date", e.due_date, r.due_date);
    cmp("po_number", e.po_number, r.po_number);
    cmp("status", was, r.status);
    if (fields.length === 0) { unchanged++; continue; }
    if (e.lifecycle === "settled") {
      errors.push({ row: r.row, column: null, message: `${r.invoice_number} is paid and locked; it can't be changed by import` });
      continue;
    }
    if (e.paid_count > 0 && r.status !== "open") {
      errors.push({ row: r.row, column: "status", message: `${r.invoice_number} has payments, so it can't become ${r.status}` });
      continue;
    }
    const received = BigInt(e.received_minor);
    if (received > 0n && r.total_minor <= received) {
      warnings.push({ row: r.row, message: `${r.invoice_number}: the new total is not more than the ${r.currency} ${toDecimal(received, r.exponent)} already received, so it will be marked paid${r.total_minor < received ? " and overpaid" : ""}` });
    }
    if (e.paid_count > 0 && fields.some((f) => f.field === "customer_name")) {
      warnings.push({ row: r.row, message: `${r.invoice_number} has payments recorded and is moving to another client` });
    }
    changes.push({ row: r.row, invoice_id: e.id, invoice_number: r.invoice_number, fields, next: r });
  }

  // Existing customers keep their billing contact; say so when the file names a different one.
  const { rows: contacts } = await tx.query<{ name: string; email: string | null }>(
    `select lower(c.name) as name, k.email from public.customers c
       join public.contacts k on k.customer_id = c.id and k.business_id = c.business_id and k.is_billing
      where c.business_id = $1 and lower(c.name) = any($2::text[])`,
    [businessId, [...knownCustomers]],
  );
  const billing = new Map(contacts.map((c) => [c.name, c.email]));
  const warned = new Set<string>();
  for (const r of rows) {
    const k = r.customer_name.toLowerCase();
    const cur = billing.get(k);
    if (r.contact_email && cur && cur.toLowerCase() !== r.contact_email.toLowerCase() && !warned.has(k)) {
      warned.add(k);
      warnings.push({ row: r.row, message: `${r.customer_name} already has billing contact ${cur}; the file's ${r.contact_email} is not used` });
    }
  }

  errors.sort((a, b) => a.row - b.row);
  return { rows: records.length, newInvoices, changes, unchanged, newCustomers: [...newCustomers.values()], errors, warnings };
}

/** Writes a committed invoice plan (caller has checked: no errors, every change has a reason). */
export async function applyInvoicePlan(tx: Tx, businessId: string, actor: string, plan: InvoicePlan, reasons: Record<string, string>) {
  const all = [...plan.newInvoices, ...plan.changes.map((c) => c.next)];
  // 1. customers
  if (plan.newCustomers.length) {
    await tx.query("insert into public.customers (business_id, name) select $1, unnest($2::text[])", [businessId, plan.newCustomers]);
  }
  const { rows: custRows } = await tx.query<{ id: string; name: string }>(
    "select id, lower(name) as name from public.customers where business_id = $1 and lower(name) = any($2::text[])",
    [businessId, [...new Set(all.map((r) => r.customer_name.toLowerCase()))]],
  );
  const custId = new Map(custRows.map((c) => [c.name, c.id]));

  // 2. billing contacts for customers that have none
  const { rows: haveBilling } = await tx.query<{ customer_id: string }>(
    "select customer_id from public.contacts where business_id = $1 and is_billing and customer_id = any($2::uuid[])",
    [businessId, [...custId.values()]],
  );
  const hasBilling = new Set(haveBilling.map((h) => h.customer_id));
  const newContacts = new Map<string, { name: string | null; email: string }>();
  for (const r of all) {
    const id = custId.get(r.customer_name.toLowerCase())!;
    if (r.contact_email && !hasBilling.has(id) && !newContacts.has(id)) newContacts.set(id, { name: r.contact_name, email: r.contact_email });
  }
  if (newContacts.size) {
    const ids = [...newContacts.keys()];
    await tx.query(
      `insert into public.contacts (business_id, customer_id, name, email, is_billing)
       select $1, x.customer_id, x.name, x.email, true from unnest($2::uuid[], $3::text[], $4::text[]) as x(customer_id, name, email)`,
      [businessId, ids, ids.map((i) => newContacts.get(i)!.name), ids.map((i) => newContacts.get(i)!.email)],
    );
  }

  // 3. new invoices (one statement)
  const n = plan.newInvoices;
  let created: Array<{ id: string; invoice_number: string }> = [];
  if (n.length) {
    const res = await tx.query<{ id: string; invoice_number: string }>(
      `insert into public.invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor,
                                    issue_date, due_date, po_number, lifecycle, subtotal_minor, tax_rate, tax_minor)
       select $1, x.customer_id, x.num, x.cur, x.exp, x.total, x.issue, x.due, x.po, x.status::public.invoice_lifecycle, x.subtotal, x.tax_rate, x.tax
         from unnest($2::uuid[], $3::text[], $4::text[], $5::smallint[], $6::bigint[], $7::date[], $8::date[], $9::text[], $10::text[],
                     $11::bigint[], $12::numeric[], $13::bigint[])
              as x(customer_id, num, cur, exp, total, issue, due, po, status, subtotal, tax_rate, tax)
       returning id, invoice_number`,
      [businessId, n.map((r) => custId.get(r.customer_name.toLowerCase())), n.map((r) => r.invoice_number), n.map((r) => r.currency),
       n.map((r) => r.exponent), n.map((r) => r.total_minor.toString()), n.map((r) => r.issue_date), n.map((r) => r.due_date),
       n.map((r) => r.po_number), n.map((r) => r.status), n.map((r) => r.subtotal_minor?.toString() ?? null), n.map((r) => r.tax_rate), n.map((r) => r.tax_minor?.toString() ?? null)],
    );
    created = res.rows;
    const lineRows = n.flatMap((r) => created.find((c) => c.invoice_number === r.invoice_number) ? r.lines.map((l, position) => ({
      invoice_id: created.find((c) => c.invoice_number === r.invoice_number)!.id, position: position + 1, ...l,
    })) : []);
    if (lineRows.length) {
      await tx.query("select set_config('nochase.csv_import', 'on', true)");
      await tx.query(
        `insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor, tax_minor)
         select $1, x.invoice_id, x.position, x.description, x.quantity::numeric, x.unit_price, x.total, x.tax
           from unnest($2::uuid[], $3::int[], $4::text[], $5::text[], $6::bigint[], $7::bigint[], $8::bigint[])
                as x(invoice_id, position, description, quantity, unit_price, total, tax)`,
        [businessId, lineRows.map((l) => l.invoice_id), lineRows.map((l) => l.position), lineRows.map((l) => l.description), lineRows.map((l) => l.quantity),
         lineRows.map((l) => l.unit_price_minor.toString()), lineRows.map((l) => l.line_total_minor.toString()), lineRows.map((l) => l.tax_minor?.toString() ?? null)]);
      await tx.query("select set_config('nochase.csv_import', '', true)");
    }
  }

  // 4. changes, in one statement. The rows were locked when the plan was made, so every one must match (V2-01/02).
  if (plan.changes.length) {
    const ch = plan.changes;
    const { rowCount } = await tx.query(
      `update public.invoices i set customer_id = x.customer_id, total_minor = x.total, issue_date = x.issue, due_date = x.due,
              po_number = x.po, lifecycle = x.status::public.invoice_lifecycle
         from unnest($2::uuid[], $3::uuid[], $4::bigint[], $5::date[], $6::date[], $7::text[], $8::text[])
              as x(id, customer_id, total, issue, due, po, status)
        where i.id = x.id and i.business_id = $1 and i.lifecycle <> 'settled'`,
      [businessId, ch.map((c) => c.invoice_id), ch.map((c) => custId.get(c.next.customer_name.toLowerCase())), ch.map((c) => c.next.total_minor.toString()),
       ch.map((c) => c.next.issue_date), ch.map((c) => c.next.due_date), ch.map((c) => c.next.po_number), ch.map((c) => c.next.status)],
    );
    if (rowCount !== ch.length) throw new ApiError(409, "has_errors", "Some invoices changed while importing. Preview the file again.");
  }

  // 5. one audit event per invoice (FR-02 AC3)
  const byNum = new Map(n.map((r) => [r.invoice_number, r]));
  const audit = [
    ...created.map((c) => ({ id: c.id, action: "imported", before: null, after: snapshot(byNum.get(c.invoice_number)!), reason: null })),
    ...plan.changes.map((c) => ({
      id: c.invoice_id, action: "updated_by_import",
      before: Object.fromEntries(c.fields.map((f) => [f.field, f.from])),
      after: Object.fromEntries(c.fields.map((f) => [f.field, f.to])),
      reason: reasons[c.invoice_number] ?? null,
    })),
  ];
  if (audit.length) {
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, before, after, reason)
       select $1, $2, 'invoice', x.id, x.action, x.before, x.after, x.reason
         from unnest($3::text[], $4::text[], $5::jsonb[], $6::jsonb[], $7::text[]) as x(id, action, before, after, reason)`,
      [businessId, actor, audit.map((a) => a.id), audit.map((a) => a.action),
       audit.map((a) => (a.before ? JSON.stringify(a.before) : null)), audit.map((a) => JSON.stringify(a.after)), audit.map((a) => a.reason)],
    );
  }
  if (plan.changes.length) await syncLifecycle(tx, businessId, actor, plan.changes.map((c) => c.invoice_id));
  // A client's new ready invoice must not be left out of their open draft (audit V4-04).
  if (created.length) await recheckDrafts(tx, businessId, actor, { invoiceIds: created.map((c) => c.id) });
  return { created: created.length, updated: plan.changes.length, customers: plan.newCustomers.length };
}

function snapshot(r: InvoiceRow) {
  return {
    invoice_number: r.invoice_number, customer_name: r.customer_name, currency: r.currency,
    total: toDecimal(r.total_minor, r.exponent), issue_date: r.issue_date, due_date: r.due_date, po_number: r.po_number, status: r.status,
  };
}

// ======================================================================================================
// Payments
// ======================================================================================================

export const PAYMENT_COLUMNS = ["invoice_number", "amount", "currency", "paid_on", "kind", "reference"] as const;
const PAYMENT_REQUIRED = ["invoice_number", "amount", "currency", "paid_on"] as const;
export type PaymentKind = "payment" | "credit_note" | "reversal" | "credit_reversal";

export interface PaymentRow {
  row: number; invoice_number: string; kind: PaymentKind; amount_minor: bigint; currency: string; exponent: Exponent;
  paid_on: string; reference: string | null;
}

export function validatePaymentRecords(records: CsvRecord[], today: string) {
  const errors: RowError[] = [];
  const rows: PaymentRow[] = [];
  for (const { row, values } of records) {
    const v = (k: string) => values[k] ?? "";
    const before = errors.length;
    const err = (column: string | null, message: string) => errors.push({ row, column, message });
    for (const c of PAYMENT_REQUIRED) if (!v(c)) err(c, `${c} is required`);
    const kind = (v("kind").toLowerCase() || "payment") as PaymentKind;
    if (!["payment", "credit_note", "reversal", "credit_reversal"].includes(kind)) err("kind", "kind must be payment, credit_note, reversal or credit_reversal");
    const cur = v("currency") ? checkCurrency(v("currency")) : null;
    if (cur && "error" in cur) err("currency", cur.error);
    let amount: bigint | null = null;
    if (cur && !("error" in cur) && v("amount")) {
      const a = parseAmount(v("amount"), cur.code, cur.exponent);
      if ("error" in a) err("amount", a.error); else amount = a.minor;
    }
    const paidOn = v("paid_on");
    if (paidOn && !isIsoDate(paidOn)) err("paid_on", "Use a date like 2026-11-23 (YYYY-MM-DD)");
    else if (paidOn && paidOn > today) err("paid_on", "paid_on can't be in the future");
    if (v("reference").length > 200) err("reference", "reference is longer than 200 characters");
    if (errors.length === before && cur && !("error" in cur) && amount !== null) {
      rows.push({ row, invoice_number: v("invoice_number"), kind, amount_minor: amount, currency: cur.code, exponent: cur.exponent, paid_on: paidOn, reference: v("reference") || null });
    }
  }
  return { rows, errors };
}

export interface PlannedPayment extends PaymentRow { invoice_id: string }
export interface PaymentPlan {
  rows: number;
  payments: PlannedPayment[];
  errors: RowError[];
  warnings: RowWarning[];
}

/**
 * FR-04/FR-05 checks against the database, in row order with running balances.
 * `lock` = true takes row locks on the invoices (used at commit and for manual entry).
 */
/** `fromPerson`: a CSV or a single payment typed by a person (not a dispute's credit note): refused on invoices of the connected books (A3),
 * unless `pushOk`: the payment form while push to Xero is live (a CSV is always refused, so an export from Xero can't double up). */
export async function planPayments(tx: Tx, businessId: string, rows: PaymentRow[], baseErrors: RowError[], baseWarnings: RowWarning[], total: number, lock: boolean, fromPerson = false, pushOk = false): Promise<PaymentPlan> {
  const errors = [...baseErrors];
  const warnings = [...baseWarnings];
  const numbers = [...new Set(rows.map((r) => r.invoice_number))];
  const { rows: invs } = await tx.query<{ id: string; invoice_number: string; currency: string; currency_exponent: number; lifecycle: string; external_provider: string | null }>(
    `select id, invoice_number, currency, currency_exponent, lifecycle::text, external_provider from public.invoices
      where business_id = $1 and invoice_number = any($2::text[]) order by id ${lock ? "for update" : ""}`,
    [businessId, numbers],
  );
  const inv = new Map(invs.map((i) => [i.invoice_number, i]));
  const ids = invs.map((i) => i.id);
  const { rows: bal } = await tx.query<{ invoice_id: string; balance_minor: string; paid_minor: string; reversed_minor: string; credit_minor: string; credit_reversed_minor: string }>(
    `select invoice_id, balance_minor::text, paid_minor::text, reversed_minor::text, credit_minor::text, credit_reversed_minor::text
       from public.invoice_balances where invoice_id = any($1::uuid[])`,
    [ids],
  );
  const state = new Map(bal.map((b) => [b.invoice_id, {
    balance: BigInt(b.balance_minor), paid: BigInt(b.paid_minor), reversed: BigInt(b.reversed_minor),
    credit: BigInt(b.credit_minor), creditReversed: BigInt(b.credit_reversed_minor),
  }]));
  const { rows: prior } = await tx.query<{ k: string }>(
    `select invoice_id || '|' || kind || '|' || amount_minor || '|' || paid_on || '|' || coalesce(reference, '') as k
       from public.payments where invoice_id = any($1::uuid[])`,
    [ids],
  );
  const seen = new Set(prior.map((p) => p.k));
  const books = fromPerson && !(pushOk && await pushLiveForXero(tx, businessId)) ? await connectedBooks(tx, businessId) : null;

  const payments: PlannedPayment[] = [];
  for (const r of rows) {
    const i = inv.get(r.invoice_number);
    const err = (column: string | null, message: string) => errors.push({ row: r.row, column, message });
    if (!i) { err("invoice_number", `No invoice ${r.invoice_number} in this business`); continue; }
    if (i.currency !== r.currency) { err("currency", `Payment currency ${r.currency} doesn't match the invoice currency ${i.currency}`); continue; }
    if (i.lifecycle === "draft" || i.lifecycle === "void") { err("invoice_number", `${r.invoice_number} is ${i.lifecycle}; payments need an issued invoice`); continue; }
    if (books && i.external_provider === books) {
      const tool = PROVIDER_NAMES[books];
      err("invoice_number", `${r.invoice_number} comes from ${tool}; record the payment in ${tool} and it comes in here at the next sync`); continue;
    }
    const key = `${i.id}|${r.kind}|${r.amount_minor}|${r.paid_on}|${r.reference ?? ""}`;
    if (seen.has(key)) { err(null, "Duplicate: this invoice already has the same amount, date and reference"); continue; }
    const s = state.get(i.id)!;
    const money = (m: bigint) => `${r.currency} ${toDecimal(m, i.currency_exponent)}`;
    if (r.kind === "credit_note" && r.amount_minor > s.balance) {
      err("amount", `Credit note is larger than the balance (${money(s.balance < 0n ? 0n : s.balance)})`); continue;
    }
    if (r.kind === "reversal" && r.amount_minor > s.paid - s.reversed) {
      err("amount", `Reversal is more than the payments recorded (${money(s.paid - s.reversed)})`); continue;
    }
    // D27: a credit note entered by mistake can be reversed, up to the credits recorded.
    if (r.kind === "credit_reversal" && r.amount_minor > s.credit - s.creditReversed) {
      err("amount", `Credit note reversal is more than the credit notes recorded (${money(s.credit - s.creditReversed)})`); continue;
    }
    seen.add(key);
    if (r.kind === "credit_reversal") { s.creditReversed += r.amount_minor; s.balance += r.amount_minor; }
    if (r.kind === "payment") { s.paid += r.amount_minor; s.balance -= r.amount_minor; }
    if (r.kind === "credit_note") { s.credit += r.amount_minor; s.balance -= r.amount_minor; }
    if (r.kind === "reversal") { s.reversed += r.amount_minor; s.balance += r.amount_minor; }
    if (r.kind === "payment" && s.balance < 0n) warnings.push({ row: r.row, message: `${r.invoice_number} will be overpaid by ${money(-s.balance)}: needs review` });
    payments.push({ ...r, invoice_id: i.id });
  }
  errors.sort((a, b) => a.row - b.row);
  return { rows: total, payments, errors, warnings };
}

export async function applyPayments(tx: Tx, businessId: string, actor: string, source: "csv" | "manual" | "sync", p: PlannedPayment[]) {
  if (!p.length) return [];
  const rows = p.map((x) => ({ id: randomUUID(), invoice_id: x.invoice_id }));
  await tx.query(
    `insert into public.payments (id, business_id, invoice_id, kind, amount_minor, currency, paid_on, reference, source, recorded_by)
     select x.id, $1, x.invoice_id, x.kind::public.payment_kind, x.amount, x.currency, x.paid_on, x.reference, $2, $3
       from unnest($4::uuid[], $5::uuid[], $6::text[], $7::bigint[], $8::text[], $9::date[], $10::text[])
            as x(id, invoice_id, kind, amount, currency, paid_on, reference)`,
    [businessId, source, actor, rows.map((r) => r.id), p.map((x) => x.invoice_id), p.map((x) => x.kind), p.map((x) => x.amount_minor.toString()),
     p.map((x) => x.currency), p.map((x) => x.paid_on), p.map((x) => x.reference)],
  );
  await tx.query(
    `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
     select $1, $2, 'payment', x.id, 'recorded', x.after from unnest($3::text[], $4::jsonb[]) as x(id, after)`,
    [businessId, actor, rows.map((r) => r.id),
     p.map((x) => JSON.stringify({ invoice_id: x.invoice_id, invoice_number: x.invoice_number, kind: x.kind, amount: toDecimal(x.amount_minor, x.exponent), currency: x.currency, paid_on: x.paid_on, reference: x.reference, source }))],
  );
  await syncLifecycle(tx, businessId, actor, [...new Set(p.map((x) => x.invoice_id))]);
  const bounced = [...new Set(p.filter((x) => x.kind === "reversal").map((x) => x.invoice_id))];
  // a sync taking back its own payment means the books now show less paid (V11-A2); anything else is a bounce
  await addReopenHolds(tx, businessId, actor, bounced, source === "sync" ? "The books now show less paid on this invoice. Check before chasing." : "A payment bounced. Check before chasing.");
  if (bounced.length) await recheckDrafts(tx, businessId, actor, { invoiceIds: bounced });
  return rows;
}

/**
 * FR-05: an issued invoice is settled exactly when its balance is ≤ 0, and open otherwise.
 * A settled invoice that reopens (e.g. after a reversal) gets a "reopened, needs review" hold (FR-04 edge case).
 */
/**
 * A bounced payment (reversal) always needs a person's review, whether or not the invoice had been settled:
 * it may undo a kept promise or a closed "client says paid" claim (audit V3-02). One open hold per invoice; audited.
 */
async function addReopenHolds(tx: Tx, businessId: string, actor: string, invoiceIds: string[], reason: string) {
  if (!invoiceIds.length) return;
  const { rows } = await tx.query<{ id: string; invoice_id: string }>(
    `insert into public.holds (business_id, invoice_id, type, reason, created_by)
     select $1, x, 'reopened_needs_review', $4, $2
       from unnest($3::uuid[]) as x
      where not exists (select 1 from public.holds h where h.invoice_id = x and h.type = 'reopened_needs_review' and h.released_at is null)
     returning id, invoice_id`,
    [businessId, actor, invoiceIds, reason],
  );
  if (rows.length) {
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
       select $1, $2, 'hold', x.id, 'hold_added', jsonb_build_object('invoice_id', x.inv, 'type', 'reopened_needs_review', 'label', 'reopened, needs review', 'reason', $5::text)
         from unnest($3::text[], $4::text[]) as x(id, inv)`,
      [businessId, actor, rows.map((r) => r.id), rows.map((r) => r.invoice_id), reason],
    );
  }
  // A promise marked kept by money that has now bounced is open again (if no newer promise exists).
  const { rows: reopened } = await tx.query<{ id: string; invoice_id: string }>(
    `update public.promises pr set status = 'open', closed_at = null
      where pr.business_id = $1 and pr.invoice_id = any($2::uuid[]) and pr.status = 'kept'
        and pr.created_at = (select max(created_at) from public.promises q where q.invoice_id = pr.invoice_id)
        and not exists (select 1 from public.promises q where q.invoice_id = pr.invoice_id and q.status = 'open')
        and (pr.amount_minor is null and (select balance_minor from public.invoice_balances b where b.invoice_id = pr.invoice_id) > 0
             or pr.amount_minor > (select coalesce(sum(case when p.kind = 'payment' then p.amount_minor when p.kind = 'reversal' then -p.amount_minor else 0 end), 0)
                                     from public.payments p where p.invoice_id = pr.invoice_id and p.created_at >= pr.created_at))
      returning pr.id, pr.invoice_id`,
    [businessId, invoiceIds],
  );
  if (reopened.length) {
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
       select $1, $2, 'promise', x.id, 'promise_reopened', jsonb_build_object('invoice_id', x.inv)
         from unnest($3::text[], $4::text[]) as x(id, inv)`,
      [businessId, actor, reopened.map((r) => r.id), reopened.map((r) => r.invoice_id)],
    );
  }
}

/**
 * FR-10: a payment recorded after a "client says paid" claim closes the claim (verified when the invoice is settled).
 * FR-09: an open promise is kept once payments recorded since it reach the promised amount (or settle the invoice).
 */
async function closeClaimsAndPromises(tx: Tx, businessId: string, actor: string, invoiceIds: string[]) {
  const { rows: claims } = await tx.query<{ id: string; invoice_id: string; note: string }>(
    `update public.holds h set released_at = now(),
            release_note = case when i.lifecycle = 'settled' then 'Verified: payment recorded' else 'Closed: part payment recorded' end
       from public.invoices i
      where h.invoice_id = i.id and h.business_id = $1 and h.invoice_id = any($2::uuid[]) and h.type = 'claimed_paid'
        and h.released_at is null
        and (select coalesce(sum(case when p.kind = 'payment' then p.amount_minor when p.kind = 'reversal' then -p.amount_minor else 0 end), 0)
               from public.payments p where p.invoice_id = h.invoice_id and p.created_at >= h.created_at) > 0
      returning h.id, h.invoice_id, h.release_note as note`,
    [businessId, invoiceIds],
  );
  const { rows: kept } = await tx.query<{ id: string; invoice_id: string }>(
    `update public.promises pr set status = 'kept', closed_at = now()
       from public.invoices i
      where pr.invoice_id = i.id and pr.business_id = $1 and pr.invoice_id = any($2::uuid[])
        -- an open promise, or the newest one when the daily check saved it as broken: paid late still counts as kept,
        -- as it did before broken promises were saved (M12 review)
        and (pr.status = 'open'
             or (pr.status = 'broken'
                 and pr.created_at = (select max(created_at) from public.promises q where q.invoice_id = pr.invoice_id)
                 and not exists (select 1 from public.promises q where q.invoice_id = pr.invoice_id and q.status = 'open')))
        and (i.lifecycle = 'settled'
             or (pr.amount_minor is not null and pr.amount_minor <= (
                  select coalesce(sum(case when p.kind = 'payment' then p.amount_minor when p.kind = 'reversal' then -p.amount_minor else 0 end), 0)
                    from public.payments p where p.invoice_id = pr.invoice_id and p.created_at >= pr.created_at)))
      returning pr.id, pr.invoice_id`,
    [businessId, invoiceIds],
  );
  const events = [
    ...claims.map((c) => ({ entity: "hold", id: c.id, action: "hold_released", after: { invoice_id: c.invoice_id, type: "claimed_paid", note: c.note } })),
    ...kept.map((k) => ({ entity: "promise", id: k.id, action: "promise_kept", after: { invoice_id: k.invoice_id } })),
  ];
  if (events.length) {
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action, after)
       select $1, $2, x.entity, x.id, x.action, x.after from unnest($3::text[], $4::text[], $5::text[], $6::jsonb[]) as x(entity, id, action, after)`,
      [businessId, actor, events.map((e) => e.entity), events.map((e) => e.id), events.map((e) => e.action), events.map((e) => JSON.stringify(e.after))],
    );
  }
}

export async function syncLifecycle(tx: Tx, businessId: string, actor: string, invoiceIds: string[]) {
  const { rows } = await tx.query<{ id: string; lifecycle: string }>(
    `with b as (
       select i.id, i.lifecycle as was, case when v.balance_minor <= 0 then 'settled' else 'open' end::public.invoice_lifecycle as now
         from public.invoices i join public.invoice_balances v on v.invoice_id = i.id
        where i.business_id = $1 and i.id = any($2::uuid[]) and i.lifecycle in ('open', 'settled'))
     update public.invoices i set lifecycle = b.now from b
      where i.id = b.id and b.was <> b.now
     returning i.id, i.lifecycle::text`,
    [businessId, invoiceIds],
  );
  const reopened = rows.filter((r) => r.lifecycle === "open").map((r) => r.id);
  await addReopenHolds(tx, businessId, actor, reopened, "The invoice was paid, then money was reversed. Check before chasing.");
  await closeClaimsAndPromises(tx, businessId, actor, invoiceIds);
  await recheckDrafts(tx, businessId, actor, { invoiceIds });
  // FR-04: an overpaid invoice is settled and flagged for a person to review (one open task per invoice; V2-12).
  await tx.query(
    `insert into public.followup_tasks (business_id, invoice_id, kind, note)
     select $1, b.invoice_id, 'overpaid_review', 'Overpaid by ' || b.currency || ' ' || round((-b.balance_minor)::numeric / power(10::numeric, i.currency_exponent), i.currency_exponent)::text || '. Check and refund or credit.'
       from public.invoice_balances b join public.invoices i on i.id = b.invoice_id
      where b.business_id = $1 and b.invoice_id = any($2::uuid[]) and b.balance_minor < 0
        and not exists (select 1 from public.followup_tasks f where f.invoice_id = b.invoice_id and f.kind = 'overpaid_review' and f.done_at is null)`,
    [businessId, invoiceIds],
  );
  if (rows.length) {
    await tx.query(
      `insert into public.audit_events (business_id, actor, entity, entity_id, action)
       select $1, $2, 'invoice', x.id, case when x.l = 'settled' then 'settled' else 'reopened' end
         from unnest($3::text[], $4::text[]) as x(id, l)`,
      [businessId, actor, rows.map((r) => r.id), rows.map((r) => r.lifecycle)],
    );
  }
}

// ======================================================================================================
// Shared helpers for routes
// ======================================================================================================

export function readInvoiceCsv(csv: string) {
  const parsed = parseCsv(csv, MAX_ROWS);
  const cols = parsed.headers.length ? checkColumns(parsed.headers, INVOICE_COLUMNS, INVOICE_REQUIRED) : { errors: [], warnings: [] };
  return { records: parsed.records, errors: [...parsed.errors, ...cols.errors], warnings: cols.warnings };
}

export function readPaymentCsv(csv: string) {
  const parsed = parseCsv(csv, MAX_ROWS);
  const cols = parsed.headers.length ? checkColumns(parsed.headers, PAYMENT_COLUMNS, PAYMENT_REQUIRED) : { errors: [], warnings: [] };
  return { records: parsed.records, errors: [...parsed.errors, ...cols.errors], warnings: cols.warnings };
}

export async function businessToday(tx: Tx, businessId: string): Promise<string> {
  const { rows } = await tx.query<{ d: string }>("select (now() at time zone time_zone)::date::text as d from public.businesses where id = $1", [businessId]);
  return rows[0]!.d;
}
