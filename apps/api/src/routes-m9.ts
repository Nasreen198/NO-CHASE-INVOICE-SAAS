/**
 * Milestone 9 routes: invoices made in NoChase (CHG-21, D63, D64).
 * - Created as a DRAFT (editable, never chased) → Issue (open: under the normal rules) → Void with a reason.
 * - Lines + one tax rate; totals computed here with exact maths (invoice-math.ts) and checked again by the database.
 * - Numbers: business prefix + running number from private.invoice_number (locked), or typed while a draft.
 * - Roles are checked before the body is read; another business's id answers 404 and is logged.
 * - No bank, card or UPI details are stored (fixed rule): there is no field for them.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { checkCurrency } from "./money.js";
import { notFoundLogged } from "./routes-m2.js";
import { recheckDrafts } from "./reminders.js";
import { MAX_LINES, parseQuantity, parseTaxRate, parseUnitPrice, quantityText, totals } from "./invoice-math.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M9Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** A real-looking address: name@domain.tld, letters/digits/._%+'- before the @, a 2+ letter ending (D72). */
export const EMAIL = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
/** A phone number with its country code, as stored on contacts (E.164). */
export const PHONE = /^\+[1-9][0-9]{6,14}$/;
const NUMBER = /^[A-Za-z0-9/_.-]{1,40}$/;
const WRITE_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const validDate = (d: string) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}

/** The invoice body for create and edit. Every field is checked; unknown fields are refused. */
interface InvoiceInput {
  customerId: string | null;
  newClient: { name: string; contactName: string; email: string; phone: string; address: string | null } | null;
  currency: string; exponent: number;
  issueDate: string; dueDate: string;
  poNumber: string | null; notes: string | null; invoiceNumber: string | null;
  rate: bigint; rateText: string;
  lines: Array<{ description: string; quantityMilli: bigint; unitPriceMinor: bigint }>;
}
const FIELDS = new Set(["customer_id", "new_client", "currency", "issue_date", "due_date", "terms_days", "po_number", "notes", "tax_rate", "invoice_number", "lines"]);

function readInvoice(req: FastifyRequest): InvoiceInput {
  const b = req.body as Record<string, unknown> | null;
  if (!b || typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
  for (const k of Object.keys(b)) if (!FIELDS.has(k)) throw bad(`Unknown field: ${k}.`, k);
  const text = (k: string, max: number, required = false): string | null => {
    const v = b[k];
    if (v === undefined || v === null || (typeof v === "string" && v.trim() === "")) {
      if (required) throw bad(`${k.replaceAll("_", " ")} is required.`, k);
      return null;
    }
    if (typeof v !== "string") throw bad(`${k.replaceAll("_", " ")}: please check this value.`, k);
    const t = v.trim();
    if (t.length > max) throw bad(`${k.replaceAll("_", " ")} is too long (at most ${max} characters).`, k);
    return t;
  };

  // client: an existing one, or a new one with a billing email (never both)
  const customerId = text("customer_id", 36);
  let newClient: InvoiceInput["newClient"] = null;
  if (b.new_client !== undefined && b.new_client !== null) {
    const nc = b.new_client as Record<string, unknown>;
    if (typeof nc !== "object" || Array.isArray(nc)) throw bad("new client: please check this value.", "new_client");
    for (const k of Object.keys(nc)) if (!["name", "contact_name", "email", "phone", "address"].includes(k)) throw bad(`Unknown field: new_client.${k}.`, "new_client");
    const s = (k: string, max: number) => (typeof nc[k] === "string" && (nc[k] as string).trim() ? (nc[k] as string).trim().slice(0, max + 1) : null);
    const name = s("name", 200);
    const email = s("email", 254);
    // A new client needs the company, a person, a phone (WhatsApp later) and an email (D72, Nasreen 2026-11-30).
    if (!name || name.length > 200) throw bad("Client company is required (at most 200 characters).", "new_client.name");
    const contactName = s("contact_name", 200);
    if (!contactName || contactName.length > 200) throw bad("Client name is required (at most 200 characters).", "new_client.contact_name");
    const phone = s("phone", 20)?.replace(/[\s()-]/g, "") ?? null;
    if (!phone || !PHONE.test(phone)) throw bad("Contact number is required, with its country code (for example +91 98765 43210).", "new_client.phone");
    if (!email || email.length > 254 || !EMAIL.test(email)) throw bad("Email is required and must be a valid email, like name@company.com.", "new_client.email");
    const address = s("address", 500);
    if ((address?.length ?? 0) > 500) throw bad("Client address is too long.", "new_client.address");
    newClient = { name, contactName, email: email.toLowerCase(), phone, address };
  }
  if (customerId && newClient) throw bad("Choose an existing client or add a new one, not both.", "customer_id");
  if (!customerId && !newClient) throw bad("Choose a client or add a new one.", "customer_id");
  if (customerId && !UUID.test(customerId)) throw bad("Client: please check this value.", "customer_id");

  const cur = checkCurrency(text("currency", 3, true)!);
  if ("error" in cur) throw bad(cur.error, "currency");

  const issueDate = text("issue_date", 10, true)!;
  if (!validDate(issueDate)) throw bad("Issue date must be a real date (YYYY-MM-DD).", "issue_date");
  let dueDate = text("due_date", 10);
  const terms = b.terms_days;
  if (dueDate === null) {
    if (terms === undefined || terms === null) throw bad("Give a due date or payment terms (days).", "due_date");
    if (typeof terms !== "number" || !Number.isInteger(terms) || terms < 0 || terms > 365) throw bad("Payment terms must be 0 to 365 days.", "terms_days");
    dueDate = addDays(issueDate, terms);
  } else if (terms !== undefined && terms !== null) {
    throw bad("Give a due date or payment terms, not both.", "terms_days");
  }
  if (!validDate(dueDate)) throw bad("Due date must be a real date (YYYY-MM-DD).", "due_date");
  if (dueDate < issueDate) throw bad("The due date can't be before the issue date.", "due_date");

  const rateText = text("tax_rate", 6) ?? "0";
  const rate = parseTaxRate(rateText);
  if (rate === null) throw bad("Tax rate must be 0 to 100, with at most 2 decimals (e.g. 18 or 7.25).", "tax_rate");

  const invoiceNumber = text("invoice_number", 40);
  if (invoiceNumber !== null && !NUMBER.test(invoiceNumber)) throw bad("Invoice number: letters, digits and / _ . - only (at most 40).", "invoice_number");

  const raw = b.lines;
  if (!Array.isArray(raw) || raw.length === 0) throw bad("Add at least one line.", "lines");
  if (raw.length > MAX_LINES) throw bad(`At most ${MAX_LINES} lines.`, "lines");
  const lines = raw.map((l, i) => {
    const n = i + 1;
    if (!l || typeof l !== "object" || Array.isArray(l)) throw bad(`Line ${n}: please check it.`, "lines");
    const o = l as Record<string, unknown>;
    for (const k of Object.keys(o)) if (!["description", "quantity", "unit_price"].includes(k)) throw bad(`Line ${n}: unknown field ${k}.`, "lines");
    const description = typeof o.description === "string" ? o.description.trim() : "";
    if (!description || description.length > 500) throw bad(`Line ${n}: a description is required (at most 500 characters).`, "lines");
    const quantityMilli = typeof o.quantity === "string" ? parseQuantity(o.quantity) : null;
    if (quantityMilli === null) throw bad(`Line ${n}: quantity must be more than 0, with at most 3 decimals.`, "lines");
    const unitPriceMinor = typeof o.unit_price === "string" ? parseUnitPrice(o.unit_price, cur.exponent) : null;
    if (unitPriceMinor === null) {
      throw bad(cur.exponent === 0 ? `Line ${n}: ${cur.code} prices have no decimals (e.g. 1500).`
        : `Line ${n}: price must be a number with at most ${cur.exponent} decimals (e.g. ${cur.exponent === 3 ? "12.345" : "150.00"}).`, "lines");
    }
    return { description, quantityMilli, unitPriceMinor };
  });

  return {
    customerId, newClient, currency: cur.code, exponent: cur.exponent, issueDate, dueDate,
    poNumber: text("po_number", 100), notes: text("notes", 2000), invoiceNumber, rate, rateText, lines,
  };
}

/** Resolves the client (existing in my business, or created now with a billing contact). */
async function resolveClient(tx: Tx, input: InvoiceInput, mm: Membership, actor: string): Promise<string> {
  if (input.customerId) {
    const { rows } = await tx.query("select id from public.customers where id = $1 and business_id = $2", [input.customerId, mm.businessId]);
    if (!rows[0]) await notFoundLogged(tx, "customer_business", input.customerId, mm.businessId, actor);
    return input.customerId;
  }
  const c = input.newClient!;
  const { rows: same } = await tx.query("select id from public.customers where business_id = $1 and lower(name) = lower($2)", [mm.businessId, c.name]);
  if (same[0]) throw conflict("client_exists", `A client named "${c.name}" already exists. Choose it from the list instead.`);
  const { rows } = await tx.query<{ id: string }>(
    "insert into public.customers (business_id, name, address) values ($1, $2, $3) returning id", [mm.businessId, c.name, c.address]);
  const id = rows[0]!.id;
  await tx.query("insert into public.contacts (business_id, customer_id, name, email, phone_e164, is_billing) values ($1, $2, $3, $4, $5, true)",
    [mm.businessId, id, c.contactName, c.email, c.phone]);
  await writeAudit(tx, { businessId: mm.businessId, actor, entity: "customer", entityId: id, action: "created", after: { name: c.name, source: "invoice form" } });
  return id;
}

async function saveLines(tx: Tx, businessId: string, invoiceId: string, input: InvoiceInput, lineTotals: bigint[]) {
  await tx.query(
    `insert into public.invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor)
     select $1, $2, x.pos, x.description, x.qty::numeric / 1000, x.price, x.total
       from unnest($3::int[], $4::text[], $5::bigint[], $6::bigint[], $7::bigint[]) as x(pos, description, qty, price, total)`,
    [businessId, invoiceId, input.lines.map((_, i) => i + 1), input.lines.map((l) => l.description),
     input.lines.map((l) => l.quantityMilli.toString()), input.lines.map((l) => l.unitPriceMinor.toString()), lineTotals.map(String)]);
}

/** Loads one of MY invoices (locked for change), or answers 404 (logged when it belongs to another business). */
async function myInvoice(tx: Tx, id: string, mm: Membership, actor: string) {
  const { rows } = await tx.query<{ id: string; source: string; lifecycle: string; invoice_number: string; customer_id: string; due_date: string | null; total_minor: string }>(
    `select id, source::text, lifecycle::text, invoice_number, customer_id, due_date::text, total_minor::text
       from public.invoices where id = $1 and business_id = $2 for update`, [id, mm.businessId]);
  if (!rows[0]) await notFoundLogged(tx, "invoice_business", id, mm.businessId, actor);
  return rows[0]!;
}

/** A draft's lines as kept in the audit log when it is edited or discarded (V9-A7). */
async function linesForAudit(tx: Tx, invoiceId: string) {
  const { rows } = await tx.query(
    "select position, description, quantity::text, unit_price_minor::text, line_total_minor::text from public.invoice_lines where invoice_id = $1 order by position", [invoiceId]);
  return rows;
}

export function registerM9(app: FastifyInstance, h: M9Helpers) {
  const { asUser, requireRole } = h;

  // ---- the business's services list (D72): every role reads it; Admins add and remove ----
  app.get("/services", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query("select id, name from public.services where business_id = $1 order by lower(name)", [mm.businessId]);
      return { services: rows };
    }),
  );
  app.post("/services", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const b = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
      if (!name || name.length > 200) throw bad("Service name is required (at most 200 characters).", "name");
      const { rows: same } = await tx.query("select 1 from public.services where business_id = $1 and lower(btrim(name)) = lower($2)", [mm.businessId, name]);
      if (same[0]) throw conflict("service_exists", `"${name}" is already in the list.`);
      const { rows } = await tx.query<{ id: string }>("insert into public.services (business_id, name) values ($1, $2) returning id", [mm.businessId, name]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "service", entityId: rows[0]!.id, action: "service_added", after: { name } });
      reply.status(201);
      return { id: rows[0]!.id, name };
    }),
  );
  app.delete("/services/:id", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const id = (req.params as Record<string, string>).id ?? "";
      if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
      const { rows } = await tx.query<{ name: string }>("delete from public.services where id = $1 and business_id = $2 returning name", [id, mm.businessId]);
      if (!rows[0]) throw new ApiError(404, "not_found", "That service isn't in the list.");
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "service", entityId: id, action: "service_removed", before: { name: rows[0].name } });
      return { removed: true };
    }),
  );

  // The number the next new invoice would get (not reserved).
  app.get("/invoices/next-number", async (req) =>
    asUser(req, async (tx, _user, m) => {
      requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query<{ n: string }>("select private.invoice_number(false) as n");
      return { invoice_number: rows[0]!.n };
    }),
  );

  // Create a draft.
  app.post("/invoices", WRITE_LIMIT, async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const input = readInvoice(req);
      const t = totals(input.lines, input.rate);
      if (t.total <= 0n) throw bad("The invoice total must be more than zero.", "lines");
      if (t.tooLarge) throw bad("The invoice total is too large.", "lines");
      const customerId = await resolveClient(tx, input, mm, user.id);
      let number = input.invoiceNumber;
      if (number) {
        const { rows } = await tx.query("select 1 from public.invoices where business_id = $1 and lower(invoice_number) = lower($2) ", [mm.businessId, number]);
        if (rows[0]) throw conflict("number_taken", `Invoice number ${number} is already used.`);
      } else {
        number = (await tx.query<{ n: string }>("select private.invoice_number(true) as n")).rows[0]!.n;
      }
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.invoices (business_id, customer_id, invoice_number, currency, currency_exponent, total_minor,
                                      issue_date, due_date, po_number, lifecycle, source, subtotal_minor, tax_rate, tax_minor, notes)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'draft', 'created', $10, $11, $12, $13) returning id`,
        [mm.businessId, customerId, number, input.currency, input.exponent, t.total.toString(), input.issueDate, input.dueDate,
         input.poNumber, t.subtotal.toString(), input.rateText, t.tax.toString(), input.notes]);
      const id = rows[0]!.id;
      await saveLines(tx, mm.businessId, id, input, t.lineTotals);
      await writeAudit(tx, {
        businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "invoice_created",
        after: { invoice_number: number, currency: input.currency, total: t.total.toString(), lines: input.lines.length, status: "draft" },
      });
      reply.status(201);
      return { id, invoice_number: number, subtotal_minor: t.subtotal.toString(), tax_minor: t.tax.toString(), total_minor: t.total.toString(),
        lines: input.lines.map((l, i) => ({ position: i + 1, description: l.description, quantity: quantityText(l.quantityMilli), unit_price_minor: l.unitPriceMinor.toString(), line_total_minor: t.lineTotals[i]!.toString() })) };
    }),
  );

  // Edit a draft made in NoChase (the whole invoice is sent again).
  app.patch("/invoices/:id", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const input = readInvoice(req);
      const inv = await myInvoice(tx, id, mm, user.id);
      if (inv.source !== "created" || inv.lifecycle !== "draft") {
        throw conflict("not_a_draft", "Only drafts made in NoChase can be edited. To correct an issued invoice, void it and make a new one.");
      }
      const t = totals(input.lines, input.rate);
      if (t.total <= 0n) throw bad("The invoice total must be more than zero.", "lines");
      if (t.tooLarge) throw bad("The invoice total is too large.", "lines");
      const customerId = await resolveClient(tx, input, mm, user.id);
      const number = input.invoiceNumber ?? inv.invoice_number;
      if (number !== inv.invoice_number) {
        const { rows } = await tx.query("select 1 from public.invoices where business_id = $1 and lower(invoice_number) = lower($2) and id <> $3", [mm.businessId, number, id]);
        if (rows[0]) throw conflict("number_taken", `Invoice number ${number} is already used.`);
      }
      const before = await linesForAudit(tx, id);
      await tx.query("delete from public.invoice_lines where invoice_id = $1 and business_id = $2", [id, mm.businessId]);
      await tx.query(
        `update public.invoices set customer_id = $2, invoice_number = $3, currency = $4, currency_exponent = $5, total_minor = $6,
                issue_date = $7, due_date = $8, po_number = $9, subtotal_minor = $10, tax_rate = $11, tax_minor = $12, notes = $13
          where id = $1`,
        [id, customerId, number, input.currency, input.exponent, t.total.toString(), input.issueDate, input.dueDate, input.poNumber,
         t.subtotal.toString(), input.rateText, t.tax.toString(), input.notes]);
      await saveLines(tx, mm.businessId, id, input, t.lineTotals);
      await writeAudit(tx, {
        businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "invoice_draft_updated",
        before: { invoice_number: inv.invoice_number, total: inv.total_minor, lines: before }, after: { invoice_number: number, total: t.total.toString(), lines: input.lines.length },
      });
      return { id, invoice_number: number, subtotal_minor: t.subtotal.toString(), tax_minor: t.tax.toString(), total_minor: t.total.toString() };
    }),
  );

  // Discard a draft made in NoChase.
  app.delete("/invoices/:id", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const inv = await myInvoice(tx, id, mm, user.id);
      if (inv.source !== "created" || inv.lifecycle !== "draft") throw conflict("not_a_draft", "Only drafts made in NoChase can be discarded.");
      const lines = await linesForAudit(tx, id);
      const { rows } = await tx.query<{ ok: boolean }>("select private.discard_draft($1) as ok", [id]);
      if (!rows[0]?.ok) throw conflict("not_discardable", "This draft can't be discarded (it has payments or a reminder).");
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "invoice_draft_discarded", before: { invoice_number: inv.invoice_number, total: inv.total_minor, lines } });
      return { discarded: true };
    }),
  );

  // Issue: the draft becomes an open invoice under the normal rules (balances, statuses, priority, reminders).
  app.post("/invoices/:id/issue", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const inv = await myInvoice(tx, id, mm, user.id);
      if (inv.source !== "created" || inv.lifecycle !== "draft") throw conflict("not_a_draft", "Only drafts made in NoChase can be issued.");
      const { rows: lines } = await tx.query("select 1 from public.invoice_lines where invoice_id = $1 limit 1", [id]);
      if (!lines[0] || !inv.due_date) throw conflict("incomplete", "Add at least one line and a due date before issuing.");
      await tx.query("update public.invoices set lifecycle = 'open', issued_at = now() where id = $1", [id]);
      // The client's open reminder draft may now include this invoice (same rules as an import).
      await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [id] });
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "invoice_issued", after: { invoice_number: inv.invoice_number } });
      return { id, lifecycle: "open" };
    }),
  );

  // A client's address (shown on created invoices; D63 #4). Admins and Accounts team.
  app.patch("/clients/:id/address", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (k !== "address") throw bad(`Unknown field: ${k}.`, k);
      if (b.address !== null && b.address !== undefined && typeof b.address !== "string") throw bad("Address: please check this value.", "address");
      const address = typeof b.address === "string" && b.address.trim() ? b.address.trim() : null;
      if ((address?.length ?? 0) > 500) throw bad("The address is too long (at most 500 characters).", "address");
      const { rows } = await tx.query<{ address: string | null }>(
        "select address from public.customers where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      if (rows[0]!.address === address) return { id, address };
      await tx.query("update public.customers set address = $2 where id = $1", [id, address]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "customer", entityId: id, action: "address_changed", before: { address: rows[0]!.address }, after: { address } });
      return { id, address };
    }),
  );

  // Void an issued invoice made in NoChase, with a reason. Refused while payments count towards it.
  app.post("/invoices/:id/void", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (k !== "reason") throw bad(`Unknown field: ${k}.`, k);
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      if (reason.length < 3 || reason.length > 500) throw bad("Give a short reason (3 to 500 characters).", "reason");
      const inv = await myInvoice(tx, id, mm, user.id);
      if (inv.source !== "created" || inv.lifecycle !== "open") throw conflict("not_voidable", "Only issued invoices made in NoChase can be voided here.");
      // M14 (D82 #12): once it's in Xero (or may be), it's voided there and the sync brings it in
      const { rows: inBooks } = await tx.query<{ linked: boolean; on_its_way: boolean }>(
        `select i.external_id is not null as linked, exists (select 1 from public.accounting_invoice_pushes p where p.invoice_id = i.id and p.business_id = i.business_id
                  and p.status not in ('cancelled', 'deleted_in_xero') and (p.sends > 0 or p.status in ('sending', 'unknown', 'sent'))) as on_its_way
           from public.invoices i where i.id = $1`, [id]);
      if (inBooks[0]?.linked) throw conflict("in_accounting_tool", "This invoice is in Xero. Void it there; NoChase follows at the next sync.");
      if (inBooks[0]?.on_its_way) throw conflict("in_accounting_tool", "This invoice is being sent to Xero (or may already be there). Finish that on the Xero page first.");
      const { rows: bal } = await tx.query<{ paid: string; credit: string }>(
        `select (paid_minor - reversed_minor)::text as paid, (credit_minor - credit_reversed_minor)::text as credit
           from public.invoice_balances where invoice_id = $1`, [id]);
      if (BigInt(bal[0]?.paid ?? "0") > 0n) throw conflict("has_payments", "Payments are recorded on this invoice. Reverse them first, then void it.");
      if (BigInt(bal[0]?.credit ?? "0") > 0n) throw conflict("has_credit_notes", "A credit note is recorded on this invoice. Reverse it first, then void it.");
      await tx.query("update public.invoices set lifecycle = 'void', voided_reason = $2 where id = $1", [id, reason]);
      // An open reminder draft that mentions this invoice is re-checked (rebuilt or cancelled).
      await recheckDrafts(tx, mm.businessId, user.id, { invoiceIds: [id] });
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "invoice", entityId: id, action: "invoice_voided", reason, before: { status: "open" }, after: { status: "void" } });
      return { id, lifecycle: "void" };
    }),
  );
}
