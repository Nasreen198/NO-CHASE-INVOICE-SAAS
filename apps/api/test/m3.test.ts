/**
 * Milestone 3 integration tests (test.md M3-T04..T08, T11, acceptance criteria 2-5, D27).
 * Runs against the TEST project (apps/api/.env.test) through the restricted API login. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "";
let today = "";
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";

const call = (u: U, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth(u), ...(payload === undefined ? {} : { payload: payload as object }) });
async function importInvoices(u: U, rows: string[]) {
  const p = await call(u, "POST", "/imports/invoices", { csv: [HEAD, ...rows].join("\n") });
  expect(p.json().errors, JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(u, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}
async function inv(u: U, n: string) {
  const r = await call(u, "GET", `/invoices?q=${encodeURIComponent(n)}`);
  return (r.json().items as Array<Record<string, any> & { id: string; invoice_number: string }>).find((i) => i.invoice_number === n)!; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const detail = async (u: U, id: string) => (await call(u, "GET", `/invoices/${id}/detail`)).json();
const pay = (u: U, id: string, b: Record<string, string>) => call(u, "POST", `/invoices/${id}/payments`, b);

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, member, viewer, other] = (await Promise.all(["m3-admin", "m3-member", "m3-viewer", "m3-other"].map((l) => createUser(l)))) as [U, U, U, U];
  for (const [u, name] of [[admin, "M3 Rules Co"], [other, "M3 Other Co"]] as const) {
    const r = await call(u, "POST", "/businesses", { name, time_zone: "UTC", home_currency: "USD" });
    expect(r.statusCode).toBe(201);
    if (u === admin) biz = r.json().business.id; else otherBiz = r.json().business.id;
  }
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d;
  // Invoices due well in the past (overdue), each for a different condition.
  const due = (await owner.query("select (now()::date - 20)::text d")).rows[0].d;
  const notDue = (await owner.query("select (now()::date + 20)::text d")).rows[0].d;
  await importInvoices(admin, [
    `R-READY,Ready Co,AP,ap@ready.example.com,USD,1000.00,,${due},,,`,
    `R-DISPUTE,Dispute Co,AP,ap@dispute.example.com,USD,1000.00,,${due},,,`,
    `R-OPTOUT,Optout Co,AP,ap@optout.example.com,USD,1000.00,,${due},,,`,
    `R-CLAIM,Claim Co,AP,ap@claim.example.com,USD,1000.00,,${due},,,`,
    `R-CLAIM2,Claim Two Co,AP,ap@claim2.example.com,USD,1000.00,,${due},,,`,
    `R-PROMISE,Promise Co,AP,ap@promise.example.com,USD,1000.00,,${due},,,`,
    `R-HOLD,Hold Co,AP,ap@hold.example.com,USD,1000.00,,${due},,,`,
    `R-NOEMAIL,No Email Co,,,USD,1000.00,,${due},,,`,
    `R-CREDIT,Credit Co,AP,ap@credit.example.com,USD,1000.00,,${due},,,`,
    `R-NOTDUE,Later Co,AP,ap@later.example.com,USD,1000.00,,${notDue},,,`,
  ]);
  await importInvoices(other, [`O-1,Other Co,AP,ap@other.example.com,USD,10.00,,${due},,,`]);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("status on the invoice list (FR-06, FR-07)", () => {
  it("every invoice carries a status, reason and next step", async () => {
    const r = await call(admin, "GET", "/invoices");
    for (const i of r.json().items) {
      expect(i.status.label, i.invoice_number).toBeTruthy();
      expect(i.reason, i.invoice_number).toBeTruthy();
      expect(i.next_step, i.invoice_number).toBeTruthy();
    }
  });
  it("M3-T08 (G9): with no payment data yet, an overdue invoice is blocked 'Payment data stale'", async () => {
    const i = await inv(admin, "R-READY");
    expect(i.chase).toEqual({ allowed: false, reason: "Payment data stale" });
    expect(i.next_step).toBe("Import payments or confirm they are up to date");
  });
  it("D29: confirming payments are up to date makes it ready to chase", async () => {
    const r = await call(member, "POST", "/payments/up-to-date", {});
    expect(r.json().payments_fresh_on).toBe(today);
    const i = await inv(admin, "R-READY");
    expect(i.chase).toEqual({ allowed: true, reason: "" });
    expect(i.next_step).toBe("Ready to chase: draft a reminder");
    expect((await inv(admin, "R-NOTDUE")).chase).toEqual({ allowed: false, reason: "Not due" });
  });
  it("G8: a client with no email is blocked and asks for a contact", async () => {
    const i = await inv(admin, "R-NOEMAIL");
    expect(i.chase).toEqual({ allowed: false, reason: "Contact problem: no email" });
    expect(i.next_step).toBe("Add a billing contact email");
  });
});

describe("M3-T04 / FR-18: dispute is a hard stop", () => {
  let disputeId = "";
  it("opening a dispute needs a known reason and blocks the gate", async () => {
    const i = await inv(admin, "R-DISPUTE");
    expect((await call(member, "POST", `/invoices/${i.id}/disputes`, { reason: "price" })).statusCode).toBe(400);
    const r = await call(member, "POST", `/invoices/${i.id}/disputes`, { reason: "rate", note: "Client says 12 hours, not 14" });
    expect(r.statusCode).toBe(201);
    disputeId = r.json().dispute_id;
    expect(r.json()).toMatchObject({ status: { label: "Disputed" }, reason: "Disputed: rate/hours", chase: { allowed: false, reason: "Disputed" } });
    expect(r.json().next_step).toMatch(/^Needs a person/);
  });
  it("a second dispute, and a promise on a disputed invoice, are refused", async () => {
    const i = await inv(admin, "R-DISPUTE");
    expect((await call(member, "POST", `/invoices/${i.id}/disputes`, { reason: "scope" })).statusCode).toBe(409);
    expect((await call(member, "POST", `/invoices/${i.id}/promises`, { date: today })).json().code).toBe("disputed");
  });
  it("no route removes a dispute except resolving it; rejected needs a note", async () => {
    expect((await call(member, "POST", `/disputes/${disputeId}/resolve`, { outcome: "rejected" })).statusCode).toBe(400);
    expect((await call(member, "PATCH", `/disputes/${disputeId}`, { status: "resolved_rejected" })).statusCode).toBe(404);
    const c = await owner.connect();
    try { // the browser role can't touch it either
      await c.query("begin");
      await c.query("select set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: admin.id })]);
      await expect(c.query("update disputes set status = 'resolved_rejected' where id = $1", [disputeId])).rejects.toThrow(/permission denied/);
    } finally { await c.query("rollback"); c.release(); }
  });
  it("resolving it as upheld records the credit note in the same step", async () => {
    const r = await call(member, "POST", `/disputes/${disputeId}/resolve`, { outcome: "upheld", credit_amount: "200.00", note: "Agreed 12 hours" });
    expect(r.statusCode).toBe(200);
    const i = await inv(admin, "R-DISPUTE");
    expect(i.balance_minor).toBe("80000");
    expect(i.chase).toEqual({ allowed: true, reason: "" });
  });
});

describe("M3-T05 / FR-18: opt-out is a hard stop", () => {
  it("opting out blocks; it can't be undone by the API or the database", async () => {
    const d = await detail(admin, (await inv(admin, "R-OPTOUT")).id);
    const r = await call(member, "PATCH", `/contacts/${d.contact.id}`, { opted_out: true, reason: "Asked to stop emails" });
    expect(r.json()).toMatchObject({ opted_out: true, changed: true });
    const i = await inv(admin, "R-OPTOUT");
    expect(i.status.label).toBe("On hold: contact opted out");
    expect(i.chase.reason).toBe("Contact opted out");
    expect((await call(admin, "PATCH", `/contacts/${d.contact.id}`, { opted_out: false })).statusCode).toBe(400);
    await expect(owner.query("update contacts set opted_out = false where id = $1", [d.contact.id])).rejects.toThrow(/stays opted out/);
  });
  it("only an Admin can assign another billing contact, which ends the block", async () => {
    const d = await detail(admin, (await inv(admin, "R-OPTOUT")).id);
    expect((await call(member, "POST", `/customers/${d.customer_id}/billing-contact`, { email: "new@optout.example.com" })).statusCode).toBe(403);
    expect((await call(admin, "POST", `/customers/${d.customer_id}/billing-contact`, { email: "new@optout.example.com", name: "New AP", phone: "98765" })).statusCode).toBe(400); // needs its country code
    expect((await call(admin, "POST", `/customers/${d.customer_id}/billing-contact`, { email: "new@optout.example.com", name: "New AP", phone: "+919000000123" })).statusCode).toBe(201);
    const i = await inv(admin, "R-OPTOUT");
    expect(i.chase).toEqual({ allowed: true, reason: "" });
    const after = await detail(admin, i.id);
    expect(after.timeline.map((t: { text: string }) => t.text)).toEqual(expect.arrayContaining(["Contact opted out of reminders", "Billing contact changed to new@optout.example.com"]));
  });
});

describe("M3-T06 / T07 / FR-10: client says paid", () => {
  it("blocks the gate and can't be released before the check date", async () => {
    const i = await inv(admin, "R-CLAIM");
    const r = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid", reference: "UTR 9911" });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: { label: "On hold: client says paid" }, chase: { reason: "Client says paid: checking" } });
    const holdId = r.json().hold_id;
    const rel = await call(admin, "POST", `/holds/${holdId}/release`, { note: "no" });
    expect([rel.statusCode, rel.json().code]).toEqual([409, "claim_check_pending"]);
  });
  it("M3-T07: a full payment settles the invoice and closes the claim as verified", async () => {
    const i = await inv(admin, "R-CLAIM");
    await pay(member, i.id, { amount: "1000.00", currency: "USD", paid_on: today, reference: "UTR 9911" });
    const d = await detail(admin, i.id);
    expect(d.lifecycle).toBe("settled");
    expect(d.holds).toEqual([]);
    expect(d.timeline.map((t: { text: string }) => t.text)).toContain("Hold released: client says paid. Verified: payment recorded");
  });
  it("a part payment closes the claim; the rest follows normal rules (claim never marks paid)", async () => {
    const i = await inv(admin, "R-CLAIM2");
    await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid" });
    expect((await inv(admin, "R-CLAIM2")).lifecycle).toBe("open"); // FR-10 AC2
    await pay(member, i.id, { amount: "100.00", currency: "USD", paid_on: today });
    const d = await detail(admin, i.id);
    expect(d.holds).toEqual([]);
    expect(d).toMatchObject({ lifecycle: "open", balance_minor: "90000", status: { label: "Partially paid: overdue" } });
  });
  it("a claim on a paid invoice is a no-op with a message", async () => {
    const i = await inv(admin, "R-CLAIM");
    expect((await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid" })).json()).toMatchObject({ no_op: true });
  });
});

describe("FR-08 / FR-09: holds and promises", () => {
  it("a manual hold needs an end date and a reason; it blocks until then", async () => {
    const i = await inv(admin, "R-HOLD");
    expect((await call(member, "POST", `/invoices/${i.id}/holds`, { type: "manual", reason: "Client on leave" })).json().message).toBe("A hold needs an end date.");
    const until = (await owner.query("select (now()::date + 5)::text d")).rows[0].d;
    const r = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "manual", reason: "Client on leave", until });
    expect(r.json()).toMatchObject({ status: { label: `On hold until ${until}` }, chase: { reason: "On hold" } });
    await owner.query("update holds set until_date = now()::date - 1 where id = $1", [r.json().hold_id]); // the hold has ended
    expect((await inv(admin, "R-HOLD")).next_step).toBe("Hold ended: chase or hold again?");
  });
  it("FR-09 AC2: a part payment below the promise does not keep it; enough payment does", async () => {
    const i = await inv(admin, "R-PROMISE");
    const r = await call(member, "POST", `/invoices/${i.id}/promises`, { date: today, amount: "500.00", channel: "phone" });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: { label: `Promised: USD 500.00 by ${today}` }, chase: { reason: "Promised" } });
    expect((await call(member, "POST", `/invoices/${i.id}/promises`, { date: today, amount: "5000.00" })).statusCode).toBe(400); // > balance
    await pay(member, i.id, { amount: "200.00", currency: "USD", paid_on: today, reference: "a" });
    expect((await detail(admin, i.id)).promise).not.toBeNull();
    await pay(member, i.id, { amount: "300.00", currency: "USD", paid_on: today, reference: "b" });
    const d = await detail(admin, i.id);
    expect(d.promise).toBeNull();
    expect(d.timeline.map((t: { text: string }) => t.text)).toContain("Promise kept");
  });
  it("a new promise replaces the old one (audited)", async () => {
    const i = await inv(admin, "R-NOTDUE");
    await call(member, "POST", `/invoices/${i.id}/promises`, { date: today });
    await call(member, "POST", `/invoices/${i.id}/promises`, { date: today, amount: "10.00" });
    const n = await owner.query("select status::text from promises where invoice_id = $1 order by created_at", [i.id]);
    expect(n.rows.map((x) => x.status)).toEqual(["cancelled", "open"]);
  });
});

describe("D27: a credit note entered by mistake can be reversed", () => {
  it("reversal up to the credits recorded; balance restored", async () => {
    const i = await inv(admin, "R-CREDIT");
    await pay(member, i.id, { amount: "300.00", currency: "USD", paid_on: today, kind: "credit_note" });
    const big = await pay(member, i.id, { amount: "300.01", currency: "USD", paid_on: today, kind: "credit_reversal" });
    expect(big.json().message).toBe("Credit note reversal is more than the credit notes recorded (USD 300.00)");
    const ok = await pay(member, i.id, { amount: "300.00", currency: "USD", paid_on: today, kind: "credit_reversal" });
    expect(ok.json().invoice.balance_minor).toBe("100000");
    expect((await detail(admin, i.id)).timeline.map((t: { text: string }) => t.text).join(" | ")).toMatch(/Credit note reversed: USD 300.00/);
  });
});

describe("roles, tenants and Needs you today", () => {
  it("a Viewer reads but can't add holds, promises, disputes or opt-outs (403 before the body)", async () => {
    const i = await inv(admin, "R-READY");
    expect((await call(viewer, "GET", `/invoices/${i.id}/detail`)).statusCode).toBe(200);
    for (const [m, url] of [["POST", `/invoices/${i.id}/holds`], ["POST", `/invoices/${i.id}/promises`], ["POST", `/invoices/${i.id}/disputes`],
      ["POST", "/payments/up-to-date"], ["PATCH", `/contacts/${i.id}`]] as const) {
      expect((await app.inject({ method: m, url, headers: auth(viewer) })).statusCode, url).toBe(403);
    }
  });
  it("another business's invoice is 404 (logged)", async () => {
    const o = await inv(other, "O-1");
    expect((await call(admin, "POST", `/invoices/${o.id}/disputes`, { reason: "rate" })).statusCode).toBe(404);
    expect((await call(admin, "GET", `/invoices/${o.id}/detail`)).statusCode).toBe(404);
    const ev = await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'cross_tenant_access_refused' and entity_id = $2", [biz, o.id]);
    expect(ev.rows[0].n).toBeGreaterThanOrEqual(2);
    void otherBiz;
  });
  it("Needs you today lists what a person must act on, most overdue first", async () => {
    const r = await call(viewer, "GET", "/needs-you-today");
    const names = r.json().items.map((i: { invoice_number: string }) => i.invoice_number);
    expect(r.json().count).toBe(names.length);
    // FR-08 / V3-10: on a Saturday or Sunday (business time zone: UTC here) reviews move to the next business day,
    // so the list is empty and those invoices are reviewed on Monday.
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    if (weekday === 0 || weekday === 6) {
      expect(names).toEqual([]);
      const ready = (await call(viewer, "GET", "/invoices")).json().items.find((i: { invoice_number: string }) => i.invoice_number === "R-READY");
      expect(ready.review_date > today).toBe(true);
      return;
    }
    expect(names).toEqual(expect.arrayContaining(["R-READY", "R-NOEMAIL", "R-HOLD"]));
    expect(names).not.toContain("R-NOTDUE");
  });
});

describe("M3-T11: 'today' follows the business time zone", () => {
  it("a business at UTC+14 and one at UTC-11 see different days around midnight UTC", async () => {
    const r = await owner.query(`select (now() at time zone 'Pacific/Kiritimati')::date - (now() at time zone 'Pacific/Pago_Pago')::date as diff`);
    expect([1, 2]).toContain(r.rows[0].diff); // 25 hours apart: 1 day apart, or 2 during 10:00-11:00 UTC; always a different date
    await owner.query("update businesses set time_zone = 'Pacific/Kiritimati' where id = $1", [biz]);
    const k = (await call(viewer, "GET", "/needs-you-today")).json().today;
    await owner.query("update businesses set time_zone = 'Pacific/Pago_Pago' where id = $1", [biz]);
    const p = (await call(viewer, "GET", "/needs-you-today")).json().today;
    await owner.query("update businesses set time_zone = 'UTC' where id = $1", [biz]);
    expect(k > p).toBe(true);
  });
});

describe("Milestone 3 audit fixes (V3-xx)", () => {
  const due = () => owner.query("select (now()::date - 20)::text d").then((r) => r.rows[0].d as string);
  beforeAll(async () => {
    const d = await due();
    await importInvoices(admin, [
      `F-BOUNCE,Bounce Co,AP,ap@bounce.example.com,USD,1000.00,,${d},,,`,
      `F-CLAIMB,Claim Bounce Co,AP,ap@claimb.example.com,USD,1000.00,,${d},,,`,
      `F-HOLD2,Hold Two Co,AP,ap@hold2.example.com,USD,1000.00,,${d},,,`,
      `F-OVER,Over Co,AP,ap@over.example.com,USD,100.00,,${d},,,`,
      `F-OPT,Opt Same Co,AP,ap@optsame.example.com,USD,100.00,,${d},,,`,
    ]);
  });

  it("V3-01: the person who opted out can't be re-added as the billing contact (API and database)", async () => {
    const i = await inv(admin, "F-OPT");
    const d = await detail(admin, i.id);
    await call(member, "PATCH", `/contacts/${d.contact.id}`, { opted_out: true });
    const again = await call(admin, "POST", `/customers/${d.customer_id}/billing-contact`, { email: "AP@OptSame.example.com" });
    expect([again.statusCode, again.json().code]).toEqual([409, "opted_out_email"]);
    await expect(owner.query("insert into contacts (business_id, customer_id, email, is_billing) values ($1, $2, 'ap@optsame.example.com', false)", [biz, d.customer_id]))
      .rejects.toThrow(/opted out/);
    expect((await inv(admin, "F-OPT")).chase.reason).toBe("Contact opted out");
  });

  it("V3-02: a bounced payment reopens a kept promise and adds a review hold", async () => {
    const i = await inv(admin, "F-BOUNCE");
    await call(member, "POST", `/invoices/${i.id}/promises`, { date: today, amount: "500.00" });
    await pay(member, i.id, { amount: "500.00", currency: "USD", paid_on: today, reference: "chq-1" });
    expect((await detail(admin, i.id)).promise).toBeNull(); // kept
    await pay(member, i.id, { amount: "500.00", currency: "USD", paid_on: today, kind: "reversal", reference: "chq-1-bounced" });
    const d = await detail(admin, i.id);
    expect(d.promise).not.toBeNull(); // open again
    expect(d.holds.map((h: { type: string }) => h.type)).toEqual(["reopened_needs_review"]);
    expect(d.chase.reason).toBe("Reopened: needs review");
    expect(d.timeline.map((t: { text: string }) => t.text)).toEqual(expect.arrayContaining(["Promise open again (the payment bounced)", "Hold added: reopened, needs review"]));
  });

  it("V3-02: a payment that bounces after closing a 'client says paid' claim needs review", async () => {
    const i = await inv(admin, "F-CLAIMB");
    await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid" });
    await pay(member, i.id, { amount: "100.00", currency: "USD", paid_on: today, reference: "x" });
    expect((await detail(admin, i.id)).holds).toEqual([]); // claim closed by the part payment
    await pay(member, i.id, { amount: "100.00", currency: "USD", paid_on: today, kind: "reversal", reference: "x-bounced" });
    expect((await detail(admin, i.id)).chase.reason).toBe("Reopened: needs review");
  });

  it("V3-03: after a manual hold ends, a new one can be added (the old one is released, audited)", async () => {
    const i = await inv(admin, "F-HOLD2");
    const until = (await owner.query("select (now()::date + 3)::text d")).rows[0].d;
    const h1 = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "manual", reason: "Waiting", until });
    await owner.query("update holds set until_date = now()::date - 1 where id = $1", [h1.json().hold_id]);
    const h2 = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "manual", reason: "Still waiting", until });
    expect(h2.statusCode).toBe(201);
    const open = await owner.query("select count(*)::int n from holds where invoice_id = $1 and released_at is null", [i.id]);
    expect(open.rows[0].n).toBe(1);
  });

  it("V3-08: a claim date can't be backdated beyond 30 days", async () => {
    const i = await inv(admin, "F-HOLD2");
    const r = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid", claimed_on: "2020-01-01" });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toMatch(/can't be before/);
  });

  it("FR-10: on or after the check date a person can release a claim, with a note", async () => {
    const i = await inv(admin, "F-HOLD2");
    const r = await call(member, "POST", `/invoices/${i.id}/holds`, { type: "claimed_paid" });
    await owner.query("update holds set until_date = now()::date where id = $1", [r.json().hold_id]);
    expect((await call(member, "POST", `/holds/${r.json().hold_id}/release`, {})).statusCode).toBe(400); // note required
    const ok = await call(member, "POST", `/holds/${r.json().hold_id}/release`, { note: "Client could not give a reference" });
    expect(ok.statusCode).toBe(200);
  });

  it("V3-11: an overpayment can be marked reviewed and leaves Needs you today", async () => {
    const i = await inv(admin, "F-OVER");
    await pay(member, i.id, { amount: "150.00", currency: "USD", paid_on: today });
    const w = new Date().getUTCDay();
    if (w !== 0 && w !== 6) expect((await inv(admin, "F-OVER")).needs_you_today).toBe(true); // weekends list nothing (V3-10)
    expect((await call(member, "POST", `/invoices/${i.id}/overpayment-reviewed`, {})).statusCode).toBe(400);
    const r = await call(member, "POST", `/invoices/${i.id}/overpayment-reviewed`, { note: "Refunded USD 50.00" });
    expect(r.json()).toMatchObject({ needs_you_today: false, next_step: "Nothing to do (overpayment reviewed)" });
  });

  it("V3-05: an opt-out is audited even for a client with no invoices", async () => {
    const c = (await owner.query("insert into customers (business_id, name) values ($1, 'No Invoices Co') returning id", [biz])).rows[0].id;
    const k = (await owner.query("insert into contacts (business_id, customer_id, email, is_billing) values ($1, $2, 'ap@noinv.example.com', true) returning id", [biz, c])).rows[0].id;
    await call(member, "PATCH", `/contacts/${k}`, { opted_out: true });
    const a = await owner.query("select count(*)::int n from audit_events where entity = 'contact' and entity_id = $1 and action = 'opted_out'", [k]);
    expect(a.rows[0].n).toBe(1);
  });

  it("V3-13: another business's hold, dispute, contact and customer ids are 404 and logged", async () => {
    const o = await inv(other, "O-1");
    const od = await detail(other, o.id);
    const hold = (await call(other, "POST", `/invoices/${o.id}/holds`, { type: "missing_po" })).json().hold_id;
    const disp = (await call(other, "POST", `/invoices/${o.id}/disputes`, { reason: "scope" })).json().dispute_id;
    expect((await call(admin, "POST", `/holds/${hold}/release`, {})).statusCode).toBe(404);
    expect((await call(admin, "POST", `/disputes/${disp}/resolve`, { outcome: "rejected", note: "x" })).statusCode).toBe(404);
    expect((await call(admin, "PATCH", `/contacts/${od.contact.id}`, { opted_out: true })).statusCode).toBe(404);
    expect((await call(admin, "POST", `/customers/${od.customer_id}/billing-contact`, { email: "x@y.example.com" })).statusCode).toBe(404);
    const ev = await owner.query("select entity_id from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [biz]);
    expect(ev.rows.map((r) => r.entity_id)).toEqual(expect.arrayContaining([hold, disp, od.contact.id, od.customer_id]));
    expect((await detail(other, o.id)).contact.opted_out).toBe(false); // nothing changed in the other business
  });

  it("V3-06: history shows older payment events that don't name the invoice", async () => {
    const i = await inv(admin, "F-OVER");
    const p = (await owner.query("select id from payments where invoice_id = $1 limit 1", [i.id])).rows[0].id;
    await owner.query(`insert into audit_events (business_id, actor, entity, entity_id, action, after)
                       values ($1, $2, 'payment', $3, 'recorded', '{"kind":"payment","currency":"USD","amount":"1.00","paid_on":"2026-11-01"}')`, [biz, admin.id, p]);
    const texts = (await detail(admin, i.id)).timeline.map((t: { text: string }) => t.text);
    expect(texts).toContain("Payment: USD 1.00, on 2026-11-01");
  });
});
