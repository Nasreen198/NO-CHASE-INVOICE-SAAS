/**
 * Milestone 3 rules engine, pure tests (no database; runs in CI).
 * M3-T01 parity with fixtures/sample-invoices.csv (as checked by scripts/reference_rules.py), plus boundaries.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addBusinessDays, chaseGate, evaluate, nextBusinessDay, type InvoiceFacts } from "../src/rules.js";
import { toDecimal } from "../src/money.js";

type Fx = Record<string, string>;
const FIXTURES: Fx[] = (() => {
  const [head, ...lines] = readFileSync(new URL("../../../fixtures/sample-invoices.csv", import.meta.url), "utf8").trim().split(/\r?\n/);
  const cols = head!.split(",");
  return lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [cols[i]!, v])));
})();
const AS_OF = "2026-11-20";

/** Fixture row -> the facts the product loads from the database. */
function facts(r: Fx, tenant = r.tenant_id): InvoiceFacts {
  const total = BigInt(r.total_minor!);
  const received = BigInt(r.paid_minor!) - BigInt(r.reversed_minor!) + BigInt(r.credit_minor!);
  const holds: InvoiceFacts["holds"] = [];
  if (r.hold_reason === "manual_hold") holds.push({ type: "manual", until: r.hold_until || null, reason: null, createdOn: "2026-11-01" });
  else if (r.hold_reason) holds.push({ type: r.hold_reason as never, until: null, reason: null, createdOn: "2026-11-01" });
  if (r.claimed_paid_on) holds.push({ type: "claimed_paid", until: addBusinessDays(r.claimed_paid_on, 5), reason: null, createdOn: r.claimed_paid_on });
  return {
    sameBusiness: r.tenant_id === tenant,
    lifecycle: r.lifecycle_status === "paid" ? "settled" : (r.lifecycle_status as InvoiceFacts["lifecycle"]),
    currency: r.currency!, exponent: Number(r.currency_exponent),
    totalMinor: total, paidOrCreditedMinor: received, balanceMinor: total - received,
    dueDate: r.due_date || null,
    dispute: r.dispute_status === "open" ? { reason: r.dispute_reason!, openedOn: "2026-11-01" } : null,
    holds,
    promise: r.promise_date ? { date: r.promise_date, amountMinor: r.promise_amount_minor ? BigInt(r.promise_amount_minor) : null, kept: false, createdOn: "2026-11-01" } : null,
    contact: { email: r.contact_email || null, optedOut: r.contact_opted_out === "true" },
    paymentsFreshOn: r.payments_imported_on || null,
    lastReminderOn: r.last_reminder_on || null,
  };
}

/** The fixture writes promise amounts as raw minor units and drops commas; the product shows "USD 2100.00". */
function expectedLabel(r: Fx): string {
  let e = r.expected_display_status!;
  if (r.promise_amount_minor) e = e.replace(r.promise_amount_minor, `${r.currency} ${toDecimal(r.promise_amount_minor, Number(r.currency_exponent))}`);
  return e;
}
const norm = (s: string) => s.replace(/,/g, "").toLowerCase();

describe("M3-T01 / REQ-DATA-001: parity with the 20 golden fixtures (as of 2026-11-20)", () => {
  for (const r of FIXTURES) {
    it(`${r.invoice_id}: ${r.expected_display_status}`, () => {
      const ev = evaluate(facts(r), AS_OF);
      expect(norm(ev.status.label)).toBe(norm(expectedLabel(r)));
      expect(ev.chase.allowed).toBe(r.expected_chase_allowed === "yes");
      expect(ev.chase.reason).toBe(r.expected_block_reason);
    });
  }
  it("evaluating the same data twice gives identical results (FR-06 AC3)", () => {
    for (const r of FIXTURES) expect(evaluate(facts(r), AS_OF)).toEqual(evaluate(facts(r), AS_OF));
  });
});

const fx = (id: string) => FIXTURES.find((r) => r.invoice_id === id)!;

describe("boundaries", () => {
  it("M3-T02 / FR-06 AC1: due on the 20th is not overdue on the 20th, overdue on the 21st", () => {
    const f = facts(fx("inv-003"));
    expect(evaluate(f, "2026-11-20").status.label).toBe("Due today");
    expect(chaseGate(f, "2026-11-20").reason).toBe("Not due");
    expect(evaluate(f, "2026-11-21").status.label).toBe("Overdue (1 day)");
    expect(chaseGate({ ...f, paymentsFreshOn: "2026-11-21" }, "2026-11-21").allowed).toBe(true);
  });
  it("M3-T03 / FR-09 AC1: a promise for the 25th holds through the 28th, eligible on the 29th", () => {
    const base = { ...facts(fx("inv-004")), promise: { date: "2026-11-25", amountMinor: null, kept: false, createdOn: "2026-11-20" } };
    expect(chaseGate({ ...base, paymentsFreshOn: "2026-11-28" }, "2026-11-28").reason).toBe("Promised");
    const on29 = { ...base, paymentsFreshOn: "2026-11-29" };
    expect(chaseGate(on29, "2026-11-29").allowed).toBe(true);
    expect(evaluate(on29, "2026-11-29").status.label).toBe("Broken promise");
    expect(evaluate(on29, "2026-11-29").nextStep).toBe("Follow up on promised date");
  });
  it("FR-09: a kept promise no longer holds", () => {
    const f = { ...facts(fx("inv-014")), promise: { date: "2026-11-25", amountMinor: 1000n, kept: true, createdOn: "2026-11-10" } };
    expect(evaluate(f, AS_OF).status.code).not.toBe("promised");
  });
  it("M3-T09: wrong tenant is checked before anything else", () => {
    expect(chaseGate(facts(fx("inv-020"), "t-01"), AS_OF)).toEqual({ allowed: false, reason: "Wrong tenant" });
    expect(chaseGate(facts(fx("inv-011"), "t-02"), AS_OF).reason).toBe("Wrong tenant"); // even when disputed
  });
  it("FR-06 edge: dispute plus opt-out together: both must clear", () => {
    const f = { ...facts(fx("inv-004")), dispute: { reason: "rate", openedOn: "2026-11-10" }, contact: { email: "a@x.example.com", optedOut: true } };
    expect(chaseGate(f, AS_OF).reason).toBe("Disputed");
    expect(chaseGate({ ...f, dispute: null }, AS_OF).reason).toBe("Contact opted out");
    expect(evaluate(f, AS_OF).activeHolds.map((h) => h.type)).toEqual(["disputed", "opted_out"]);
  });
  it("FR-10: claimed paid blocks until a person acts; after the check date it needs you", () => {
    const f = { ...facts(fx("inv-004")), holds: [{ type: "claimed_paid" as const, until: "2026-11-25", reason: null, createdOn: "2026-11-18" }] };
    expect(chaseGate(f, AS_OF).reason).toBe("Client says paid: checking");
    expect(evaluate(f, AS_OF)).toMatchObject({ needsYouToday: false, reviewDate: "2026-11-25" });
    expect(evaluate(f, "2026-11-25")).toMatchObject({ needsYouToday: true, nextStep: "Payment not found: ask for the payment reference" });
    expect(chaseGate(f, "2026-12-10").reason).toBe("Client says paid: checking"); // never auto-chased
  });
  it("FR-10: check date = claim + 5 business days (weekends skipped)", () => {
    expect(addBusinessDays("2026-11-18", 5)).toBe("2026-11-25"); // Wed -> Wed
    expect(addBusinessDays("2026-11-20", 5)).toBe("2026-11-27"); // Fri -> Fri
  });
  it("FR-08: a review date on a weekend moves to Monday", () => {
    expect(nextBusinessDay("2026-11-21")).toBe("2026-11-23"); // Sat
    expect(nextBusinessDay("2026-11-22")).toBe("2026-11-23"); // Sun
    const f = { ...facts(fx("inv-004")), holds: [{ type: "manual" as const, until: "2026-11-20", reason: "client on leave", createdOn: "2026-11-10" }] };
    expect(evaluate(f, "2026-11-19").reviewDate).toBe("2026-11-23"); // hold ends Fri 20 -> review Sat 21 -> Mon 23
  });
  it("FR-08: an ended manual hold asks 'chase or hold again?'", () => {
    const f = { ...facts(fx("inv-016")) };
    expect(evaluate(f, AS_OF)).toMatchObject({ reason: "Hold ended on 2026-11-18", nextStep: "Hold ended: chase or hold again?", needsYouToday: true });
  });
  it("M3-T08: stale payment data blocks", () => {
    expect(chaseGate({ ...facts(fx("inv-004")), paymentsFreshOn: "2026-11-16" }, AS_OF).reason).toBe("Payment data stale");
    expect(chaseGate({ ...facts(fx("inv-004")), paymentsFreshOn: null }, AS_OF).reason).toBe("Payment data stale");
    expect(chaseGate({ ...facts(fx("inv-004")), paymentsFreshOn: "2026-11-17" }, AS_OF).allowed).toBe(true);
  });
});

describe("M3-T10 / FR-07: every invoice has a reason and a next step", () => {
  it("non-empty for all 20 fixtures; no guessed reasons", () => {
    for (const r of FIXTURES) {
      const ev = evaluate(facts(r), AS_OF);
      expect(ev.reason, r.invoice_id).not.toBe("");
      expect(ev.nextStep, r.invoice_id).not.toBe("");
    }
    expect(evaluate(facts(fx("inv-004")), AS_OF).reason).toBe("No reason recorded"); // FR-07 AC1
  });
  it("FR-07 AC2: a disputed invoice shows 'Disputed: rate/hours' and 'Needs a person'", () => {
    const ev = evaluate({ ...facts(fx("inv-004")), dispute: { reason: "rate", openedOn: "2026-11-10" } }, AS_OF);
    expect(ev.reason).toBe("Disputed: rate/hours");
    expect(ev.nextStep).toMatch(/^Needs a person/);
  });
  it("FR-07 examples: missing PO, broken promise, claim unverified", () => {
    expect(evaluate(facts(fx("inv-017")), AS_OF).nextStep).toBe("Ask for PO number");
    expect(evaluate(facts(fx("inv-015")), AS_OF).nextStep).toBe("Follow up on promised date");
    expect(evaluate(facts(fx("inv-018")), "2026-11-25").nextStep).toBe("Payment not found: ask for the payment reference");
  });
});

describe("Milestone 3 audit fixes (pure)", () => {
  it("V3-10: on a weekend, nothing is due for review until Monday", () => {
    const f = facts(fx("inv-004")); // overdue and ready to chase
    const sat = evaluate({ ...f, paymentsFreshOn: "2026-11-21" }, "2026-11-21");
    expect(sat).toMatchObject({ needsYouToday: false, reviewDate: "2026-11-23" });
    const mon = evaluate({ ...f, paymentsFreshOn: "2026-11-23" }, "2026-11-23");
    expect(mon).toMatchObject({ needsYouToday: true, reviewDate: "2026-11-23" });
  });
  it("V3-09 (FR-07): an active promise is listed among the holds", () => {
    const f = { ...facts(fx("inv-017")), promise: { date: "2026-11-25", amountMinor: null, kept: false, createdOn: "2026-11-19" } };
    expect(evaluate(f, AS_OF).activeHolds.map((h) => h.type)).toEqual(["promised", "missing_po"]);
  });
  it("V3-11: a reviewed overpayment no longer needs you", () => {
    const f = facts(fx("inv-010"));
    expect(evaluate(f, AS_OF).needsYouToday).toBe(true);
    expect(evaluate({ ...f, overpaidReviewOpen: false }, AS_OF)).toMatchObject({ needsYouToday: false, nextStep: "Nothing to do (overpayment reviewed)" });
  });
});
