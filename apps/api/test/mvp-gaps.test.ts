/** MVP completion (2026-12-16): the gaps found between Approve and Send, and the overpayment wording. TEST project only, synthetic data. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, type Harness, type J } from "./m13-harness.js";

vi.setConfig({ testTimeout: 180_000, hookTimeout: 240_000 });
let h: Harness;
beforeAll(async () => { h = await createHarness("mvpg", ["Gapa", "Gapb", "Gapc"]); });
afterAll(async () => { await h?.close(); });
const counts = async () => (await h.call(h.member, "GET", "/nav-counts")).json() as J;
const priority = async (id: string) => ((await h.call(h.member, "GET", "/priority")).json().clients as J[]).find((c) => c.customer_id === id);

describe("an approved reminder still needs a person to press Send", () => {
  it("stays in the count, and the priority list links to it instead of offering a second one", async () => {
    const before = (await counts()).drafts_open as number;
    const id = await h.draftFor("Gapa");
    expect((await counts()).drafts_open).toBe(before + 1);
    await h.approve(id);
    expect((await counts()).drafts_open).toBe(before + 1);
    expect((await priority(await h.cid("Gapa"))).draft_id).toBe(id);
    const again = await h.call(h.member, "POST", "/reminders/generate", { customer_id: await h.cid("Gapa") });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: "reminder_waiting", details: { reminder_id: id } });
  });
});

describe("an overpayment", () => {
  it("is written as money in the invoice's currency, never as minor units", async () => {
    const inv = await h.invoiceOf("Gapb"); // USD 201.00
    const r = await h.call(h.member, "POST", `/invoices/${inv}/payments`, { amount: "251.50", currency: "USD", paid_on: h.today });
    expect(r.statusCode, r.body).toBe(201);
    const { rows } = await h.owner.query("select note from followup_tasks where invoice_id = $1 and kind = 'overpaid_review'", [inv]);
    expect(rows.map((x: J) => x.note)).toEqual(["Overpaid by USD 50.50. Check and refund or credit."]);
  });
  it("works for a currency without decimals", async () => {
    const inv = await h.invoiceOf("Gapc");
    await h.owner.query("update invoices set currency = 'JPY', currency_exponent = 0, total_minor = 500 where id = $1", [inv]);
    const r = await h.call(h.member, "POST", `/invoices/${inv}/payments`, { amount: "750", currency: "JPY", paid_on: h.today });
    expect(r.statusCode, r.body).toBe(201);
    const { rows } = await h.owner.query("select note from followup_tasks where invoice_id = $1 and kind = 'overpaid_review'", [inv]);
    expect(rows[0].note).toBe("Overpaid by JPY 250. Check and refund or credit.");
  });
});
