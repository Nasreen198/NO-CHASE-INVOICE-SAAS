// Local design preview only (synthetic data). Not part of the app build.
export * from "../src/lib/api";
const today = new Date().toISOString().slice(0, 10);
const back = (n: number) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
const me = { user: { id: "u1", email: "nasreen@example.com" }, membership: { role: "admin" }, business: { id: "b1", name: "Orbit Digital (demo)", time_zone: "UTC", home_currency: "USD" } };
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
  { id: "i1", invoice_number: "NC-1006", customer_name: "Orion Analytics", next_step: "Ready to chase", status: { label: "Overdue" } },
  { id: "x2", invoice_number: "NC-1012", customer_name: "Granite Works", next_step: "Cheque bounced", status: { label: "On hold" } },
  { id: "i3", invoice_number: "NC-1020", customer_name: "Redwood Labs", next_step: "Add an email", status: { label: "Overdue" } },
  { id: "x4", invoice_number: "NC-1010", customer_name: "Maple Events", next_step: "Overpaid: review", status: { label: "Paid" } },
  { id: "x5", invoice_number: "NC-1013", customer_name: "Bright Media", next_step: "Ready to chase", status: { label: "Overdue" } },
] };
export async function api<T>(path: string): Promise<T> {
  const r = path === "/dashboard/outstanding" ? outstanding : path === "/dashboard/overview" ? overview : path === "/priority" ? priority : path === "/needs-you-today" ? needs : me;
  return r as T;
}
