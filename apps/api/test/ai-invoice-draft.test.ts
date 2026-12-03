/**
 * AI invoice draft (2026-12-04) and the onboarding contact number. POST /ai/invoice-draft only SUGGESTS fields: nothing
 * is saved, the daily AI budget is counted, and every value the AI gives is checked. TEST project only, synthetic data;
 * the AI is a stand-in (FakeAi): nothing goes to a real AI service here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeAi, redact as redactFor } from "../src/ai.js";
import { checkInvoiceDraft } from "../src/routes-ai.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const EMAIL_TEXT = `Hi, please bill Acme Studio for the October work. Contact: Priya Shah, priya@acme.example.com, +91 98765 43210.
Work: 3 days of design at 1,250.00 USD a day, plus hosting 99.50 USD. PO-7781. Net 30, invoice date 2026-11-30.`;
const good = {
  client_name: "Acme Studio", contact_name: "Priya Shah", currency: "USD", issue_date: "2026-11-30", due_date: null, terms_days: 30,
  po_number: "PO-7781", notes: null, email: "made-up@example.com", phone: "+10000000000",
  lines: [{ description: "Design", quantity: "3", unit_price: "1250.00" }, { description: "Hosting", quantity: 1, unit_price: 99.5 }],
  unsure: ["contact_name"],
};
const check = (answer: unknown, original = EMAIL_TEXT, homeCurrency = "INR") =>
  checkInvoiceDraft(typeof answer === "string" ? answer : JSON.stringify(answer), { original, redacted: redactFor(original), homeCurrency });

describe("checking the AI's answer (no database)", () => {
  it("keeps valid values; email and phone come only from the person's text, never from the AI", () => {
    const d = check(good);
    expect(d.fields).toEqual({
      client_name: "Acme Studio", contact_name: "Priya Shah", email: "priya@acme.example.com", phone: "+919876543210", currency: "USD",
      issue_date: "2026-11-30", due_date: null, terms_days: 30, po_number: "PO-7781", notes: null,
      lines: [{ description: "Design", quantity: "3", unit_price: "1250.00" }, { description: "Hosting", quantity: "1", unit_price: "99.5" }],
    });
    // the AI's own doubt, the contact details, and a quantity the text doesn't write ("hosting" has no "1")
    expect(d.needs_confirmation).toEqual(["contact_name", "email", "phone", "lines[1].quantity"]);
    expect(d.warnings).toEqual([]);
  });

  it("drops invalid values into warnings and never keeps made-up ones", () => {
    const d = check({
      ...good, currency: "XYZ", issue_date: "2026-02-30", due_date: "not a date", terms_days: 400, po_number: "PO-9999",
      lines: [{ description: "Design", quantity: "-1", unit_price: "12.345" }, { description: "", quantity: "1", unit_price: "5" },
        { description: "Free", quantity: "1", unit_price: "0" }, "nonsense"],
    });
    expect(d.fields).toMatchObject({ currency: null, issue_date: null, due_date: null, terms_days: null, po_number: null });
    expect(d.fields.lines).toEqual([{ description: "Design", quantity: null, unit_price: null }, { description: "Free", quantity: "1", unit_price: null }]);
    expect(d.warnings.map((w) => w.field)).toEqual([
      "po_number", "currency", "issue_date", "due_date", "terms_days",
      "lines[0].quantity", "lines[0].unit_price", "lines", "lines[1].unit_price", "lines"]);
    expect(d.warnings.find((w) => w.field === "po_number")?.message).toBe("The PO number isn't in the text");
    expect(d.warnings.find((w) => w.field === "lines[0].unit_price")?.message).toBe("The price must be more than 0, with at most 2 decimals"); // INR, the home currency
  });

  it("dates: due before the invoice date is dropped; due date and terms that disagree are both to confirm", () => {
    expect(check({ ...good, issue_date: "2026-11-30", due_date: "2026-11-01", terms_days: null }).warnings).toEqual([{ field: "due_date", message: "The due date is before the invoice date" }]);
    const d = check({ ...good, due_date: "2026-12-15", terms_days: 30 });
    expect(d.needs_confirmation).toEqual(expect.arrayContaining(["due_date", "terms_days"]));
    expect(check({ ...good, due_date: "2026-12-30", terms_days: 30 }).needs_confirmation).not.toContain("due_date");
  });

  it("names and prices not written in the text are kept but marked; a currency named only by symbol is marked; garbage is all null", () => {
    const d = check({ ...good, client_name: "Acme Studios Pvt Ltd", lines: [{ description: "Design", quantity: "3", unit_price: "3750" }] },
      "Bill Acme Studio $3750 for 3 days of design.", "USD");
    expect(d.fields.client_name).toBe("Acme Studios Pvt Ltd");
    expect(d.needs_confirmation).toEqual(expect.arrayContaining(["client_name", "currency"]));
    expect(d.needs_confirmation).not.toContain("lines[0].unit_price"); // 3750 is in the text
    const g = check("I can't help with that.", "Bill Acme for the work.");
    expect(g.fields).toMatchObject({ client_name: null, currency: null, lines: [] });
    expect(g.warnings).toEqual([]);
    expect(check({ ...good, lines: "oops" }).warnings).toEqual([{ field: "lines", message: "The lines couldn't be read" }]);
  });

  it("several emails or phones in the text: none chosen, the person picks", () => {
    const d = check(good, "From billing@mine.example.com to ap@acme.example.com: +44 20 7946 0000 or +91 98765 43210");
    expect(d.fields).toMatchObject({ email: null, phone: null });
    expect(d.warnings.map((w) => w.field)).toEqual(expect.arrayContaining(["email", "phone"]));
    expect(d.needs_confirmation).toEqual(expect.arrayContaining(["email", "phone"]));
  });
});

describe("POST /ai/invoice-draft and the onboarding contact number", () => {
  let app: FastifyInstance; // with the stand-in AI
  let noAi: FastifyInstance; // AI not set up
  let db: Db;
  let owner: ReturnType<typeof ownerPool>;
  type U = Awaited<ReturnType<typeof createUser>>;
  let admin: U, member: U, viewer: U, other: U;
  let biz = "", otherBiz = "";
  const ai = new FakeAi(() => JSON.stringify(good));
  const call = (u: U, method: "GET" | "POST", url: string, payload?: unknown, a: FastifyInstance = app) =>
    a.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const counts = async (b: string) => (await owner.query(
    `select (select count(*) from invoices where business_id = $1)::int invoices, (select count(*) from customers where business_id = $1)::int customers,
            (select count(*) from contacts where business_id = $1)::int contacts, (select count(*) from ai_calls where business_id = $1)::int ai`, [b])).rows[0];

  beforeAll(async () => {
    const st = localStack();
    db = createPool(st.apiDbUrl);
    owner = ownerPool();
    const base = { db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 };
    app = await buildApp({ ...base, ai: { provider: ai } });
    noAi = await buildApp(base);
    await Promise.all([app.ready(), noAi.ready()]);
    [admin, member, viewer, other] = (await Promise.all(["aid-admin", "aid-member", "aid-viewer", "aid-other"].map((l) => createUser(l)))) as [U, U, U, U];
    const r = await call(admin, "POST", "/businesses", { name: "Draft Works", time_zone: "Asia/Kolkata", home_currency: "INR", phone_e164: "+919876500000" });
    expect(r.statusCode, r.body).toBe(201);
    biz = r.json().business.id;
    await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
    otherBiz = (await call(other, "POST", "/businesses", { name: "Other Drafts", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  });
  afterAll(async () => { await app?.close(); await noAi?.close(); await db?.end(); await owner?.end(); });

  it("onboarding stores the contact number (E.164) when given; it stays optional; a wrong one is refused", async () => {
    expect((await owner.query("select phone_e164 from businesses where id = $1", [biz])).rows[0].phone_e164).toBe("+919876500000");
    expect((await owner.query("select phone_e164 from businesses where id = $1", [otherBiz])).rows[0].phone_e164).toBeNull();
    const u = await createUser("aid-phone");
    const bad = await call(u, "POST", "/businesses", { name: "Bad Phone", time_zone: "UTC", home_currency: "USD", phone_e164: "98765 43210" });
    expect(bad.statusCode).toBe(400);
    const ok = await call(u, "POST", "/businesses", { name: "Null Phone", time_zone: "UTC", home_currency: "USD", phone_e164: null });
    expect(ok.statusCode, ok.body).toBe(201);
    expect(ok.json().business.phone_e164).toBeNull();
  });

  it("Admin and Accounts team get suggestions; Viewers can't; nothing is saved; the budget is counted for this business only", async () => {
    expect((await call(viewer, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT })).statusCode).toBe(403);
    const before = await counts(biz);
    const otherBefore = await counts(otherBiz);
    for (const u of [admin, member]) {
      const r = await call(u, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ available: true, fields: { client_name: "Acme Studio", email: "priya@acme.example.com", phone: "+919876543210", currency: "USD" } });
    }
    // the AI saw the redacted text only: no email, no phone number; the person's text is a delimited data block
    const sent = ai.calls.at(-1)!.user;
    expect(sent).not.toContain("priya@acme.example.com");
    expect(sent).not.toContain("98765");
    expect(sent).toMatch(/Today: \d{4}-\d{2}-\d{2}/);
    expect(sent).toContain("<text>");
    const after = await counts(biz);
    expect(after).toEqual({ ...before, ai: before.ai + 2 });
    expect(await counts(otherBiz)).toEqual(otherBefore);
    expect((await owner.query("select purpose, status, model from ai_calls where business_id = $1 order by created_at desc limit 1", [biz])).rows[0])
      .toEqual({ purpose: "invoice_draft", status: "ok", model: "fake" });
  });

  it("input is checked; AI not set up → available: false; AI down → 503 and the call is marked failed; budget used up → 429", async () => {
    expect((await call(admin, "POST", "/ai/invoice-draft", { text: "x" })).statusCode).toBe(400);
    expect((await call(admin, "POST", "/ai/invoice-draft", { text: "y".repeat(4001) })).statusCode).toBe(400);
    expect((await call(admin, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT, save: true })).statusCode).toBe(400);
    const off = await call(admin, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT }, noAi);
    expect([off.statusCode, off.json()]).toEqual([200, { available: false }]);
    expect((await call(viewer, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT }, noAi)).statusCode).toBe(403);

    const answer = ai.answer;
    ai.answer = () => { throw new Error("down"); };
    expect((await call(admin, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT })).json().code).toBe("ai_unavailable");
    expect((await owner.query("select status from ai_calls where business_id = $1 order by created_at desc limit 1", [biz])).rows[0].status).toBe("failed");
    ai.answer = answer;

    const used = (await owner.query("select count(*)::int n from ai_calls where business_id = $1 and day = (now() at time zone 'Asia/Kolkata')::date", [biz])).rows[0].n;
    await owner.query(`insert into ai_calls (business_id, purpose, status, day) select $1, 'invoice_draft', 'ok', (now() at time zone 'Asia/Kolkata')::date
                       from generate_series(1, $2)`, [biz, Math.max(10 - used, 0)]);
    try {
      const r = await call(admin, "POST", "/ai/invoice-draft", { text: EMAIL_TEXT });
      expect([r.statusCode, r.json().code]).toEqual([429, "ai_limit"]);
    } finally {
      await owner.query("delete from ai_calls where business_id = $1", [biz]);
    }
  });
});
