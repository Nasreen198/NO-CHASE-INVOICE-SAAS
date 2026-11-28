// Local design preview only (synthetic data). Not part of the app build.
export * from "../src/lib/api";
const today = new Date().toISOString().slice(0, 10);
const back = (n: number) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
const me = { user: { id: "u1", email: "sam.rivera@example.com", name: "Sam Rivera", is_staff: true }, membership: { role: "admin" }, business: { id: "b1", name: "Orbit Digital (demo)", time_zone: "UTC", home_currency: "USD" } };
const b = (a: string, n: number) => ({ total_minor: a, invoices: n });
const outstanding = { today, home_currency: "USD", invoice_count: 21, currencies: [
  { currency: "USD", exponent: 2, total_minor: "1065000", invoices: 7, buckets: { not_due: b("220000", 2), d1_30: b("845000", 5), d31_60: b("0", 0), d61_90: b("0", 0), d90_plus: b("0", 0) } },
  { currency: "EUR", exponent: 2, total_minor: "980000", invoices: 1, buckets: { not_due: b("0", 0), d1_30: b("0", 0), d31_60: b("0", 0), d61_90: b("0", 0), d90_plus: b("980000", 1) } },
  { currency: "GBP", exponent: 2, total_minor: "420000", invoices: 1, buckets: { not_due: b("0", 0), d1_30: b("0", 0), d31_60: b("420000", 1), d61_90: b("0", 0), d90_plus: b("0", 0) } },
  { currency: "JPY", exponent: 0, total_minor: "125000", invoices: 1, buckets: { not_due: b("0", 0), d1_30: b("125000", 1), d31_60: b("0", 0), d61_90: b("0", 0), d90_plus: b("0", 0) } },
  { currency: "KWD", exponent: 3, total_minor: "310500", invoices: 1, buckets: { not_due: b("0", 0), d1_30: b("310500", 1), d31_60: b("0", 0), d61_90: b("0", 0), d90_plus: b("0", 0) } },
] };
const pays: Array<[number, string]> = [[2, "65000"], [9, "120000"], [17, "50000"], [19, "100000"], [26, "175000"], [40, "90000"], [55, "210000"], [70, "60000"]];
const overview = { today, home_currency: "USD", status_counts: { overdue: 10, not_due: 4, on_hold: 1, paid: 4, draft_void: 2 }, avg_days_late: 32, overdue_invoices: 10,
  received_from: back(89), received: [
    { currency: "USD", exponent: 2, total_minor: "870000", days: pays.sort((a, c) => c[0] - a[0]).map(([n, a]) => ({ date: back(n), amount_minor: a })) },
    { currency: "INR", exponent: 2, total_minor: "15000000", days: [{ date: back(12), amount_minor: "15000000" }] },
  ] };

const inv = (id: string, number: string, currency: string, exponent: number, balance_minor: string, days_late: number) => ({ id, number, currency, exponent, balance_minor, due_date: back(days_late), days_late });
const priority = { clients: [
  ["Orion Analytics", inv("i1", "NC-1006", "EUR", 2, "980000", 102)], ["Harbor Logistics", inv("i2", "NC-1003", "GBP", 2, "420000", 54)],
  ["Redwood Labs", inv("i3", "NC-1020", "SGD", 2, "540000", 35)], ["Cedar Health", inv("i4", "NC-1011", "AUD", 2, "300000", 29)],
  ["Pinecrest Legal", inv("i5", "NC-1008", "USD", 2, "300000", 24)], ["Sakura Works", inv("i6", "NC-1016", "JPY", 0, "125000", 15)],
  ["Gulf Trading", inv("i7", "NC-1018", "KWD", 3, "310500", 12)], ["Northwind Consulting", inv("i8", "NC-1002", "USD", 2, "250000", 11)],
  ["Acme Studio Ltd", inv("i9", "NC-1001", "USD", 2, "65000", 5)],
].map(([name, i], k) => ({ customer_id: `c${k}`, customer_name: name, rank: k + 1, reason: `${(i as { days_late: number }).days_late} days late (oldest) · no reminder sent yet`, draft_id: null, invoices: [i] })) };
const needs = { today, payments_fresh_on: today, count: 11, items: [
  ["i1", "NC-1006", "Orion Analytics", "Ready to chase"], ["h1", "NC-1012", "Granite Works", "Cheque bounced"],
  ["i3", "NC-1020", "Redwood Labs", "Add an email"], ["p4", "NC-1010", "Maple Events", "Overpaid: review"],
  ["i2", "NC-1003", "Harbor Logistics", "Ready to chase"], ["i4", "NC-1011", "Cedar Health", "Ready to chase"],
  ["i5", "NC-1008", "Pinecrest Legal", "Ready to chase"], ["i6", "NC-1016", "Sakura Works", "Ready to chase"],
  ["i7", "NC-1018", "Gulf Trading", "Ready to chase"], ["i8", "NC-1002", "Northwind Consulting", "Ready to chase"],
  ["i9", "NC-1001", "Acme Studio Ltd", "Ready to chase"],
].map(([id, invoice_number, customer_name, next_step]) => ({ id, invoice_number, customer_name, next_step, status: { label: "" } })) };
const settings = { name: "Orbit Digital (demo)", time_zone: "Europe/London", home_currency: "USD", reply_to_email: "accounts@orbit.example.com",
  grace_days: 3, min_gap_days: 7, claim_check_days: 5, freshness_days: 3, escalation_after: 3, admin_only_approval: false, sending_enabled: false };
const row = (id: string, n: string, c: string, cur: string, e: number, total: string, paid: string, due: number, life: string, status: object, next: string, late: number) => ({
  id, invoice_number: n, customer_name: c, contact_email: `ap@${c.split(" ")[0]!.toLowerCase()}.example.com`, currency: cur, currency_exponent: e,
  total_minor: total, paid_minor: paid, credit_minor: "0", reversed_minor: "0", credit_reversed_minor: "0", balance_minor: String(BigInt(total) - BigInt(paid)),
  issue_date: back(due + 30), due_date: back(due), po_number: null, lifecycle: life, status, reason: "No reason recorded", next_step: next,
  review_date: today, needs_you_today: next !== "Nothing to do", chase: { allowed: life === "open", reason: "" }, position: late ? "overdue" : "not_due", days_late: late, active_holds: [] });
const invoiceList = { total: 21, limit: 100, offset: 0, items: [
  row("i1", "NC-1006", "Orion Analytics", "EUR", 2, "980000", "0", 102, "open", { code: "overdue", label: "Overdue (102 days)", tone: "accent" }, "Ready to chase", 102),
  row("i2", "NC-1003", "Harbor Logistics", "GBP", 2, "520000", "100000", 54, "open", { code: "partially_paid_overdue", label: "Partially paid: overdue", tone: "accent" }, "Ready to chase", 54),
  row("i3", "NC-1020", "Redwood Labs", "SGD", 2, "540000", "0", 35, "open", { code: "overdue", label: "Overdue (35 days)", tone: "accent" }, "Add an email", 35),
  row("i4", "NC-1011", "Cedar Health", "AUD", 2, "300000", "0", 29, "open", { code: "overdue", label: "Overdue (29 days)", tone: "accent" }, "Ready to chase", 29),
  row("i5", "NC-1008", "Pinecrest Legal", "USD", 2, "300000", "0", 24, "open", { code: "overdue", label: "Overdue (24 days)", tone: "accent" }, "Ready to chase", 24),
  row("i6", "NC-1016", "Sakura Works", "JPY", 0, "125000", "0", 15, "open", { code: "overdue", label: "Overdue (15 days)", tone: "accent" }, "Ready to chase", 15),
  row("i7", "NC-1018", "Gulf Trading", "KWD", 3, "310500", "0", 12, "open", { code: "overdue", label: "Overdue (12 days)", tone: "accent" }, "Ready to chase", 12),
  row("i8", "NC-1002", "Northwind Consulting", "USD", 2, "250000", "0", 11, "open", { code: "overdue", label: "Overdue (11 days)", tone: "accent" }, "Ready to chase", 11),
  row("i9", "NC-1001", "Acme Studio Ltd", "USD", 2, "65000", "0", 5, "open", { code: "overdue", label: "Overdue (5 days)", tone: "accent" }, "Ready to chase", 5),
  row("i10", "NC-1013", "Bright Media", "USD", 2, "230000", "0", 4, "open", { code: "overdue", label: "Overdue (4 days)", tone: "accent" }, "Ready to chase", 4),
  row("n1", "NC-1019", "Bright Media", "USD", 2, "110000", "0", -10, "open", { code: "sent", label: "Sent: due soon", tone: "neutral" }, "Nothing to do", 0),
  row("n2", "NC-1022", "Lumen Retail", "USD", 2, "60000", "0", -14, "open", { code: "sent", label: "Sent: due soon", tone: "neutral" }, "Nothing to do", 0),
  row("n3", "NC-1023", "Kite Studio", "INR", 2, "15000000", "0", -20, "open", { code: "sent", label: "Sent: due soon", tone: "neutral" }, "Nothing to do", 0),
  row("n4", "NC-1024", "Harbor Logistics", "EUR", 2, "75000", "0", -25, "open", { code: "sent", label: "Sent: due soon", tone: "neutral" }, "Nothing to do", 0),
  row("h1", "NC-1012", "Granite Works", "USD", 2, "180000", "0", 20, "open", { code: "on_hold", label: "On hold: cheque bounced", tone: "warn" }, "Cheque bounced", 20),
  row("p1", "NC-1004", "Sakura Works", "JPY", 0, "98000", "98000", 40, "settled", { code: "paid", label: "Paid", tone: "ok" }, "Nothing to do", 0),
  row("p2", "NC-1005", "Acme Studio Ltd", "USD", 2, "120000", "120000", 33, "settled", { code: "paid", label: "Paid", tone: "ok" }, "Nothing to do", 0),
  row("p3", "NC-1007", "Kite Studio", "INR", 2, "15000000", "15000000", 30, "settled", { code: "paid", label: "Paid", tone: "ok" }, "Nothing to do", 0),
  row("p4", "NC-1010", "Maple Events", "USD", 2, "90000", "95000", 18, "settled", { code: "overpaid", label: "Paid: overpaid, needs review", tone: "warn" }, "Overpaid: review", 0),
  row("d1", "NC-1021", "Maple Events", "USD", 2, "45000", "0", -30, "draft", { code: "draft", label: "Draft", tone: "neutral" }, "Nothing to do", 0),
  row("v1", "NC-1009", "Lumen Retail", "USD", 2, "30000", "0", 60, "void", { code: "void", label: "Void", tone: "neutral" }, "Nothing to do", 0),
] };
// the donut's details come from the same 21 invoices
const GROUP: Record<string, string> = Object.fromEntries([
  ["i1", "overdue"],
  ["i2", "overdue"],
  ["i3", "overdue"],
  ["i4", "overdue"],
  ["i5", "overdue"],
  ["i6", "overdue"],
  ["i7", "overdue"],
  ["i8", "overdue"],
  ["i9", "overdue"],
  ["i10", "overdue"],
  ["n1", "not_due"],
  ["n2", "not_due"],
  ["n3", "not_due"],
  ["n4", "not_due"],
  ["h1", "on_hold"],
  ["p1", "paid"],
  ["p2", "paid"],
  ["p3", "paid"],
  ["p4", "paid"],
  ["d1", "draft_void"],
  ["v1", "draft_void"],
]);
(overview as Record<string, unknown>).status_items = Object.fromEntries(["overdue", "not_due", "on_hold", "paid", "draft_void"].map((g) => [g,
  invoiceList.items.filter((i) => GROUP[i.id] === g).map((i) => ({ id: i.id, invoice_number: i.invoice_number, customer_name: i.customer_name, currency: i.currency,
    exponent: i.currency_exponent, amount_minor: g === "paid" || g === "draft_void" ? i.total_minor : i.balance_minor, status: (i.status as { label: string }).label, days_late: i.days_late }))]));
for (const i of invoiceList.items as Array<{ customer_name: string; customer_id?: string }>) i.customer_id = `c-${i.customer_name.toLowerCase().replace(/\W+/g, "-")}`;
const detail = { ...invoiceList.items[1], customer_id: "c1",
  holds: [{ id: "h1", type: "claimed_paid", reason: "Client says paid; reference UTR 1", until: back(-3), created_at: back(2) }],
  dispute: { id: "d1", reason: "rate", note: "12 hours, not 14", created_at: back(1) }, promise: null,
  contact: { id: "k1", name: "AP team", email: "ap@harbor.example.com", opted_out: false, opted_out_at: null },
  payments: [{ id: "p1", kind: "payment", amount_minor: "100000", currency: "GBP", paid_on: back(9), reference: "BANK-1", source: "csv" }],
  timeline: [{ at: `${back(40)}T10:00:00`, text: "Imported", by: null, reason: null }, { at: `${back(9)}T09:00:00`, text: "Payment recorded: £1,000.00", by: null, reason: null }] };
const draft = { id: "r1", customer_id: "c1", customer_name: "Harbor Logistics", recipient: "ap@harbor.example.com", subject: "Payment reminder: NC-1003 (Orbit Digital)",
  body: `Hi Harbor Logistics team,

- NC-1003: £4,200.00 due (due date passed)

Kind regards,
Orbit Digital`, template_name: "first", template_label: "First reminder",
  status: "blocked", block_reason: "The amount \"£4,300.00\" doesn't match the records",
  checks: { ok: false, problems: ["The amount \"£4,300.00\" doesn't match the records"], warnings: [] },
  facts_snapshot: { invoices: [{ id: "i2", number: "NC-1003", currency: "GBP", exponent: 2, total_minor: "520000", received_minor: "100000", credit_minor: "0", balance_minor: "420000", due_date: back(54), days_late: 54 }],
    totals: [{ currency: "GBP", exponent: 2, balance_minor: "420000" }], recipient: { email: "ap@harbor.example.com", name: null } },
  created_at: today, updated_at: today, content_hash: "x" };
const ready = { ...draft, id: "r2", customer_name: "Acme Studio Ltd", status: "draft", block_reason: null, checks: { ok: true, problems: [], warnings: [] }, subject: "Payment reminder: NC-1001 (Orbit Digital)" };
const approvedR = { ...ready, id: "r3", customer_name: "Pinecrest Legal", status: "approved", approval_expires_at: new Date(Date.now() + 47 * 3600e3).toISOString() };
const sentR = { ...ready, id: "r4", customer_name: "Northwind Consulting", status: "sent", sent_at: new Date(Date.now() - 3600e3).toISOString() };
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
// Milestone 6 (synthetic)
const activity = { week: { sent: 3, blocked: 1, replies: 2 }, paid_after_reminder: { reminded: 4, paid: 1 }, open_tasks: 2,
  latest_reply: { customer_name: "Harbor Logistics", contact_email: "ap@harbor.example.com", invoice_numbers: ["NC-1003"] },
  last_daily_run: { started_at: `${today} 01:30:04+00`, trigger: "schedule", summary: { drafted: 2, escalated: 1, skipped_open: 1, failed: 0, payments_stale: false } } };
const tasks = { tasks: [
  { id: "t1", kind: "needs_person", note: "3 reminders sent with no reply or payment: call or email them yourself before anything else is sent.", due_date: today, created_at: today, customer_id: "c3", customer_name: "Pinecrest Legal", invoice_id: null, invoice_number: null },
  { id: "t2", kind: "answer_reply", note: "Reply to the client: Which bank account should we use?", due_date: today, created_at: today, customer_id: "c4", customer_name: "Northwind Consulting", invoice_id: null, invoice_number: null }] };
const replies = { responses: [
  { id: "x1", customer_id: "c1", customer_name: "Harbor Logistics", category: "promise", received_on: back(1), note: "Half on Friday, the rest next month", actions: [{ invoice_id: "i2", action: "promise recorded", ok: true }], created_at: back(1), contact_email: "ap@harbor.example.com", invoice_numbers: ["NC-1003"] },
  { id: "x2", customer_id: "c4", customer_name: "Northwind Consulting", category: "question", received_on: back(2), note: "Which bank account should we use?", actions: [], created_at: back(2), contact_email: "billing@northwind.example.com", invoice_numbers: [] },
  { id: "x3", customer_id: "c2", customer_name: "Acme Studio Ltd", category: "payment_claimed", received_on: back(3), note: "UTR 99812", actions: [{ invoice_id: "i1", action: "client says paid: checking", ok: true }], created_at: back(3), contact_email: "ap@acme.example.com", invoice_numbers: ["NC-1001"] }] };
const audit = { events: [
  { id: "a1", at: `${today} 09:12:00+00`, actor: "u1", actor_label: "sam.rivera@example.com", entity: "customer", entity_id: "c1", action: "reply_recorded", reason: null, before: null, after: { category: "promise", invoices: 1 } },
  { id: "a2", at: `${today} 01:30:05+00`, actor: "u1", actor_label: "sam.rivera@example.com", entity: "job", entity_id: "j1", action: "daily_job_ran", reason: "Daily job (scheduled)", before: null, after: { drafted: 2, escalated: 1 } },
  { id: "a3", at: `${back(1)} 16:40:00+00`, actor: "u2", actor_label: "ops@example.com", entity: "reminder", entity_id: "r4", action: "reminder_sent", reason: null, before: null, after: { to: "ap@northwind.example.com" } },
  { id: "a4", at: `${back(1)} 16:39:00+00`, actor: "u1", actor_label: "sam.rivera@example.com", entity: "reminder", entity_id: "r4", action: "reminder_approved", reason: null, before: null, after: null }], limit: 100, offset: 0 };
const team = { members: [{ user_id: "u1", email: "sam.rivera@example.com", role: "admin", created_at: back(30) }, { user_id: "u2", email: "ops@example.com", role: "member", created_at: back(20) }, { user_id: "u3", email: "auditor@example.com", role: "viewer", created_at: back(5) }] };
const ops = { generated_at: new Date().toISOString(), businesses: [
  { business_id: "b1", business_name: "Orbit Digital (demo)", members: 3, invoices: 21, open_invoices: 15, open_drafts: 3, sent_7d: 3, blocked_7d: 1, failed_or_unknown_7d: 0, failed_imports_7d: 1, payments_fresh_on: back(5), sending_enabled: true, last_daily_run: `${today} 01:30:04+00`, last_daily_ok: true },
  { business_id: "b2", business_name: "Webverse Arena", members: 1, invoices: 8, open_invoices: 6, open_drafts: 1, sent_7d: 1, blocked_7d: 0, failed_or_unknown_7d: 1, failed_imports_7d: 0, payments_fresh_on: null, sending_enabled: false, last_daily_run: null, last_daily_ok: null }] };
const m6 = (path: string) => path.startsWith("/clients/overview") ? clientsList : /^\/clients\/c/.test(path) ? clientDetail : path === "/dashboard/activity" ? activity : path === "/tasks" ? tasks : path.startsWith("/responses") ? replies : path.startsWith("/audit") ? audit
  : path === "/clients" ? { clients: [{ id: "c1", name: "Harbor Logistics", email: "ap@harbor.example.com", invoices: [{ id: "i2", number: "NC-1003" }] }, { id: "c4", name: "Northwind Consulting", email: "billing@northwind.example.com", invoices: [] }] }
  : path === "/team" ? team : path === "/ops/health" ? ops : path === "/jobs/daily/run" ? activity.last_daily_run.summary : path.startsWith("/tasks/") ? {} : null;
export const warmUp = async () => true;
const navCounts = { total_invoices: 21, open_invoices: 15, ready_clients: 9, drafts_open: 2, drafts_blocked: 1, payments_stale: true, payments_fresh_on: back(5) };
export async function api<T>(path: string): Promise<T> {
  const r = m6(path) ?? (path === "/nav-counts" ? navCounts : path === "/dashboard/outstanding" ? outstanding : path === "/dashboard/overview" ? overview : path === "/priority" ? priority
    : path === "/needs-you-today" ? needs : path === "/settings" ? settings : path.endsWith("/detail") ? detail : path.startsWith("/invoices") ? invoiceList
    : path === "/reminders" ? { open: [draft, ready, approvedR], recent: [sentR] } : path === "/reminders/r2" ? ready : path === "/reminders/r3" ? approvedR : path === "/reminders/r4" ? sentR : path.startsWith("/reminders/") ? draft : me);
  return r as T;
}
