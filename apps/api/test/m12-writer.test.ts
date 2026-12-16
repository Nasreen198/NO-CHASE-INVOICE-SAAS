/**
 * Milestone 12 audit (V12-A04): the real Composio/Xero writer, against a stand-in `fetch`. No database, no network:
 * nothing reaches Composio or Xero. The shape of Composio's answer assumed here (Xero's status, headers and body under
 * `data`) is still to be proven on the Demo Company (next-steps E3–E6) before push is switched on.
 */
import { describe, expect, it } from "vitest";
import { ComposioXeroWriter } from "../src/accounting-push.js";

const INV = "aaaaaaaa-0000-4000-8000-000000000001";
type Sent = { url: string; body: Record<string, unknown> };
/** `answer` is what Composio returns (HTTP status and JSON); every request is kept */
function writer(answer: (req: Sent) => { status?: number; json?: unknown; text?: string; throws?: Error }) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: { body: string }) => {
    const req = { url, body: JSON.parse(init.body) as Record<string, unknown> };
    sent.push(req);
    const a = answer(req);
    if (a.throws) throw a.throws;
    return new Response(a.text ?? JSON.stringify(a.json ?? {}), { status: a.status ?? 200 });
  }) as unknown as typeof fetch;
  return { w: new ComposioXeroWriter("test-key", fetchImpl), sent };
}
/** Composio's wrapping of Xero's own answer, as seen on the Demo Company (E3–E5, 2026-12-14): Composio says 200, Xero's status inside */
const xero = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ json: { data: body, status, headers } });
/** The nested wrapping the writer also accepts (Composio's tool-style answers) */
const xeroNested = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ json: { successful: status < 400, data: { status, headers, data: body } } });
const pay = { Invoice: INV, invoiceId: INV, accountId: "acc-1", date: "2026-12-01", amount: "400.00", reference: "NoChase P-AB12CD34" };

describe("the request NoChase sends", () => {
  it("one raw request: the tenant, the idempotency key and the payment, through the proxy route", async () => {
    const { w, sent } = writer(() => xero(200, { Payments: [{ PaymentID: "p-1", Status: "AUTHORISED" }] }));
    const r = await w.createPayment("ca_1", "biz-1", "tenant-1", pay, "k".repeat(128));
    expect(r).toMatchObject({ kind: "ok", value: { paymentId: "p-1" }, status: 200 });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toMatch(/\/tools\/execute\/proxy$/);
    const b = sent[0]!.body;
    expect(b).toMatchObject({ connected_account_id: "ca_1", user_id: "biz-1", method: "PUT", endpoint: expect.stringMatching(/\/Payments\?SummarizeErrors=false$/) });
    const headers = Object.fromEntries((b.parameters as Array<{ name: string; value: string }>).map((p) => [p.name, p.value]));
    expect(headers).toMatchObject({ "Xero-tenant-id": "tenant-1", "Idempotency-Key": "k".repeat(128) });
    expect(b.body).toEqual({ Payments: [{ Invoice: { InvoiceID: INV }, Account: { AccountID: "acc-1" }, Date: "2026-12-01", Amount: 400, Reference: "NoChase P-AB12CD34" }] });
  });
});

describe("reading Xero's answer", () => {
  it("4xx is a refusal with Xero's message; a 200 carrying validation errors is a refusal too", async () => {
    const r1 = await writer(() => xero(400, { Elements: [{ ValidationErrors: [{ Message: "The document date cannot be before the period lock date" }] }] })).w.createPayment("c", "b", "t", pay, "k");
    expect(r1).toMatchObject({ kind: "refused", status: 400, message: expect.stringMatching(/period lock date/) });
    const r2 = await writer(() => xero(200, { Payments: [{ PaymentID: "p-2", ValidationErrors: [{ Message: "Payment amount exceeds the amount outstanding" }] }] })).w.createPayment("c", "b", "t", pay, "k");
    expect(r2).toMatchObject({ kind: "refused", message: expect.stringMatching(/exceeds/) });
  });

  it("5xx, a lost connection and Composio's own errors are 'no answer' (it may exist); 401 is sign-in; 404 not found", async () => {
    expect(await writer(() => xero(503, {})).w.createPayment("c", "b", "t", pay, "k")).toMatchObject({ kind: "no_answer", status: 503 });
    expect(await writer(() => ({ throws: new TypeError("fetch failed") })).w.createPayment("c", "b", "t", pay, "k")).toMatchObject({ kind: "no_answer", status: null });
    expect(await writer(() => ({ status: 502, text: "Bad gateway" })).w.createPayment("c", "b", "t", pay, "k")).toMatchObject({ kind: "no_answer", status: 502 });
    expect(await writer(() => ({ status: 401, json: { error: "bad key" } })).w.readInvoice("c", "b", "t", INV)).toMatchObject({ kind: "auth" });
    expect(await writer(() => xero(401, {})).w.readInvoice("c", "b", "t", INV)).toMatchObject({ kind: "auth", status: 401 });
    // the sign-in has ended (V14-28, Composio's real answer of 2026-12-16): sign in again, not "no answer, retry"
    expect(await writer(() => ({ status: 410, json: { error: { code: 1820, message: "Connected account ca_1 for toolkit 'xero' is in EXPIRED state" } } })).w.readInvoice("c", "b", "t", INV)).toMatchObject({ kind: "auth", status: 410 });
    expect(await writer(() => xero(404, {})).w.readInvoice("c", "b", "t", INV)).toMatchObject({ kind: "not_found" });
  });

  it("the documented shape wins: lower-case status, headers or data inside Xero's body are never taken for Composio's fields", async () => {
    const body = { status: 200, headers: {}, data: {}, Payments: [{ PaymentID: "p-9", ValidationErrors: [{ Message: "Invoice not of valid status for modification" }] }] };
    const r = await writer(() => xero(400, body, { "X-MinLimit-Remaining": "58" })).w.createPayment("c", "b", "t", pay, "k");
    expect(r).toMatchObject({ kind: "refused", status: 400, message: expect.stringMatching(/valid status/), limits: { min: 58 } });
  });

  it("Xero's 403 inside Composio's 200 (no Xero-tenant-id, seen in E4) is a sign-in problem, never success", async () => {
    const r = await writer(() => xero(403, { Title: "Forbidden", Status: 403, Detail: "AuthenticationUnsuccessful" })).w.readInvoice("c", "b", "t", INV);
    expect(r).toMatchObject({ kind: "auth", status: 403 });
  });

  it("the nested wrapping is still read", async () => {
    const r = await writer(() => xeroNested(200, { Payments: [{ PaymentID: "p-5", Status: "AUTHORISED" }] }, { "X-DayLimit-Remaining": "990" })).w.createPayment("c", "b", "t", pay, "k");
    expect(r).toMatchObject({ kind: "ok", value: { paymentId: "p-5" }, limits: { day: 990 } });
  });

  it("an answer without Xero's status (only Composio's wrapping) is 'no answer', never success", async () => {
    const r = await writer(() => ({ json: { successful: true, data: { Payments: [{ PaymentID: "p-3" }] } } })).w.createPayment("c", "b", "t", pay, "k");
    expect(r).toMatchObject({ kind: "no_answer" });
    const r2 = await writer(() => ({ text: "<html>not json</html>" })).w.createPayment("c", "b", "t", pay, "k");
    expect(r2).toMatchObject({ kind: "no_answer" });
  });

  it("429: Retry-After and the limit hit are read; a missing Retry-After waits 60 s", async () => {
    const r = await writer(() => xero(429, {}, { "Retry-After": "17", "X-Rate-Limit-Problem": "minute" })).w.createPayment("c", "b", "t", pay, "k");
    expect(r).toMatchObject({ kind: "rate_limited", retryAfter: 17, problem: "minute" });
    const r2 = await writer(() => xero(429, {}, { "x-rate-limit-problem": "day" })).w.createPayment("c", "b", "t", pay, "k");
    expect(r2).toMatchObject({ kind: "rate_limited", retryAfter: 60, problem: "day" });
  });

  it("Xero's body as JSON text is read; the remaining limits come from the headers", async () => {
    const body = JSON.stringify({ Invoices: [{ InvoiceID: INV, Status: "AUTHORISED", CurrencyCode: "usd", AmountDue: 600, AmountPaid: 400, Total: 1000, UpdatedDateUTC: "/Date(1765000000000+0000)/" }] });
    const r = await writer(() => xero(200, body, { "X-MinLimit-Remaining": "58", "X-DayLimit-Remaining": "4990" })).w.readInvoice("c", "b", "t", INV);
    expect(r).toMatchObject({ kind: "ok", limits: { min: 58, day: 4990 }, value: { status: "AUTHORISED", currency: "USD", amountDue: "600", amountPaid: "400", updatedUtc: "/Date(1765000000000+0000)/" } });
  });

  it("payments by invoice: an empty list is 'none'; no list at all is unreadable (never 'none')", async () => {
    const none = await writer(() => xero(200, { Payments: [] })).w.paymentsForInvoice("c", "b", "t", INV);
    expect(none).toMatchObject({ kind: "ok", value: [] });
    const missing = await writer(() => xero(200, { Status: "OK" })).w.paymentsForInvoice("c", "b", "t", INV);
    expect(missing.kind).toBe("no_answer");
    const { w, sent } = writer(() => xero(200, { Payments: [{ PaymentID: "p-9", Status: "DELETED", Amount: 120, Date: "/Date(1764547200000+0000)/", Reference: "NoChase P-ZZZZZZZZ · cheque" }] }));
    const some = await w.paymentsForInvoice("c", "b", "t", INV);
    expect(some).toMatchObject({ kind: "ok", value: [{ id: "p-9", status: "DELETED", amount: "120", reference: "NoChase P-ZZZZZZZZ · cheque" }] });
    expect(decodeURIComponent(String(sent[0]!.body.endpoint))).toContain(`where=Invoice.InvoiceID==guid("${INV}")`);
  });
});
