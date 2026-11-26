import { apiHeaders, env } from "./env";
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the NoChase API with the user's access token. Errors come back as { code, message, details }. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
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
    throw new ApiError(0, "network", "Can't reach the NoChase server right now. It may be waking up; try again in a moment.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, json?.code ?? "error", json?.message ?? `Request failed (${res.status})`, json?.details);
  }
  return json as T;
}

/** Wakes the free backend while the user signs in (REQ-OPS-001). Resolves to true when it answers. */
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
  user: { id: string; email: string | null };
  membership: { role: "admin" | "member" | "viewer" } | null;
  business: { id: string; name: string; time_zone: string; home_currency: string } | null;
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
  promise: { id: string; date: string; amount_minor: string | null; channel: string | null } | null;
  contact: { id: string; name: string | null; email: string | null; opted_out: boolean; opted_out_at: string | null } | null;
  timeline: Array<{ at: string; text: string; by: string | null; reason: string | null }>;
}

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
  recipient: string;
  subject: string;
  body: string;
  template_name: string;
  template_label: string;
  status: "draft" | "blocked" | "cancelled" | "approved" | "queued" | "sent" | "failed";
  block_reason: string | null;
  checks: { ok: boolean; problems: string[]; warnings?: string[] } | null;
  facts_snapshot: { invoices: DraftSnapshotInvoice[]; totals: Array<{ currency: string; exponent: number; balance_minor: string }>; recipient: { email: string; name: string | null } };
  created_at: string;
  updated_at: string;
  replaced_by?: string | null;
  /** M5: when it was sent, and when the current approval expires (null = no active approval) */
  sent_at?: string | null;
  approval_expires_at?: string | null;
  /** read-only: why today's facts would give a different draft (null = still current) */
  facts_changed?: string | null;
}
