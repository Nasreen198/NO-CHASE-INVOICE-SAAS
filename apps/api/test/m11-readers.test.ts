/**
 * Milestone 11, reader hardening (2026-12-04): Composio's answer wrapping isn't documented and sometimes arrives as
 * JSON text, so the Xero reader is checked against odd shapes, Xero's dates, missing fields and paging. No database
 * and no network: Composio is a stand-in `fetch` here, and nothing reaches Composio or Xero.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { BooksServiceError, ComposioXero, findList, findListOrNull, findObject, signInEnded, syncErrorSignInEnded, xeroDay, xeroInvoice } from "../src/accounting.js";
import { checkBookInvoice } from "../src/accounting-sync.js";

const ORG = "b1c2d3e4-0000-4000-8000-000000000001";
const C1 = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const inv = (n: number, over: Record<string, unknown> = {}) => ({
  Type: "ACCREC", InvoiceID: id(n), InvoiceNumber: `INV-${n}`, Status: "AUTHORISED",
  Contact: { ContactID: C1, Name: "Ridgeway University" }, CurrencyCode: "USD", Total: 100, AmountDue: 100,
  DateString: "2026-11-01T00:00:00", DueDateString: "2026-12-01T00:00:00", ...over,
});

/** A stand-in for Composio: `answer(slug, args)` gives the tool's `data`; `wrap` how Composio sends it. */
function composio(answer: (slug: string, args: Record<string, unknown>) => unknown, wrap: (data: unknown) => unknown = (d) => d) {
  const calls: Array<{ slug: string; args: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", async (url: string, init: { method: string; body?: string }) => {
    if (init.method === "GET" && url.includes("/connected_accounts/")) return new Response(JSON.stringify({ status: "ACTIVE" }), { status: 200 });
    const slug = url.split("/tools/execute/")[1]!;
    const args = (JSON.parse(init.body!) as { arguments: Record<string, unknown> }).arguments;
    calls.push({ slug, args });
    return new Response(JSON.stringify({ successful: true, error: null, data: wrap(answer(slug, args)) }), { status: 200 });
  });
  return calls;
}
afterEach(() => { vi.unstubAllGlobals(); });

describe("reading odd answer shapes", () => {
  it("finds lists in JSON text, under data.data, and spelled in lower case; tells 'none' from 'unreadable'", () => {
    const rows = [{ InvoiceID: id(1) }];
    expect(findList(JSON.stringify({ Invoices: rows }), "Invoices")).toEqual(rows);
    expect(findList({ data: { data: { Invoices: rows } } }, "Invoices")).toEqual(rows);
    expect(findList({ data: JSON.stringify({ data: JSON.stringify({ Invoices: rows }) }) }, "Invoices")).toEqual(rows);
    expect(findList({ response_data: { invoices: rows } }, "Invoices")).toEqual(rows);
    expect(findList({ Invoices: JSON.stringify(rows) }, "Invoices")).toEqual(rows);
    // an empty list next to one with rows: the rows win
    expect(findList({ a: { Invoices: [] }, b: { Invoices: rows } }, "Invoices")).toEqual(rows);
    expect(findListOrNull({ data: { Invoices: [] } }, "Invoices")).toEqual([]);
    expect(findListOrNull({ data: "not json" }, "Invoices")).toBeNull();
    expect(findListOrNull("{broken", "Invoices")).toBeNull();
    expect(findListOrNull({ data: { Invoices: "oops" } }, "Invoices")).toBeNull();
    expect(findObject({ data: JSON.stringify({ pagination: { pageCount: 2 } }) }, "pagination")).toEqual({ pageCount: 2 });
  });

  it("reads Xero's /Date(…)/ dates at the organisation's offset, and ISO text", () => {
    expect(xeroDay("/Date(1796774400000+0000)/")).toBe("2026-12-09");
    expect(xeroDay("/Date(1796774400000)/")).toBe("2026-12-09");
    // 2026-12-08 13:00 UTC is already 2026-12-09 in New Zealand (+1300), still 2026-12-08 in New York (-0500)
    expect(xeroDay("/Date(1796734800000+1300)/")).toBe("2026-12-09");
    expect(xeroDay("/Date(1796734800000-0500)/")).toBe("2026-12-08");
    expect(xeroDay(" 2026-11-01T00:00:00 ")).toBe("2026-11-01");
    expect(xeroDay("/Date(abc)/")).toBeNull();
    expect(xeroDay(null)).toBeNull();
    expect(xeroDay(undefined)).toBeNull();
  });

  it("missing optional fields: no email, no due date, amounts as text; a missing amount is listed plainly", () => {
    const i = xeroInvoice(inv(1, { DueDateString: undefined, DueDate: undefined, Total: "1250.50", AmountDue: "250.50", Contact: { ContactID: C1, Name: "Ridgeway University" } }))!;
    expect(i).toMatchObject({ email: null, dueDate: null, total: "1250.50", balance: "250.50" });
    const row = checkBookInvoice(i, "xero");
    expect("reason" in row ? row.reason : row.due).toBe("2026-11-01"); // falls back to the invoice date
    const noDue = checkBookInvoice(xeroInvoice(inv(2, { AmountDue: undefined }))!, "xero");
    expect("reason" in noDue && noDue.reason).toBe("The amount due can't be read");
    const noTotal = checkBookInvoice(xeroInvoice(inv(3, { Total: null }))!, "xero");
    expect("reason" in noTotal && noTotal.reason).toBe("The total can't be read");
    expect(checkBookInvoice(xeroInvoice(inv(4, { CurrencyCode: undefined }))!, "xero")).toMatchObject({ reason: "No currency" });
    expect(xeroInvoice(inv(5, { Contact: { Name: "No id" } }))).toBeNull();
    expect(xeroInvoice(inv(6, { Status: "draft" }))).toBeNull(); // any letter case
  });
});

describe("the Xero reader against a Composio stand-in", () => {
  const xero = () => new ComposioXero("test-key", "ac_test");

  it("answers as JSON text and nested data.data; every call names the organisation", async () => {
    const calls = composio((slug, args) => {
      if (slug === "XERO_GET_CONNECTIONS") return { response_data: [{ tenantId: ORG, tenantName: "Demo Company (Global)", tenantType: "ORGANISATION" }] };
      if (slug === "XERO_LIST_PAYMENTS") return { data: JSON.stringify({ Payments: [{ Status: "AUTHORISED", Date: "/Date(1796083200000+0000)/", Invoice: { InvoiceID: id(1) } }] }) };
      return args.Statuses ? { data: { Invoices: [inv(1)] } } : { Invoices: [] };
    }, (d) => JSON.stringify(d));
    expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: true, orgName: "Demo Company (Global)", orgId: ORG });
    const snap = await xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [], ORG);
    expect(snap.invoices.map((i) => i.id)).toEqual([id(1)]);
    expect(snap.lastPaid).toEqual({ [id(1)]: "2026-12-01" });
    expect(snap.truncated).toBe(false);
    for (const c of calls.filter((x) => x.slug !== "XERO_GET_CONNECTIONS")) expect(c.args.tenantId ?? c.args.tenant_id).toBe(ORG);
  });

  it("organisations as a bare list, under 'connections', or with snake_case names; non-organisations skipped", async () => {
    for (const shape of [
      [{ tenantId: ORG, tenantName: "A", tenantType: "ORGANISATION" }],
      { connections: [{ tenantType: "PRACTICEMANAGER", tenantId: "pm" }, { tenantId: ORG, tenantName: "A", tenantType: "ORGANISATION" }] },
      { data: { items: [{ tenant_id: ORG, tenant_name: "A" }] } },
    ]) {
      composio(() => shape);
      expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: true, orgName: "A", orgId: ORG });
    }
    composio(() => ({ nothing: true }));
    expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: true, orgName: null, orgId: null });
    // several organisations: never the first one by itself (V14-25); the same one twice is one
    composio(() => [{ tenantId: "n", tenantName: "Nochase" }, { tenantId: ORG, tenantName: "A" }, { tenantId: ORG, tenantName: "A" }]);
    expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: true, orgName: null, orgId: null, orgs: [{ id: "n", name: "Nochase" }, { id: ORG, name: "A" }] });
    await expect(xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [])).rejects.toThrow();
    composio(() => [{ tenantId: ORG, tenantName: "A" }, { tenantId: ORG, tenantName: "A" }]);
    expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: true, orgName: "A", orgId: ORG });
  });

  it("V14-27: Composio says ACTIVE but Xero refuses the token: not active; another failure isn't an answer", async () => {
    const answer = (tool: Response) => vi.stubGlobal("fetch", async (_u: string, i: { method: string }) => (i.method === "GET" ? new Response(JSON.stringify({ status: "ACTIVE" }), { status: 200 }) : tool));
    const refused = 'Unauthorized: {"Type":null,"Title":"Unauthorized","Status":401,"Detail":"TokenExpired: token expired at 12/16/2026 11:06:07"}';
    answer(new Response(JSON.stringify({ successful: false, error: refused, data: {} }), { status: 200 }));
    expect(await xero().connectionStatus("ca_1", "biz")).toEqual({ active: false, orgName: null, orgId: null });
    answer(new Response(JSON.stringify({ error: { code: 1820, message: "Connected account ca_1 for toolkit 'xero' is in EXPIRED state" } }), { status: 410 }));
    expect(await xero().connectionStatus("ca_1", "biz")).toMatchObject({ active: false });
    answer(new Response(JSON.stringify({ error: { message: "Internal error" } }), { status: 500 }));
    await expect(xero().connectionStatus("ca_1", "biz")).rejects.toThrow(BooksServiceError);
    // what a failed sync kept (the two real ones of 2026-12-16)
    expect(syncErrorSignInEnded("Xero answered 410: 1820: Connected account ca_1 for toolkit 'xero' is in EXPIRED state")).toBe(true);
    expect(syncErrorSignInEnded(`Xero answered 502: ${refused}`)).toBe(true);
    for (const e of [null, "Xero couldn't be reached", "Xero answered 500: books down", "Xero answered 429: rate limit exceeded", "Stopped before finishing"]) expect(syncErrorSignInEnded(e)).toBe(false);
    // NoChase's own Composio key refused: signing in again wouldn't help
    expect(signInEnded(401, "Unauthorized: invalid API key")).toBe(false);
  });

  it("a replaced sign-in is deleted without cancelling the access in Xero; a real disconnect cancels it (V14-26)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string | URL) => { urls.push(String(u)); return new Response("{}", { status: 200, headers: { "content-type": "application/json" } }); }));
    await xero().disconnect("ca_1", { keepAccess: true });
    await xero().disconnect("ca_1");
    expect(urls[0]).toMatch(/connected_accounts\/ca_1$/);
    expect(urls[1]).toMatch(/ca_1\?revoke_on_delete=true$/);
  });

  it("paging: a short page ends it; Xero's page count wins over the page size; a repeated page or the cap is listed as unfinished", async () => {
    const run = async (answer: (page: number) => unknown) => {
      const calls = composio((slug, args) => (slug === "XERO_LIST_PAYMENTS" ? { Payments: [] } : args.Statuses ? answer(args.page as number) : { Invoices: [] }));
      const snap = await xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [], ORG);
      return { snap, pages: calls.filter((c) => c.args.Statuses).length };
    };
    const page = (p: number, n: number) => Array.from({ length: n }, (_, k) => inv(p * 1000 + k));
    // 100, then 3: two pages, all read
    let r = await run((p) => ({ Invoices: page(p, p === 1 ? 100 : 3) }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([103, 2, false]);
    // pages of 50 with a page count of 3: three pages (a short page alone would have stopped after one)
    r = await run((p) => ({ pagination: { page: p, pageSize: 50, pageCount: 3, itemCount: 150 }, Invoices: page(p, 50) }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([150, 3, false]);
    // a page size of 50 without a page count: a full page of 50 asks for the next one
    r = await run((p) => ({ pagination: { pageSize: 50 }, Invoices: page(p, p < 3 ? 50 : 10) }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([110, 3, false]);
    // the page number is ignored (the same 100 every time): stop at once and say not everything was read
    r = await run(() => ({ Invoices: page(1, 100) }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([100, 2, true]);
    // more pages than one sync reads
    r = await run((p) => ({ Invoices: page(p, 100) }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([10_000, 100, true]);
    // an answer without any list ends the read (nothing there), it doesn't loop
    r = await run(() => ({ Status: "OK" }));
    expect([r.snap.invoices.length, r.pages, r.snap.truncated]).toEqual([0, 1, false]);
  });

  it("deletions: an empty answer for an asked invoice means deleted; an unreadable answer fails the read instead of voiding", async () => {
    const lookup = (answer: unknown) => composio((slug, args) =>
      slug === "XERO_LIST_PAYMENTS" ? { Payments: [] } : args.InvoiceIDs ? answer : { Invoices: [] });
    lookup({ Invoices: [inv(2, { Status: "PAID", AmountDue: 0 })] });
    let snap = await xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [id(1), id(2), "not-a-xero-id"], ORG);
    expect(snap.deletedIds).toEqual([id(1)]);
    expect(snap.invoices.find((i) => i.id === id(2))?.balance).toBe("0");
    lookup(JSON.stringify({ data: { Invoices: [] } }));
    snap = await xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [id(1)], ORG);
    expect(snap.deletedIds).toEqual([id(1)]);
    lookup("Something went wrong upstream");
    await expect(xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [id(1)], ORG)).rejects.toBeInstanceOf(BooksServiceError);
    lookup({ data: { message: "rate limited" } });
    await expect(xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [id(1)], ORG)).rejects.toMatchObject({ status: 502 });
  });

  it("a tool refusal is a plain error with Composio's short message", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ successful: false, error: "Token expired", data: {} }), { status: 200 }));
    await expect(xero().snapshot("ca_1", "biz", "2026-11-01T00:00:00Z", [], ORG)).rejects.toMatchObject({ status: 502, reason: "Token expired" });
  });
});
