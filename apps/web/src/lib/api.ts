import { apiHeaders, env } from "./env";
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Reads still on their way. Two parts of a page asking for the same thing share one request. */
const reading = new Map<string, Promise<unknown>>();
/** On sign-out: the next person never gets an answer asked for by the last one. */
export const clearReads = () => reading.clear();

/** Calls the NoChase API with the user's access token. Errors come back as { code, message, details }. */
export function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  if ((init.method ?? "GET") !== "GET") {
    // A read that began before a change must not answer one asked for after it.
    reading.clear();
    return request<T>(path, init).finally(() => reading.clear());
  }
  const same = reading.get(path) as Promise<T> | undefined;
  if (same) return same;
  const p = request<T>(path, init).finally(() => { if (reading.get(path) === p) reading.delete(path); });
  reading.set(path, p);
  return p;
}

/** A file from the API (the invoice PDF), with the user's access token. */
export async function apiFile(path: string): Promise<Blob> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`${env.apiUrl}${path}`, { headers: { ...apiHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }).catch(() => null);
  if (!res) throw new ApiError(0, "network", "Can't reach the NoChase server right now. Try again in a moment.");
  if (!res.ok) {
    const json = await res.json().catch(() => null);
    throw new ApiError(res.status, json?.code ?? "error", json?.message ?? `Request failed (${res.status})`);
  }
  return res.blob();
}

async function request<T>(path: string, init: { method?: string; body?: unknown }): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...apiHeaders(),
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    // Network failure (server asleep, restarting or offline): say so in plain words.
    throw new ApiError(0, "network", "Can't reach the NoChase server right now. Check your internet connection and try again in a moment.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, json?.code ?? "error", json?.message ?? `Request failed (${res.status})`, json?.details);
  }
  return json as T;
}

/** Checks the API answers while the user signs in (REQ-OPS-001). Resolves to true when it answers. */
export async function warmUp(timeoutMs = 90_000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.apiUrl}/health`, { signal: ctrl.signal, headers: apiHeaders() });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface Me {
  /** is_staff: on the NoChase staff list (D37 A): may open the counts-only health screen. */
  user: { id: string; email: string | null; is_staff?: boolean };
  membership: { role: "admin" | "member" | "viewer" } | null;
  business: { id: string; name: string; time_zone: string; home_currency: string; reply_to_email?: string | null } | null;
}

export interface Settings {
  name: string;
  time_zone: string;
  home_currency: string;
  reply_to_email: string | null;
  grace_days: number;
  min_gap_days: number;
  claim_check_days: number;
  freshness_days: number;
  escalation_after: number;
  admin_only_approval: boolean;
  sending_enabled: boolean;
  /** D82: false = no automatic fixed-wording WhatsApp reply (the STOP confirmation always goes) */
  whatsapp_auto_replies: boolean;
  /** M13: true = WhatsApp goes to the on-screen simulator, never to Meta */
  whatsapp_simulation?: boolean;
  // M9 (D63 #2, #4)
  address?: string | null;
  tax_number?: string | null;
  billing_email?: string | null;
  invoice_prefix?: string;
  phone_e164?: string | null;
}

/** Downloads a file from the API (with the user's token) and saves it in the browser. */
export async function download(path: string, fileName: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`${env.apiUrl}${path}`, { headers: { ...apiHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!res.ok) throw new ApiError(res.status, "error", `Download failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type Lifecycle = "draft" | "open" | "settled" | "void";

export interface InvoiceListItem {
  id: string;
  invoice_number: string;
  /** M6: the client, for grouping (e.g. the reply form's client picker) */
  customer_id?: string;
  /** set when the invoice comes from the books (Xero, QuickBooks): its payments are recorded there */
  external_provider?: string | null;
  customer_name: string;
  contact_email: string | null;
  currency: string;
  currency_exponent: number;
  total_minor: string;
  paid_minor: string;
  credit_minor: string;
  reversed_minor: string;
  credit_reversed_minor: string;
  balance_minor: string;
  issue_date: string | null;
  due_date: string | null;
  po_number: string | null;
  lifecycle: Lifecycle;
}

/** Computed by the rules engine on the server (Milestone 3). */
export type Tone = "neutral" | "accent" | "warn" | "ok";
export interface Evaluated {
  status: { code: string; label: string; tone: Tone };
  reason: string;
  next_step: string;
  review_date: string | null;
  needs_you_today: boolean;
  chase: { allowed: boolean; reason: string };
  position: "not_due" | "due_today" | "overdue" | null;
  days_late: number;
  active_holds: Array<{ type: string; label: string }>;
}
export type InvoiceRow = InvoiceListItem & Evaluated;

export interface InvoiceDetail extends InvoiceRow {
  customer_id: string;
  customer_name: string;
  holds: Array<{ id: string; type: string; reason: string | null; until: string | null; created_at: string }>;
  dispute: { id: string; reason: string; note: string | null; created_at: string } | null;
  promise: { id: string; date: string; amount_minor: string | null; channel: string | null; status?: "open" | "broken" } | null;
  contact: {
    id: string; name: string | null; email: string | null; opted_out: boolean; opted_out_at: string | null; phone_e164?: string | null; is_billing?: boolean;
    preferred_channel?: string; whatsapp_opt_in_at?: string | null; whatsapp_opt_in_source?: string | null; whatsapp_opt_in_wording?: string | null;
    whatsapp_opted_out_at?: string | null; whatsapp_opted_out_source?: string | null; whatsapp_opt_out_simulated?: boolean;
  } | null;
  timeline: Array<{ at: string; text: string; by: string | null; reason: string | null }>;
  // M9: invoices made in NoChase
  source?: "import" | "created" | "sync";
  external_provider?: "quickbooks" | "xero" | "zoho_books" | null;
  subtotal_minor?: string | null; tax_rate?: string | null; tax_minor?: string | null;
  notes?: string | null; issued_at?: string | null; voided_reason?: string | null; customer_address?: string | null;
  original_pdf_name?: string | null;
  lines?: InvoiceLine[];
}
export interface InvoiceLine { position: number; description: string; quantity: string; unit_price_minor: string; line_total_minor: string }

export interface RowError { row: number; column: string | null; message: string }
export interface RowWarning { row: number; message: string }

export interface InvoicePreview {
  batch_id: string;
  type: "invoices";
  rows: number;
  can_commit: boolean;
  summary: { new_invoices: number; changes: number; unchanged: number; new_customers: number; errors: number; rejected_rows: number; warnings: number };
  new_invoices: Array<{ row: number; invoice_number: string; customer_name: string; contact_email: string | null; currency: string; total: string; issue_date: string | null; due_date: string | null; status: string }>;
  changes: Array<{ row: number; invoice_number: string; fields: Array<{ field: string; from: string | null; to: string | null }> }>;
  new_customers: string[];
  errors: RowError[];
  warnings: RowWarning[];
}

export interface PaymentPreview {
  batch_id: string;
  type: "payments";
  rows: number;
  can_commit: boolean;
  summary: { payments: number; errors: number; rejected_rows: number; warnings: number };
  payments: Array<{ row: number; invoice_number: string; kind: string; amount: string; currency: string; paid_on: string; reference: string | null }>;
  errors: RowError[];
  warnings: RowWarning[];
}

/** Milestone 4: priority list and reminder drafts. */
export interface PriorityClientRow {
  customer_id: string;
  customer_name: string;
  rank: number;
  reason: string;
  draft_id: string | null;
  invoices: Array<{ id: string; number: string; currency: string; exponent: number; balance_minor: string; due_date: string; days_late: number }>;
}
export interface DraftSnapshotInvoice {
  id: string; number: string; currency: string; exponent: number; total_minor: string; received_minor: string; credit_minor: string;
  balance_minor: string; due_date: string | null; days_late: number;
}
export interface Draft {
  id: string;
  customer_id: string;
  customer_name: string;
  /** M13: how this reminder goes. The recipient is the address (email) or the phone number (WhatsApp). */
  channel?: "email" | "whatsapp";
  recipient: string;
  subject: string;
  body: string;
  template_name: string;
  template_label: string;
  status: "draft" | "blocked" | "cancelled" | "approved" | "queued" | "sent" | "failed";
  /** WhatsApp's asynchronous status callback; null means only provider acceptance is known. */
  delivery_status?: "sent" | "delivered" | "read" | "failed" | null;
  block_reason: string | null;
  checks: { ok: boolean; problems: string[]; warnings?: string[] } | null;
  facts_snapshot: { invoices: DraftSnapshotInvoice[]; totals: Array<{ currency: string; exponent: number; balance_minor: string }>; recipient: { email: string; name: string | null; channel?: "email" | "whatsapp"; phone?: string } };
  created_at: string;
  updated_at: string;
  replaced_by?: string | null;
  /** M5: when it was sent, and when the current approval expires (null = no active approval) */
  sent_at?: string | null;
  approval_expires_at?: string | null;
  /** read-only: why today's facts would give a different draft (null = still current) */
  facts_changed?: string | null;
}

/** Milestone 6: replies, tasks, the daily job, audit log, team, activity, staff health. */
export type ReplyCategory = "payment_claimed" | "promise" | "more_time" | "dispute" | "missing_po" | "opt_out" | "question" | "other";
export const REPLY_LABEL: Record<ReplyCategory, string> = {
  payment_claimed: "Says they paid", promise: "Promised to pay", more_time: "Asked for more time", dispute: "Disputes the invoice",
  missing_po: "Needs a PO number", opt_out: "Asked to stop reminders", question: "Asked a question", other: "Something else",
};
export interface ReplyAction { invoice_id?: string; action: string; ok: boolean; message?: string }
export interface ClientReply {
  id: string; customer_id: string; customer_name: string; category: ReplyCategory; received_on: string; note: string | null;
  actions: ReplyAction[]; created_at: string; contact_email: string | null; invoice_numbers: string[];
}
export interface Task {
  id: string; kind: "needs_person" | "answer_reply" | string; note: string | null; due_date: string | null; created_at: string;
  customer_id: string | null; customer_name: string | null; invoice_id: string | null; invoice_number: string | null;
}
export interface DailySummary {
  today: string; evaluated: number; ready_clients: number; drafted: number; escalated: number;
  skipped_open: number; skipped_other: number; failed: number; payments_stale: boolean;
  /** later batches still running in the background */
  continuing?: boolean;
}
export interface DailyRun { id: string; trigger: "schedule" | "manual"; run_on: string; started_at: string; finished_at: string | null; summary: Partial<DailySummary> }
export interface AuditEvent {
  id: string; at: string; actor: string | null; actor_label: string; entity: string; entity_id: string | null; action: string;
  reason: string | null; before: unknown; after: unknown;
}
export interface TeamMember { user_id: string; email: string; role: "admin" | "member" | "viewer"; created_at: string }
export interface Activity {
  week: { sent: number; blocked: number; replies: number };
  paid_after_reminder: { reminded: number; paid: number };
  open_tasks: number;
  last_daily_run: { started_at: string; trigger: string; summary: Partial<DailySummary> } | null;
  /** D39: the latest recorded reply */
  latest_reply?: { customer_name: string; contact_email: string | null; invoice_numbers: string[] } | null;
}
export interface OpsRow {
  business_id: string; business_name: string; members: number; invoices: number; open_invoices: number; open_drafts: number;
  sent_7d: number; blocked_7d: number; failed_or_unknown_7d: number; failed_imports_7d: number; payments_fresh_on: string | null;
  sending_enabled: boolean; last_daily_run: string | null; last_daily_ok: boolean | null; job_failures_7d?: number;
}

/** Postgres timestamps come as "2026-11-27 01:30:04.12+00"; browsers need "T" and a "+00:00" offset. */
/** Where a To do item is handled: old payment data on the import page (for those who may import), everything else on the invoice. */
export const needsLink = (i: { id: string; next_step: string }, canWrite: boolean): string =>
  canWrite && i.next_step === "Import payments or confirm they are up to date" ? "/payments/import" : `/invoices/${i.id}`;
/** What a person does next with an open reminder. */
export const draftStep = (d: { status: string; block_reason?: string | null }): string =>
  d.status === "blocked" ? `Needs fixing: ${d.block_reason ?? "a check failed"}` : d.status === "approved" ? "Approved: press Send"
    : d.status === "queued" ? `Waiting: ${d.block_reason ?? "press Send again"}` : d.status === "failed" ? `Not sent: ${d.block_reason ?? "open it to see why"}` : "Ready to approve";
/** A date on its own ("2026-11-30") is read as noon UTC, so it stays the same day in almost every time zone. */
export const pgTime = (s: string): Date => new Date(/^\d{4}-\d\d-\d\d$/.test(s) ? `${s}T12:00:00Z` : s.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"));
