/**
 * Milestone 9: invoices made in NoChase (CHG-21, D63, D64). TEST project only, synthetic data.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { lineTotal, parseQuantity, parseTaxRate, parseUnitPrice, quantityText, totals } from "../src/invoice-math.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "";
let today = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const days = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const draft = (extra: Record<string, unknown> = {}) => ({
  new_client: { name: `Lumen ${Math.random().toString(36).slice(2, 8)}`, email: "ap@lumen.example.com", contact_name: "AP Team", phone: "+91 98765 43210", address: "4 Marine Drive" },
  currency: "INR", issue_date: today, terms_days: 30, tax_rate: "18", po_number: "PO-1", notes: "Thanks",
  lines: [{ description: "Design", quantity: "1", unit_price: "40000.00" }, { description: "Pages", quantity: "5", unit_price: "6000.00" }, { description: "Support", quantity: "2.5", unit_price: "2000.00" }],
  ...extra,
});

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, member, viewer, other] = (await Promise.all(["m9-admin", "m9-member", "m9-viewer", "m9-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Lumen Works", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  today = (await owner.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M9-T01: line and tax maths (exact, half-up)", () => {
  it("quantities, prices, tax and totals", () => {
    expect(parseQuantity("2.5")).toBe(2500n);
    expect(parseQuantity("0")).toBeNull();
    expect(parseQuantity("1.2345")).toBeNull();
    expect(parseTaxRate("18")).toBe(1800n);
    expect(parseTaxRate("7.25")).toBe(725n);
    expect(parseTaxRate("100.01")).toBeNull();
    expect(parseUnitPrice("0", 2)).toBe(0n);
    expect(parseUnitPrice("12.345", 3)).toBe(12345n);
    expect(parseUnitPrice("1.5", 0)).toBeNull(); // JPY has no decimals
    expect(lineTotal(1333n, 100n)).toBe(133n); // 1.333 × 1.00 = 1.333 → 1.33
    expect(lineTotal(1335n, 100n)).toBe(134n); // 1.335 → 1.34 (half up)
    const t = totals([{ quantityMilli: 1000n, unitPriceMinor: 4_000_000n }, { quantityMilli: 5000n, unitPriceMinor: 600_000n }, { quantityMilli: 2500n, unitPriceMinor: 200_000n }], 1800n);
    expect(t).toMatchObject({ subtotal: 7_500_000n, tax: 1_350_000n, total: 8_850_000n }); // ₹75,000 + ₹13,500 = ₹88,500
    expect(totals([{ quantityMilli: 1000n, unitPriceMinor: 1n }], 1800n).tax).toBe(0n); // 0.18 → 0
    expect(totals([{ quantityMilli: 1000n, unitPriceMinor: 3n }], 1800n).tax).toBe(1n); // 0.54 → 1
    expect(quantityText(2500n)).toBe("2.5");
    expect(quantityText(1000n)).toBe("1");
  });
});

describe("M9-T02..T06: draft → issue → void", () => {
  let id = "", number = "";
  it("creates a draft with a new client; totals match; the draft isn't chased or counted", async () => {
    const preview = (await call(member, "GET", "/invoices/next-number")).json().invoice_number;
    expect(preview).toBe("INV-0001");
    const r = await call(member, "POST", "/invoices", draft());
    expect(r.statusCode).toBe(201);
    ({ id, invoice_number: number } = r.json());
    expect(number).toBe("INV-0001");
    expect(r.json()).toMatchObject({ subtotal_minor: "7500000", tax_minor: "1350000", total_minor: "8850000" });
    const d = (await call(viewer, "GET", `/invoices/${id}/detail`)).json();
    expect(d).toMatchObject({ lifecycle: "draft", source: "created", tax_rate: "18.00", notes: "Thanks", customer_address: "4 Marine Drive" });
    expect(d.lines.map((l: J) => [l.description, l.quantity, l.line_total_minor])).toEqual([["Design", "1.000", "4000000"], ["Pages", "5.000", "3000000"], ["Support", "2.500", "500000"]]);
    expect(d.status.code).toBe("draft");
    expect(d.chase.allowed).toBe(false);
    const o = (await call(admin, "GET", "/dashboard/outstanding")).json();
    expect(o.currencies).toEqual([]); // a draft isn't owed money
    const audit = (await owner.query("select action from audit_events where business_id = $1 and entity_id = $2", [biz, id])).rows.map((x: J) => x.action);
    expect(audit).toContain("invoice_created");
  });

  it("edits the draft (lines and number); an issued invoice can't be edited", async () => {
    const r = await call(admin, "PATCH", `/invoices/${id}`, { ...draft(), new_client: undefined, customer_id: (await call(admin, "GET", `/invoices/${id}/detail`)).json().customer_id, invoice_number: "LW-7", lines: [{ description: "Design", quantity: "2", unit_price: "1000.00" }], tax_rate: "0" });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ invoice_number: "LW-7", total_minor: "200000", tax_minor: "0" });
    number = "LW-7";
  });

  it("issues it: it is now owed, has a status, and edits are refused", async () => {
    const r = await call(member, "POST", `/invoices/${id}/issue`);
    expect(r.json()).toEqual({ id, lifecycle: "open" });
    const o = (await call(admin, "GET", "/dashboard/outstanding")).json();
    expect(o.currencies[0]).toMatchObject({ currency: "INR", total_minor: "200000" });
    expect((await call(admin, "PATCH", `/invoices/${id}`, { ...draft() })).statusCode).toBe(409);
    expect((await call(admin, "POST", `/invoices/${id}/issue`)).statusCode).toBe(409);
    expect((await call(admin, "DELETE", `/invoices/${id}`)).statusCode).toBe(409);
  });

  it("void needs a reason, is refused while payments count, and then works (audited)", async () => {
    expect((await call(admin, "POST", `/invoices/${id}/void`, {})).statusCode).toBe(400);
    const pay = await call(admin, "POST", `/invoices/${id}/payments`, { amount: "100.00", currency: "INR", paid_on: today, reference: "P1" });
    expect(pay.statusCode).toBe(201);
    expect((await call(admin, "POST", `/invoices/${id}/void`, { reason: "Wrong client" })).json().code).toBe("has_payments");
    await owner.query("delete from payments where invoice_id = $1", [id]);
    const r = await call(admin, "POST", `/invoices/${id}/void`, { reason: "Wrong client" });
    expect(r.json()).toEqual({ id, lifecycle: "void" });
    const a = (await owner.query("select reason from audit_events where entity_id = $1 and action = 'invoice_voided'", [id])).rows[0];
    expect(a.reason).toBe("Wrong client");
  });

  it("a draft can be discarded; the number LW-7 stays used", async () => {
    const r = await call(admin, "POST", "/invoices", draft({ new_client: undefined, customer_id: (await owner.query("select customer_id from invoices where id = $1", [id])).rows[0].customer_id }));
    const d = r.json().id;
    expect((await call(admin, "DELETE", `/invoices/${d}`)).json()).toEqual({ discarded: true });
    expect((await owner.query("select count(*)::int n from invoices where id = $1", [d])).rows[0].n).toBe(0);
    expect((await owner.query("select count(*)::int n from invoice_lines where invoice_id = $1", [d])).rows[0].n).toBe(0);
    expect((await call(admin, "POST", "/invoices", draft({ invoice_number: number }))).json().code).toBe("number_taken");
  });
});

describe("M9-T03: numbering", () => {
  it("skips numbers used by imports; two at the same moment get different numbers", async () => {
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\nINV-0003,Imported Co,AP,ap@imp.example.com,INR,500.00,,${days(10)},,,` });
    await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
    const [a, b] = await Promise.all([call(admin, "POST", "/invoices", draft()), call(member, "POST", "/invoices", draft())]);
    const nums = [a.json().invoice_number, b.json().invoice_number].sort();
    // Different numbers, never the imported INV-0003, and never the discarded draft's INV-0002 (numbers aren't reused)
    expect(nums[0]).not.toBe(nums[1]);
    expect(nums).not.toContain("INV-0003");
    expect(nums).not.toContain("INV-0002");
    expect(nums.every((x: string) => /^INV-\d{4}$/.test(x))).toBe(true);
  });

  it("an import can't change an invoice made in NoChase", async () => {
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const made = (await owner.query("select invoice_number from invoices where business_id = $1 and source = 'created' limit 1", [biz])).rows[0].invoice_number;
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\n${made},Someone,AP,ap@x.example.com,INR,1.00,,${days(10)},,,` });
    expect(JSON.stringify(p.json().errors)).toMatch(/made in NoChase/);
  });
});

describe("M9-T07/T08: roles and other businesses", () => {
  it("a Viewer can't create, edit, issue, discard or void (403 before the body); can read", async () => {
    const someId = (await owner.query("select id from invoices where business_id = $1 and source = 'created' limit 1", [biz])).rows[0].id;
    for (const [m, u, body] of [["POST", "/invoices", { junk: 1 }], ["PATCH", `/invoices/${someId}`, { junk: 1 }], ["POST", `/invoices/${someId}/issue`, undefined],
      ["DELETE", `/invoices/${someId}`, undefined], ["POST", `/invoices/${someId}/void`, { reason: "x" }]] as const) {
      expect((await call(viewer, m as "POST", u, body)).statusCode, `${m} ${u}`).toBe(403);
    }
    expect((await call(viewer, "GET", `/invoices/${someId}/detail`)).statusCode).toBe(200);
  });

  it("another business's invoice and client: 404, logged", async () => {
    const someId = (await owner.query("select id, customer_id from invoices where business_id = $1 and source = 'created' limit 1", [biz])).rows[0];
    for (const [m, u] of [["PATCH", `/invoices/${someId.id}`], ["POST", `/invoices/${someId.id}/issue`], ["DELETE", `/invoices/${someId.id}`]] as const) {
      const r = await call(other, m as "POST", u, m === "PATCH" ? draft() : undefined);
      expect(r.statusCode, `${m} ${u}`).toBe(404);
    }
    expect((await call(other, "POST", "/invoices", draft({ new_client: undefined, customer_id: someId.customer_id }))).statusCode).toBe(404);
    const n = (await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [otherBiz])).rows[0].n;
    expect(n).toBeGreaterThanOrEqual(4);
  });

  it("the browser role can't write invoice lines; lines of an issued invoice can't be removed", async () => {
    const as = (sql: string, p: unknown[] = []) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql, p)).then((r) => r.rowCount, (e: Error) => e.message);
    const issued = (await owner.query("select id from invoices where business_id = $1 and source = 'created' and lifecycle <> 'draft' limit 1", [biz])).rows[0].id;
    expect(await as("delete from invoice_lines where invoice_id = $1", [issued])).toBe(0); // policy: drafts only
    expect((await owner.query("select count(*)::int n from invoice_lines where invoice_id = $1", [issued])).rows[0].n).toBeGreaterThan(0);
  });
});

describe("M9: validation and other currencies", () => {
  it.each([
    [{ lines: [] }, /at least one line/],
    [{ tax_rate: "120" }, /Tax rate/],
    [{ terms_days: undefined, due_date: undefined }, /due date or payment terms/],
    [{ due_date: "2020-01-01", terms_days: undefined }, /before the issue date/],
    [{ currency: "JPY", lines: [{ description: "x", quantity: "1", unit_price: "1.50" }] }, /no decimals/],
    [{ new_client: { name: "No Mail Co" } }, /Client name is required/],
    [{ new_client: { name: "No Mail Co", contact_name: "Ravi", phone: "+919876543210" } }, /Email is required/],
    [{ lines: [{ description: "x", quantity: "1", unit_price: "0" }] }, /more than zero/],
  ])("refuses %j", async (extra, msg) => {
    const r = await call(admin, "POST", "/invoices", draft(extra as Record<string, unknown>));
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(msg);
  });
  it("KWD (3 decimals) and JPY (0 decimals) add up exactly", async () => {
    const k = await call(admin, "POST", "/invoices", draft({ currency: "KWD", tax_rate: "5", lines: [{ description: "x", quantity: "3", unit_price: "1.255" }] }));
    expect(k.json()).toMatchObject({ subtotal_minor: "3765", tax_minor: "188", total_minor: "3953" }); // 3.765 + 0.188
    const y = await call(admin, "POST", "/invoices", draft({ currency: "JPY", tax_rate: "10", lines: [{ description: "x", quantity: "1.5", unit_price: "1001" }] }));
    expect(y.json()).toMatchObject({ subtotal_minor: "1502", tax_minor: "150", total_minor: "1652" }); // 1501.5 → 1502; 150.2 → 150
  });
});

describe("M9-T11: an issued invoice is chased like an imported one", () => {
  it("overdue → ready to chase → a reminder draft that passes the fact check", async () => {
    const r = await call(admin, "POST", "/invoices", draft({ issue_date: days(-40), terms_days: 10 }));
    const id = r.json().id;
    await call(admin, "POST", `/invoices/${id}/issue`);
    await call(admin, "POST", "/payments/up-to-date", {});
    const d = (await call(admin, "GET", `/invoices/${id}/detail`)).json();
    expect(d.chase.allowed).toBe(true);
    const g = await call(admin, "POST", "/reminders/generate", { customer_id: d.customer_id });
    expect(g.statusCode).toBe(201);
    expect(g.json().checks.problems).toEqual([]);
    expect(g.json().facts_snapshot.invoices.map((i: J) => i.number)).toContain(d.invoice_number);
  });
});
