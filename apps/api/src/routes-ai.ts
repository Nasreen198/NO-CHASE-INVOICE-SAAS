/**
 * AI invoice draft (2026-12-04, Nasreen's UI brief): POST /ai/invoice-draft turns an email or a description into
 * SUGGESTED invoice fields for the invoice form. Nothing is saved and nothing is issued: the person checks every field
 * and saves through POST /invoices with its normal checks.
 *
 * Same AI rules as M7 (ai.ts): Admin and Accounts team only; the text is redacted before it leaves (emails, phone and
 * long numbers never reach the AI); the daily AI budget is counted per call (private.ai_take_slot, kind
 * "invoice_draft"); only the call count, model and token counts are kept, never any text.
 * Never invent: the prompt asks for null when unsure, and every value is checked here. Anything invalid is dropped
 * into `warnings`; anything the AI wasn't sure of, or that can't be found in the text, goes in `needs_confirmation`.
 * Email and contact number are never taken from the AI: the server looks for them in the person's own text.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { businessContext } from "./status.js";
import { checkCurrency, type Exponent } from "./money.js";
import { MAX_LINES, parseQuantity, parseUnitPrice } from "./invoice-math.js";
import { EMAIL, PHONE } from "./routes-m9.js";
import { aiFailureText, INVOICE_DRAFT_FIELDS, INVOICE_DRAFT_SYSTEM, invoiceTextBlock, readJsonObject, realDate, redact, type AiAnswer, type AiConfig } from "./ai.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface AiRouteHelpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  ai: AiConfig;
  /** The FlagCore flag "ai-invoice" for this user (app.ts); always on without FlagCore. */
  aiInvoiceOn: (userId: string) => Promise<boolean>;
}

export interface DraftLine { description: string; quantity: string | null; unit_price: string | null }
export interface DraftFields {
  client_name: string | null; contact_name: string | null; email: string | null; phone: string | null;
  currency: string | null; issue_date: string | null; due_date: string | null; terms_days: number | null;
  po_number: string | null; notes: string | null; lines: DraftLine[];
}
export interface DraftWarning { field: string; message: string }
export interface InvoiceDraft { fields: DraftFields; needs_confirmation: string[]; warnings: DraftWarning[] }

const MAX_TEXT = 4000;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const lower = (s: string) => squash(s).toLowerCase();
/** A decimal compared by value: "1,250.00" and "1250" are the same; null when it isn't a number. */
const decimalKey = (s: string) => {
  const v = s.replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  const ff = f.replace(/0+$/, "");
  return `${w.replace(/^0+(?=\d)/, "")}${ff ? `.${ff}` : ""}`;
};
/** Every number written in the text (grouping commas allowed, 1,25,000 too), by value. */
const numbersIn = (text: string) => new Set((text.match(/\d+(?:,\d{2,3})*(?:\.\d+)?/g) ?? []).map(decimalKey).filter((x): x is string => x !== null));

/** Email addresses in the person's own text (never from the AI). */
function emailsIn(text: string): string[] {
  const found = (text.match(/[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).map((e) => e.replace(/\.+$/, "").toLowerCase());
  return [...new Set(found.filter((e) => e.length <= 254 && EMAIL.test(e)))];
}
/** Phone numbers written with their country code (+…) in the person's own text, as E.164. */
function phonesIn(text: string): string[] {
  // spaces, brackets and dashes between digits on one line only (a dot or a line break ends the number)
  const found = (text.match(/\+\d[\d \t()-]{5,20}\d/g) ?? []).map((p) => `+${p.replace(/\D/g, "")}`);
  return [...new Set(found.filter((p) => PHONE.test(p)))];
}

/**
 * Checks the AI's answer (exported for tests). `original`: the person's text; `redacted`: what the AI saw;
 * `homeCurrency`: used only to check a price's decimals when the text names no currency.
 */
export function checkInvoiceDraft(raw: string, ctx: { original: string; redacted: string; homeCurrency: string }): InvoiceDraft {
  const o = readJsonObject(raw);
  const warnings: DraftWarning[] = [];
  const confirm = new Set<string>();
  const seen = lower(ctx.redacted);
  const warn = (field: string, message: string) => { warnings.push({ field, message }); return null; };

  /** A text value: null when absent; dropped with a warning when it isn't text or is too long. */
  const text = (field: string, max: number, label: string): string | null => {
    const v = o[field];
    if (v === null || v === undefined) return null;
    if (typeof v !== "string" && typeof v !== "number") return warn(field, `${label} couldn't be read`);
    const t = squash(String(v));
    if (!t) return null;
    if (t.length > max) return warn(field, `${label} is longer than ${max} characters`);
    return t;
  };

  const fields: DraftFields = {
    client_name: text("client_name", 200, "The client"), contact_name: text("contact_name", 200, "The contact name"),
    email: null, phone: null, currency: null, issue_date: null, due_date: null, terms_days: null,
    po_number: text("po_number", 100, "The PO number"), notes: text("notes", 2000, "The note"), lines: [],
  };
  // names the text doesn't contain as written are kept, but the person confirms them
  for (const k of ["client_name", "contact_name"] as const) if (fields[k] && !seen.includes(fields[k]!.toLowerCase())) confirm.add(k);
  // a PO number must be in the text exactly (never made up)
  if (fields.po_number && !seen.includes(fields.po_number.toLowerCase())) fields.po_number = warn("po_number", "The PO number isn't in the text");

  // ---- currency (an ISO code NoChase supports); prices are checked against its decimals ----
  let exponent: Exponent | null = null;
  if (o.currency !== null && o.currency !== undefined) {
    const c = typeof o.currency === "string" ? checkCurrency(o.currency) : { error: "Invalid currency code" };
    if ("error" in c) warn("currency", `Currency: ${c.error}`);
    else {
      fields.currency = c.code;
      exponent = c.exponent;
      if (!seen.includes(c.code.toLowerCase())) confirm.add("currency"); // from a symbol like "$": which dollar?
    }
  }
  if (exponent === null) {
    const home = checkCurrency(ctx.homeCurrency);
    exponent = "error" in home ? 2 : home.exponent;
  }

  // ---- dates and terms ----
  for (const k of ["issue_date", "due_date"] as const) {
    const v = o[k];
    if (v === null || v === undefined) continue;
    fields[k] = realDate(v) ?? warn(k, `The ${k === "issue_date" ? "invoice" : "due"} date isn't a real date (YYYY-MM-DD)`);
  }
  if (fields.issue_date && fields.due_date && fields.due_date < fields.issue_date) {
    fields.due_date = warn("due_date", "The due date is before the invoice date");
  }
  if (o.terms_days !== null && o.terms_days !== undefined) {
    const n = typeof o.terms_days === "number" ? o.terms_days : typeof o.terms_days === "string" && /^\d{1,3}$/.test(o.terms_days.trim()) ? Number(o.terms_days) : NaN;
    fields.terms_days = Number.isInteger(n) && n >= 0 && n <= 365 ? n : warn("terms_days", "Payment terms must be 0 to 365 days");
  }
  if (fields.issue_date && fields.due_date && fields.terms_days !== null) {
    const byTerms = new Date(Date.parse(`${fields.issue_date}T00:00:00Z`) + fields.terms_days * 86_400_000).toISOString().slice(0, 10);
    if (byTerms !== fields.due_date) { confirm.add("due_date"); confirm.add("terms_days"); }
  }

  // ---- lines ----
  const nums = numbersIn(ctx.redacted);
  const rawLines = Array.isArray(o.lines) ? o.lines : o.lines === null || o.lines === undefined ? [] : (warn("lines", "The lines couldn't be read"), []);
  if (rawLines.length > MAX_LINES) warn("lines", `Only the first ${MAX_LINES} lines are kept`);
  rawLines.slice(0, MAX_LINES).forEach((l, i) => {
    const at = `lines[${fields.lines.length}]`;
    const line = l && typeof l === "object" && !Array.isArray(l) ? l as Record<string, unknown> : null;
    const description = line && typeof line.description === "string" ? squash(line.description) : "";
    if (!description) return void warn("lines", `Line ${i + 1} has no description; it was left out`);
    if (description.length > 500) return void warn("lines", `Line ${i + 1}'s description is longer than 500 characters; it was left out`);
    const out: DraftLine = { description, quantity: null, unit_price: null };
    const q = line!.quantity;
    if (q !== null && q !== undefined) {
      const s = typeof q === "number" || typeof q === "string" ? String(q).trim() : "";
      const milli = s ? parseQuantity(s) : null;
      if (milli === null) warn(`${at}.quantity`, "The quantity must be more than 0, with at most 3 decimals");
      else { out.quantity = s.replace(/^0+(?=\d)/, ""); if (!nums.has(decimalKey(out.quantity) ?? "")) confirm.add(`${at}.quantity`); }
    } else confirm.add(`${at}.quantity`);
    const p = line!.unit_price;
    if (p !== null && p !== undefined) {
      const s = typeof p === "number" ? String(p) : typeof p === "string" ? p.trim().replace(/,/g, "") : "";
      const minor = s ? parseUnitPrice(s, exponent!) : null;
      if (minor === null || minor <= 0n) warn(`${at}.unit_price`, `The price must be more than 0, with at most ${exponent} decimals`);
      else { out.unit_price = s; if (!nums.has(decimalKey(s) ?? "")) confirm.add(`${at}.unit_price`); } // worked out, not written
    } else confirm.add(`${at}.unit_price`);
    fields.lines.push(out);
  });

  // ---- what the AI itself wasn't sure of ----
  if (Array.isArray(o.unsure)) {
    for (const u of o.unsure) if (typeof u === "string" && (INVOICE_DRAFT_FIELDS as readonly string[]).includes(u)) confirm.add(u);
  }

  // ---- email and contact number: only from the person's own text, always confirmed ----
  const emails = emailsIn(ctx.original);
  if (emails.length === 1) fields.email = emails[0]!;
  else if (emails.length > 1) warn("email", "The text has more than one email address; choose the client's");
  if (emails.length) confirm.add("email");
  const phones = phonesIn(ctx.original);
  if (phones.length === 1) fields.phone = phones[0]!;
  else if (phones.length > 1) warn("phone", "The text has more than one phone number; choose the client's");
  if (phones.length || ctx.redacted.includes("[number]")) confirm.add("phone");

  // only fields the form has, in a stable order; a field with no value is only asked about for email and phone
  const order = ["client_name", "contact_name", "email", "phone", "currency", "issue_date", "due_date", "terms_days", "po_number", "notes", "lines"];
  const needs = [...confirm].filter((k) => k.startsWith("lines[") || k === "email" || k === "phone" || k === "lines" || (fields as unknown as Record<string, unknown>)[k] !== null)
    .sort((a, b) => (order.indexOf(a.replace(/\[.*$/, "")) - order.indexOf(b.replace(/\[.*$/, ""))) || a.localeCompare(b));
  return { fields, needs_confirmation: needs, warnings };
}

export function registerAi(app: FastifyInstance, h: AiRouteHelpers) {
  const { asUser, requireRole, ai, aiInvoiceOn } = h;
  const AI_WRITE = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
  const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);

  /** One AI slot for my business (FR-23), in its own short transaction; the AI call happens outside it (as M7). */
  const takeSlot = async (req: FastifyRequest) => {
    const r = await asUser(req, async (tx) => (await tx.query<{ ok: boolean; reason: string | null; business_limit: number; call_id: string | null }>(
      "select ok, reason, business_limit, call_id::text as call_id from private.ai_take_slot($1)", ["invoice_draft"])).rows[0]!);
    if (!r.ok) {
      throw new ApiError(429, "ai_limit", r.reason === "business_limit"
        ? `Today's AI help is used up (${r.business_limit} a day for your business). Fill in the invoice yourself; it resets tomorrow.`
        : "AI help is used up for today across NoChase. Fill in the invoice yourself; it resets tomorrow.");
    }
    return r.call_id!;
  };
  const markCall = (req: FastifyRequest, id: string, ok: boolean, a?: AiAnswer) =>
    asUser(req, (tx) => tx.query("select private.ai_call_result($1::uuid, $2, $3, $4, $5)",
      [id, ok, a?.model ?? null, a?.tokensIn ?? null, a?.tokensOut ?? null])).catch(() => undefined);

  // ---- an email or a description -> suggested invoice fields (Admin, Accounts team). Nothing is saved. ----
  app.post("/ai/invoice-draft", AI_WRITE, async (req) => {
    const input = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      // the form hides the box too, but only this check protects the feature
      if (!(await aiInvoiceOn(user.id))) throw new ApiError(403, "feature_off", "Create with AI is switched off right now. Fill in the invoice yourself; everything else works as usual.");
      if (!ai.provider) return null;
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (k !== "text") throw bad(`Unknown field: ${k}.`, k);
      const t = typeof b.text === "string" ? b.text.trim() : "";
      if (t.length < 3 || t.length > MAX_TEXT) throw bad("Paste an email or describe the invoice (3 to 4,000 characters).", "text");
      const c = await businessContext(tx, mm.businessId);
      return { text: t, today: c.today, homeCurrency: c.homeCurrency };
    });
    if (!input || !ai.provider) return { available: false };
    const safe = redact(input.text);
    const callId = await takeSlot(req);
    let answer: AiAnswer;
    try {
      answer = await ai.provider.complete(INVOICE_DRAFT_SYSTEM, invoiceTextBlock(safe, input.today));
    } catch (e) {
      await markCall(req, callId, false);
      throw new ApiError(503, "ai_unavailable", aiFailureText(e, "Or fill in the invoice yourself; everything else works as usual."));
    }
    const draft = checkInvoiceDraft(answer.text, { original: input.text, redacted: safe, homeCurrency: input.homeCurrency });
    const f = draft.fields;
    const found = Boolean(f.client_name || f.contact_name || f.currency || f.issue_date || f.due_date || f.terms_days !== null || f.po_number || f.notes || f.lines.length);
    await markCall(req, callId, found, answer);
    return { available: true, ...draft };
  });
}
