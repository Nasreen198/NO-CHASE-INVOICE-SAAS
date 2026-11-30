/**
 * Milestone 9 audit (V9-A1..A8): numbers past 9999, frozen issued invoices, totals checked by the database, void with
 * credit notes, imported invoices refused by the new routes, look-alike numbers, audit content. TEST project only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withUser, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U;
let biz = "", today = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const body = (extra: Record<string, unknown> = {}) => ({
  new_client: { name: `Client ${Math.random().toString(36).slice(2, 8)}`, email: "ap@client.example.com", contact_name: "AP Team", phone: "+919876543210" },
  currency: "INR", issue_date: today, terms_days: 30, tax_rate: "18", lines: [{ description: "Work", quantity: "1", unit_price: "1000.00" }], ...extra,
});

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  admin = await createUser("m9a-admin");
  biz = (await call(admin, "POST", "/businesses", { name: "Audit Invoices Co", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  today = (await owner.query("select (now() at time zone 'Asia/Kolkata')::date::text d")).rows[0].d;
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("V9-A1: running numbers past 9999", () => {
  it("INV-9999, then INV-10000 and INV-10001 (no cut-off, no loop)", async () => {
    await owner.query("update businesses set next_invoice_number = 9999 where id = $1", [biz]);
    const nums = [];
    for (let i = 0; i < 3; i++) nums.push((await call(admin, "POST", "/invoices", body())).json().invoice_number);
    expect(nums).toEqual(["INV-9999", "INV-10000", "INV-10001"]);
  });
  it("a typed number is refused when it differs only in letter case", async () => {
    const r = await call(admin, "POST", "/invoices", body({ invoice_number: "inv-10000" }));
    expect(r.json().code).toBe("number_taken");
  });
});

describe("V9-A2/A3: issued invoices are frozen; totals are checked by the database", () => {
  it("lines can't be added to an issued invoice, and its content can't change, even by the API's own role", async () => {
    const id = (await call(admin, "POST", "/invoices", body())).json().id;
    await call(admin, "POST", `/invoices/${id}/issue`);
    const as = (sql: string, p: unknown[]) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql, p)).then(() => "allowed", (e: Error) => e.message);
    expect(await as("insert into invoice_lines (business_id, invoice_id, position, description, quantity, unit_price_minor, line_total_minor) values ($1, $2, 9, 'x', 1, 0, 0)", [biz, id]))
      .toMatch(/row-level security|violates/);
    expect(await as("update invoices set po_number = 'CHANGED' where id = $1", [id])).toMatch(/can't be changed/);
    expect(await as("update invoices set lifecycle = 'draft' where id = $1", [id])).toMatch(/can't be changed/);
  });
  it("a subtotal that doesn't match the lines, or a wrong tax, is refused at commit", async () => {
    const id = (await call(admin, "POST", "/invoices", body())).json().id; // a draft: 1000.00 + 18% = 1180.00
    await expect(owner.query("update invoices set subtotal_minor = 99999, total_minor = 99999 + tax_minor where id = $1", [id])).rejects.toThrow(/don't add up/);
    await expect(owner.query("update invoices set tax_minor = 1, total_minor = subtotal_minor + 1 where id = $1", [id])).rejects.toThrow(/don't add up/);
    await expect(owner.query("update invoice_lines set line_total_minor = 5 where invoice_id = $1", [id])).rejects.toThrow(/don't add up/);
    expect((await owner.query("select total_minor::text t from invoices where id = $1", [id])).rows[0].t).toBe("118000");
  });
});

describe("V9-A4/A5: void and the source guard", () => {
  it("void is refused while a credit note counts", async () => {
    const id = (await call(admin, "POST", "/invoices", body())).json().id;
    await call(admin, "POST", `/invoices/${id}/issue`);
    await owner.query("insert into payments (business_id, invoice_id, kind, amount_minor, currency, paid_on, source) values ($1, $2, 'credit_note', 5000, 'INR', $3, 'manual')", [biz, id, today]);
    expect((await call(admin, "POST", `/invoices/${id}/void`, { reason: "Mistake" })).json().code).toBe("has_credit_notes");
  });
  it("imported invoices (open or draft) can't be edited, discarded, issued or voided through these routes", async () => {
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const day = (n: number) => (new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000)).toISOString().slice(0, 10);
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\nIMP-1,Imported Co,AP,ap@imp.example.com,INR,500.00,,${day(10)},,,\nIMP-2,Imported Co,AP,ap@imp.example.com,INR,500.00,,${day(10)},,,draft` });
    await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
    const ids = (await owner.query("select id, invoice_number from invoices where business_id = $1 and invoice_number in ('IMP-1','IMP-2')", [biz])).rows as J[];
    for (const r of ids) {
      expect((await call(admin, "PATCH", `/invoices/${r.id}`, body())).statusCode, `edit ${r.invoice_number}`).toBe(409);
      expect((await call(admin, "DELETE", `/invoices/${r.id}`)).statusCode, `discard ${r.invoice_number}`).toBe(409);
      expect((await call(admin, "POST", `/invoices/${r.id}/issue`)).statusCode, `issue ${r.invoice_number}`).toBe(409);
      expect((await call(admin, "POST", `/invoices/${r.id}/void`, { reason: "nope" })).statusCode, `void ${r.invoice_number}`).toBe(409);
    }
  });
});

describe("V9-A7/A8: audit content and validation edges", () => {
  it("discard keeps the lines in the audit log; new client and address changes are audited", async () => {
    const r = (await call(admin, "POST", "/invoices", body({ lines: [{ description: "Kept in the log", quantity: "2", unit_price: "10.00" }] }))).json();
    await call(admin, "DELETE", `/invoices/${r.id}`);
    const a = (await owner.query("select before from audit_events where entity_id = $1 and action = 'invoice_draft_discarded'", [r.id])).rows[0];
    expect(a.before.lines[0]).toMatchObject({ description: "Kept in the log", line_total_minor: "2000" });
    const c = (await owner.query("select id from customers where business_id = $1 order by created_at desc limit 1", [biz])).rows[0].id;
    expect((await owner.query("select count(*)::int n from audit_events where entity_id = $1 and action = 'created'", [c])).rows[0].n).toBe(1);
    expect((await call(admin, "PATCH", `/clients/${c}/address`, { address: "1 Test Road" })).json().address).toBe("1 Test Road");
    expect((await owner.query("select count(*)::int n from audit_events where entity_id = $1 and action = 'address_changed'", [c])).rows[0].n).toBe(1);
  });
  it.each([
    [{ surprise: 1 }, /Unknown field/],
    [{ lines: [{ description: "x", quantity: "1.2345", unit_price: "1.00" }] }, /quantity/],
    [{ lines: [{ description: "x", quantity: 1, unit_price: "1.00" }] }, /quantity/],
    [{ due_date: "2030-01-01", terms_days: 30 }, /not both/],
    [{ tax_rate: "-1" }, /Tax rate/],
    [{ notes: "x".repeat(2001) }, /too long/],
  ])("refuses %j", async (extra, msg) => {
    const r = await call(admin, "POST", "/invoices", body(extra as Record<string, unknown>));
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(msg);
  });
});
