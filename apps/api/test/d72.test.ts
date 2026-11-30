/**
 * D72 (Nasreen, 2026-11-30): a new client from the invoice form needs company, client name, contact number (with
 * country code) and a valid email; the business keeps a services list for invoice lines (Admins edit, all read).
 * TEST project only, synthetic data.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { EMAIL, PHONE } from "../src/routes-m9.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "";
const call = (u: U, method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const draft = (nc: Record<string, unknown>) => ({
  new_client: nc, currency: "INR", issue_date: "2026-11-30", terms_days: 30, tax_rate: "0",
  lines: [{ description: "Website design", quantity: "1", unit_price: "1000.00" }],
});
const good = { name: "Lumen Studio", contact_name: "Ravi Kumar", phone: "+91 98765 43210", email: "ravi@lumen.example.com" };

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, member, viewer, other] = (await Promise.all(["d72-admin", "d72-member", "d72-viewer", "d72-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Lumen Works", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  await call(other, "POST", "/businesses", { name: "Other Works", time_zone: "UTC", home_currency: "USD" });
});
afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

describe("D72: a new client needs company, client name, contact number and a valid email", () => {
  it("checks emails and phone numbers", () => {
    for (const e of ["ravi@lumen.example.com", "a.b+c@x.co", "o'neil@shop.in"]) expect(EMAIL.test(e)).toBe(true);
    for (const e of ["ravi@lumen", "ravi@@x.com", "ravi lumen@x.com", "@x.com", "ravi@x.c", "ravi@-x.com", "ravi@x..com"]) expect(EMAIL.test(e)).toBe(false);
    expect(PHONE.test("+919876543210")).toBe(true);
    for (const p of ["9876543210", "+0123456789", "+91", "+91987654321012345"]) expect(PHONE.test(p)).toBe(false);
  });
  it("refuses a new client without each field, and saves the phone on the billing contact", async () => {
    const msg = async (nc: Record<string, unknown>) => (await call(member, "POST", "/invoices", draft(nc))).json().message as string;
    expect(await msg({ ...good, contact_name: "" })).toMatch(/Client name is required/);
    expect(await msg({ ...good, phone: undefined })).toMatch(/Contact number is required/);
    expect(await msg({ ...good, phone: "98765 43210" })).toMatch(/country code/);
    expect(await msg({ ...good, email: "ravi@lumen" })).toMatch(/valid email/);
    expect(await msg({ ...good, name: "" })).toMatch(/Client company is required/);
    const r = await call(member, "POST", "/invoices", draft(good));
    expect(r.statusCode).toBe(201);
    const c = (await owner.query(`select c.name, k.name as contact, k.email, k.phone_e164 from customers c join contacts k on k.customer_id = c.id and k.is_billing
                                   where c.business_id = $1`, [biz])).rows[0];
    expect(c).toEqual({ name: "Lumen Studio", contact: "Ravi Kumar", email: "ravi@lumen.example.com", phone_e164: "+919876543210" });
  });
});

describe("D72: the services list", () => {
  it("Admins add and remove; everyone in the business reads; no duplicates; other businesses can't see it", async () => {
    expect((await call(member, "POST", "/services", { name: "Website design" })).statusCode).toBe(403);
    expect((await call(viewer, "POST", "/services", { name: "Website design" })).statusCode).toBe(403);
    expect((await call(admin, "POST", "/services", { name: "" })).statusCode).toBe(400);
    const a = await call(admin, "POST", "/services", { name: "  Website   design " });
    expect(a.statusCode).toBe(201);
    expect(a.json().name).toBe("Website design");
    expect((await call(admin, "POST", "/services", { name: "website DESIGN" })).json().code).toBe("service_exists");
    await call(admin, "POST", "/services", { name: "Annual maintenance" });
    expect((await call(viewer, "GET", "/services")).json().services.map((s: { name: string }) => s.name)).toEqual(["Annual maintenance", "Website design"]);
    expect((await call(other, "GET", "/services")).json().services).toEqual([]);
    expect((await call(other, "DELETE", `/services/${a.json().id}`)).statusCode).toBe(404);
    expect((await call(member, "DELETE", `/services/${a.json().id}`)).statusCode).toBe(403);
    expect((await call(admin, "DELETE", `/services/${a.json().id}`)).json()).toEqual({ removed: true });
    expect((await call(admin, "GET", "/services")).json().services).toHaveLength(1);
    expect((await owner.query("select count(*)::int n from audit_events where business_id = $1 and action in ('service_added', 'service_removed')", [biz])).rows[0].n).toBe(3);
  });
});

describe("D74: the business's own contact number", () => {
  it("Admins save it with its country code; anything else is refused; others can't change it", async () => {
    const bad = await app.inject({ method: "PATCH", url: "/settings", headers: { authorization: `Bearer ${admin.token}` }, payload: { phone_e164: "98765 43210" } });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({ method: "PATCH", url: "/settings", headers: { authorization: `Bearer ${admin.token}` }, payload: { phone_e164: "+919876543210" } });
    expect(ok.json().phone_e164).toBe("+919876543210");
    expect((await app.inject({ method: "PATCH", url: "/settings", headers: { authorization: `Bearer ${member.token}` }, payload: { phone_e164: "+911111111111" } })).statusCode).toBe(403);
    const cleared = await app.inject({ method: "PATCH", url: "/settings", headers: { authorization: `Bearer ${admin.token}` }, payload: { phone_e164: null } });
    expect(cleared.json().phone_e164).toBeNull();
  });
});
