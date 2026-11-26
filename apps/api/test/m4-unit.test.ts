/**
 * Milestone 4 unit tests: templates, fact check, policy check, priority. No database (runs in CI).
 */
import { describe, expect, it } from "vitest";
import { factCheck, policyCheck, runChecks } from "../src/checks.js";
import { rank, type PriorityInvoice } from "../src/priority.js";
import { formatAmount, formatDate, render, type FactsSnapshot, type SnapshotInvoice } from "../src/templates.js";

const inv = (o: Partial<SnapshotInvoice> & { number: string }): SnapshotInvoice => ({
  id: o.number, currency: "USD", exponent: 2, total_minor: "100000", received_minor: "0", credit_minor: "0", balance_minor: "100000",
  issue_date: "2026-10-01", due_date: "2026-10-31", days_late: 20, promise_date: null, ...o,
});
const snap = (invoices: SnapshotInvoice[], template: FactsSnapshot["template"] = "first"): FactsSnapshot => {
  const tot = new Map<string, { currency: string; exponent: number; balance_minor: string }>();
  for (const i of invoices) {
    const t = tot.get(i.currency) ?? { currency: i.currency, exponent: i.exponent, balance_minor: "0" };
    t.balance_minor = (BigInt(t.balance_minor) + BigInt(i.balance_minor)).toString();
    tot.set(i.currency, t);
  }
  return {
    business: { id: "b", name: "Orbit Digital" }, customer: { id: "c", name: "Kite Studio" },
    recipient: { contact_id: "k", name: null, email: "finance@kite.example.com" }, template, today: "2026-11-20", invoices,
    totals: [...tot.values()].sort((x, y) => x.currency.localeCompare(y.currency)),
  };
};
// The Complete PRD §20.4 example: INV-104 $1,000 with $400 received, INV-109 $250.
const KITE = snap([
  inv({ number: "INV-104", total_minor: "100000", received_minor: "40000", balance_minor: "60000", due_date: "2026-10-31" }),
  inv({ number: "INV-109", total_minor: "25000", balance_minor: "25000", due_date: "2026-11-05", issue_date: "2026-10-06" }),
], "partial");

describe("templates (FR-12, AS-07 draft wording)", () => {
  it("M4-T02 / FR-12 AC1: two invoices, one message, total $850.00", () => {
    const { subject, body } = render(KITE);
    expect(subject).toBe("Payment reminder: INV-104 and INV-109 (Orbit Digital)");
    expect(body).toContain("Thank you for your payment of $400.00 towards INV-104.");
    expect(body).toContain("- INV-104: $1,000.00 invoiced, $400.00 received, $600.00 due (due 31 Oct 2026)");
    expect(body).toContain("- INV-109: $250.00 due (due 5 Nov 2026)");
    expect(body).toContain("Total outstanding: $850.00");
    expect(runChecks(KITE, subject, body, ["INV-200"]).ok).toBe(true);
  });
  it("M4-T03: INR and USD give two totals, never one combined figure", () => {
    const s = snap([inv({ number: "A-1" }), inv({ number: "A-2", currency: "INR", total_minor: "35000000", balance_minor: "35000000" })]);
    const { subject, body } = render(s);
    expect(body).toContain("Total outstanding: ₹350,000.00 and $1,000.00");
    expect(runChecks(s, subject, body, []).ok).toBe(true);
  });
  it("JPY and KWD keep their own decimals", () => {
    expect(formatAmount("125000", "JPY", 0)).toBe("¥125,000");
    expect(formatAmount("310500", "KWD", 3)).toBe("KWD 310.500");
    expect(formatDate("2026-11-05")).toBe("5 Nov 2026");
  });
  it("M4-T06 / AC-12: missing PO asks for the PO, not for payment", () => {
    const s = snap([inv({ number: "PO-1" })], "po_request");
    const { subject, body } = render(s);
    expect(subject).toBe("PO number needed: PO-1 (Orbit Digital)");
    expect(body).not.toMatch(/due|outstanding|payment of/i);
    expect(runChecks(s, subject, body, []).ok).toBe(true);
  });
  it("every template passes its own checks", () => {
    for (const t of ["first", "follow_up", "partial", "broken_promise", "po_request"] as const) {
      const s = { ...KITE, template: t, invoices: KITE.invoices.map((i) => ({ ...i, promise_date: t === "broken_promise" ? "2026-11-12" : null })) };
      const r = render(s);
      expect(runChecks(s, r.subject, r.body, ["X-9"]), t).toMatchObject({ ok: true });
    }
  });
});

describe("M4-T04 / AC-13: seeded fact errors are caught (100%)", () => {
  const { subject, body } = render(KITE);
  const cases: Array<[string, string, RegExp]> = [
    ["wrong balance", body.replace("$600.00 due", "$650.00 due"), /\$650\.00/],
    ["wrong total", body.replace("Total outstanding: $850.00", "Total outstanding: $900.00"), /\$900\.00/],
    ["amount without symbol", `${body}\nPlease pay 4,000.00 today.`, /4,000\.00/],
    ["missing invoice", body.replace(/^- INV-109.*$/m, ""), /INV-109 is missing/],
    ["another invoice mentioned", `${body}\nAlso INV-200 is open.`, /INV-200 is not part/],
    ["wrong date", body.replace("31 Oct 2026", "30 Oct 2026"), /30 Oct 2026/],
    ["wrong ISO date", `${body}\nDue 2026-09-01.`, /2026-09-01/],
    ["currency code amount", `${body}\nUSD 12.34 extra.`, /USD 12\.34/],
  ];
  for (const [name, text, re] of cases) {
    it(name, () => {
      const r = factCheck(KITE, subject, text, ["INV-200"]);
      expect(r.ok).toBe(false);
      expect(r.problems.join(" | ")).toMatch(re);
    });
  }
  it("the untouched draft passes", () => expect(factCheck(KITE, subject, body, ["INV-200"]).ok).toBe(true));
});

describe("M4-T05 / FR-12 AC2: policy check names the phrase", () => {
  it("blocks fees, threats and links", () => {
    expect(policyCheck("Reminder", "A late fee of $50 will be applied.").problems).toEqual(['"late fee" is not allowed in a reminder']);
    expect(policyCheck("Reminder", "We may take Legal Action.").problems).toEqual(['"legal action" is not allowed in a reminder']);
    expect(policyCheck("Reminder", "Pay at https://pay.example.com").problems).toEqual(["Links are not allowed in a reminder"]);
    expect(policyCheck("Final demand", "x").problems[0]).toMatch(/final demand/);
    expect(policyCheck("Hello", "Thanks for your help.").ok).toBe(true);
  });
});

describe("M4-T01 / FR-11: priority order and reasons", () => {
  const p = (o: Partial<PriorityInvoice> & { id: string }): PriorityInvoice => ({
    number: o.id, currency: "USD", exponent: 2, balance_minor: "100000", due_date: "2026-10-31", days_late: 20, broken_promise_date: null, reminder_count: 0, ...o,
  });
  const clients = [
    { customer_id: "a", customer_name: "A Co", invoices: [p({ id: "a1", days_late: 30 })] },
    { customer_id: "b", customer_name: "B Co", invoices: [p({ id: "b1", days_late: 10, broken_promise_date: "2026-11-12" })] },
    { customer_id: "c", customer_name: "C Co", invoices: [p({ id: "c1", days_late: 30, balance_minor: "500000" })] },
    { customer_id: "d", customer_name: "D Co", invoices: [p({ id: "d1", days_late: 30, balance_minor: "500000", reminder_count: 1 })] },
    { customer_id: "e", customer_name: "E Co", invoices: [p({ id: "e1", days_late: 30, currency: "INR", balance_minor: "100", due_date: "2026-10-01" })] },
  ];
  it("broken promise first, then days late, then amount (same currency only), fewer reminders, earlier due date", () => {
    // c vs d: same USD amount, c has fewer reminders. e (INR) is never compared by amount with USD: its earlier due date wins.
    expect(rank(clients).map((c) => c.customer_id)).toEqual(["b", "e", "c", "d", "a"]);
  });
  it("FR-11 AC1: the same inputs give the same order, whatever the input order", () => {
    expect(rank([...clients].reverse()).map((c) => c.customer_id)).toEqual(rank(clients).map((c) => c.customer_id));
  });
  it("M4-T05-ish / AC5: every row has a reason sentence with its factors", () => {
    const r = rank(clients);
    expect(r.find((c) => c.customer_id === "b")!.reason).toBe("$1,000.00 · 10 days late · promise missed 12 Nov 2026 · no reminder sent yet");
    const two = rank([{ customer_id: "k", customer_name: "Kite", invoices: [p({ id: "k1", balance_minor: "60000", days_late: 20 }), p({ id: "k2", balance_minor: "25000", days_late: 15 })] }]);
    expect(two[0]!.reason).toBe("$850.00 across 2 invoices · 20 days late (oldest) · no reminder sent yet");
  });
  it("mixed currencies are listed side by side, never summed", () => {
    const r = rank([{ customer_id: "m", customer_name: "Mixed", invoices: [p({ id: "m1" }), p({ id: "m2", currency: "INR", balance_minor: "35000000" })] }]);
    expect(r[0]!.reason).toMatch(/^₹350,000\.00 and \$1,000\.00 across 2 invoices/);
  });
});

describe("Milestone 4 audit: the reviewer's bypasses are now caught (V4-01, V4-02)", () => {
  const { subject, body } = render(KITE);
  const fact = (extra: string, replace?: [string, string]) =>
    factCheck(KITE, subject, replace ? body.replace(replace[0], replace[1]) : `${body}\n${extra}`, ["INV-200", "1042"]);
  const policy = (extra: string) => policyCheck(subject, `${body}\n${extra}`);

  const policyBypasses = [
    "late fees", "late-fee", "Late  fee", "legal\naction", "lawyers", "attorneys", "courts", "debt collectors", "debt-collector",
    "collection agencies", "penalties", "interest", "charges", "surcharge", "admin fee", "discount", "legal proceedings",
    "we will sue", "credit score", "suspend your account", "final notice", "Pay at pay.example.com", "bit.ly/abc", "mailto:x@y.com", "<a href='x'>here</a>",
  ];
  for (const p of policyBypasses) it(`policy blocks: ${JSON.stringify(p)}`, () => expect(policy(p).ok).toBe(false));
  it("the reviewer's combined example is blocked", () => {
    expect(runChecks(KITE, subject, `${body}\nUnpaid accounts are passed to our lawyers and debt collectors. Pay at pay.example.com by 30/11/2026.`, []).ok).toBe(false);
  });
  it("no false positive on 'courtesy', an email address or the plain template", () => {
    expect(policy("As a courtesy, here is a summary. Reply to finance@kite.example.com.").ok).toBe(true);
  });

  const factBypasses: Array<[string, string, [string, string]?]> = [
    ["bare words: 650 dollars", "Please pay 650 dollars."],
    ["amount in words", "Please pay fifty dollars today."],
    ["lowercase code", "usd 650 is due."],
    ["percentage", "5% interest applies."],
    ["wrong currency on the total", "", ["Total outstanding: $850.00", "Total outstanding: €850.00"]],
    ["fake total (one invoice's balance)", "", ["Total outstanding: $850.00", "Total outstanding: $600.00"]],
    ["amounts swapped between invoices", "", ["$600.00 due (due 31 Oct 2026)", "$250.00 due (due 31 Oct 2026)"]],
    ["due dates swapped between invoices", "", ["(due 31 Oct 2026)", "(due 5 Nov 2026)"]],
    ["numeric date", "Please pay by 30/10/2026."],
    ["month and day, no year", "Please pay by October 30."],
    ["ordinal date", "Please pay by 30th Oct 2026."],
    ["US-style date", "Please pay by Oct 30, 2026."],
    ["slash ISO-ish date", "Please pay by 2026/10/30."],
    ["no year", "Please pay by 1 Dec."],
    ["amount containing another invoice's number", "We received $1042.99 last week."],
    ["another numeric invoice", "See also invoice 1042."],
  ];
  for (const [name, extra, replace] of factBypasses) {
    it(`fact check blocks: ${name}`, () => expect(fact(extra, replace).ok, JSON.stringify(fact(extra, replace).problems)).toBe(false));
  }

  it("V4-07: names with numbers and short invoice numbers don't block a correct template", () => {
    const s = { ...KITE, business: { id: "b", name: "Studio 1.5" }, customer: { id: "c", name: "Bolt 2,000 Ltd" } };
    const r = render(s);
    expect(runChecks(s, r.subject, r.body, ["3", "12"]).problems).toEqual([]);
  });
  it("every template passes for JPY, KWD and INR", () => {
    for (const [cur, exp, total] of [["JPY", 0, "125000"], ["KWD", 3, "310500"], ["INR", 2, "35000000"]] as const) {
      for (const t of ["first", "follow_up", "partial", "broken_promise", "po_request"] as const) {
        const s = snap([inv({ number: "Z-1", currency: cur, exponent: exp, total_minor: total, balance_minor: t === "partial" ? String(BigInt(total) - 1000n) : total,
          received_minor: t === "partial" ? "1000" : "0", promise_date: t === "broken_promise" ? "2026-11-12" : null })], t);
        const r = render(s);
        expect(runChecks(s, r.subject, r.body, []).problems, `${cur} ${t}`).toEqual([]);
      }
    }
  });
});

describe("V4-05: the priority order is the same for every input order", () => {
  const p = (id: string, currency: string, minor: string): PriorityInvoice => ({
    id, number: id, currency, exponent: 2, balance_minor: minor, due_date: "2026-10-31", days_late: 20, broken_promise_date: null, reminder_count: 0,
  });
  const zed = { customer_id: "z", customer_name: "Zed", invoices: [p("z1", "USD", "100000")] };
  const mid = { customer_id: "m", customer_name: "Mid", invoices: [p("m1", "EUR", "5000")] };
  const alpha = { customer_id: "a", customer_name: "Alpha", invoices: [p("a1", "USD", "5000")] };
  const perms = [[zed, mid, alpha], [zed, alpha, mid], [mid, zed, alpha], [mid, alpha, zed], [alpha, zed, mid], [alpha, mid, zed]];
  it("all six orders give one ranking, with USD 1,000 above USD 50", () => {
    const results = perms.map((x) => rank(x).map((c) => c.customer_id).join(""));
    expect(new Set(results).size).toBe(1);
    const order = results[0]!;
    expect(order.indexOf("z")).toBeLessThan(order.indexOf("a"));
  });
});

describe("M5 find: a client name that is part of its invoice numbers", () => {
  it("client 'Acme' with invoice ACME-001: the line keeps its invoice, so its due date and amount are accepted", async () => {
    const { runChecks } = await import("../src/checks.js");
    const { render } = await import("../src/templates.js");
    const s = {
      business: { id: "b", name: "Orbit Digital" }, customer: { id: "c", name: "Acme" },
      recipient: { contact_id: "k", name: null, email: "ap@acme.example.com" }, template: "first" as const, today: "2026-11-26",
      invoices: [{ id: "i", number: "ACME-001", currency: "USD", exponent: 2, total_minor: "10900", received_minor: "0", credit_minor: "0",
        balance_minor: "10900", issue_date: null, due_date: "2026-11-06", days_late: 20, promise_date: null }],
      totals: [{ currency: "USD", exponent: 2, balance_minor: "10900" }],
    };
    const { subject, body } = render(s);
    expect(runChecks(s, subject, body, [])).toMatchObject({ ok: true, problems: [] });
  });
});

describe("V5 review: a client name containing one of its invoice numbers", () => {
  it("client 'Studio A-54' with invoices A-54 and A-77: the line about A-77 can't borrow invoice A-54's amount", async () => {
    const { runChecks } = await import("../src/checks.js");
    const inv = (id: string, number: string, bal: string, due: string) => ({ id, number, currency: "USD", exponent: 2, total_minor: bal, received_minor: "0",
      credit_minor: "0", balance_minor: bal, issue_date: null, due_date: due, days_late: 10, promise_date: null });
    const s = {
      business: { id: "b", name: "Orbit Digital" }, customer: { id: "c", name: "Studio A-54" },
      recipient: { contact_id: "k", name: null, email: "ap@studioa54.example.com" }, template: "first" as const, today: "2026-11-27",
      invoices: [inv("i1", "A-54", "50000", "2026-11-10"), inv("i2", "A-77", "20000", "2026-11-12")],
      totals: [{ currency: "USD", exponent: 2, balance_minor: "70000" }],
    };
    // A-77's line names the client (whose name contains "A-54") and states A-54's amount and due date
    const bad = "Hi Studio A-54 team,\n- A-54: $500.00 due (due 10 Nov 2026)\n- A-77 for Studio A-54: $500.00 due (due 10 Nov 2026)\nKind regards,\nOrbit Digital";
    expect(runChecks(s, "Payment reminder: A-54, A-77 (Orbit Digital)", bad, []).ok).toBe(false);
    const good = "Hi Studio A-54 team,\n- A-54: $500.00 due (due 10 Nov 2026)\n- A-77: $200.00 due (due 12 Nov 2026)\nKind regards,\nOrbit Digital";
    expect(runChecks(s, "Payment reminder: A-54, A-77 (Orbit Digital)", good, [])).toMatchObject({ ok: true });
  });
});

