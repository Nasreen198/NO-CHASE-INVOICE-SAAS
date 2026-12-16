/**
 * Milestone 12, gap report Phase A (docs/implementation/milestone-12-gap-fixes): one test group per fix A1–A9.
 * TEST project only, synthetic data. FakeEmail, FakeMail and FakeBooks: nothing reaches Resend, Composio or a mailbox.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import { FakeMail } from "../src/mail.js";
import { FakeBooks } from "../src/accounting.js";
import { parseSuggestion } from "../src/ai.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U;
let biz = "";
let today = "", d20 = "", d30 = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const fakeEmail = new FakeEmail();
const cfg: EmailConfig = { provider: fakeEmail, allowlist: [], dailyLimit: 1_000_000 };
const fakeMail = new FakeMail();
const books = new FakeBooks();
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const CLIENTS = ["Pausea", "Pauseb", "Notnow", "Promise", "Broken", "Grace", "Paidp", "Reply", "Payok", "Unsure", "Latep"];
const mail = (c: string) => `ap@${c.toLowerCase()}.m12.example.com`;
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
async function commit(url: string, csv: string) {
  const p = await call(admin, "POST", url, { csv });
  expect(p.json().errors ?? [], JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}
const customerId = async (name: string) =>
  (await owner.query("select id from customers where business_id = $1 and name = $2", [biz, name])).rows[0].id as string;
const invoiceId = async (n: string) =>
  (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).rows[0].id as string;
async function draftFor(name: string): Promise<string> {
  // one open reminder per client: drop any earlier draft first
  await owner.query("update reminders set status = 'cancelled' where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked')", [biz, await customerId(name)]);
  const r = await call(member, "POST", "/reminders/generate", { customer_id: await customerId(name) });
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r.json().id as string;
}
async function approve(id: string) {
  const a = await call(member, "POST", `/reminders/${id}/approve`, {});
  expect(a.statusCode, a.body).toBe(200);
}
const reminder = async (id: string) => (await call(member, "GET", `/reminders/${id}`)).json() as J;
const approvedCount = async () =>
  (await owner.query("select count(*)::int n from reminders r where business_id = $1 and status in ('approved', 'queued', 'failed')", [biz])).rows[0].n as number;

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({
    db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000, email: cfg,
    mail: { provider: fakeMail, webhookSecret: "m12-test-webhook-secret", appUrl: "https://app.example.com" },
    accounting: { adapters: { xero: books }, appUrl: "https://app.example.com" },
  });
  await app.ready();
  [admin, member] = (await Promise.all(["m12-admin", "m12-member"].map((l) => createUser(l)))) as [U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "M12 Gap Fixes Co", time_zone: "UTC", home_currency: "USD", reply_to_email: "accounts@m12.example.com" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'member')", [member.id, biz]);
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;
  d20 = plus(today, -20);
  d30 = plus(today, -30);
  await commit("/imports/invoices", [HEAD, ...CLIENTS.map((c, i) => `${c.toUpperCase()}-1,${c},AP,${mail(c)},USD,${200 + i}.00,${d30},${d20},,,`)].join("\n"));
  // fresh payment data (rule G9), so reminders can be drafted
  await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nPAUSEA-1,1.00,USD,${today},FRESH`);
  cfg.allowlist = CLIENTS.map(mail);
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("A1: approved reminders are paused when the accounts email or the mailbox changes", () => {
  it("a new accounts email sends approved reminders back to draft; other settings don't", async () => {
    const id = await draftFor("Pausea");
    await approve(id);
    const renamed = await call(admin, "PATCH", "/settings", { name: "M12 Gap Fixes Co (renamed)" });
    expect(renamed.statusCode, renamed.body).toBe(200);
    expect(renamed.json().paused_reminders).toBeUndefined();
    expect((await reminder(id)).status).toBe("approved");

    const before = await approvedCount();
    const r = await call(admin, "PATCH", "/settings", { reply_to_email: "new-accounts@m12.example.com" });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().paused_reminders).toBe(before);
    const d = await reminder(id);
    expect(d.status).toBe("draft");
    expect(d.block_reason).toBe("Paused: the accounts email changed. Check it and approve it again.");
    const a = await owner.query("select invalidated_reason from approvals where reminder_id = $1", [id]);
    expect(a.rows[0].invalidated_reason).toBe("Paused: the accounts email changed");
    const audit = await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'reminder_paused' and entity_id = $2", [biz, id]);
    expect(audit.rows[0].n).toBe(1);
    // nothing resumes on its own: sending needs a fresh approval
    expect((await call(member, "POST", `/reminders/${id}/send`, {})).statusCode).toBe(409);
    await approve(id);
    expect((await reminder(id)).status).toBe("approved");
  });

  it("connecting a first mailbox, or the same one again, pauses nothing; a different mailbox or a disconnect does", async () => {
    expect((await call(admin, "POST", "/mail/connect")).statusCode).toBe(200);
    const first = await call(admin, "POST", "/mail/connection/confirm");
    expect(first.json(), first.body).toMatchObject({ status: "connected" });
    expect(first.json().paused_reminders).toBeUndefined();

    expect((await call(admin, "POST", "/mail/connect")).statusCode).toBe(200);
    const same = await call(admin, "POST", "/mail/connection/confirm");
    expect(same.json().paused_reminders).toBeUndefined();
    expect(await approvedCount()).toBeGreaterThan(0);

    const id = await draftFor("Pauseb");
    await approve(id);
    const before = await approvedCount();
    fakeMail.email = "other-billing@test.example.com";
    expect((await call(admin, "POST", "/mail/connect")).statusCode).toBe(200);
    const changed = await call(admin, "POST", "/mail/connection/confirm");
    expect(changed.json(), changed.body).toMatchObject({ status: "connected", mailbox_email: "other-billing@test.example.com", paused_reminders: before });
    expect((await reminder(id)).block_reason).toBe("Paused: the connected mailbox changed. Check it and approve it again.");

    await approve(id);
    const approvedNow = await approvedCount();
    const off = await call(admin, "DELETE", "/mail/connection");
    expect(off.json(), off.body).toMatchObject({ status: "disconnected", paused_reminders: approvedNow });
    expect((await reminder(id)).status).toBe("draft");
    expect(await approvedCount()).toBe(0);
    // disconnecting again (nothing connected) pauses nothing
    expect((await call(admin, "DELETE", "/mail/connection")).json().paused_reminders).toBeUndefined();
  });

  it("a reminder whose earlier send is unknown loses its approval but stays as it is, and can't be edited (review P1)", async () => {
    const id = await draftFor("Unsure");
    await approve(id);
    // a send attempt whose outcome is unknown: the email may have arrived
    await owner.query("update reminders set status = 'failed' where id = $1", [id]);
    await owner.query(`insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result)
                       values ($1, $2, 'email', 'fake', $3, 'unknown')`, [biz, id, `${id}:m12-unknown`]);
    const r = await call(admin, "PATCH", "/settings", { reply_to_email: "accounts2@m12.example.com" });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().paused_reminders).toBeUndefined(); // only reminders sent back to draft are counted
    const row = (await owner.query("select status::text s, block_reason from reminders where id = $1", [id])).rows[0];
    expect(row.s).toBe("failed");
    expect(row.block_reason).toContain("Approval withdrawn: the accounts email changed.");
    expect((await owner.query("select count(*)::int n from approvals where reminder_id = $1 and invalidated_at is null", [id])).rows[0].n).toBe(0);
    const audit = await owner.query("select after from audit_events where action = 'reminder_paused' and entity_id = $1", [id]);
    expect(audit.rows[0].after).toMatchObject({ status: "failed", approval_withdrawn: true, delivery: "unknown" });
    // new text could go out as a second email: editing is refused, whatever the status
    const edit = await call(member, "PATCH", `/reminders/${id}`, { subject: "New wording" });
    expect(edit.statusCode, edit.body).toBe(409);
    expect(edit.json().code).toBe("check_inbox");
    await owner.query("update reminders set status = 'draft' where id = $1", [id]);
    const editDraft = await call(member, "PATCH", `/reminders/${id}`, { subject: "New wording" });
    expect(editDraft.statusCode, editDraft.body).toBe(409);
    expect(editDraft.json().code).toBe("check_inbox");
    // nor is it rebuilt with new text when the facts change (a payment): the person checks the inbox first
    expect((await call(member, "POST", `/invoices/${await invoiceId("UNSURE-1")}/payments`, { amount: "1.00", currency: "USD", paid_on: today })).statusCode).toBe(201);
    expect((await owner.query("select status::text s from reminders where id = $1", [id])).rows[0].s).toBe("draft");
    expect((await owner.query("select count(*)::int n from reminders where customer_id = $1 and status = 'draft'", [await customerId("Unsure")])).rows[0].n).toBe(1);
    await owner.query("update reminders set status = 'cancelled' where id = $1", [id]);
  });

  it("a first accounts email or a change of letter case pauses nothing", async () => {
    const id = await draftFor("Pausea");
    await approve(id);
    const caseOnly = await call(admin, "PATCH", "/settings", { reply_to_email: "ACCOUNTS2@m12.example.com" });
    expect(caseOnly.statusCode, caseOnly.body).toBe(200);
    expect(caseOnly.json().paused_reminders).toBeUndefined();
    expect((await reminder(id)).status).toBe("approved");
    await owner.query("update businesses set reply_to_email = null where id = $1", [biz]);
    const first = await call(admin, "PATCH", "/settings", { reply_to_email: "accounts3@m12.example.com" });
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().paused_reminders).toBeUndefined();
    expect((await reminder(id)).status).toBe("approved");
  });

  it("a different mailbox signed in after a failed connection also pauses (review P2)", async () => {
    // after the disconnect above: connecting again is not a change (the old mailbox already paused them)
    fakeMail.email = "billing2@test.example.com";
    expect((await call(admin, "POST", "/mail/connect")).statusCode).toBe(200);
    const again = await call(admin, "POST", "/mail/connection/confirm");
    expect(again.json(), again.body).toMatchObject({ status: "connected", mailbox_email: "billing2@test.example.com" });
    expect(again.json().paused_reminders).toBeUndefined();
    // the connection fails, then someone signs in with another mailbox
    fakeMail.active = false;
    expect((await call(admin, "POST", "/mail/connection/confirm")).json().status).toBe("failed");
    fakeMail.active = true;
    fakeMail.email = "billing3@test.example.com";
    const before = await approvedCount();
    expect(before).toBeGreaterThan(0);
    expect((await call(admin, "POST", "/mail/connect")).statusCode).toBe(200);
    const changed = await call(admin, "POST", "/mail/connection/confirm");
    expect(changed.json(), changed.body).toMatchObject({ status: "connected", mailbox_email: "billing3@test.example.com", paused_reminders: before });
    expect(await approvedCount()).toBe(0);
  });

  it("disconnecting a mailbox whose connection failed also pauses (review re-check)", async () => {
    const id = await draftFor("Pausea");
    await approve(id);
    fakeMail.active = false;
    expect((await call(admin, "POST", "/mail/connection/confirm")).json().status).toBe("failed");
    fakeMail.active = true;
    const off = await call(admin, "DELETE", "/mail/connection");
    expect(off.json(), off.body).toMatchObject({ status: "disconnected", paused_reminders: 1 });
    expect((await reminder(id)).status).toBe("draft");
  });
});

describe("A2/A3: while Xero is connected, its invoices change only in Xero", () => {
  let xb = "";
  beforeAll(async () => {
    expect((await call(admin, "POST", "/accounting/connect", { provider: "xero" })).statusCode).toBe(200);
    expect((await call(admin, "POST", "/accounting/connection/confirm")).json()).toMatchObject({ status: "connected" });
    books.invoices = [{ id: "x-1", number: "XB-1", customerId: "xc1", customerName: "Xero Client", email: "ap@xero-client.m12.example.com",
      currency: "USD", total: "500.00", balance: "500.00", issueDate: d30, dueDate: d20, voided: false }];
    const s = await call(member, "POST", "/accounting/sync");
    expect(s.statusCode, s.body).toBe(200);
    xb = await invoiceId("XB-1");
  });

  it("A2: a CSV can't change an invoice that came from Xero", async () => {
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${HEAD}\nXB-1,Xero Client,AP,ap@xero-client.m12.example.com,USD,999.00,${d30},${d20},,,` });
    expect(p.statusCode, p.body).toBe(200);
    expect(JSON.stringify(p.json().errors)).toContain("XB-1 comes from Xero; change it in Xero and it updates here at the next sync");
    expect((await owner.query("select total_minor::text t from invoices where id = $1", [xb])).rows[0].t).toBe("50000");
  });

  it("A3: a typed or CSV payment on a Xero invoice is refused; other invoices still take payments", async () => {
    const r = await call(member, "POST", `/invoices/${xb}/payments`, { amount: "10.00", currency: "USD", paid_on: today });
    expect(r.statusCode, r.body).toBe(400);
    expect(r.json().message ?? r.body).toContain("record the payment in Xero");
    const p = await call(admin, "POST", "/imports/payments", { csv: `invoice_number,amount,currency,paid_on,reference\nXB-1,10.00,USD,${today},X10` });
    expect(JSON.stringify(p.json().errors)).toContain("XB-1 comes from Xero");
    const ok = await call(member, "POST", `/invoices/${await invoiceId("PAYOK-1")}/payments`, { amount: "1.00", currency: "USD", paid_on: today });
    expect(ok.statusCode, ok.body).toBe(201);
    expect((await owner.query("select count(*)::int n from payments where invoice_id = $1 and source <> 'sync'", [xb])).rows[0].n).toBe(0);
  });

  it("A2/A3: after Xero is disconnected, the invoice can be handled in NoChase again", async () => {
    expect((await call(admin, "DELETE", "/accounting/connection")).statusCode).toBe(200);
    const r = await call(member, "POST", `/invoices/${xb}/payments`, { amount: "10.00", currency: "USD", paid_on: today });
    expect(r.statusCode, r.body).toBe(201);
  });

  it("A9: Zoho Books can't be chosen any more", async () => {
    const r = await call(admin, "POST", "/accounting/connect", { provider: "zoho_books" });
    expect(r.statusCode).toBe(400);
    expect(r.json().message).toBe("Choose QuickBooks or Xero.");
    const available = (await call(member, "GET", "/accounting/connection")).json().available;
    expect(available).not.toContain("zoho_books");
    expect(available).toContain("xero");
  });
});

describe("A4: the client page lists the promises recorded on its invoices", () => {
  it("returns the latest promise with its invoice and status", async () => {
    const inv = await invoiceId("PROMISE-1");
    const p = await call(member, "POST", `/invoices/${inv}/promises`, { date: plus(today, 5), amount: "50.00" });
    expect(p.statusCode, p.body).toBeLessThan(300);
    const c = (await call(member, "GET", `/clients/${await customerId("Promise")}`)).json() as J;
    expect(c.promises[0]).toMatchObject({ invoice_id: inv, invoice_number: "PROMISE-1", promised_date: plus(today, 5), status: "open", amount_minor: "5000", currency: "USD" });
    // a client without promises gets an empty list
    expect((await call(member, "GET", `/clients/${await customerId("Reply")}`)).json().promises).toEqual([]);
  });
});

describe("A5: \"Not now\" holds are audited and shown on the invoice timeline", () => {
  it("writes hold_added for each hold it adds", async () => {
    const id = await draftFor("Notnow");
    const r = await call(member, "POST", `/reminders/${id}/not-now`, { reason: "Client on holiday", until: plus(today, 7) });
    expect(r.statusCode, r.body).toBe(200);
    const inv = await invoiceId("NOTNOW-1");
    const a = await owner.query("select entity, after from audit_events where business_id = $1 and action = 'hold_added' and after ->> 'invoice_id' = $2", [biz, inv]);
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0].entity).toBe("hold");
    expect(a.rows[0].after).toMatchObject({ type: "manual", until: plus(today, 7), reason: "Not now: Client on holiday" });
    const detail = (await call(member, "GET", `/invoices/${inv}/detail`)).json() as J;
    expect(detail.timeline.map((t: J) => t.text)).toContain(`Hold added: manual hold (until ${plus(today, 7)})`);
  });
});

describe("A6: the AI's reading of a reply is kept with the reply", () => {
  const save = (extra: Record<string, unknown>) => call(member, "POST", "/responses",
    { customer_id: "", category: "question", note: "Asked for a copy of the invoice", ...extra });
  it("stores the known fields and what the person chose; drops anything else", async () => {
    const cid = await customerId("Reply");
    const r = await save({ customer_id: cid, ai_suggestion: { category: "question", quote: "Can you send it again?", summary: "Asks for the invoice again",
      promise_date: null, date_sure: false, possible_opt_out: false, injected: "<script>" } });
    expect(r.statusCode, r.body).toBeLessThan(300);
    const row = (await owner.query("select ai_suggestion from customer_responses where id = $1", [r.json().id])).rows[0].ai_suggestion as J;
    expect(row).toMatchObject({ category: "question", quote: "Can you send it again?", saved_category: "question", followed: true, date_sure: false });
    expect(row.injected).toBeUndefined();
  });
  it("records when the person chose differently, and stores nothing without a suggestion", async () => {
    const cid = await customerId("Reply");
    const r = await save({ customer_id: cid, note: "Second reply", ai_suggestion: { category: "dispute" } });
    expect((await owner.query("select ai_suggestion from customer_responses where id = $1", [r.json().id])).rows[0].ai_suggestion)
      .toMatchObject({ category: "dispute", saved_category: "question", followed: false });
    const none = await save({ customer_id: cid, note: "Third reply" });
    expect((await owner.query("select ai_suggestion from customer_responses where id = $1", [none.json().id])).rows[0].ai_suggestion).toBeNull();
    const junk = await save({ customer_id: cid, note: "Fourth reply", ai_suggestion: "not an object" });
    expect((await owner.query("select ai_suggestion from customer_responses where id = $1", [junk.json().id])).rows[0].ai_suggestion).toBeNull();
  });
});

describe("A7: a date the AI worked out is marked as one to check", () => {
  const text = "Thanks for the reminder. We will pay on 5 December. Next time, we'll pay next Monday. Our total is 150 USD. Or 5/12. Paying Dec 5. On the 5th.";
  const s = (o: Record<string, unknown>) => parseSuggestion(JSON.stringify({ category: "promise", ...o }), text);
  it("is sure only when the model says the date was written AND its day is in the quoted words", () => {
    expect(s({ quote: "We will pay on 5 December.", promise_date: "2026-12-05", date_exact: true }).date_sure).toBe(true);
    expect(s({ quote: "Next time, we'll pay next Monday.", promise_date: "2026-12-14", date_exact: true }).date_sure).toBe(false);
    expect(s({ quote: "We will pay on 5 December.", promise_date: "2026-12-05", date_exact: false }).date_sure).toBe(false);
    expect(s({ quote: "We will pay on 5 December.", promise_date: "2026-12-05" }).date_sure).toBe(false);
    expect(s({ quote: "invented words 5", promise_date: "2026-12-05", date_exact: true }).date_sure).toBe(false); // not in the reply
    expect(s({ quote: "Our total is 150 USD.", promise_date: "2026-12-15", date_exact: true }).date_sure).toBe(false); // 15 inside 150
    expect(parseSuggestion(JSON.stringify({ category: "question", quote: "Thanks for the reminder.", date_exact: true }), text).date_sure).toBe(false);
  });
  it("needs the month by name too: numbers alone (5/12) can be read two ways (review)", () => {
    expect(s({ quote: "Paying Dec 5.", promise_date: "2026-12-05", date_exact: true }).date_sure).toBe(true);
    expect(s({ quote: "Or 5/12.", promise_date: "2026-12-05", date_exact: true }).date_sure).toBe(false);
    expect(s({ quote: "On the 5th.", promise_date: "2026-12-05", date_exact: true }).date_sure).toBe(false);
    expect(s({ quote: "We will pay on 5 December.", promise_date: "2026-05-05", date_exact: true }).date_sure).toBe(false); // wrong month
  });
});

describe("A8: the daily check saves broken promises", () => {
  const st = async (inv: string) => (await owner.query("select status::text s from promises where invoice_id = $1 order by created_at desc limit 1", [inv])).rows[0].s;
  const daily = async () => { const r = await call(admin, "POST", "/jobs/daily/run", {}); expect(r.statusCode, r.body).toBe(200); };
  it("marks a promise past its date plus grace as broken, once; leaves promises in grace or on paid invoices", async () => {
    const broken = await invoiceId("BROKEN-1"), grace = await invoiceId("GRACE-1"), paid = await invoiceId("PAIDP-1");
    expect((await call(member, "POST", `/invoices/${paid}/payments`, { amount: "206.00", currency: "USD", paid_on: today })).statusCode).toBe(201);
    await owner.query(`insert into promises (business_id, invoice_id, promised_date, status) values
      ($1, $2, $5, 'open'), ($1, $3, $6, 'open'), ($1, $4, $5, 'open')`, [biz, broken, grace, paid, plus(today, -10), plus(today, -2)]);

    const sentBefore = fakeEmail.sent.length;
    for (let k = 0; k < 2; k++) await daily();
    expect(fakeEmail.sent.length).toBe(sentBefore); // nothing is sent
    expect(await st(broken)).toBe("broken");
    expect(await st(grace)).toBe("open");
    expect(await st(paid)).toBe("open");
    const a = await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'promise_broken'", [biz]);
    expect(a.rows[0].n).toBe(1);

    const detail = (await call(member, "GET", `/invoices/${broken}/detail`)).json() as J;
    expect(detail.status.code).toBe("broken_promise");
    expect(detail.promise).toMatchObject({ date: plus(today, -10), status: "broken" }); // the invoice page shows it (review)
    expect(detail.timeline.map((t: J) => t.text)).toContain(`Promise broken: not paid by ${plus(today, -10)} plus the grace days`);
    const pr = JSON.stringify((await call(member, "GET", "/priority")).json());
    expect(pr).toContain(`"broken_promise_date":"${plus(today, -10)}"`);
  });

  it("more grace days open a saved broken promise again; the date rule and the daily check then work as before (review)", async () => {
    const broken = await invoiceId("BROKEN-1");
    const detail = async () => (await call(member, "GET", `/invoices/${broken}/detail`)).json() as J;
    expect((await call(admin, "PATCH", "/settings", { grace_days: 14 })).statusCode).toBe(200);
    try {
      expect(await st(broken)).toBe("open");
      const d = await detail();
      expect(d.status.code).toBe("promised");
      expect(d.timeline.map((t: J) => t.text)).toContain("Promise open again: the promise grace changed to 14 days");
    } finally {
      expect((await call(admin, "PATCH", "/settings", { grace_days: 3 })).statusCode).toBe(200);
    }
    // fewer grace days: broken by the date rule at once, and saved again by the next daily check
    expect((await detail()).status.code).toBe("broken_promise");
    await daily();
    expect(await st(broken)).toBe("broken");
    const p = await call(member, "POST", `/invoices/${broken}/promises`, { date: plus(today, 3) });
    expect(p.statusCode, p.body).toBeLessThan(300);
    expect((await detail()).status.code).toBe("promised");
  });

  it("a payment that reaches a broken promise's amount late still marks it kept (review)", async () => {
    const inv = await invoiceId("LATEP-1");
    await owner.query("insert into promises (business_id, invoice_id, promised_date, amount_minor, status) values ($1, $2, $3, 5000, 'open')", [biz, inv, plus(today, -10)]);
    await daily();
    expect(await st(inv)).toBe("broken");
    expect((await call(member, "POST", `/invoices/${inv}/payments`, { amount: "50.00", currency: "USD", paid_on: today })).statusCode).toBe(201);
    expect(await st(inv)).toBe("kept"); // the invoice still owes 160.00
    const d = (await call(member, "GET", `/invoices/${inv}/detail`)).json() as J;
    expect(d.status.code).not.toBe("broken_promise");
    expect(d.promise).toBeNull();
  });
});
