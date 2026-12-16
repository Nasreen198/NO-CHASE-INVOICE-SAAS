/**
 * Milestone 14 routes (D82): create invoices made in NoChase in Xero, as DRAFTs. The rules are in invoice-push.ts.
 * Admin = A, Accounts team = M, Viewer = V.
 *   GET  /accounting/push/invoices                    A M V  the invoice pushes (newest first; ?invoice_id= for one invoice), with every call to Xero
 *   POST /accounting/push/invoices                    A M    prepare: { invoice_id } -> waiting for approval, or the reasons why it can't be sent
 *   POST /accounting/push/invoices/:id/approve        A      checks NoChase and Xero again, then approved (the job sends it)
 *   POST /accounting/push/invoices/:id/cancel         A, or who prepared it (never once a send was attempted)
 *   POST /accounting/push/invoices/:id/retry          A      failed or blocked -> back to approval, after looking in Xero when it may be there
 *   GET  /accounting/push/invoices/:id/match          A      that Xero invoice's client, total and dates, to compare first
 *   POST /accounting/push/invoices/:id/mark-in-xero   A      blocked because Xero has that number: link that invoice, send nothing
 *   GET  /accounting/push/invoice-settings            A M V  the switch, the sales account, the tax rates
 *   GET  /accounting/push/invoice-settings/options    A      Xero's sales accounts and tax rates to choose from
 *   PUT  /accounting/push/invoice-settings            A      { enabled?, sales_account_code?, tax_map?: [{ rate, tax_type }] }
 * Everything that reaches Xero answers 503 "push_off" unless ACCOUNTING_PUSH_ENABLED=true. No call to Xero runs while a
 * database connection is held.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { enqueueJob } from "./jobs.js";
import { toDecimal } from "./money.js";
import { pushConnection, pushOff, xeroTrouble, type PushConn, type XeroResult, type XeroSalesAccount, type XeroTaxRate } from "./accounting-push.js";
import type { M12Helpers } from "./routes-m12.js";
import { notFoundLogged } from "./routes-m2.js";
import {
  chooseContact, INVOICE_PUSH_COLS, invoiceAudit, invoicesReady, isOurs, linkSent, localInvoice, rateText, saveInvoiceAttempts,
  type InvoiceAttempt, type InvoicePushRow, type SavedContent,
} from "./invoice-push.js";

const WRITE_LIMIT = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const idParam = (req: FastifyRequest) => {
  const { id } = req.params as { id: string };
  if (!UUID.test(id)) throw bad("Push id: please check this value.", "id");
  return id;
};
const bodyOf = (req: FastifyRequest, fields: string[]) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
  for (const k of Object.keys(b)) if (!fields.includes(k)) throw bad(`Unknown field: ${k}.`, k);
  return b;
};
const notSendable = (number: string, reasons: string[]) =>
  new ApiError(409, "not_sendable", `${number} can't be sent to Xero: ${reasons.join(". ")}.`, { reasons });
/** a missing permission reads as a refused connection: say what to do about it */
function trouble(r: XeroResult<unknown>, what: string): ApiError {
  if (r.kind === "auth") return conflict("push_permissions", "Xero refused: the push access can't create invoices and contacts yet. An Admin presses \"Sign in again\" on the Xero page.");
  return xeroTrouble(r, what);
}

function view(r: InvoicePushRow & { customer_name?: string }) {
  const c = r.content;
  const dec = (m: string | null) => (m === null ? null : toDecimal(m, c.exponent));
  return {
    id: r.id, status: r.status, invoice_id: r.invoice_id, invoice_number: c.number, customer_name: r.customer_name ?? c.client.name, currency: c.currency, total: dec(r.total_minor),
    // what Xero's own rounding is expected to give; differs is true only when it isn't NoChase's total (E13)
    expected_xero_total: dec(r.expected_total_minor), rounding_differs: r.expected_total_minor !== r.total_minor,
    // an earlier try may have added the contact already: then it isn't new any more
    contact_mode: r.status === "waiting_approval" && r.contact_external_id ? "existing" : r.contact_mode, content: c, prepared_by: r.prepared_by, prepared_at: r.prepared_at, approved_by: r.approved_by, sends: r.sends, next_attempt_at: r.next_attempt_at,
    xero_invoice_id: r.external_id, xero_status: r.xero_status, xero_total: dec(r.xero_total_minor),
    // a total NoChase can't read in this currency is a difference too, never "all the same" (V14-04)
    total_differs: r.status === "sent" && r.xero_total_minor !== r.total_minor, possible_match_in_xero: r.match_external_id, last_error: r.last_error,
  };
}

export function registerM14(app: FastifyInstance, h: M12Helpers) {
  const { asUser, requireRole, accounting } = h;
  const push = () => { if (!accounting.push) throw pushOff(); return accounting.push; };

  /** Xero connected with push access (and, when asked, "Send invoices to Xero" switched on), or a plain reason why not. */
  async function ready(tx: Tx, businessId: string, needEnabled = true): Promise<PushConn> {
    const c = await pushConnection(tx, businessId);
    if (!c || c.status !== "connected" || c.provider !== "xero" || !c.org_id) throw conflict("not_connected", "Connect Xero first.");
    if (c.push_status !== "connected" || !c.push_connected_account_id) throw conflict("push_not_set_up", "Set up push first: an Admin signs in to Xero for push on the Xero page.");
    if (needEnabled && !invoicesReady(c)) throw conflict("invoice_push_off", "Sending invoices to Xero is switched off for this business. An Admin switches it on on the Xero page.");
    return c;
  }
  async function rowById(tx: Tx, businessId: string, id: string, actor: string, lock = false): Promise<InvoicePushRow> {
    const { rows } = await tx.query<InvoicePushRow>(`select ${INVOICE_PUSH_COLS} from public.accounting_invoice_pushes where id = $1 and business_id = $2 ${lock ? "for update" : ""}`, [id, businessId]);
    if (!rows[0]) await notFoundLogged(tx, "invoice_push_business", id, businessId, actor); // another business's is also logged
    return rows[0]!;
  }

  // ---- list (every role) ----
  app.get("/accounting/push/invoices", async (req) =>
    asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const one = (req.query as { invoice_id?: string }).invoice_id;
      if (one !== undefined && !UUID.test(one)) throw bad("Invoice id: please check this value.", "invoice_id");
      const { rows } = await tx.query<InvoicePushRow & { customer_name: string }>(
        `select p.*, c.name as customer_name
           from (select ${INVOICE_PUSH_COLS}, x.prepared_at as at from public.accounting_invoice_pushes x where business_id = $1 and ($2::uuid is null or invoice_id = $2)
                  order by (x.status in ('sent', 'cancelled', 'deleted_in_xero')), x.prepared_at desc, x.id limit 100) p -- unfinished ones are never cut off
           join public.invoices i on i.id = p.invoice_id join public.customers c on c.id = i.customer_id order by p.at desc`, [mm.businessId, one ?? null]);
      const { rows: att } = await tx.query<{ item_id: string; at: string; step: string; http_status: number | null; outcome: string; detail: string | null }>(
        "select item_id, at::text, step, http_status, outcome, detail from public.accounting_invoice_push_attempts where business_id = $1 and item_id = any($2::uuid[]) order by at desc, id desc", [mm.businessId, rows.map((r) => r.id)]);
      const conn = await pushConnection(tx, mm.businessId);
      return {
        available: Boolean(accounting.push), ready: Boolean(accounting.push) && invoicesReady(conn),
        items: rows.map((r) => ({ ...view(r), calls: att.filter((a) => a.item_id === r.id).slice(0, 10).map(({ item_id: _x, ...a }) => a) })),
      };
    }));

  // ---- prepare (Admin, Accounts team) ----
  app.post("/accounting/push/invoices", WRITE_LIMIT, async (req, reply) => {
    const cfg = push();
    const b = bodyOf(req, ["invoice_id"]);
    if (typeof b.invoice_id !== "string" || !UUID.test(b.invoice_id)) throw bad("Choose an invoice.", "invoice_id");
    const invoiceId = b.invoice_id;
    const { mm, conn, local } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const { rowCount: mine } = await tx.query("select 1 from public.invoices where id = $1 and business_id = $2", [invoiceId, mm.businessId]);
      if (!mine) return notFoundLogged(tx, "invoice_business", invoiceId, mm.businessId, user.id); // another business's is also logged
      const conn = await ready(tx, mm.businessId);
      const local = await localInvoice(tx, mm.businessId, invoiceId, conn);
      if (!local) return notFoundLogged(tx, "invoice_business", invoiceId, mm.businessId, user.id);
      if (local.reasons.length) throw notSendable(local.number, local.reasons);
      const { rows: live } = await tx.query<{ status: string; sends: number; prepared_by: string }>(
        "select status, sends, prepared_by from public.accounting_invoice_pushes where business_id = $1 and invoice_id = $2 and status not in ('cancelled', 'deleted_in_xero')", [mm.businessId, invoiceId]);
      const l = live[0];
      // preparing again replaces one that never reached Xero
      if (l && (l.sends > 0 || ["approved", "sending", "unknown", "sent"].includes(l.status))) throw conflict("already_prepared", `${local.number} is already approved or on its way to Xero.`);
      if (l && mm.role !== "admin" && l.prepared_by !== user.id) throw conflict("already_prepared", `A teammate already prepared ${local.number}. They or an Admin can prepare it again.`);
      return { mm, conn, local };
    });
    const c = local.content!;
    const cid = conn.push_connected_account_id!;
    const reasons: string[] = [];
    const seen = await cfg.writer.invoicesByNumber(cid, mm.businessId, conn.org_id!, c.number);
    if (seen.kind !== "ok") throw trouble(seen, `look for ${c.number}`);
    if (seen.value.length) reasons.push(`Xero already has an invoice ${c.number}`);
    const cur = await cfg.writer.listCurrencies(cid, mm.businessId, conn.org_id!);
    if (cur.kind !== "ok") throw trouble(cur, "list the currencies");
    if (!cur.value.includes(c.currency)) reasons.push(`Your Xero organisation doesn't have ${c.currency}. Add the currency in Xero first`);
    const contact = await chooseContact(cfg.writer, cid, mm.businessId, conn.org_id!, local.contactLink, c.client.name);
    if ("error" in contact) throw trouble(contact.error, "look for the client");
    if ("blocked" in contact) reasons.push(contact.blocked);
    if (reasons.length || "blocked" in contact) throw notSendable(c.number, reasons);
    const saved: SavedContent = { ...c, contact: contact.mode === "existing" ? { name: contact.contact.name, email: contact.contact.email, address: contact.contact.address } : { ...c.client } };
    const out = await asUser(req, async (tx, user) => {
      const now = await localInvoice(tx, mm.businessId, invoiceId, await ready(tx, mm.businessId), true);
      if (!now || now.hash !== local.hash) throw conflict("changed", "The invoice or the settings changed meanwhile. Try again.");
      const { rows: replaced } = await tx.query<InvoicePushRow>(`update public.accounting_invoice_pushes set status = 'cancelled', finished_at = now(), next_attempt_at = null
                       where business_id = $1 and invoice_id = $2 and status in ('waiting_approval', 'blocked', 'failed') and sends = 0 returning ${INVOICE_PUSH_COLS}`, [mm.businessId, invoiceId]);
      for (const r of replaced) await invoiceAudit(tx, user.id, "invoice_push_cancelled", r, { reason: "prepared again" });
      const { rows } = await tx.query<{ id: string }>(
        `insert into public.accounting_invoice_pushes (business_id, org_id, invoice_id, content, content_hash, total_minor, expected_total_minor, contact_mode, contact_external_id, prepared_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (business_id, invoice_id) where status not in ('cancelled', 'deleted_in_xero') do nothing returning id`,
        [mm.businessId, conn.org_id, invoiceId, JSON.stringify(saved), local.hash, local.totalMinor.toString(), local.expectedMinor.toString(), contact.mode, contact.mode === "existing" ? contact.contact.id : null, user.id]);
      if (!rows[0]) throw conflict("already_prepared", `${c.number} was prepared by someone else meanwhile. Reload.`);
      const row = await rowById(tx, mm.businessId, rows[0].id, user.id);
      await invoiceAudit(tx, user.id, "invoice_push_prepared", row, { contact: saved.contact.name, new_contact: contact.mode === "create" });
      return view(row);
    });
    reply.status(201);
    return out;
  });

  // ---- approve (Admin): exactly what was prepared, checked again on both sides ----
  app.post("/accounting/push/invoices/:id/approve", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const row = await rowById(tx, mm.businessId, id, user.id);
      const conn = await ready(tx, mm.businessId);
      if (row.status !== "waiting_approval") throw conflict("not_waiting", `This push is ${row.status.replaceAll("_", " ")}, not waiting for approval.`);
      if (row.org_id !== conn.org_id) throw conflict("other_organisation", "This was prepared for another Xero organisation. Cancel it.");
      return { mm, conn, row };
    });
    const cid = conn.push_connected_account_id!;
    const attempts: InvoiceAttempt[] = [];
    let reason: string | null = null;
    const seen = await cfg.writer.invoicesByNumber(cid, mm.businessId, row.org_id, row.content.number);
    attempts.push({ step: "lookup", r: seen });
    if (seen.kind !== "ok") throw trouble(seen, "check the invoice number. Nothing was approved");
    if (seen.value.length) reason = `Xero already has an invoice ${row.content.number}`;
    else {
      // the same contact as shown: still there and active, or still missing when a new one was announced
      const c = await chooseContact(cfg.writer, cid, mm.businessId, row.org_id, row.contact_external_id, row.content.client.name, (r) => attempts.push({ step: "contact", r }));
      if ("error" in c) throw trouble(c.error, "check the client. Nothing was approved");
      if ("blocked" in c) reason = c.blocked;
      // (a contact an earlier try added keeps its id on the row, so it counts as the one shown)
      else if (c.mode === "existing" ? c.contact.id !== row.contact_external_id : row.contact_mode !== "create" || row.contact_external_id) reason = "The client's contact in Xero changed since this was prepared. Prepare it again";
    }
    const out = await asUser(req, async (tx, user) => {
      const now = await ready(tx, mm.businessId);
      const local = await localInvoice(tx, mm.businessId, row.invoice_id, now, true);
      const why = now.org_id !== row.org_id ? "Another Xero organisation is connected now"
        : !local ? "The invoice isn't in NoChase any more" : local.reasons.length ? local.reasons.join(". ")
          : local.hash !== row.content_hash ? "Something on it changed since it was prepared (client details, sales account or tax rate). Prepare it again" : reason;
      await saveInvoiceAttempts(tx, mm.businessId, row.id, attempts);
      const { rowCount } = why
        ? await tx.query("update public.accounting_invoice_pushes set status = 'blocked', last_error = $2 where id = $1 and status = 'waiting_approval'", [row.id, why.slice(0, 300)])
        : await tx.query("update public.accounting_invoice_pushes set status = 'approved', approved_by = $2, approved_at = now(), next_attempt_at = null, last_error = null where id = $1 and status = 'waiting_approval'", [row.id, user.id]);
      if (!rowCount) throw conflict("not_waiting", "This push was approved or changed meanwhile. Reload.");
      await invoiceAudit(tx, user.id, why ? "invoice_push_blocked" : "invoice_push_approved", row, why ? { reason: why } : { contact: row.content.contact.name, new_contact: row.contact_mode === "create" && !row.contact_external_id });
      if (!why) await enqueueJob(tx, "accounting_push");
      return why ? { blocked: why } : { item: view(await rowById(tx, mm.businessId, row.id, user.id)) }; // saved first: an error thrown here would undo the record
    });
    if ("blocked" in out) throw new ApiError(409, "push_blocked", `Not approved: ${out.blocked}.`, { id: row.id });
    return out.item;
  });

  // ---- cancel (Admin, or who prepared it): never once a send was attempted ----
  app.post("/accounting/push/invoices/:id/cancel", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const row = await rowById(tx, mm.businessId, idParam(req), user.id, true);
      if (mm.role !== "admin" && row.prepared_by !== user.id) throw new ApiError(403, "forbidden", "Only an Admin or the person who prepared it can cancel a push.");
      if (row.sends > 0) throw conflict("may_exist_in_xero", "This was sent (or may have been), so it can't be cancelled. Check Xero; an Admin can retry or link it.");
      if (!["waiting_approval", "approved", "blocked", "failed"].includes(row.status)) throw conflict("not_cancellable", `A push that is ${row.status.replaceAll("_", " ")} can't be cancelled.`);
      await tx.query("update public.accounting_invoice_pushes set status = 'cancelled', finished_at = now(), next_attempt_at = null where id = $1", [row.id]);
      await invoiceAudit(tx, user.id, "invoice_push_cancelled", row, { was: row.status });
      return { id: row.id, status: "cancelled" };
    }));

  // ---- retry (Admin): back to approval. If it may be in Xero, look there first and link it when it is the same ----
  app.post("/accounting/push/invoices/:id/retry", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const row = await rowById(tx, mm.businessId, id, user.id);
      const conn = await ready(tx, mm.businessId);
      if (!["failed", "blocked"].includes(row.status)) throw conflict("not_retryable", "Only a failed or blocked push can be retried.");
      if (row.org_id !== conn.org_id) throw conflict("other_organisation", "This was prepared for another Xero organisation.");
      return { mm, conn, row };
    });
    if (row.sends > 0) {
      const since = row.last_send_at ? Date.now() - Date.parse(row.last_send_at) : Infinity;
      if (since < cfg.timing.waitOutMs) throw conflict("too_soon", "NoChase sent this a few minutes ago. Wait until Xero's retry window has passed (about 7 minutes), then retry.");
      const seen = await cfg.writer.invoicesByNumber(conn.push_connected_account_id!, mm.businessId, row.org_id, row.content.number);
      if (seen.kind !== "ok") throw trouble(seen, "look for the invoice");
      if (seen.value.length) {
        const x = seen.value[0]!;
        const ours = seen.value.length === 1 && isOurs(row, row.contact_external_id, x);
        const out = await asUser(req, async (tx, user) => {
          const { rowCount } = await tx.query("update public.accounting_invoice_pushes set status = 'blocked', match_external_id = $2, last_error = $3 where id = $1 and status in ('failed', 'blocked') and sends = $4",
            [row.id, seen.value.length === 1 ? x.id : null, `Xero has an invoice ${row.content.number}; check that it's this one`, row.sends]);
          if (!rowCount) throw conflict("not_retryable", "This push changed meanwhile. Reload.");
          if (!ours) await invoiceAudit(tx, user.id, "invoice_push_blocked", row, { reason: `Xero has an invoice ${row.content.number} that isn't the same`, on: "retry" });
          if (ours) { await linkSent(tx, row, x, "blocked", null); await invoiceAudit(tx, user.id, "invoice_push_sent", row, { xero_invoice_id: x.id, found_by: "number" }); }
          return view(await rowById(tx, mm.businessId, row.id, user.id));
        });
        if (!ours) throw new ApiError(409, "push_blocked", `Xero has an invoice ${row.content.number}, but it isn't the same as this one. Check it in Xero; if it is this invoice, link it.`, { id: row.id });
        return out;
      }
    }
    return asUser(req, async (tx, user) => {
      const { rowCount } = await tx.query(
        `update public.accounting_invoice_pushes set status = 'waiting_approval', approved_by = null, approved_at = null, last_error = null, match_external_id = null, next_attempt_at = null, finished_at = null,
                sends = 0, idempotency_key = null, key_first_used_at = null, contact_create_tried_at = null
          where id = $1 and status in ('failed', 'blocked') and sends = $2`, [row.id, row.sends]);
      if (!rowCount) throw conflict("not_retryable", "This push changed meanwhile. Reload.");
      await invoiceAudit(tx, user.id, "invoice_push_retried", row, { was: row.status, sends_so_far: row.sends, ...(row.sends ? { checked_xero: "no invoice with this number; it can be sent afresh" } : {}) });
      return view(await rowById(tx, mm.businessId, row.id, user.id));
    });
  });

  // ---- what that Xero invoice is, to compare before linking (Admin) ----
  app.get("/accounting/push/invoices/:id/match", async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const row = await rowById(tx, mm.businessId, id, user.id);
      const conn = await ready(tx, mm.businessId, false);
      if (row.status !== "blocked" || !row.match_external_id || row.org_id !== conn.org_id) throw conflict("nothing_to_mark", "Only an invoice blocked because Xero has one with its number can be linked.");
      return { mm, conn, row };
    });
    const r = await cfg.writer.readSalesInvoice(conn.push_connected_account_id!, mm.businessId, row.org_id, row.match_external_id!);
    if (r.kind !== "ok") throw trouble(r, "read the invoice");
    const c = r.value.contactId ? await cfg.writer.readContact(conn.push_connected_account_id!, mm.businessId, row.org_id, r.value.contactId) : null;
    return { number: r.value.number, status: r.value.status, contact_name: c?.kind === "ok" ? c.value.name : null, same_contact: r.value.contactId === row.contact_external_id,
      total: r.value.total, currency: r.value.currency, date: r.value.date, due_date: r.value.dueDate };
  });

  // ---- link the Xero invoice a person says is this one (Admin); sends nothing ----
  app.post("/accounting/push/invoices/:id/mark-in-xero", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const id = idParam(req);
    const { mm, conn, row } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const row = await rowById(tx, mm.businessId, id, user.id);
      const conn = await ready(tx, mm.businessId, false);
      if (row.status !== "blocked" || !row.match_external_id || row.org_id !== conn.org_id) throw conflict("nothing_to_mark", "Only an invoice blocked because Xero has one with its number can be linked.");
      return { mm, conn, row };
    });
    const r = await cfg.writer.readSalesInvoice(conn.push_connected_account_id!, mm.businessId, row.org_id, row.match_external_id!);
    if (r.kind !== "ok") throw trouble(r, "read the invoice");
    if (r.value.currency !== row.content.currency || r.value.number.toLowerCase() !== row.content.number.toLowerCase() || ["DELETED", "VOIDED"].includes(r.value.status)) {
      throw conflict("not_the_same", "That Xero invoice has another number or currency, or was voided. Nothing was linked.");
    }
    return asUser(req, async (tx, user) => {
      // a person said it's this invoice; that says nothing about which Xero contact the client is (V14-07)
      if (!(await linkSent(tx, row, r.value, "blocked", null, r.value.contactId === row.contact_external_id))) throw conflict("nothing_to_mark", "This push changed meanwhile. Reload.");
      await invoiceAudit(tx, user.id, "invoice_push_marked_in_xero", row, { xero_invoice_id: r.value.id, xero_total: r.value.total });
      return view(await rowById(tx, mm.businessId, row.id, user.id));
    });
  });

  // ---- settings ----
  async function settings(tx: Tx, businessId: string) {
    const c = await pushConnection(tx, businessId);
    const { rows: map } = await tx.query<{ rate: string; tax_type: string; tax_name: string }>(
      "select tax_rate::text as rate, tax_type, tax_name from public.accounting_tax_map where business_id = $1 and org_id = $2 order by tax_rate", [businessId, c?.org_id ?? ""]);
    // the rates on invoices that are, or can become, sendable
    const { rows: used } = await tx.query<{ rate: string }>(
      "select distinct tax_rate::text as rate, tax_rate from public.invoices where business_id = $1 and source = 'created' and lifecycle in ('draft', 'open') and external_id is null and tax_rate is not null order by tax_rate", [businessId]);
    return {
      available: Boolean(accounting.push), enabled: Boolean(c?.invoice_push_enabled), push_status: c?.push_status ?? "none",
      sales_account: c?.sales_account_code ? { code: c.sales_account_code, name: c.sales_account_name } : null,
      tax_map: map.map((m) => ({ rate: rateText(m.rate), tax_type: m.tax_type, tax_name: m.tax_name })), rates_in_use: used.map((u) => rateText(u.rate)),
    };
  }
  app.get("/accounting/push/invoice-settings", async (req) =>
    asUser(req, async (tx, _u, m) => settings(tx, requireRole(m, ["admin", "member", "viewer"]).businessId)));

  async function options(conn: PushConn, businessId: string): Promise<{ accounts: XeroSalesAccount[]; tax_rates: XeroTaxRate[] }> {
    const w = push().writer;
    const a = await w.listSalesAccounts(conn.push_connected_account_id!, businessId, conn.org_id!);
    if (a.kind !== "ok") throw trouble(a, "list the sales accounts");
    const t = await w.listTaxRates(conn.push_connected_account_id!, businessId, conn.org_id!);
    if (t.kind !== "ok") throw trouble(t, "list the tax rates");
    return { accounts: a.value, tax_rates: t.value };
  }
  app.get("/accounting/push/invoice-settings/options", async (req) => {
    push();
    const { mm, conn } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, conn: await ready(tx, mm.businessId, false) };
    });
    return options(conn, mm.businessId);
  });

  app.put("/accounting/push/invoice-settings", WRITE_LIMIT, async (req) => {
    const cfg = push();
    const b = bodyOf(req, ["enabled", "sales_account_code", "tax_map"]);
    if (b.enabled !== undefined && typeof b.enabled !== "boolean") throw bad("enabled: true or false.", "enabled");
    if (b.sales_account_code !== undefined && (typeof b.sales_account_code !== "string" || !b.sales_account_code || b.sales_account_code.length > 50)) throw bad("Choose a sales account.", "sales_account_code");
    const wanted = new Map<string, string>();
    if (b.tax_map !== undefined) {
      if (!Array.isArray(b.tax_map) || b.tax_map.length > 50) throw bad("Tax rates: please check them.", "tax_map");
      for (const x of b.tax_map as Array<Record<string, unknown>>) {
        const rate = typeof x?.rate === "string" && /^\d{1,3}(\.\d{1,2})?$/.test(x.rate) && Number(x.rate) <= 100 ? Number(x.rate).toFixed(2) : null;
        if (rate === null || typeof x.tax_type !== "string" || !x.tax_type) throw bad("Each tax rate needs a percentage and a Xero tax rate.", "tax_map");
        if (wanted.has(rate)) throw bad(`The ${rateText(rate)}% rate is there twice.`, "tax_map");
        wanted.set(rate, x.tax_type);
      }
    }
    const { mm, conn } = await asUser(req, async (tx, _u, m) => {
      const mm = requireRole(m, ["admin"]);
      // switching off must always work
      const off = b.enabled === false && b.sales_account_code === undefined && b.tax_map === undefined;
      return { mm, conn: off ? null : await ready(tx, mm.businessId, false) };
    });
    let account: XeroSalesAccount | null = null;
    const rows: Array<{ rate: string; type: string; name: string }> = [];
    if (conn && (b.sales_account_code !== undefined || wanted.size)) {
      const o = await options(conn, mm.businessId);
      if (b.sales_account_code !== undefined) {
        account = o.accounts.find((a) => a.code === b.sales_account_code) ?? null;
        if (!account) throw bad("That isn't a sales account in Xero. Choose one from the list.", "sales_account_code");
      }
      for (const [rate, type] of wanted) {
        const t = o.tax_rates.find((x) => x.type === type);
        if (!t) throw bad("That tax rate isn't in Xero (or can't be used on sales). Choose one from the list.", "tax_map");
        if (Number(t.rate).toFixed(2) !== rate || Math.abs(Number(t.rate) - Number(rate)) > 1e-9) throw bad(`"${t.name}" is ${t.rate}% in Xero, not ${rateText(rate)}%. Choose one with the same percentage.`, "tax_map");
        rows.push({ rate, type: t.type, name: t.name });
      }
    }
    if (conn && b.enabled === true) {
      // the sign-in must be allowed to work with contacts and invoices (reads only; nothing is created)
      const probe = await cfg.writer.contactsByName(conn.push_connected_account_id!, mm.businessId, conn.org_id!, "NoChase permission check");
      if (probe.kind !== "ok") throw trouble(probe, "check the permissions");
      const probe2 = await cfg.writer.invoicesByNumber(conn.push_connected_account_id!, mm.businessId, conn.org_id!, "NoChase-permission-check");
      if (probe2.kind !== "ok") throw trouble(probe2, "check the permissions");
    }
    return asUser(req, async (tx, user) => {
      const before = await settings(tx, mm.businessId);
      const c = await pushConnection(tx, mm.businessId, true);
      if (conn && c?.org_id !== conn.org_id) throw conflict("changed", "The Xero connection changed meanwhile. Reload.");
      const enabled = typeof b.enabled === "boolean" ? b.enabled : Boolean(c?.invoice_push_enabled);
      const code = account?.code ?? c?.sales_account_code ?? null;
      if (b.enabled === true && (!code || c?.push_status !== "connected")) throw conflict("push_not_ready", "Choose the sales account first (and set up push).");
      await tx.query(
        `update public.accounting_connections set invoice_push_enabled = $2, sales_account_code = $3, sales_account_name = $4,
                invoice_push_enabled_by = case when $2 and not invoice_push_enabled then $5 else invoice_push_enabled_by end,
                invoice_push_enabled_at = case when $2 and not invoice_push_enabled then now() else invoice_push_enabled_at end where business_id = $1`,
        [mm.businessId, enabled, code, account?.name ?? c?.sales_account_name ?? null, user.id]);
      if (b.tax_map !== undefined) {
        await tx.query("delete from public.accounting_tax_map where business_id = $1 and org_id = $2", [mm.businessId, c!.org_id]);
        for (const r of rows) await tx.query("insert into public.accounting_tax_map (business_id, org_id, tax_rate, tax_type, tax_name) values ($1, $2, $3, $4, $5)", [mm.businessId, c!.org_id, r.rate, r.type, r.name]);
      }
      const after = await settings(tx, mm.businessId);
      const short = (s: typeof after) => ({ enabled: s.enabled, sales_account: s.sales_account?.name ?? null, tax_rates: s.tax_map.map((t) => `${t.rate}% = ${t.tax_name}`) });
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "accounting", entityId: mm.businessId, action: "invoice_push_settings_changed", before: short(before), after: short(after) });
      if (enabled) await enqueueJob(tx, "accounting_push"); // approved invoices waiting for the switch continue
      return after;
    });
  });
}
