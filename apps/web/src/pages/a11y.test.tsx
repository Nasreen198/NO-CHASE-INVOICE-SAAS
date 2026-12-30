/**
 * M1-T13: automated accessibility checks (axe-core, WCAG 2.x A/AA rules) on the Milestone 1 screens.
 * jsdom cannot measure colour contrast, so contrast is checked separately against the design tokens
 * (see milestone-01 validation report).
 */
import { fireEvent, waitFor, within, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 20_000 }); // a few tests render several full pages (several seconds under load)

const me = {
  user: { id: "u1", email: "dev-admin@example.com" },
  membership: { role: "admin" as const },
  business: { id: "b1", name: "Orbit Digital (test)", time_zone: "Europe/London", home_currency: "USD" },
};
const settings = {
  name: "Orbit Digital (test)", time_zone: "Europe/London", home_currency: "USD", reply_to_email: null,
  grace_days: 3, min_gap_days: 7, claim_check_days: 5, freshness_days: 3, escalation_after: 3,
  admin_only_approval: false, sending_enabled: false, whatsapp_auto_replies: true,
};

const outstanding = {
  today: "2026-11-23", home_currency: "USD", invoice_count: 3,
  currencies: [
    { currency: "USD", exponent: 2, total_minor: "965000", invoices: 6, buckets: {
      not_due: { total_minor: "200000", invoices: 2 }, d1_30: { total_minor: "765000", invoices: 4 }, d31_60: { total_minor: "0", invoices: 0 },
      d61_90: { total_minor: "0", invoices: 0 }, d90_plus: { total_minor: "0", invoices: 0 } } },
    { currency: "EUR", exponent: 2, total_minor: "980000", invoices: 1, buckets: {
      not_due: { total_minor: "0", invoices: 0 }, d1_30: { total_minor: "0", invoices: 0 }, d31_60: { total_minor: "0", invoices: 0 },
      d61_90: { total_minor: "0", invoices: 0 }, d90_plus: { total_minor: "980000", invoices: 1 } } },
  ],
};

const overview = {
  today: "2026-11-23", home_currency: "USD", status_counts: { overdue: 4, not_due: 2, on_hold: 1, paid: 3, draft_void: 1 },
  avg_days_late: 21, overdue_invoices: 5, received_from: "2026-08-26",
  status_items: { overdue: [{ id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics", currency: "USD", exponent: 2, amount_minor: "300000", status: "Partially paid: overdue", days_late: 23 }], not_due: [], on_hold: [], paid: [], draft_void: [] },
  received: [{ currency: "USD", exponent: 2, total_minor: "150000", days: [{ date: "2026-11-10", amount_minor: "50000" }, { date: "2026-11-23", amount_minor: "100000" }] }],
};

// 2026-12-08: GET /payments (synthetic)
const paymentsList = { total: 3, limit: 50, offset: 0,
  items: [
    { id: "p1", kind: "reversal", source: "csv", amount_minor: "3000", currency: "USD", currency_exponent: 2, paid_on: "2026-11-23", reference: "BOUNCE-4", created_at: "", invoice_id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_id: "c1", customer_name: "Harbor Logistics" },
    { id: "p2", kind: "payment", source: "sync", amount_minor: "125000", currency: "JPY", currency_exponent: 0, paid_on: "2026-11-20", reference: null, created_at: "", invoice_id: "22222222-2222-2222-2222-222222222222", invoice_number: "INV-016", customer_id: "c2", customer_name: "Sakura Works" },
    { id: "p3", kind: "payment", source: "manual", amount_minor: "100000", currency: "USD", currency_exponent: 2, paid_on: "2026-11-10", reference: "BANK-1", created_at: "", invoice_id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_id: "c1", customer_name: "Harbor Logistics" },
  ],
  totals: [
    { currency: "JPY", currency_exponent: 0, count: 1, payments_minor: "125000", reversals_minor: "0", credit_notes_minor: "0", credit_reversals_minor: "0", received_minor: "125000", credited_minor: "0" },
    { currency: "USD", currency_exponent: 2, count: 2, payments_minor: "100000", reversals_minor: "3000", credit_notes_minor: "0", credit_reversals_minor: "0", received_minor: "97000", credited_minor: "0" },
  ] };
const navCounts = { total_invoices: 2, open_invoices: 2, ready_clients: 1, drafts_open: 1, drafts_blocked: 1, payments_stale: true, payments_fresh_on: null };

const invoiceList = {
  total: 2,
  items: [
    { id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics", contact_email: "ap@harbor.example.com",
      currency: "USD", currency_exponent: 2, total_minor: "400000", paid_minor: "100000", credit_minor: "0", reversed_minor: "0", balance_minor: "300000",
      issue_date: "2026-10-01", due_date: "2026-10-31", po_number: null, lifecycle: "open", credit_reversed_minor: "0", status: { code: "partially_paid_overdue", label: "Partially paid: overdue", tone: "accent" }, reason: "No reason recorded", next_step: "Ready to chase: draft a reminder", review_date: "2026-11-23", needs_you_today: true, chase: { allowed: true, reason: "" }, position: "overdue", days_late: 23, active_holds: [] },
    { id: "22222222-2222-2222-2222-222222222222", invoice_number: "INV-016", customer_name: "Sakura Works", contact_email: null,
      currency: "JPY", currency_exponent: 0, total_minor: "125000", paid_minor: "0", credit_minor: "0", reversed_minor: "0", balance_minor: "125000",
      issue_date: "2026-10-10", due_date: "2026-11-09", po_number: null, lifecycle: "settled", credit_reversed_minor: "0", status: { code: "paid", label: "Paid", tone: "ok" }, reason: "Paid", next_step: "Nothing to do", review_date: null, needs_you_today: false, chase: { allowed: false, reason: "Not open (paid)" }, position: "overdue", days_late: 14, active_holds: [] },
  ],
};

const priority = {
  clients: [{ customer_id: "c1", customer_name: "Kite Studio", rank: 1, reason: "$850.00 across 2 invoices · 20 days late (oldest) · no reminder sent yet", draft_id: null,
    invoices: [{ id: "i1", number: "K-104", currency: "USD", exponent: 2, balance_minor: "60000", due_date: "2026-10-31", days_late: 20 }] }],
};
const draft = {
  id: "r1", customer_id: "c1", customer_name: "Kite Studio", recipient: "finance@kite.example.com", subject: "Payment reminder: K-104 (Orbit Digital)",
  body: "Hi Kite Studio team,\n\n- K-104: $600.00 due (due 31 Oct 2026)\n\nKind regards,\nOrbit Digital", template_name: "first", template_label: "First reminder",
  status: "blocked", block_reason: "The amount \"$650.00\" doesn't match the records",
  checks: { ok: false, problems: ["The amount \"$650.00\" doesn't match the records"], warnings: [] },
  facts_snapshot: { invoices: [{ id: "i1", number: "K-104", currency: "USD", exponent: 2, total_minor: "100000", received_minor: "40000", credit_minor: "0", balance_minor: "60000", due_date: "2026-10-31", days_late: 20 }],
    totals: [{ currency: "USD", exponent: 2, balance_minor: "60000" }], recipient: { email: "finance@kite.example.com", name: null } },
  created_at: "2026-11-23", updated_at: "2026-11-23",
};
// Phase B: POST /ai/invoice-draft answers (synthetic); `aiDraft.answer` is swapped per check
const aiDraft: { answer: unknown } = { answer: { available: false } };
// GET /clients (the new-invoice client list); empty unless a test fills it
let clientsByPath: unknown = { clients: [] };
const needsYou = {
  today: "2026-11-23", payments_fresh_on: "2026-11-23", count: 1,
  items: [{ id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics", next_step: "Ready to chase: draft a reminder", status: { label: "Partially paid: overdue" } }],
};
const detail = {
  ...invoiceList.items[0], customer_id: "c1", customer_name: "Harbor Logistics",
  holds: [{ id: "h1", type: "claimed_paid", reason: "Client says paid on 2026-11-20; reference UTR 1", until: "2026-11-27", created_at: "2026-11-20" }],
  dispute: { id: "d1", reason: "rate", note: "12 hours, not 14", created_at: "2026-11-21" },
  promise: null,
  contact: { id: "k1", name: "AP", email: "ap@harbor.example.com", opted_out: false, opted_out_at: null },
  timeline: [{ at: "2026-11-20T10:00:00", text: "Imported", by: null, reason: null }, { at: "2026-11-21T09:00:00", text: "Dispute opened: rate/hours", by: null, reason: null }],
};

// D77: what happened in the chosen period (synthetic)
const recent = { today: "2026-11-23", period: { key: "30d", from: "2026-10-25", to: "2026-11-23", days: 30, previous_from: "2026-09-25", previous_to: "2026-10-24" },
  counts: { payments: 2, reminders_sent: 4, replies: 1, invoices_added: 3 }, paid_after_reminder: { reminded: 4, paid: 1 },
  payments: [{ id: "p1", kind: "payment", amount_minor: "100000", currency: "USD", exponent: 2, paid_on: "2026-11-23", invoice_id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics" }],
  events: [{ id: "9", at: "2026-11-22 10:00:00+00", on: "2026-11-22", action: "hold_added", invoice_id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics" }] };
// Milestone 6 screens (synthetic)
const activity = { week: { sent: 3, blocked: 1, replies: 2 }, paid_after_reminder: { reminded: 4, paid: 1 }, open_tasks: 1,
  last_daily_run: { started_at: "2026-11-27 01:30:04+00", trigger: "schedule", summary: { drafted: 2, escalated: 1, skipped_open: 0, failed: 0, payments_stale: false } } };
const tasks = { tasks: [{ id: "t1", kind: "needs_person", note: "3 reminders sent with no reply or payment", due_date: "2026-11-27", created_at: "2026-11-27", customer_id: "c9", customer_name: "Nova Partners", invoice_id: null, invoice_number: null }] };
const replies = { responses: [{ id: "r1", customer_id: "c9", customer_name: "Nova Partners", category: "promise", received_on: "2026-11-26", note: "Half on Friday", actions: [{ action: "promise recorded", ok: true }], created_at: "2026-11-26", contact_email: "ap@kite.example.com", invoice_numbers: ["KS-1"] }] };
const audit = { events: [{ id: "1", at: "2026-11-27 09:00:00+00", actor: "u1", actor_label: "admin@example.com", entity: "customer", entity_id: "c1", action: "reply_recorded", reason: null, before: null, after: { category: "promise" } }] };
const team = { members: [{ user_id: "u1", email: "admin@example.com", role: "admin", created_at: "2026-11-01" }, { user_id: "u2", email: "ops@example.com", role: "member", created_at: "2026-11-02" }] };
const clientsList = { total: 2, limit: 100, offset: 0, clients: [
  { id: "c1", name: "Harbor Logistics", email: "ap@harbor.example.com", opted_out: false, owed: [{ currency: "GBP", exponent: 2, balance_minor: "420000", invoices: 1 }, { currency: "USD", exponent: 2, balance_minor: "25000", invoices: 1 }], open_invoices: 2, max_days_late: 54, last_reminder_at: "2026-11-20 10:00:00+00", last_reply_on: "2026-11-25", open_tasks: 1, open_reminder: "draft" },
  { id: "c2", name: "Acme Studio Ltd", email: null, opted_out: true, owed: [], open_invoices: 0, max_days_late: 0, last_reminder_at: null, last_reply_on: null, open_tasks: 0, open_reminder: null }] };
const clientDetail = { client: { id: "c1", name: "Harbor Logistics" }, today: "2026-11-27",
  contacts: [{ id: "k1", name: "AP team", email: "ap@harbor.example.com", phone_e164: null, is_billing: true, opted_out: false, opted_out_at: null, opted_out_reason: null }],
  owed: [{ currency: "GBP", exponent: 2, balance_minor: "420000", invoices: 1, max_days_late: 54 }],
  invoices: [{ id: "i2", invoice_number: "NC-1003", currency: "GBP", currency_exponent: 2, total_minor: "520000", balance_minor: "420000", issue_date: null, due_date: "2026-10-04", po_number: null, lifecycle: "open",
    status: { code: "overdue", label: "Overdue (54 days)", tone: "accent" }, reason: "Overdue", next_step: "Ready to chase", review_date: null, needs_you_today: true, chase: { allowed: true, reason: "" }, position: "overdue", days_late: 54, active_holds: [] }],
  reminders: [{ id: "r4", status: "sent", channel: "email", subject: "Payment reminder", recipient: "ap@harbor.example.com", created_at: "2026-11-20", sent_at: "2026-11-20", block_reason: null, invoice_numbers: ["NC-1003"], last_result: "sent" }],
  replies: [{ id: "x1", category: "promise", received_on: "2026-11-25", note: "Half on Friday", actions: [], invoice_numbers: ["NC-1003"] }],
  tasks: [{ id: "t1", kind: "answer_reply", note: "Reply to the client: Which bank?", due_date: "2026-11-27", created_at: "2026-11-27 09:00:00+00", done_at: null }] };
// M10: the business mailbox (sample data; nothing reaches Composio)
const mailConn = { available: true, connection: { provider: "gmail", mailbox_email: "billing@lumen.example.com", status: "connected", connected_at: "2026-11-30 09:00:00+00", last_event_at: null } };
const mailNew = { emails: [{ id: "mm1", customer_id: "c1", customer_name: "Acme Studio", from_email: "ap@acme.example.com", received_at: "2026-11-30 10:00:00+00", thread_id: "t1" }] };
const clientEmails = { state: "ok", mailbox_email: "billing@lumen.example.com", emails: [{ id: "g1", threadId: "t1", from: "AP Team <ap@acme.example.com>", to: "billing@lumen.example.com", subject: "Re: invoice NC-1003", date: "2026-11-29T10:00:00Z", preview: "We will pay on Friday." }] };
// M11: the accounting tool (sample data; nothing reaches Composio or Xero)
const booksConn = { available: ["xero"], connection: { provider: "xero", org_name: "Demo Company (Global)", status: "connected", connected_at: "2026-11-30 09:00:00+00" },
  runs: [{ id: "s2", provider: "xero", trigger: "manual", status: "partial", started_at: "2026-11-30 10:00:00+00", finished_at: "2026-11-30 10:00:05+00", customers_added: 2, invoices_added: 3, invoices_updated: 1, invoices_voided: 0, payments_recorded: 2,
    problems: [{ kind: "invoice", ref: "1041", reason: "No currency" }], error: null },
    { id: "s1", provider: "xero", trigger: "daily", status: "failed", started_at: "2026-11-29 01:30:00+00", finished_at: null, customers_added: 0, invoices_added: 0, invoices_updated: 0, invoices_voided: 0, payments_recorded: 0, problems: [], error: "Xero answered 500" }] };
// M12: pushing approved payments to Xero (sample data; nothing reaches Composio or Xero)
const pushItem = (over: Record<string, unknown>) => ({ id: "p1", status: "waiting_approval", marker: "NoChase P-AB12CD34", invoice_number: "INV-0027", customer_name: "Ridgeway University",
  amount: "400.00", currency: "USD", paid_on: "2026-12-01", reference: null, xero_seen: { amount_due: "1000.00" }, prepared_by: "someone-else", approved_by: null, sends: 0,
  next_attempt_at: null, xero_payment_id: null, possible_match_in_xero: null, last_error: null, ...over });
const pushList = { available: true, counts: {}, items: [pushItem({}),
  pushItem({ id: "p2", status: "unknown", invoice_number: "INV-0028", sends: 1, next_attempt_at: "2026-12-10 10:05:00+00", last_error: "No clear answer from Xero; checking before anything else" }),
  pushItem({ id: "p3", status: "blocked", invoice_number: "INV-0029", possible_match_in_xero: "x-1", last_error: "Xero may already have this payment (same amount and date)" }),
  pushItem({ id: "p4", status: "sent", invoice_number: "INV-0030", sends: 1, xero_payment_id: "x-2" })] };
const pushCands = { candidates: [{ payment_id: "pay-9", invoice_id: "i9", invoice_number: "INV-0031", customer_name: "Ridgeway University", amount: "120.00", currency: "USD", paid_on: "2026-12-02", reference: "BACS 991", source: "manual", balance: "880.00" }] };
// M14: invoices made in NoChase, created in Xero as drafts (sample data)
const salePush = (over: Record<string, unknown> = {}) => ({ id: "s-1", status: "waiting_approval", invoice_id: "i-1", invoice_number: "NC-1007", customer_name: "Cedar & Co", currency: "USD", total: "3.28", expected_xero_total: "3.27", rounding_differs: true,
  contact_mode: "create", prepared_by: "someone-else", approved_by: null, sends: 0, next_attempt_at: null, xero_invoice_id: null, xero_status: null, xero_total: null, total_differs: false, possible_match_in_xero: null, last_error: null, calls: [],
  content: { reference: "PO-77", issue_date: "2026-12-01", due_date: "2026-12-31", subtotal: "3.03", tax: "0.25", tax_rate: "8.25", tax_name: "Tax on Sales", account_code: "200", account_name: "Sales",
    lines: [{ description: "Design", quantity: "3", unit_price: "1.01", line_total: "3.03" }], contact: { name: "Cedar & Co", email: "ap@cedar.example.com", address: "1 Quay St" } }, ...over });
const sales: { list: { available: boolean; ready: boolean; items: unknown[] }; settings: Record<string, unknown> } = { list: { available: false, ready: false, items: [] }, settings: { available: false } };
const salesOff = () => { sales.list = { available: false, ready: false, items: [] }; sales.settings = { available: false }; };
const salesOptions = { accounts: [{ code: "200", name: "Sales" }], tax_rates: [{ type: "OUTPUT", name: "Tax on Sales", rate: "8.25" }, { type: "NONE", name: "Tax Exempt", rate: "0" }] };
const imported = { invoices: [{ id: "i1", invoice_number: "INV-0027", customer_name: "Ridgeway University", currency: "USD", total: "1250.50", balance: "250.50", issue_date: "2026-11-01", due_date: "2026-12-09", status: "open", provider: "xero" }] };
const importedContacts = { contacts: [{ id: "c1", name: "Ridgeway University", provider: "xero", billing_email: "ap@ridgeway.example.com", invoices: 1 }] };
vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ session: {}, me, loading: false, error: null, authError: null, clearAuthError: vi.fn(), refreshMe: vi.fn(), signOut: vi.fn() }),
}));
const simulator = { simulation: true, phones: [{ contact_id: "ct1", contact_name: "Asha", customer_id: "c1", customer_name: "Nova Studios", phone: "+919000000001", opted_out: false, messages: [
  { id: "m1", direction: "to_client", body: "Reminder: INV-1 is overdue.", options: [{ id: "nc1.pay.r1", title: "I will pay" }, { id: "nc1.more.r1", title: "More options" }], at: "2026-12-16T10:00:00Z" },
  { id: "m2", direction: "from_client", body: "I will pay", options: [], at: "2026-12-16T10:01:00Z" },
  { id: "m3", direction: "from_client", body: "hello", options: [], at: "2026-12-16T10:02:00Z" }] }] };
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  warmUp: vi.fn(async () => true),
  api: vi.fn(async (path: string) => (path === "/whatsapp/simulator" ? simulator : path === "/whatsapp/simulator/messages" ? { ok: true } : path.endsWith("/match") ? { number: "NC-1008", status: "DRAFT", contact_name: "Zed Ltd", same_contact: false, total: "3.28", currency: "USD", date: "2026-12-01", due_date: "2026-12-31" } : path.startsWith("/accounting/push/invoices") ? sales.list : path === "/accounting/push/invoice-settings/options" ? salesOptions : path === "/accounting/push/invoice-settings" ? sales.settings : path === "/accounting/push" ? pushList : path === "/accounting/push/candidates" ? pushCands : path === "/accounting/imported/invoices" ? imported
    : path === "/accounting/imported/contacts" ? importedContacts : path === "/ai/invoice-draft" ? aiDraft.answer : path === "/features" ? { ai_invoice: true } : path === "/businesses" ? { id: "b1" } : path === "/services" ? { services: [{ id: "s1", name: "Support" }, { id: "s2", name: "Website design" }] } : path === "/accounting/connection" ? booksConn : path === "/mail/connection" ? mailConn : path === "/mail/new" ? mailNew : path === "/clients" ? clientsByPath : path === "/invoices" ? { id: "new-1" } : /^\/clients\/[^/]+\/emails$/.test(path) ? clientEmails
    : path === "/nav-counts" ? navCounts : path === "/settings" ? settings : path.endsWith("/detail") ? detail : path.startsWith("/payments?") ? paymentsList : path.startsWith("/invoices") ? invoiceList
    : path === "/dashboard/outstanding" ? outstanding : path.startsWith("/dashboard/overview") ? overview : path.startsWith("/dashboard/recent") ? recent : path === "/needs-you-today" ? needsYou : path === "/priority" ? priority
    : path.startsWith("/clients/overview") ? clientsList : path.startsWith("/clients/") ? clientDetail : path === "/dashboard/activity" ? activity : path === "/tasks" ? tasks : path.startsWith("/responses") ? replies : path.startsWith("/audit") ? audit : path === "/team" ? team
    : path === "/reminders" ? { open: [draft], recent: [] } : path.startsWith("/reminders/") ? draft : me)),
}));

const { Login } = await import("./Login");
const { Signup } = await import("./Signup");
const { Onboarding } = await import("./Onboarding");
const { Dashboard } = await import("./Dashboard");
const { SettingsArea } = await import("./Settings");
const { AppShell } = await import("../components/AppShell");
const { Invoices } = await import("./Invoices");
const { Payments } = await import("./Payments");
const { Import } = await import("./Import");
const { InvoiceDetail } = await import("./InvoiceDetail");
const { Priority } = await import("./Priority");
const { Drafts, DraftReview } = await import("./Drafts");
const { Replies } = await import("./Replies");
const { WhatsAppSimulator } = await import("./WhatsAppSimulator");
const { Audit } = await import("./Audit");
const { Team } = await import("./Team");
const { Clients, ClientDetail } = await import("./Clients");
const { InvoiceForm } = await import("./InvoiceForm");

async function violations(container: HTMLElement) {
  const r = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: false } }, // not measurable in jsdom
  });
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

function inShell(page: React.ReactNode, at = "/") {
  return (
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={page} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("M1-T13 accessibility (axe-core)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("login page has no violations", async () => {
    const { container } = render(<MemoryRouter><Login /></MemoryRouter>);
    expect(within(container).getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(await violations(container)).toEqual([]);
  });

  it("signup page has no violations", async () => {
    const { container } = render(<MemoryRouter><Signup /></MemoryRouter>);
    expect(within(container).getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(await violations(container)).toEqual([]);
  });

  it("onboarding page has no violations", async () => {
    const { container, unmount } = render(<Onboarding />);
    expect(await violations(container)).toEqual([]);
    unmount();
  });

  it("Phase B: onboarding sends the contact number as phone_e164, and the number is required", async () => {
    const { api } = await import("../lib/api");
    const view = render(<Onboarding />);
    const q = within(view.container);
    fireEvent.change(q.getByLabelText("Business name"), { target: { value: "Orbit Digital (test)" } });
    fireEvent.change(q.getByLabelText("Country code"), { target: { value: "IN" } });
    fireEvent.change(q.getByLabelText("Contact number"), { target: { value: "98765 43210" } });
    fireEvent.click(q.getByRole("button", { name: "Create business" }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/businesses", expect.objectContaining({ body: expect.objectContaining({ phone_e164: "+919876543210" }) })));
    view.unmount();
    vi.mocked(api).mockClear();
    const empty = render(<Onboarding />);
    const e = within(empty.container);
    expect(e.getByLabelText("Contact number")).toBeRequired();
    fireEvent.change(e.getByLabelText("Business name"), { target: { value: "Orbit Digital (test)" } });
    fireEvent.submit(e.getByRole("button", { name: "Create business" }).closest("form")!);
    expect(await e.findByText(/Add a contact number/)).toBeInTheDocument();
    expect(vi.mocked(api).mock.calls.find(([p]) => p === "/businesses")).toBeUndefined();
    empty.unmount();
  });

  it("dashboard inside the app shell has no violations (with real figures)", async () => {
    const { container, findByText, findAllByText, unmount } = render(inShell(<Dashboard />));
    await findByText(/Cash in/);
    await findAllByText("Kite Studio"); // in Who to remind next and in Approvals waiting (D77)
    await findByText("Recent activity");
    expect(await violations(container)).toEqual([]);
    unmount(); // the dashboard now lists INV-007 and Kite Studio too: keep it out of the later pages' checks
  });

  // 2026-12-08: Owed by age as four groups that open their invoices; reminders sent instead of "paid after a reminder"
  it("dashboard: receivables health groups show amount, count and share, and link to Invoices by age", async () => {
    const { container, findByRole, unmount } = render(inShell(<Dashboard />));
    const q = within(container);
    const groups = within(await findByRole("list", { name: /Receivables health/ })).getAllByRole("link");
    expect(groups.map((a) => a.getAttribute("href"))).toEqual(["/invoices?age=not_due", "/invoices?age=d1_30", "/invoices?age=d31_60", "/invoices?age=d60_plus"]);
    // USD only (no rates in this fixture): 2,000.00 not due on 2 invoices, 7,650.00 1–30 days on 4
    expect(groups[0]!.textContent).toMatch(/Not due yet\$2,000\.002 invoices · 21% of the total/);
    expect(groups[1]!.textContent).toMatch(/1–30 days overdue\$7,650\.004 invoices · 79% of the total/);
    expect(groups[3]!.textContent).toMatch(/60\+ days overdue\$0\.000 invoices/);
    // each has a tooltip with the meaning, tied to the link
    expect(document.getElementById(groups[1]!.getAttribute("aria-describedby")!)!.textContent).toMatch(/The due date passed 1 to 30 days ago/);
    expect(q.getByText(/USD only\. Pick another currency above/)).toBeTruthy();
    // the key figures: reminders sent (no percentage), and where each opens
    const reminders = q.getByRole("link", { name: /Reminders accepted/ });
    expect(reminders.getAttribute("href")).toBe("/approvals");
    expect(reminders.textContent).toMatch(/Reminders accepted4last 30 days/);
    expect(q.queryByText(/Paid after a reminder/)).toBeNull();
    expect(q.getByRole("link", { name: /Average days late/ }).getAttribute("href")).toBe("/invoices?view=overdue");
    expect(q.getByRole("link", { name: /Promised this week/ }).getAttribute("href")).toBe("/invoices?view=promised");
    expect(q.queryByText("Insights")).toBeNull();
    // the invoice status donut is gone (D: 2026-12-09); its lists stay on the Invoices page
    expect(q.queryByText("Invoice status")).toBeNull();
    unmount();
  });

  it("dashboard: the follow-up workspace opens each queue, and priority follow-ups filter by draft", async () => {
    const { container, findByRole, unmount } = render(inShell(<Dashboard />));
    try {
      const q = within(container);
      const queues = await findByRole("group", { name: "Follow-up queues" });
      const tile = (name: RegExp) => within(queues).getByRole("button", { name });
      // the first queue with something in it opens: one draft, blocked, so "Fix" goes to the draft
      await waitFor(() => expect(tile(/Approvals/).getAttribute("aria-pressed")).toBe("true"));
      const list = () => within(document.getElementById("work-list")!);
      expect((await list().findByRole("link", { name: "Fix the reminder to Kite Studio" })).getAttribute("href")).toBe("/approvals/r1");
      expect(tile(/Approvals/).textContent).toMatch(/1 need fixing/);
      // Replies: the new client email (opens the client) and the recorded reply
      fireEvent.click(tile(/Replies/));
      expect(tile(/Replies/).getAttribute("aria-pressed")).toBe("true");
      await waitFor(() => expect(list().getByText("Acme Studio")).toBeTruthy());
      expect(list().getByRole("link", { name: /Read and record/ }).getAttribute("href")).toBe("/clients/c1");
      expect(list().getByText(/Recently recorded/)).toBeTruthy();
      // To do: the item that needs a person, and the task list
      fireEvent.click(tile(/To do/));
      expect((await list().findByRole("link", { name: /Ready to chase: draft a reminder/ })).getAttribute("href")).toBe("/invoices/11111111-1111-1111-1111-111111111111");
      await waitFor(() => expect(list().getByText(/3 reminders sent with no reply or payment/)).toBeTruthy());
      // Promises: none in this fixture
      fireEvent.click(tile(/Promises/));
      expect(list().getByText("No promises need you.")).toBeTruthy();
      // priority follow-ups: the API's reason without the amount and days it repeats, and Remind (drafts for approval)
      const pr = q.getByRole("heading", { name: "Priority follow-ups" }).closest("section, div")!.parentElement!;
      expect(within(pr).getByText("no reminder sent yet")).toBeTruthy();
      expect(within(pr).getByRole("button", { name: /Remind Kite Studio/ })).toBeTruthy();
      fireEvent.click(within(pr).getByRole("button", { name: /Reminder waiting/ }));
      expect(within(pr).getByText("Nothing in this view")).toBeTruthy();
      fireEvent.click(within(pr).getByRole("button", { name: /No reminder yet/ }));
      expect(within(pr).getByText("Kite Studio")).toBeTruthy();
      expect(await violations(container)).toEqual([]);
    } finally {
      unmount();
    }
  });

  it("dashboard: Expected weeks list their promises and invoices", async () => {
    const v = overview as Record<string, unknown>;
    v.coming_in = { currency: "USD", exponent: 2, approximate: false, promised_this_week_minor: "50000", promised_clients: 1, not_converted: [],
      weeks: [
        { from: "2026-11-23", promised_minor: "50000", due_minor: "0", items: [{ kind: "promise", on: "2026-11-25", invoice_id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics", currency: "USD", exponent: 2, amount_minor: "50000", counted: true }] },
        { from: "2026-11-30", promised_minor: "0", due_minor: "0", items: [{ kind: "due", on: "2026-12-02", invoice_id: "33333333-3333-3333-3333-333333333333", invoice_number: "CH-1", customer_name: "Alpen AG", currency: "CHF", exponent: 2, amount_minor: "70000", counted: false }] },
        { from: "2026-12-07", promised_minor: "0", due_minor: "0", items: [] },
        { from: "2026-12-14", promised_minor: "0", due_minor: "0", items: [] },
      ] };
    const { container, findByRole, unmount } = render(inShell(<Dashboard />));
    try {
      const q = within(container);
      // the Promised card opens the next four weeks
      fireEvent.click(await findByRole("button", { name: /Next 4 weeks/ }));
      fireEvent.click(await findByRole("button", { name: /This week:/ }));
      const box = q.getByText(/^This week/, { selector: "h3" }).parentElement!;
      expect(within(box).getByRole("link", { name: /Harbor Logistics INV-007 · promised for/ }).getAttribute("href")).toBe("/invoices/11111111-1111-1111-1111-111111111111");
      fireEvent.click(q.getAllByRole("button", { name: /From .*:/ })[0]!);
      expect(q.getByText(/no rate: not in the total/)).toBeTruthy();
      expect(await violations(container)).toEqual([]);
    } finally {
      unmount();
      delete v.coming_in;
    }
  });

  // M8 (D59): the Settings area, one section at a time.
  const atSettings = (section: string) => (
    <MemoryRouter initialEntries={[`/settings/${section}`]}>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="settings/:section" element={<SettingsArea />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
  it("settings: business section inside the app shell has no violations", async () => {
    const { container, findByLabelText } = render(atSettings("business"));
    await findByLabelText("Home currency");
    // The page has ~700 dropdown options (all time zones and currencies), so one scan takes a few seconds.
    expect(await violations(container)).toEqual([]);
  }, 30_000);

  it("settings: reminder rules, sending, appearance, security and integrations have no violations", async () => {
    for (const [section, text] of [["rules", "Promise grace (days)"], ["sending", "Sending (kill switch)"], ["appearance", "Theme"], ["security", "Change password"], ["integrations", "Business mailbox: Gmail"], ["business", "Business profile"]] as const) {
      const { container, findAllByText, unmount } = render(atSettings(section));
      await findAllByText(text);
      expect(await violations(container), section).toEqual([]);
      unmount();
    }
  }, 30_000);

  it("settings: the Sending panel has the automatic WhatsApp replies switch (D82); an Admin turns it off, and it says what stays", async () => {
    const { api } = await import("../lib/api");
    const view = render(atSettings("sending"));
    await view.findByText("Automatic WhatsApp replies");
    expect(view.container.textContent).toMatch(/The confirmation of a STOP is always sent/);
    expect(within(view.container).getByText("On")).toBeTruthy();
    vi.mocked(api).mockClear();
    fireEvent.click(within(view.container).getByRole("button", { name: "Turn automatic replies off" }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/settings", expect.objectContaining({ method: "PATCH", body: { whatsapp_auto_replies: false } })));
    view.unmount();
  });

  it("settings: an Admin turns WhatsApp simulation on from the Sending panel, which says what stays real", async () => {
    const { api } = await import("../lib/api");
    const view = render(atSettings("sending"));
    await view.findByText("WhatsApp simulation mode");
    expect(view.container.textContent).toMatch(/Emails are not simulated/);
    vi.mocked(api).mockClear();
    fireEvent.click(within(view.container).getByRole("button", { name: "Turn simulation on" }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/settings", expect.objectContaining({ method: "PATCH", body: { whatsapp_simulation: true } })));
    view.unmount();
  });

  it("the WhatsApp simulator says nothing is sent, has no violations, and a button and a text go to the simulator only", async () => {
    const { api } = await import("../lib/api");
    const view = render(inShell(<WhatsAppSimulator />, "/whatsapp-simulator"));
    const q = within(view.container);
    await q.findByText("Nothing here is sent to WhatsApp.");
    expect(await violations(view.container)).toEqual([]);
    // the chat plays in order: the business types, the reminder arrives first, then the client's answers
    expect(await q.findByLabelText("Orbit Digital (test) is typing")).toBeTruthy();
    await q.findByText("hello", undefined, { timeout: 6000 });
    expect(q.getAllByText("In reply to:")).toHaveLength(1); // the tap quotes the reminder it answered; the typed "hello" quotes nothing
    fireEvent.click(q.getByRole("button", { name: "Reply options" }));
    expect(await violations(view.container)).toEqual([]);
    fireEvent.click(q.getByRole("radio", { name: "I will pay" }));
    fireEvent.click(q.getByRole("button", { name: "Send reply" }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/whatsapp/simulator/messages", { method: "POST", body: { contact_id: "ct1", option: "nc1.pay.r1" } }));
    const box = q.getByRole("textbox", { name: "Write as the client" });
    await vi.waitFor(() => expect(q.queryByRole("dialog", { name: "Reply options" })).toBeNull());
    expect(q.getByText("sending…")).toBeTruthy(); // the client's tap shows at once, then the business "types"
    await vi.waitFor(() => expect(q.queryByText("sending…")).toBeNull(), { timeout: 4000 });
    fireEvent.change(box, { target: { value: " 20 December " } });
    fireEvent.click(q.getByRole("button", { name: "Send" }));
    await vi.waitFor(() => expect(api).toHaveBeenCalledWith("/whatsapp/simulator/messages", { method: "POST", body: { contact_id: "ct1", text: "20 December" } }));
    view.unmount();
  }, 30_000);

  it("settings: the notification sound can be turned off and previewed; a browser that can't play says so", async () => {
    localStorage.removeItem("nochase-sound");
    const v = render(atSettings("appearance"));
    const q = within(v.container);
    const box = await q.findByRole("checkbox", { name: "Play a sound" });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(q.getByRole("button", { name: "Play a preview" }));
    expect((await q.findByRole("status")).textContent).toMatch(/This browser can't play sounds. The bell still shows everything new./); // jsdom has no Web Audio
    fireEvent.click(box);
    expect(localStorage.getItem("nochase-sound")).toBe("off");
    expect((q.getByRole("button", { name: "Play a preview" }) as HTMLButtonElement).disabled).toBe(true);
    expect(await violations(v.container)).toEqual([]);
    v.unmount();
    localStorage.removeItem("nochase-sound");
  });

  // Top-menu redesign (2026-12-09): the menu is a bar across the top; Follow-up opens as a short list; Settings is in the
  // account menu, with the theme and Log out; the Activity log is only inside Settings
  it("top menu: links, Follow-up list, the lit entry, and the account menu", async () => {
    const at = (path: string) => render(inShell(<p>page</p>, path));
    const one = at("/priority");
    const q = within(one.container);
    const nav = q.getByRole("navigation", { name: "Main navigation" });
    const names = () => within(nav).getAllByRole("link").map((a) => a.textContent!.replace(/\(.*\)/, "").trim());
    expect(names()).toEqual(["Dashboard", "Invoices", "Clients", "Payments", "Xero"]);
    expect(within(nav).queryByText(/^Import|Activity|Audit|Reports/)).toBeNull();
    const follow = within(nav).getByRole("button", { name: /^Follow-up/ });
    expect(follow.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(follow);
    expect(names()).toEqual(["Dashboard", "Invoices", "Clients", "Priority Queue", "Approvals", "Replies", "Promises", "Payments", "Xero"]);
    expect(within(nav).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent!.replace(/\(.*\)/, "").trim())).toEqual(["Priority Queue"]);
    // the account menu: the theme, Settings and Log out
    fireEvent.click(q.getByRole("button", { name: /^Your account/ }));
    const card = q.getByRole("dialog", { name: "Your account" });
    expect(within(card).getByRole("group", { name: "Colour theme" })).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
    // the Activity log is only inside Settings (Nasreen, 2026-12-09)
    expect(within(card).queryByRole("link", { name: "Activity log" })).toBeNull();
    expect(within(card).getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(await violations(one.container)).toEqual([]);
    one.unmount();
    for (const [path, name] of [["/integrations/xero", "Xero"], ["/invoices/abc", "Invoices"], ["/payments", "Payments"], ["/payments/import", "Payments"], ["/", "Dashboard"], ["/settings/business", null]] as const) {
      const v = at(path);
      const n = within(v.container).getByRole("navigation", { name: "Main navigation" });
      expect(within(n).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent!.replace(/\(.*\)/, "").trim()), path).toEqual(name ? [name] : []);
      v.unmount();
    }
  });

  it("Activity log (was Audit log) is a Settings section; the old address keeps its filters", async () => {
    const v = render(atSettings("audit?customer=c1"));
    const q = within(v.container);
    await q.findByText("Client reply recorded");
    expect(q.getByRole("heading", { level: 2, name: /Activity log/ })).toBeTruthy();
    expect(q.getByText(/Showing one client only/)).toBeTruthy();
    const sections = q.getByRole("navigation", { name: "Settings sections" });
    expect(within(sections).getByRole("link", { name: /Activity log/ }).getAttribute("aria-current")).toBe("page");
    expect(v.container.textContent).not.toMatch(/Audit log/);
    expect(await violations(v.container)).toEqual([]);
    v.unmount();
  });

  it("back from the accounting sign-in (Settings > Integrations?accounting=back) opens the Xero page", async () => {
    const v = render(
      <MemoryRouter initialEntries={["/settings/integrations?accounting=back"]}>
        <Routes>
          <Route path="settings/:section" element={<SettingsArea />} />
          <Route path="integrations/xero" element={<p>the xero page</p>} />
        </Routes>
      </MemoryRouter>);
    expect(await within(v.container).findByText("the xero page")).toBeTruthy();
    v.unmount();
  });

  it("menu on phones and tablets: hidden until the menu button opens it as a drawer; Esc closes it", async () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("max-width: 1023px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      const v = render(inShell(<p>page</p>));
      const q = within(v.container);
      expect(q.queryByRole("dialog", { name: "Main navigation" })).toBeNull();
      expect(q.queryByRole("complementary", { name: "Main navigation" })).toBeNull();
      const button = q.getByRole("button", { name: "Open the menu" });
      expect(button.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(button);
      const drawer = q.getByRole("dialog", { name: "Main navigation" });
      expect(within(drawer).getByRole("link", { name: /Priority Queue/ })).toBeTruthy();
      expect(within(drawer).getByRole("group", { name: "Colour theme" })).toBeTruthy();
      expect(within(drawer).getByRole("button", { name: "Log out" })).toBeTruthy();
      expect(within(drawer).getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings");
      expect(q.queryByRole("navigation", { name: "Main navigation" })).toBeNull(); // no top bar links
      expect(await violations(v.container)).toEqual([]);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(q.queryByRole("dialog", { name: "Main navigation" })).toBeNull();
      v.unmount();
    } finally {
      window.matchMedia = mm;
    }
  });

  // M8-T10 (CHG-20): converted totals, per-currency chips, rates line; and the fallback when rates are stale.
  it("M8-T10: dashboard shows the converted total, each currency's own amount and the rates line", async () => {
    const o = outstanding as Record<string, unknown>;
    const v = overview as Record<string, unknown>;
    o.converted = { available: true, home_currency: "USD", exponent: 2, rates_as_of: "2026-11-23", source: "test", source_url: "https://www.exchangerate-api.com",
      total_minor: "2030000", invoices: 7, not_converted: [], buckets: { not_due: "200000", d1_30: "1830000", d31_60: "0", d61_90: "0", d90_plus: "0" } };
    v.received_converted = { available: true, home_currency: "USD", exponent: 2, rates_as_of: "2026-11-23", source: "test", source_url: "https://www.exchangerate-api.com",
      total_minor: "150000", days: [{ date: "2026-11-10", amount_minor: "50000" }, { date: "2026-11-23", amount_minor: "100000" }], not_converted: ["CHF"] };
    try {
      const { container, findAllByText, unmount } = render(inShell(<Dashboard />));
      const q = within(container);
      await findAllByText(/\u2248 \$20,300\.00/);
      expect(q.getByRole("list", { name: "Outstanding in each currency" }).textContent).toMatch(/\$9,650\.00.*\u20ac9,800\.00/);
      expect(q.getByText(/Invoices in other currencies are converted at Exchange Rate API rates of/).textContent).toMatch(/Not converted \(no rate\), so not in these totals: CHF/);
      expect(q.getByText(/Total outstanding, in USD \(converted\)/)).toBeTruthy();
      expect(q.queryByRole("group", { name: /Currency for the key figures/ })).toBeNull(); // no currency switch
      expect(await violations(container)).toEqual([]);
      unmount();
    } finally {
      delete o.converted;
      delete v.received_converted;
    }
  });

  it("M8-T10: with stale rates the dashboard falls back to one currency at a time and says why", async () => {
    const o = outstanding as Record<string, unknown>;
    o.converted = { available: false, reason: "stale_rates", rates_as_of: "2026-11-10" };
    try {
      const { container, findByText, unmount } = render(inShell(<Dashboard />));
      await findByText(/Exchange rates are out of date \(last 2026-11-10\)/);
      expect(within(container).getByRole("group", { name: /Currency for the key figures/ })).toBeTruthy();
      unmount();
    } finally {
      delete o.converted;
    }
  });

  // M9-T12: the new-invoice form (lines, tax, totals) passes the accessibility checks.
  it("M9-T12: the new-invoice form has no violations and shows live totals", async () => {
    const { container, findByLabelText, unmount } = render(
      <MemoryRouter initialEntries={["/invoices/new"]}><Routes><Route element={<AppShell />}><Route path="invoices/new" element={<InvoiceForm />} /></Route></Routes></MemoryRouter>);
    const q = within(container);
    await findByLabelText("Item 1: Description");
    // suggestions: your services, then the common ones (D74); anything else can be typed (products too)
    await waitFor(() => expect(container.querySelector('#inv-items option[value="Website design"]')).toBeTruthy());
    expect(container.querySelector('#inv-items option[value="Logo design"]')).toBeTruthy();
    expect(q.getByLabelText("Item 1: Description").getAttribute("placeholder")).toBe("Select an item or enter a description");
    expect(q.getByLabelText("Item 1: Quantity")).toBeTruthy();
    expect(q.getByLabelText("Item 1: Unit price")).toBeTruthy();
    expect(q.getByRole("heading", { name: "3. Items & services" })).toBeTruthy();
    expect(q.getByText(/No bank, card or UPI details/)).toBeTruthy();
    // live totals: 2.5 x 2,000.00 + 18% (V9-W6)
    const type = (label: string, v: string) => fireEvent.change(q.getByLabelText(label), { target: { value: v } });
    type("Item 1: Description", "Support");
    type("Item 1: Quantity", "2.5");
    type("Item 1: Unit price", "2000.00");
    type("Tax rate (%)", "18");
    // the totals box and the live preview (Phase B) both show it
    expect((await q.findAllByText(/5,900\.00/)).length).toBe(2);
    expect(q.getByRole("complementary", { name: "Invoice preview" })).toBeTruthy();
    expect(q.getAllByText(/2\.5 × \$2,000\.00/).length).toBe(2); // quantity × unit price, on the line and in the preview
    expect(q.getAllByText(/900\.00/).length).toBeGreaterThan(0);
    // a wrong price: an inline message under the line once you leave the box
    type("Item 1: Unit price", "2000.123");
    fireEvent.blur(q.getByLabelText("Item 1: Unit price"));
    expect(document.getElementById(`${q.getByLabelText("Item 1: Unit price").id}-err`)!.textContent).toBe("Item 1: enter a price with up to 2 decimals for USD.");
    expect(q.getByLabelText("Item 1: Unit price").getAttribute("aria-invalid")).toBe("true");
    // + Add line item adds a row; the remove button takes it out again
    fireEvent.click(q.getByRole("button", { name: /Add line item/ }));
    expect(q.getByLabelText("Item 2: Description")).toBeTruthy();
    fireEvent.click(q.getByRole("button", { name: "Remove item 2" }));
    expect(q.queryByLabelText("Item 2: Description")).toBeNull();
    expect((q.getByLabelText("Item 1: Description") as HTMLInputElement).value).toBe("Support");
    // Before you save: each open item is a button that jumps to the field to fix; saving with problems saves nothing
    const list = q.getByRole("list", { name: "Before you save" });
    fireEvent.click(within(list).getByRole("button", { name: /Fix: Items/ }));
    expect(document.activeElement).toBe(q.getByLabelText("Item 1: Unit price"));
    fireEvent.click(q.getByRole("button", { name: /Save invoice draft/ }));
    expect(q.getByText(/things? to fix before saving/)).toBeTruthy();
    const { api } = await import("../lib/api");
    expect(vi.mocked(api).mock.calls.some(([p, init]) => p === "/invoices" && init?.method === "POST")).toBe(false);
    expect(q.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe("/invoices");
    expect(q.queryByText(/WhatsApp/)).toBeNull();
    expect(await violations(container)).toEqual([]);
    unmount();
  }, 30_000);

  it("new invoice: the client list is searchable and shows the saved details; a complete new client saves the draft", async () => {
    const { api } = await import("../lib/api");
    const before = clientsByPath;
    clientsByPath = { clients: [{ id: "c1", name: "Harbor Logistics", email: "ap@harbor.example.com" }, { id: "c2", name: "Kite Studio", email: "finance@kite.example.com" }] };
    const view = render(
      <MemoryRouter initialEntries={["/invoices/new"]}><Routes><Route element={<AppShell />}><Route path="invoices/new" element={<InvoiceForm />} /><Route path="invoices/:id" element={<p>saved page</p>} /></Route></Routes></MemoryRouter>);
    try {
      const q = within(view.container);
      const box = await q.findByRole("combobox", { name: /Client/ });
      fireEvent.focus(box);
      fireEvent.change(box, { target: { value: "kite" } });
      const options = within(q.getByRole("listbox", { name: "Clients" })).getAllByRole("option");
      expect(options.map((o) => o.textContent)).toEqual(["Kite Studiofinance@kite.example.com"]);
      fireEvent.keyDown(box, { key: "Enter" });
      expect((box as HTMLInputElement).value).toBe("Kite Studio");
      // the saved details come from the client record (GET /clients/:id)
      expect(await q.findByText("ap@harbor.example.com")).toBeTruthy();
      expect(q.getByText("AP team")).toBeTruthy();
      expect(q.getByRole("link", { name: "Edit on the client page" }).getAttribute("href")).toBe("/clients/c2");
      // a new client: required fields say so inline after a save attempt, then the draft saves
      fireEvent.click(q.getByRole("radio", { name: "New client" }));
      fireEvent.change(q.getByLabelText("Item 1: Description"), { target: { value: "Website design" } });
      fireEvent.change(q.getByLabelText("Item 1: Unit price"), { target: { value: "1500" } });
      fireEvent.click(q.getByRole("button", { name: /Save invoice draft/ }));
      expect(document.getElementById("nc-name-err")!.textContent).toBe("Enter the client's company.");
      expect(q.getByLabelText("Client company").getAttribute("aria-invalid")).toBe("true");
      expect(document.activeElement).toBe(q.getByLabelText("Client company"));
      fireEvent.change(q.getByLabelText("Client company"), { target: { value: "Orbit Labs" } });
      fireEvent.change(q.getByLabelText("Client name"), { target: { value: "Sam Lee" } });
      fireEvent.change(q.getByLabelText("Contact number"), { target: { value: "98765 43210" } });
      fireEvent.change(q.getByLabelText("Email"), { target: { value: "sam@orbit.example.com" } });
      expect(document.getElementById("nc-name-err")).toBeNull();
      expect(await violations(view.container)).toEqual([]);
      fireEvent.click(q.getByRole("button", { name: /Save invoice draft/ }));
      await q.findByText("saved page");
      const call = vi.mocked(api).mock.calls.find(([p, init]) => p === "/invoices" && init?.method === "POST")!;
      const body = call[1]!.body as Record<string, unknown>;
      expect(body.new_client).toMatchObject({ name: "Orbit Labs", contact_name: "Sam Lee", email: "sam@orbit.example.com" });
      expect(body.lines).toEqual([{ description: "Website design", quantity: "1", unit_price: "1500" }]);
      expect(body.terms_days).toBe(30);
    } finally {
      view.unmount();
      clientsByPath = before;
    }
  }, 30_000);

  it("Phase B: the AI box fills editable fields, outlines the ones to confirm, saves nothing; says when AI isn't set up", async () => {
    const { api } = await import("../lib/api");
    const shell = () => render(
      <MemoryRouter initialEntries={["/invoices/new"]}><Routes><Route element={<AppShell />}><Route path="invoices/new" element={<InvoiceForm />} /></Route></Routes></MemoryRouter>);
    aiDraft.answer = { available: true, fields: { client_name: "Acme Studio", contact_name: "Priya Shah", email: "priya@acme.example.com", phone: "+919876543210",
      currency: "USD", issue_date: "2026-11-30", due_date: null, terms_days: 30, po_number: "PO-7781", notes: null,
      lines: [{ description: "Design", quantity: "3", unit_price: "1250.00" }] },
      needs_confirmation: ["contact_name", "email", "phone", "lines[0].quantity"], warnings: [{ field: "due_date", message: "The due date is before the invoice date" }] };
    const view = shell();
    const q = within(view.container);
    await q.findByLabelText("Item 1: Description");
    fireEvent.click(await q.findByRole("button", { name: /Create with AI/ }));
    fireEvent.change(q.getByLabelText(/Paste the client's email/), { target: { value: "Invoice Acme Studio for 3 days of design at 1250 USD, PO-7781" } });
    fireEvent.click(q.getByRole("button", { name: /Suggest invoice details/ }));
    await q.findByText(/Suggestions filled in below/);
    expect(api).toHaveBeenCalledWith("/ai/invoice-draft", { method: "POST", body: { text: "Invoice Acme Studio for 3 days of design at 1250 USD, PO-7781" } });
    expect((q.getByLabelText("Client company") as HTMLInputElement).value).toBe("Acme Studio");
    expect((q.getByLabelText("Contact number") as HTMLInputElement).value).toBe("9876543210");
    expect((q.getByLabelText("PO number (optional)") as HTMLInputElement).value).toBe("PO-7781");
    expect((q.getByLabelText("Item 1: Unit price") as HTMLInputElement).value).toBe("1250.00");
    expect(q.getByLabelText("Email").getAttribute("data-ai-check")).toBe("true");
    expect(q.getByLabelText("Item 1: Quantity").getAttribute("data-ai-check")).toBe("true");
    // each field to confirm is a button that jumps to it
    fireEvent.click(within(q.getByRole("list", { name: "Fields to confirm" })).getByRole("button", { name: "Item 1: quantity" }));
    expect(document.activeElement).toBe(q.getByLabelText("Item 1: Quantity"));
    expect(q.getByText(/The due date is before the invoice date/)).toBeTruthy();
    // changing a marked field clears its outline
    fireEvent.change(q.getByLabelText("Item 1: Quantity"), { target: { value: "2" } });
    expect(q.getByLabelText("Item 1: Quantity").getAttribute("data-ai-check")).toBeNull();
    // saving waits for "I've checked the details NoChase suggested"; nothing was saved
    expect(q.getByRole("checkbox", { name: /I've checked the details NoChase suggested/ })).toBeTruthy();
    fireEvent.click(q.getByRole("button", { name: /Save invoice draft/ }));
    expect(document.getElementById("ai-confirm-err")!.textContent).toBe("Confirm you've checked the details NoChase suggested.");
    expect(vi.mocked(api).mock.calls.some(([p, init]) => p === "/invoices" && init?.method === "POST")).toBe(false);
    expect(await violations(view.container)).toEqual([]);
    view.unmount();

    aiDraft.answer = { available: false };
    const off = shell();
    const o = within(off.container);
    await o.findByLabelText("Item 1: Description");
    fireEvent.click(await o.findByRole("button", { name: /Create with AI/ }));
    fireEvent.change(o.getByLabelText(/Paste the client's email/), { target: { value: "three days of design" } });
    fireEvent.click(o.getByRole("button", { name: /Suggest invoice details/ }));
    expect(await o.findByText("AI isn't set up yet.")).toBeTruthy();
    off.unmount();
  }, 30_000);

  // M10-T09: the mailbox pieces (Settings card, client Emails, new emails under Replies)
  it("M10-T09: mailbox card, client emails and new client emails have no violations", async () => {
    const { MailboxCard, ClientEmails, NewClientEmails } = await import("../components/Mailbox");
    const { container, findByText, unmount } = render(
      <MemoryRouter><ul><MailboxCard /></ul><ClientEmails customerId="c1" /><NewClientEmails clients={[{ id: "c1", name: "Acme Studio", invoices: [] }]} /></MemoryRouter>);
    await findByText(/billing@lumen\.example\.com/);
    await findByText("Re: invoice NC-1003");
    await findByText(/New emails from clients \(1\)/);
    expect(await violations(container)).toEqual([]);
    unmount();
  }, 30_000);

  // M11-T09, 2026-12-08: the Xero page (connection, pull and push, needs attention, sync activity)
  it("M11-T09: the Xero page shows the connection, what each sync brings in, that nothing is pushed, and the syncs", async () => {
    const { runSummary } = await import("../components/Accounting");
    const { XeroPage } = await import("./Xero");
    const v = render(inShell(<XeroPage />, "/integrations/xero"));
    const q = within(v.container);
    await q.findByText("Demo Company (Global)");
    expect(q.getByRole("heading", { level: 2, name: "Xero" })).toBeTruthy();
    expect(q.getByText("Connected")).toBeTruthy();
    // at a glance: the last successful sync made 8 changes and left 1 item to check; 1 of the 2 syncs failed
    const glance = q.getByRole("list", { name: "Sync at a glance" });
    expect(glance.textContent).toMatch(/Changes in that sync8/);
    expect(glance.textContent).toMatch(/Needs attention1/);
    expect(glance.textContent).toMatch(/Failed syncs1Of the last 2 syncs/);
    // pull: four kinds, all in every sync, with what the last sync did
    const pull = q.getByRole("heading", { name: /Pull from Xero/ }).closest("section")!;
    expect(within(pull).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Invoices", "Contacts", "Payments", "Credit notes"]);
    expect(within(pull).getAllByText("In every sync")).toHaveLength(4);
    expect(pull.textContent).toMatch(/3 new · 1 updated · 0 voided/);
    expect(pull.textContent).toMatch(/2 payments recorded/);
    within(pull).getByRole("button", { name: "Sync all from Xero" });
    // push: shown as not available, with no buttons (NoChase never writes to the books, D69)
    const push = q.getByRole("heading", { name: /Push to Xero/ }).closest("section")!;
    expect(within(push).getAllByText("Not available")).toHaveLength(2);
    expect(within(push).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Invoices", "Payments"]);
    expect(within(push).queryAllByRole("button")).toHaveLength(0);
    // needs attention and sync activity
    expect(q.getByText("1041").closest("li")!.textContent).toMatch(/1041: No currency/);
    const syncs = within(q.getByRole("list", { name: "Syncs, newest first" })).getAllByRole("listitem");
    expect(syncs).toHaveLength(2);
    expect(syncs[0]!.textContent).toMatch(/Succeeded, items to check3 new invoices, 1 invoice updated, 2 payments recorded, 2 new clients/);
    expect(syncs[1]!.textContent).toMatch(/FailedXero answered 500/);
    expect(q.getByRole("link", { name: "Activity log" }).getAttribute("href")).toBe("/settings/activity?action=books_synced");
    // Disconnect asks first
    fireEvent.click(q.getByRole("button", { name: "Disconnect" }));
    const confirm = q.getByRole("group", { name: "Confirm disconnecting Xero" });
    fireEvent.click(within(confirm).getByRole("button", { name: "No" }));
    expect(q.queryByRole("group", { name: "Confirm disconnecting Xero" })).toBeNull();
    expect(runSummary({ ...booksConn.runs[0]!, invoices_added: 0, invoices_updated: 0, payments_recorded: 0, customers_added: 0 } as never)).toBe("No changes");
    expect(await violations(v.container)).toEqual([]);
    v.unmount();
  }, 30_000);

  // M12-W01, 2026-12-10: pushing approved payments (D79); the server switch is on in this sample
  it("M12-W01: the push panel lists what can be pushed and what waits; approving asks first; keyboard and screen reader", async () => {
    const conn = booksConn as Record<string, unknown>;
    conn.push = { available: true, enabled: true, status: "connected", account_name: "Business Bank Account", account_currency: null };
    try {
      const { XeroPage } = await import("./Xero");
      const v = render(inShell(<XeroPage />, "/integrations/xero"));
      const q = within(v.container);
      await q.findByText("Payments that can be pushed");
      expect(q.getByText(/Reads your books\. Pushes only payments an Admin approves/)).toBeTruthy();
      const box = await q.findByRole("checkbox", { name: "Push 120.00 USD on INV-0031" });
      const prep = q.getByRole("button", { name: /Prepare for approval/ }) as HTMLButtonElement;
      expect(prep.disabled).toBe(true);
      fireEvent.click(box);
      expect(prep.disabled).toBe(false);
      expect(prep.textContent).toMatch(/\(1\)/);
      // waiting for approval: an Admin approves, after a confirm that names the amount, the invoice, the account and the marker
      const waiting = q.getByRole("heading", { name: "Waiting for approval (1)" }).closest("section")!;
      const approveBtn = within(waiting).getByRole("button", { name: "Review and approve 400.00 USD on INV-0027" });
      expect(waiting.textContent).toMatch(/Xero owing when prepared: 1000\.00 USD/);
      fireEvent.click(approveBtn);
      // the facts side by side: NoChase's payment and Xero as it was when prepared
      const confirm = q.getByRole("group", { name: "Confirm recording 400.00 USD in Xero" });
      expect(confirm.textContent).toMatch(/In NoChase400\.00 USD on INV-0027Paid 2026-12-01Prepared by a teammate/);
      expect(confirm.textContent).toMatch(/In XeroOwing when prepared: 1000\.00 USDInto Business Bank Account, reference NoChase P-AB12CD34/);
      expect(document.activeElement).toBe(within(confirm).getByRole("button", { name: "Record 400.00 USD in Xero" }));
      // Escape closes it and gives focus back to the row's Approve button
      fireEvent.keyDown(confirm, { key: "Escape" });
      expect(q.queryByRole("group", { name: /Confirm recording/ })).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(approveBtn));
      // the others: an uncertain one can't be cancelled; a blocked one can be retried or marked; a sent one has no buttons
      const rows = within(q.getByRole("list", { name: "Payments on the way or to fix" })).getAllByRole("listitem");
      expect(rows.map((r) => r.querySelector("b")!.textContent)).toEqual(["INV-0028", "INV-0029"]);
      expect(rows[0]!.textContent).toMatch(/Checking Xero.*can't be paid twice/);
      expect(within(rows[0]!).queryAllByRole("button")).toHaveLength(0);
      expect(within(rows[1]!).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Retry 400.00 USD on INV-0029", "Mark 400.00 USD on INV-0029 as already in Xero", "Cancel the push of 400.00 USD on INV-0029"]);
      // the finished one is in the history, which has no actions
      const history = q.getByRole("list", { name: "Pushes, newest first" });
      expect(within(history).getByText("INV-0030").closest("li")!.textContent).toMatch(/In Xero/);
      expect(within(history).queryAllByRole("button")).toHaveLength(0);
      // set-up: the account and the switch
      expect(q.getByRole("button", { name: "Switch payments off" })).toBeTruthy();
      // what came in from Xero: two tabs, arrow keys move between them
      const tabs = await q.findByRole("tablist", { name: "What came in from Xero" });
      await q.findByText("1250.50 USD");
      fireEvent.keyDown(within(tabs).getByRole("tab", { name: "Invoices" }), { key: "ArrowRight" });
      await q.findByText(/ap@ridgeway\.example\.com/);
      expect(within(tabs).getByRole("tab", { name: "Contacts" }).getAttribute("aria-selected")).toBe("true");
      expect(await violations(v.container)).toEqual([]);
      v.unmount();
      // a Viewer sees the lists but can't prepare, approve, retry or cancel
      me.membership.role = "viewer" as never;
      const w = render(inShell(<XeroPage />, "/integrations/xero"));
      const qv = within(w.container);
      await qv.findByText("Payments that can be pushed");
      await qv.findByText("INV-0031");
      expect(qv.queryAllByRole("checkbox")).toHaveLength(0);
      expect(qv.queryByRole("button", { name: /Prepare for approval|pprove|^Retry|^Cancel|Set up push|Sign in again|Remove push access|Switch (payments|invoices)/ })).toBeNull();
      w.unmount();
    } finally { delete conn.push; me.membership.role = "admin"; }
  }, 30_000);

  it("Settings > Integrations: the accounting card shows the status and opens the Xero page", async () => {
    const v = render(atSettings("integrations"));
    const q = within(v.container);
    await q.findByText(/Demo Company \(Global\)/);
    expect(q.getByRole("link", { name: "Open the Xero page" }).getAttribute("href")).toBe("/integrations/xero");
    expect(q.queryByRole("button", { name: "Sync now" })).toBeNull();
    v.unmount();
  });

  it("invoices page (with rows) inside the app shell has no violations", async () => {
    const { container, findByText, unmount } = render(inShell(<Invoices />));
    await findByText("INV-007");
    expect(await violations(container)).toEqual([]);
    unmount(); // the next check renders the same page
  });

  it("Phase B: invoices sort and filter by due date on the loaded rows", async () => {
    const view = render(inShell(<Invoices />));
    await within(view.container).findByText("INV-007");
    const order = () => within(view.container).getAllByRole("link", { name: /^INV-0/ }).map((a) => a.textContent);
    expect(order()).toEqual(["INV-007", "INV-016"]); // due date, oldest first
    fireEvent.change(view.getByLabelText("Sort by"), { target: { value: "due_desc" } });
    expect(order()).toEqual(["INV-016", "INV-007"]);
    fireEvent.change(view.getByLabelText("Sort by"), { target: { value: "client" } });
    expect(order()).toEqual(["INV-007", "INV-016"]); // Harbor before Sakura
    fireEvent.change(view.getByLabelText("Due from"), { target: { value: "2026-11-01" } });
    expect(order()).toEqual(["INV-016"]);
    expect(view.getByText("1 of 2")).toBeTruthy();
    fireEvent.change(view.getByLabelText("Due to"), { target: { value: "2026-11-05" } });
    expect(await view.findByText("No invoices match")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Clear dates" }));
    expect(order()).toEqual(["INV-007", "INV-016"]);
    expect(await violations(view.container)).toEqual([]);
    view.unmount();
  });

  it("2026-12-08: invoices opened from the dashboard (?age=, ?view=) show only that group, and can show all again", async () => {
    const { api } = await import("../lib/api");
    const age = render(inShell(<Invoices />, "/invoices?age=d1_30"));
    const q = within(age.container);
    await q.findByText("INV-007"); // open, 23 days late, balance left
    expect(q.queryByText("INV-016")).toBeNull(); // paid
    expect(q.getByRole("status").textContent).toMatch(/Showing Owed, 1–30 days overdue/);
    // the list is read with up to 500 open invoices
    expect(vi.mocked(api).mock.calls.some(([p]) => p === "/invoices?limit=500&status=open")).toBe(true);
    expect(await violations(age.container)).toEqual([]);
    fireEvent.click(q.getByRole("button", { name: "Show all invoices" }));
    await q.findByText("INV-016");
    age.unmount();
    const none = render(inShell(<Invoices />, "/invoices?age=d31_60"));
    expect(await within(none.container).findByText("No invoices match")).toBeTruthy();
    none.unmount();
    const paid = render(inShell(<Invoices />, "/invoices?view=paid"));
    await within(paid.container).findByText("INV-016");
    expect(within(paid.container).queryByText("INV-007")).toBeNull();
    paid.unmount();
  });

  it("2026-12-08: payments list: newest first, kind and source in words, totals per currency, filters in the request", async () => {
    const { api } = await import("../lib/api");
    const v = render(inShell(<Payments />, "/payments?from=2026-11-01&to=2026-11-30"));
    const q = within(v.container);
    await q.findByText("BOUNCE-4");
    expect(q.getByText("Bounced (taken back)", { ignore: "option" })).toBeTruthy();
    expect(q.getByText("−$30.00")).toBeTruthy();
    expect(q.getByText("Accounting sync")).toBeTruthy();
    expect(q.getByText("Recorded in NoChase")).toBeTruthy();
    const totals = q.getByRole("list", { name: /Totals for these filters/ }).textContent;
    expect(totals).toMatch(/JPY · 1 entryReceived \S*¥1,?25,000/); // grouping follows the locale
    expect(totals).toMatch(/USD · 2 entriesReceived \S*\$970\.00/);
    expect(vi.mocked(api).mock.calls.some(([p]) => p === "/payments?limit=50&offset=0&from=2026-11-01&to=2026-11-30")).toBe(true);
    expect(q.getByRole("link", { name: "Import payments" }).getAttribute("href")).toBe("/payments/import");
    expect(await violations(v.container)).toEqual([]);
    v.unmount();
  });

  it("import page inside the app shell has no violations", async () => {
    const { container } = render(inShell(<Import kind="invoices" />));
    expect(await violations(container)).toEqual([]);
  });

  it("invoice detail (holds, dispute, actions, history) has no violations", async () => {
    const { container, findByText } = render(
      <MemoryRouter initialEntries={["/invoices/11111111-1111-1111-1111-111111111111"]}>
        <Routes><Route element={<AppShell />}><Route path="invoices/:id" element={<InvoiceDetail />} /></Route></Routes>
      </MemoryRouter>,
    );
    await findByText("Why it's unpaid");
    expect(await violations(container)).toEqual([]);
  });

  it("V12-W15: a Xero invoice offers Record payment only while push to Xero is on", async () => {
    const det = detail as Record<string, unknown>;
    const conn = booksConn as Record<string, unknown>;
    det.external_provider = "xero";
    const page = () => render(
      <MemoryRouter initialEntries={["/invoices/11111111-1111-1111-1111-111111111111"]}>
        <Routes><Route element={<AppShell />}><Route path="invoices/:id" element={<InvoiceDetail />} /></Route></Routes>
      </MemoryRouter>,
    );
    try {
      const off = page();
      await off.findByText("Why it's unpaid");
      expect(off.container.textContent).toMatch(/payments follow your books\. Record payments and changes there/);
      expect(within(off.container).queryByRole("button", { name: "Record payment" })).toBeNull();
      off.unmount();
      conn.push = { available: true, enabled: true, status: "connected", account_name: "Business Bank Account", account_currency: null };
      const on = page();
      await within(on.container).findByRole("button", { name: "Record payment" });
      expect(on.container.textContent).toMatch(/A payment you record here goes to Xero once an Admin approves it/);
      expect(within(on.container).getByRole("link", { name: "Xero page" }).getAttribute("href")).toBe("/integrations/xero");
      expect(await violations(on.container)).toEqual([]);
      on.unmount();
    } finally { delete det.external_provider; delete conn.push; }
  });

  it("M14-W01: an invoice made in NoChase: send to Xero, see what Xero will get, approve; then it's in Xero", async () => {
    const det = detail as Record<string, unknown>;
    const { api } = await import("../lib/api");
    const was = { ...det };
    Object.assign(det, { source: "created", lifecycle: "open", subtotal_minor: "303", tax_minor: "25", tax_rate: "8.25", total_minor: "328", lines: [{ position: 1, description: "Design", quantity: "3", unit_price_minor: "101", line_total_minor: "303" }] });
    const page = () => { const v = render(
      <MemoryRouter initialEntries={["/invoices/11111111-1111-1111-1111-111111111111"]}>
        <Routes><Route element={<AppShell />}><Route path="invoices/:id" element={<InvoiceDetail />} /></Route></Routes>
      </MemoryRouter>); return { ...v, q: within(v.container) }; };
    try {
      // the server switch is off: nothing about sending is shown
      const off = page();
      await off.q.findByRole("button", { name: "Void the invoice" });
      expect(off.q.queryByRole("button", { name: "Send to Xero" })).toBeNull();
      off.unmount();
      // on: prepare
      sales.list = { available: true, ready: true, items: [] };
      const a = page();
      fireEvent.click(await a.q.findByRole("button", { name: "Send to Xero" }));
      await waitFor(() => expect(vi.mocked(api).mock.calls.some(([p, i]) => p === "/accounting/push/invoices" && i?.method === "POST")).toBe(true));
      a.unmount();
      // waiting: the facts, the rounding difference, and a question before anything is sent
      sales.list = { available: true, ready: true, items: [salePush()] };
      const w = page();
      await w.q.findByText("Waiting for approval");
      expect(w.container.textContent).toMatch(/a new contact is added/);
      expect(w.container.textContent).toMatch(/its total will be 3\.27 USD instead of 3\.28 USD/);
      expect(await violations(w.container)).toEqual([]);
      const review = w.q.getByRole("button", { name: "Review and approve NC-1007" });
      fireEvent.click(review);
      const group = w.q.getByRole("group", { name: "Confirm sending NC-1007 to Xero" });
      expect(document.activeElement).toBe(within(group).getByRole("button", { name: "Approve and send" }));
      expect(await violations(w.container)).toEqual([]);
      fireEvent.keyDown(group, { key: "Escape" });
      await waitFor(() => expect(document.activeElement?.id).toBe("approve-s-1"));
      fireEvent.click(w.q.getByRole("button", { name: "Review and approve NC-1007" }));
      fireEvent.click(w.q.getByRole("button", { name: "Approve and send" }));
      await waitFor(() => expect(vi.mocked(api).mock.calls.some(([p]) => p === "/accounting/push/invoices/s-1/approve")).toBe(true));
      w.unmount();
      // no clear answer yet: it may be in Xero, so Void isn't offered (V14-12)
      sales.list = { available: true, ready: true, items: [salePush({ status: "unknown", sends: 1 })] };
      const u = page();
      await u.q.findByText("Checking Xero");
      await waitFor(() => expect(u.q.queryByRole("button", { name: "Void the invoice" })).toBeNull());
      u.unmount();
      // in Xero with another total: said so; no Void here, and no PDF whose lines don't add up
      Object.assign(det, { external_provider: "xero", total_minor: "327" });
      sales.list = { available: true, ready: true, items: [salePush({ status: "sent", sends: 1, xero_status: "AUTHORISED", xero_total: "3.27", total_differs: true })] };
      const s = page();
      await s.q.findByText("In Xero, approved");
      expect(s.container.textContent).toMatch(/In Xero, total differs: 3\.27 USD there, 3\.28 USD when it was sent/);
      expect(s.container.textContent).toMatch(/Made in NoChase, now in Xero/);
      expect(s.q.queryByRole("button", { name: "Void the invoice" })).toBeNull();
      expect((s.q.getByRole("button", { name: "Download PDF" }) as HTMLButtonElement).disabled).toBe(true);
      expect(await violations(s.container)).toEqual([]);
      s.unmount();
    } finally { for (const k of Object.keys(det)) if (!(k in was)) delete det[k]; Object.assign(det, was); salesOff(); }
  });

  it("M14-W02: the Xero page: set up sending invoices (account, tax rates, switch) and see what was sent", async () => {
    const conn = booksConn as Record<string, unknown>;
    const { api } = await import("../lib/api");
    conn.push = { available: true, enabled: false, status: "connected", account_name: null, account_currency: null, invoices_enabled: true };
    sales.settings = { available: true, enabled: true, push_status: "connected", sales_account: { code: "200", name: "Sales" }, tax_map: [{ rate: "0", tax_type: "NONE", tax_name: "Tax Exempt" }], rates_in_use: ["0", "8.25"] };
    sales.list = { available: true, ready: true, items: [salePush({ id: "s-2", status: "unknown", sends: 1 }), salePush({ id: "s-3", status: "blocked", sends: 1, possible_match_in_xero: "x-9", invoice_number: "NC-1008" }), salePush({ id: "s-4", status: "deleted_in_xero", sends: 1, invoice_number: "NC-1009" })] };
    try {
      const { XeroPage } = await import("./Xero");
      const v = render(inShell(<XeroPage />, "/integrations/xero"));
      const q = within(v.container);
      const panel = within(await q.findByRole("region", { name: "Invoices" }));
      await panel.findByText("Not matched: 8.25%");
      expect(q.getByText(/Pushes only draft invoices an Admin approves/)).toBeTruthy();
      const rows = within(panel.getByRole("list", { name: "Invoices on the way or to fix" })).getAllByRole("link").map((x) => x.textContent);
      expect(rows).toEqual(["NC-1007", "NC-1008"]);
      expect(within(q.getByRole("list", { name: "Pushes, newest first" })).getByRole("link", { name: "NC-1009" })).toBeTruthy(); // finished: in the history
      expect(panel.getByText(/can.t be created twice/)).toBeTruthy();
      expect(panel.queryByRole("button", { name: "Cancel sending NC-1007" })).toBeNull(); // it may be in Xero
      // linking asks first, next to what Xero has (V14-07)
      const link = panel.getByRole("button", { name: "Link NC-1008 to the invoice in Xero" });
      fireEvent.click(link);
      const ask = await panel.findByRole("group", { name: "Confirm linking NC-1008" });
      await within(ask).findByText("Xero: Zed Ltd");
      expect(ask.textContent).toMatch(/It belongs to another contact in Xero/);
      expect(vi.mocked(api).mock.calls.some(([p]) => String(p).endsWith("/mark-in-xero"))).toBe(false);
      expect(await violations(v.container)).toEqual([]);
      fireEvent.keyDown(ask, { key: "Escape" });
      await waitFor(() => expect(document.activeElement?.id).toBe("link-s-3"));
      fireEvent.click(panel.getByRole("button", { name: "Change account and tax rates" }));
      const form = await panel.findByRole("form", { name: "Sales account and tax rates" });
      expect((within(form).getByLabelText("Tax 8.25% is") as HTMLSelectElement).value).toBe("OUTPUT"); // the only one with that percentage is filled in
      expect(await violations(v.container)).toEqual([]);
      fireEvent.submit(form);
      await waitFor(() => expect(vi.mocked(api).mock.calls.find(([p, i]) => p === "/accounting/push/invoice-settings" && i?.method === "PUT")?.[1]?.body)
        .toEqual({ sales_account_code: "200", tax_map: [{ rate: "0", tax_type: "NONE" }, { rate: "8.25", tax_type: "OUTPUT" }] }));
      panel.getByRole("button", { name: "Switch invoices off" });
      v.unmount();
    } finally { delete conn.push; salesOff(); }
  });

  // 2026-12-16 (Nasreen's brief): invoices and payments under one "Push to Xero", still two separate workflows
  it("M14-W03: one Push to Xero section: each workflow has its own switch, approval and retry; one history for both", async () => {
    const conn = booksConn as Record<string, unknown>;
    const { api, ApiError } = await import("../lib/api");
    const calls = () => vi.mocked(api).mock.calls;
    const sentTo = (path: string, method = "POST") => calls().filter(([p, i]) => p === path && i?.method === method);
    const wasItems = pushList.items;
    conn.push = { available: true, enabled: false, status: "connected", account_name: "Business Bank Account", account_currency: null, invoices_enabled: true };
    sales.settings = { available: true, enabled: true, push_status: "connected", sales_account: { code: "200", name: "Sales" }, tax_map: [{ rate: "8.25", tax_type: "OUTPUT", tax_name: "Tax on Sales" }], rates_in_use: ["8.25"] };
    sales.list = { available: true, ready: true, items: [salePush({ prepared_at: "2026-12-16T09:00:00.000Z" }),
      salePush({ id: "s-5", status: "failed", invoice_number: "NC-1011", last_error: "Xero refused it: no such account", prepared_at: "2026-12-14T09:00:00.000Z" }),
      salePush({ id: "s-6", status: "blocked", invoice_number: "NC-1012", last_error: "Xero already has an invoice NC-1012", prepared_at: "2026-12-13T09:00:00.000Z" }),
      salePush({ id: "s-7", status: "sent", sends: 1, invoice_number: "NC-1013", xero_status: "AUTHORISED", prepared_at: "2026-12-11T09:00:00.000Z" })] };
    pushList.items = [pushItem({ prepared_at: "2026-12-15T09:00:00.000Z" }), pushItem({ id: "p5", status: "failed", invoice_number: "INV-0032", last_error: "Xero refused it", prepared_at: "2026-12-12T09:00:00.000Z" }),
      pushItem({ id: "p4", status: "sent", invoice_number: "INV-0030", sends: 1, xero_payment_id: "x-2", prepared_at: "2026-12-10T09:00:00.000Z" })];
    try {
      const { XeroPage } = await import("./Xero");
      const v = render(inShell(<XeroPage />, "/integrations/xero"));
      const q = within(v.container);
      const inv = within(await q.findByRole("region", { name: "Invoices" }));
      const pay = within(q.getByRole("region", { name: "Payments" }));
      await inv.findByRole("button", { name: "Switch invoices off" });
      // one section, in this order; Pull stays a section of its own
      const push = q.getByRole("heading", { level: 2, name: /Push to Xero/ }).closest("section")!;
      expect(within(push).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Access to write in Xero", "Invoices", "Payments", "Push history"]);
      expect(q.getByRole("heading", { level: 2, name: /Pull from Xero/ }).closest("section")).not.toBe(push);
      expect(q.queryByRole("heading", { name: /Send invoices to Xero/ })).toBeNull();
      // separate switches: invoices on, payments off; so an invoice can be approved and a payment can't
      const payment = await pay.findByRole("button", { name: "Review and approve 400.00 USD on INV-0027" }) as HTMLButtonElement;
      expect(payment.disabled).toBe(true);
      expect(pay.getByText(/Payments are switched off/)).toBeTruthy();
      expect((inv.getByRole("button", { name: "Review and approve NC-1007" }) as HTMLButtonElement).disabled).toBe(false);
      expect(await violations(v.container)).toEqual([]);
      fireEvent.click(pay.getByRole("button", { name: "Switch payments on" }));
      await pay.findByText("Payments are on.");
      expect(sentTo("/accounting/push/settings", "PUT").at(-1)![1]!.body).toEqual({ enabled: true });
      expect(sentTo("/accounting/push/invoice-settings", "PUT").filter(([, i]) => i?.body && "enabled" in (i.body as object))).toHaveLength(0);
      // one history for both, newest first, every status, no actions; it can show one kind
      const history = () => within(q.getByRole("list", { name: "Pushes, newest first" })).getAllByRole("listitem").filter((l) => l.parentElement!.getAttribute("aria-label")).map((l) => l.textContent!);
      expect(history().map((t) => /(NC|INV)-\d+/.exec(t)![0])).toEqual(["NC-1007", "INV-0027", "NC-1011", "NC-1012", "INV-0032", "NC-1013", "INV-0030"]);
      expect(history()[2]).toMatch(/Failed.*Xero refused it: no such account/);
      expect(history()[5]).toMatch(/In Xero, approved/);
      fireEvent.click(q.getByRole("button", { name: "Payments (3)" }));
      expect(history()).toHaveLength(3);
      // retry: each goes to its own route; a blocked invoice is prepared again instead
      fireEvent.click(pay.getByRole("button", { name: "Retry 400.00 USD on INV-0032" }));
      await waitFor(() => expect(sentTo("/accounting/push/p5/retry")).toHaveLength(1));
      await pay.findByText("Checked Xero again. It waits for approval.");
      fireEvent.click(inv.getByRole("button", { name: "Retry NC-1011" }));
      await waitFor(() => expect(sentTo("/accounting/push/invoices/s-5/retry")).toHaveLength(1));
      expect(inv.queryByRole("button", { name: "Retry NC-1012" })).toBeNull();
      inv.getByRole("button", { name: "Prepare NC-1012 again" });
      // approving an invoice: asks first, its own route; a refusal is shown in its own workflow only
      await waitFor(() => expect((inv.getByRole("button", { name: "Review and approve NC-1007" }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(inv.getByRole("button", { name: "Review and approve NC-1007" }));
      const ask = inv.getByRole("group", { name: "Confirm sending NC-1007 to Xero" });
      expect(sentTo("/accounting/push/invoices/s-1/approve")).toHaveLength(0);
      const real = vi.mocked(api).getMockImplementation()!;
      vi.mocked(api).mockImplementation(async (...a) => { if (a[0] === "/accounting/push/invoices/s-1/approve") throw new ApiError(409, "push_blocked", "Not approved: Xero already has an invoice NC-1007."); return real(...a); });
      try {
        fireEvent.click(within(ask).getByRole("button", { name: "Approve and send" }));
        await inv.findByText("Not approved: Xero already has an invoice NC-1007.");
      } finally { vi.mocked(api).mockImplementation(real); }
      expect(pay.queryByText(/Not approved/)).toBeNull();
      expect(sentTo("/accounting/push/p1/approve")).toHaveLength(0);
      // one sign-in for both: removing it asks first and says what stops
      fireEvent.click(q.getByRole("button", { name: "Remove push access" }));
      const off = q.getByRole("group", { name: "Confirm removing push access" });
      expect(off.textContent).toMatch(/Invoices and payments both switch off/);
      fireEvent.keyDown(off, { key: "Escape" });
      await waitFor(() => expect(document.activeElement?.id).toBe("push-access-off"));
      expect(sentTo("/accounting/push/connection", "DELETE")).toHaveLength(0);
      expect(await violations(v.container)).toEqual([]);
      v.unmount();
    } finally { pushList.items = wasItems; delete conn.push; salesOff(); }
  }, 30_000);

  it("V14-27: a sign-in that has ended is shown, and an Admin signs in again without disconnecting; a working one can too", async () => {
    const { api } = await import("../lib/api");
    const { XeroPage } = await import("./Xero");
    const real = vi.mocked(api).getMockImplementation()!;
    const sent: unknown[] = [];
    let check = { status: "failed", provider: "xero", org_name: "Demo Company (Global)", sign_in_unfinished: true };
    const raw = "Xero answered 410: 1820: Connected account ca_1 for toolkit 'xero' is in EXPIRED state";
    const dead = { ...booksConn, connection: { ...booksConn.connection, sign_in_ended: true }, runs: [{ ...booksConn.runs[0], status: "failed", error: raw, problems: [] }, ...booksConn.runs.slice(1)] };
    vi.mocked(api).mockImplementation(async (...a) => {
      if (a[0] === "/accounting/connection") return dead;
      if (a[0] === "/accounting/connection/confirm") return check;
      if (a[0] === "/accounting/connect") { sent.push((a[1] as { body?: unknown }).body); throw new Error("stop here"); }
      return real(...a);
    });
    try {
      const v = render(inShell(<XeroPage />, "/integrations/xero"));
      const q = within(v.container);
      await q.findByText("Sign-in ended");
      expect(q.queryByText("Connected", { exact: true })).toBeNull();
      q.getByText(/sign-in has ended, so nothing syncs\. Sign in again and choose Demo Company \(Global\); don’t disconnect/);
      expect(q.queryByText(/The last sync failed/)).toBeNull();
      expect(await violations(v.container)).toEqual([]);
      fireEvent.click(q.getByRole("button", { name: "Sign in again" }));
      await waitFor(() => expect(sent).toEqual([{ provider: "xero" }]));
      fireEvent.click(await q.findByRole("button", { name: "Check the connection" }));
      await q.findByText("The new sign-in wasn't finished. Xero isn't connected now. Sign in again.");
      // the check works after all: the warning goes
      check = { status: "connected", provider: "xero", org_name: "Demo Company (Global)" } as typeof check;
      fireEvent.click(q.getByRole("button", { name: "Check the connection" }));
      await q.findByText("The connection works.");
      await waitFor(() => expect(q.queryByText("Sign-in ended")).toBeNull());
      q.getByRole("button", { name: "Sign in again" }); // still there, for another company or a new person
      v.unmount();
    } finally { vi.mocked(api).mockImplementation(real); }
  }, 30_000);

  // M14-L01 finding V14-25: Xero lists every company the person ever connected
  it("M14-W04: a sign-in that reaches several Xero companies asks which one, warns about another than before, and sends the choice", async () => {
    const { api } = await import("../lib/api");
    const { XeroPage } = await import("./Xero");
    const real = vi.mocked(api).getMockImplementation()!;
    const sent: unknown[] = [];
    vi.mocked(api).mockImplementation(async (...a) => {
      if (a[0] !== "/accounting/connection/confirm") return real(...a);
      const body = (a[1] as { body?: { org_id?: string } } | undefined)?.body;
      sent.push(body);
      return body?.org_id ? { status: "connected", provider: "xero", org_name: "Demo Company (Global)" }
        : { status: "choose_company", provider: "xero", org_name: null, companies: [{ id: "n", name: "Nochase" }, { id: "d", name: "Demo Company (Global)" }], previous_company: "d" };
    });
    try {
      const v = render(inShell(<XeroPage />, "/integrations/xero?accounting=back"));
      const q = within(v.container);
      const ask = within(await q.findByRole("form", { name: "Choose the Xero company" }));
      const go = ask.getByRole("button", { name: "Connect this company" }) as HTMLButtonElement;
      expect(go.disabled).toBe(true); // nothing is chosen for the person
      expect(sent).toEqual([undefined]);
      fireEvent.click(ask.getByRole("radio", { name: "Nochase" }));
      ask.getByText(/Not the company connected before/);
      fireEvent.click(ask.getByRole("radio", { name: /Demo Company \(Global\)\s*\(connected before\)/ }));
      expect(ask.queryByText(/Not the company connected before/)).toBeNull();
      expect(await violations(v.container)).toEqual([]);
      await waitFor(() => expect(go.disabled).toBe(false));
      fireEvent.click(go);
      await q.findByText(/Xero connected: Demo Company \(Global\)/);
      expect(sent).toEqual([undefined, { org_id: "d" }]);
      expect(q.queryByRole("form", { name: "Choose the Xero company" })).toBeNull();
      v.unmount();
    } finally { vi.mocked(api).mockImplementation(real); }
  }, 30_000);

  it("priority page has no violations", async () => {
    const { container, findByText } = render(inShell(<Priority />));
    await findByText("Kite Studio");
    expect(await violations(container)).toEqual([]);
  });

  it("drafts list and draft review (with a failed check) have no violations", async () => {
    const list = render(inShell(<Drafts />));
    await list.findAllByText("Kite Studio");
    expect(await violations(list.container)).toEqual([]);
    list.unmount();
    const { container, findByText } = render(
      <MemoryRouter initialEntries={["/approvals/r1"]}>
        <Routes><Route element={<AppShell />}><Route path="approvals/:id" element={<DraftReview />} /></Route></Routes>
      </MemoryRouter>,
    );
    await findByText("Invoices in this reminder");
    expect(await violations(container)).toEqual([]);
  });

  it("M6 screens (replies, audit log, team) have no violations", async () => {
    for (const [page, text] of [[<Replies />, "Half on Friday"], [<Audit />, "Client reply recorded"], [<Team />, "ops@example.com"]] as const) {
      const { container, findByText, unmount } = render(inShell(page));
      await findByText(text);
      expect(await violations(container)).toEqual([]);
      unmount();
    }
  });

  it("D54 #5: a client's emails open on the Replies page itself, never in a Gmail tab", async () => {
    const r = render(inShell(<Replies />));
    const q = within(r.container);
    await q.findByText("Half on Friday");
    const read = q.getAllByRole("button", { name: /^Read emails/ })[0]!;
    fireEvent.click(read);
    expect(read.getAttribute("aria-expanded")).toBe("true");
    expect(await q.findByText("We will pay on Friday.")).toBeTruthy();
    expect(r.container.querySelector('a[href*="mail.google"]')).toBeNull();
    expect(await violations(r.container)).toEqual([]);
    r.unmount();
  }, 30_000);

  it("Phase B: replies filter by category; priority shows what happened before; the client page has its figures", async () => {
    const r = render(inShell(<Replies />));
    const q = within(r.container);
    await q.findByText("Half on Friday");
    expect(q.getByText("A message never marks an invoice paid.")).toBeTruthy();
    const chip = q.getByRole("button", { name: /^Promised to pay/ });
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(q.getByRole("list", { name: "Replies: Promised to pay" })).toBeTruthy();
    expect(await violations(r.container)).toEqual([]);
    r.unmount();
    const p = render(inShell(<Priority />));
    const pq = within(p.container);
    await pq.findByText("Kite Studio");
    expect(pq.getByText("Why")).toBeTruthy();
    expect(await pq.findByText("Overdue, not ready to chase")).toBeTruthy();
    expect(await violations(p.container)).toEqual([]);
    p.unmount();
    const c = render(inShell(<ClientDetail />));
    const cq = within(c.container);
    await cq.findByText("Paid or credited");
    expect(cq.getByText("Latest promise")).toBeTruthy();
    expect(await violations(c.container)).toEqual([]);
    c.unmount();
  });

  it("M7 Clients list and client page have no violations", async () => {
    for (const [page, text] of [[<Clients />, "Harbor Logistics"], [<ClientDetail />, "Half on Friday"]] as const) {
      const { container, findAllByText, unmount } = render(inShell(page));
      await findAllByText(text);
      expect(await violations(container)).toEqual([]);
      unmount();
    }
  });
});
