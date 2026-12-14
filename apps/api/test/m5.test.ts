/**
 * Milestone 5 tests (test.md M5-T01..T11, T13): approval, final re-check, sending, kill switch, allowlist,
 * daily limit, provider failure. TEST project only, synthetic data. Uses FakeEmail: nothing can reach Resend.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Each test approves, imports and sends through the free test database (slow under load): allow 90 s per test.
vi.setConfig({ testTimeout: 90_000, hookTimeout: 120_000 });
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import { createUser, localStack, ownerPool } from "./local.js";

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U;
let biz = "";
const fake = new FakeEmail();
const cfg: EmailConfig = { provider: fake, allowlist: [], dailyLimit: 1_000_000 };
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const CLIENTS = ["Happy", "Settled", "Dispute", "Partial", "Outside", "Switch", "Quota", "Fails", "Twice", "Expire", "NotNow", "Edit",
  "Lost", "Stuck", "Old", "Waiting", "Bulka", "Bulkb", "Optout", "Claims", "Newcontact", "Race"];
const mail = (c: string) => `ap@${c.toLowerCase()}.example.com`;

const call = (u: U, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth(u), ...(payload === undefined ? {} : { payload: payload as object }) });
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
  const r = await call(member, "POST", "/reminders/generate", { customer_id: await customerId(name) });
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r.json().id as string;
}
async function approved(name: string): Promise<string> {
  const id = await draftFor(name);
  const a = await call(member, "POST", `/reminders/${id}/approve`, {});
  expect(a.statusCode, a.body).toBe(200);
  return id;
}
const send = (id: string, u: U = member) => call(u, "POST", `/reminders/${id}/send`, {});
const status = async (id: string) => (await call(viewer, "GET", `/reminders/${id}`)).json() as J;
const setSending = (on: boolean) => call(admin, "PATCH", "/settings", { sending_enabled: on });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000, email: cfg });
  await app.ready();
  [admin, member, viewer] = (await Promise.all(["m5-admin", "m5-member", "m5-viewer"].map((l) => createUser(l)))) as [U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Orbit Digital", time_zone: "UTC", home_currency: "USD", reply_to_email: "accounts@orbit.example.com" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  const d20 = (await owner.query("select (now()::date - 20)::text d")).rows[0].d as string;
  const today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;
  await commit("/imports/invoices", [HEAD, ...CLIENTS.map((c, i) => `${c.toUpperCase()}-1,${c},AP,${mail(c)},USD,${100 + i}.00,,${d20},,,`)].join("\n"));
  // payments are fresh (a payments import today); "Outside" is not on the test-inbox allowlist
  await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nHAPPY-1,1.00,USD,${today},FRESH`);
  cfg.allowlist = CLIENTS.filter((c) => c !== "Outside").map(mail);
  expect((await setSending(true)).statusCode).toBe(200);
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M5-T01 / FR-14: approval", () => {
  it("approve stores the content hash and a 48 h expiry; status approved", async () => {
    const id = await approved("Happy");
    const a = await owner.query("select content_hash, extract(epoch from expires_at - approved_at)::int s, approved_by from approvals where reminder_id = $1", [id]);
    expect(a.rows[0].content_hash).toBe((await owner.query("select content_hash from reminders where id = $1", [id])).rows[0].content_hash);
    expect(a.rows[0].s).toBe(48 * 3600);
    expect(a.rows[0].approved_by).toBe(member.id);
    expect((await status(id)).status).toBe("approved");
    expect((await status(id)).approval_expires_at).toBeTruthy();
  });

  it("FR-14 AC2/AC3: a viewer can't approve; with Admin-only on, a member gets 403 and an admin may", async () => {
    const id = await draftFor("Edit");
    expect((await call(viewer, "POST", `/reminders/${id}/approve`, {})).statusCode).toBe(403);
    await call(admin, "PATCH", "/settings", { admin_only_approval: true });
    try {
      expect((await call(member, "POST", `/reminders/${id}/approve`, {})).statusCode).toBe(403);
      expect((await call(admin, "POST", `/reminders/${id}/approve`, {})).statusCode).toBe(200);
    } finally {
      await call(admin, "PATCH", "/settings", { admin_only_approval: false });
    }
  });

  it("M5-T02 / FR-14 AC1: editing one word after approval sends it back to draft and voids the approval", async () => {
    const { rows } = await owner.query("select id, body from reminders where business_id = $1 and customer_id = $2 and status = 'approved'", [biz, await customerId("Edit")]);
    const r = await call(member, "PATCH", `/reminders/${rows[0].id}`, { body: rows[0].body.replace("Hi", "Hello") });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe("draft");
    const a = await owner.query("select invalidated_reason from approvals where reminder_id = $1", [rows[0].id]);
    expect(a.rows[0].invalidated_reason).toBe("Edited after approval");
  });

  it("M5-T13: two people approving at the same moment give one approval", async () => {
    const id = await draftFor("Twice");
    const [a, b] = await Promise.all([call(member, "POST", `/reminders/${id}/approve`, {}), call(admin, "POST", `/reminders/${id}/approve`, {})]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    expect((await owner.query("select count(*)::int n from approvals where reminder_id = $1 and invalidated_at is null", [id])).rows[0].n).toBe(1);
  });
});

describe("M5-T06/T07 / FR-16: sending", () => {
  it("M5-T06: one approved reminder → exactly one email, a 'sent' delivery, reminder counts updated", async () => {
    const id = (await owner.query("select id from reminders where business_id = $1 and customer_id = $2 and status = 'approved'", [biz, await customerId("Happy")])).rows[0].id as string;
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().status).toBe("sent");
    expect(fake.sent.length).toBe(before + 1);
    const m = fake.sent.at(-1)!;
    expect(m).toMatchObject({ to: mail("Happy"), fromName: "Orbit Digital", replyTo: "accounts@orbit.example.com" });
    expect(m.text).toContain("HAPPY-1");
    const d = await owner.query("select result::text, provider, recipient from deliveries where reminder_id = $1", [id]);
    expect(d.rows).toEqual([{ result: "sent", provider: "fake", recipient: mail("Happy") }]);
    expect((await owner.query("select reminder_count from invoices where id = $1", [await invoiceId("HAPPY-1")])).rows[0].reminder_count).toBe(1);
    expect((await status(id)).sent_at).toBeTruthy();
  });

  it("M5-T07 / FR-16 AC2: replaying the send sends nothing more", async () => {
    const id = (await owner.query("select id from reminders where business_id = $1 and customer_id = $2 and status = 'sent'", [biz, await customerId("Happy")])).rows[0].id as string;
    const before = fake.sent.length;
    const [a, b] = await Promise.all([send(id), send(id)]);
    expect([a.json().status, b.json().status]).toEqual(["sent", "sent"]);
    expect(fake.sent.length).toBe(before);
    expect((await owner.query("select count(*)::int n from deliveries where reminder_id = $1", [id])).rows[0].n).toBe(1);
  });

  it("after sending, the same client can't be reminded again within the minimum gap (G10)", async () => {
    const r = await call(member, "POST", "/reminders/generate", { customer_id: await customerId("Happy") });
    expect(r.statusCode).toBe(409);
    expect(r.json().message).toMatch(/Reminded recently/);
  });
});

describe("M5-T03..T05 / FR-15: final re-check", () => {
  it("M5-T03 / FR-15 AC1: a payment after approval → 0 emails, blocked 'Settled'", async () => {
    const id = await approved("Settled");
    const today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;
    await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nSETTLED-1,101.00,USD,${today},PAID-IN-FULL`);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.json()).toMatchObject({ status: "blocked" });
    expect(r.json().message).toMatch(/^Settled/);
    expect(fake.sent.length).toBe(before);
    expect((await status(id)).status).toBe("blocked");
  });

  it("M5-T04 / FR-15 AC2: a dispute after approval → blocked 'Disputed'", async () => {
    const id = await approved("Dispute");
    expect((await call(member, "POST", `/invoices/${await invoiceId("DISPUTE-1")}/disputes`, { reason: "rate" })).statusCode).toBeLessThan(300);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.json().status).toBe("blocked");
    expect(r.json().message).toMatch(/^Disputed/);
    expect(fake.sent.length).toBe(before);
  });

  it("M5-T05: a part payment after approval → no email; a new draft is made and must be approved again", async () => {
    const id = await approved("Partial");
    const today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;
    await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nPARTIAL-1,10.00,USD,${today},PART`);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("facts_changed");
    const next = r.json().details.new_draft_id as string;
    expect((await status(id)).status).toBe("cancelled");
    expect((await status(next)).status).toBe("draft");
    expect((await status(next)).body).toContain("93.00"); // 103.00 - 10.00
    expect(fake.sent.length).toBe(before);
  });

  it("approval hash mismatch (content changed underneath) → blocked (FR-15 AC3)", async () => {
    const id = await approved("Twice") .catch(async () => (await owner.query("select id from reminders where business_id = $1 and customer_id = $2 and status = 'approved'", [biz, await customerId("Twice")])).rows[0].id as string);
    await owner.query("update approvals set content_hash = 'tampered' where reminder_id = $1 and invalidated_at is null", [id]);
    const r = await send(id);
    expect(r.json()).toMatchObject({ status: "blocked", message: "The content changed after approval" });
  });
});

describe("M5-T08..T11: safety switches and failures", () => {
  it("M5-T08: a recipient outside the test-inbox allowlist → blocked 'Live sending not enabled'", async () => {
    const id = await approved("Outside");
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.json().status).toBe("blocked");
    expect(r.json().message).toMatch(/^Live sending not enabled/);
    expect(fake.sent.length).toBe(before);
  });

  it("M5-T09 / FR-22 AC2: kill switch off → 0 sends, stays queued; switching it on lets it send", async () => {
    const id = await approved("Switch");
    await setSending(false);
    try {
      const before = fake.sent.length;
      const r = await send(id);
      expect(r.json()).toMatchObject({ status: "queued" });
      expect(r.json().message).toMatch(/switched off/);
      expect(fake.sent.length).toBe(before);
      expect((await status(id)).status).toBe("queued");
    } finally {
      await setSending(true);
    }
    expect((await send(id)).json().status).toBe("sent");
  });

  it("M5-T10 / FR-16 AC4: daily limit reached → 'Waiting for quota', nothing sent", async () => {
    const id = await approved("Quota");
    const saved = cfg.dailyLimit;
    cfg.dailyLimit = 0;
    try {
      const before = fake.sent.length;
      const r = await send(id);
      expect(r.json().status).toBe("queued");
      expect(r.json().message).toMatch(/^Waiting for quota/);
      expect(fake.sent.length).toBe(before);
    } finally {
      cfg.dailyLimit = saved;
    }
  });

  it("M5-T11: provider error → failed, no automatic retry; a person's retry re-runs the checks and sends once", async () => {
    const id = await approved("Fails");
    fake.mode = "fail";
    try {
      const r = await send(id);
      expect(r.json().status).toBe("failed");
      expect((await status(id)).block_reason).toMatch(/^Not sent: the email provider refused it/); // plain words for people (V5-07)
      expect((await owner.query("select error from deliveries where reminder_id = $1", [id])).rows[0].error).toMatch(/422/); // raw text kept for staff
    } finally {
      fake.mode = "ok";
    }
    const before = fake.sent.length;
    const again = await send(id);
    expect(again.json().status).toBe("sent");
    expect(fake.sent.length).toBe(before + 1);
    // same delivery row, same idempotency key (also given to Resend)
    const d = await owner.query("select count(*)::int n, max(result::text) r from deliveries where reminder_id = $1", [id]);
    expect(d.rows[0]).toEqual({ n: 1, r: "sent" });
  });

  it("an expired approval (48 h) can't send: back to draft, approve again", async () => {
    const id = await approved("Expire");
    await owner.query("update approvals set expires_at = now() - interval '1 minute' where reminder_id = $1 and invalidated_at is null", [id]);
    const r = await send(id);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("approval_expired");
    expect((await status(id)).status).toBe("draft");
  });

  it("'Not now' holds the invoices until a date, with the reason", async () => {
    const id = await draftFor("NotNow");
    const until = (await owner.query("select (now()::date + 10)::text d")).rows[0].d as string;
    const r = await call(member, "POST", `/reminders/${id}/not-now`, { reason: "Client on holiday", until });
    expect(r.statusCode, r.body).toBe(200);
    expect((await status(id)).status).toBe("cancelled");
    const h = await owner.query("select type::text, reason, until_date::text u from holds where invoice_id = $1 and released_at is null", [await invoiceId("NOTNOW-1")]);
    expect(h.rows[0]).toMatchObject({ type: "manual", reason: "Not now: Client on holiday", u: until });
  });

  it("a viewer can't send, and nothing can be sent without approval", async () => {
    const id = await draftFor("Expire");
    expect((await send(id, viewer)).statusCode).toBe(403);
    expect((await send(id)).statusCode).toBe(409);
  });
});

describe("M5 audit fixes (V5-xx): never a second email for one approval", () => {
  it("V5-02: the answer is lost after the email went out → 'not sure', and a retry can't send a second copy", async () => {
    const id = await approved("Lost");
    const before = fake.sent.length;
    fake.mode = "lostReply";
    try {
      const r = await send(id);
      expect(r.json().status).toBe("failed");
      expect(r.json().message).toMatch(/^Not sure it was sent/);
    } finally {
      fake.mode = "ok";
    }
    expect(fake.sent.length).toBe(before + 1); // it really went out
    expect((await owner.query("select result::text r from deliveries where reminder_id = $1", [id])).rows[0].r).toBe("unknown");
    // editing could create new content (a new key) and a duplicate: refused until a person checks the inbox
    const body = (await status(id)).body as string;
    expect((await call(member, "PATCH", `/reminders/${id}`, { body: body.replace("Hi", "Hello") })).json().code).toBe("check_inbox");
    // retrying with the same key inside the safe window: the provider recognises it, so still exactly one email
    expect((await send(id)).json().status).toBe("sent");
    expect(fake.sent.length).toBe(before + 1);
  });

  it("V5-01: a send stuck 'pending' (crash after the provider call) blocks edits; after 10 min it is retried with the same key", async () => {
    const id = await approved("Stuck");
    const before = fake.sent.length;
    // as if phase 1 committed and the process died before recording the outcome
    const { rows } = await owner.query("select content_hash, business_id from reminders where id = $1", [id]);
    await owner.query(`insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by, first_attempted_at)
      values ($1, $2, 'email', 'fake', $3, 'pending', $4, $5, $6, now())`, [rows[0].business_id, id, `${id}:${rows[0].content_hash}`, mail("Stuck"), rows[0].content_hash, member.id]);
    await owner.query("update reminders set status = 'queued' where id = $1", [id]);
    expect((await send(id)).json().status).toBe("sending");
    expect((await call(member, "PATCH", `/reminders/${id}`, { subject: "Changed" })).json().code).toBe("sending");
    expect((await call(member, "POST", `/reminders/${id}/discard`, {})).json().code).toBe("sending");
    await owner.query("update deliveries set attempted_at = now() - interval '15 minutes' where reminder_id = $1", [id]);
    expect((await send(id)).json().status).toBe("sent");
    expect(fake.sent.length).toBe(before + 1);
    expect((await owner.query("select count(*)::int n from deliveries where reminder_id = $1", [id])).rows[0].n).toBe(1);
  });

  it("V5-02: an unknown outcome older than 23 h is never retried: 'check the inbox'", async () => {
    const id = await approved("Old");
    const before = fake.sent.length;
    fake.mode = "hang";
    try { expect((await send(id)).json().status).toBe("failed"); } finally { fake.mode = "ok"; }
    await owner.query("update deliveries set first_attempted_at = now() - interval '24 hours' where reminder_id = $1", [id]);
    const r = await send(id);
    expect(r.json().status).toBe("check_inbox");
    expect(fake.sent.length).toBe(before);
    expect((await status(id)).block_reason).toMatch(/too long ago to retry safely/);
  });

  it("V5-05: a client with an approved reminder waiting can't get a second one", async () => {
    await approved("Waiting");
    const r = await call(member, "POST", "/reminders/generate", { customer_id: await customerId("Waiting") });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("reminder_waiting");
  });

  it("two first-time sends at the same moment → one email", async () => {
    const id = await approved("Race");
    const before = fake.sent.length;
    const [a, b] = await Promise.all([send(id), send(id)]);
    expect([a.json().status, b.json().status].sort()).toEqual(expect.arrayContaining(["sent"]));
    expect(fake.sent.length).toBe(before + 1);
  });
});

describe("M5 audit: final re-check catches every change after approval", () => {
  it("the contact opts out after approval → blocked, 0 emails", async () => {
    const id = await approved("Optout");
    const d = (await call(member, "GET", `/invoices/${await invoiceId("OPTOUT-1")}/detail`)).json();
    expect((await call(member, "PATCH", `/contacts/${d.contact.id}`, { opted_out: true, reason: "Asked to stop" })).statusCode).toBe(200);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.json().status).toBe("blocked");
    expect(r.json().message).toMatch(/opted out/i);
    expect(fake.sent.length).toBe(before);
  });

  it("'client says paid' after approval → blocked, 0 emails", async () => {
    const id = await approved("Claims");
    expect((await call(member, "POST", `/invoices/${await invoiceId("CLAIMS-1")}/holds`, { type: "claimed_paid", reference: "UTR 123" })).statusCode).toBe(201);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.json().status).toBe("blocked");
    expect(r.json().message).toMatch(/says paid/i);
    expect(fake.sent.length).toBe(before);
  });

  it("the billing contact changes after approval → no email; a new draft for the new recipient", async () => {
    const id = await approved("Newcontact");
    expect((await call(admin, "POST", `/customers/${await customerId("Newcontact")}/billing-contact`, { email: "new@newcontact.example.com", name: "New" })).statusCode).toBeLessThan(300);
    const before = fake.sent.length;
    const r = await send(id);
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("facts_changed");
    expect(fake.sent.length).toBe(before);
  });
});

describe("M5 audit: bulk approve", () => {
  it("viewer 403; drafts with warnings are skipped; Admin-only skips a member's items instead of failing half-way", async () => {
    const a = await draftFor("Bulka");
    const b = await draftFor("Bulkb");
    expect((await call(viewer, "POST", "/reminders/approve-bulk", { ids: [a, b] })).statusCode).toBe(403);
    await owner.query(`update reminders set checks = jsonb_set(checks, '{warnings}', '["CONFIRM RECIPIENT: test"]') where id = $1`, [b]);
    await call(admin, "PATCH", "/settings", { admin_only_approval: true });
    try {
      const r = (await call(member, "POST", "/reminders/approve-bulk", { ids: [a] })).json();
      expect(r.results[0]).toMatchObject({ id: a, status: "skipped" });
    } finally {
      await call(admin, "PATCH", "/settings", { admin_only_approval: false });
    }
    const r2 = (await call(member, "POST", "/reminders/approve-bulk", { ids: [a, b] })).json();
    expect(r2.results).toEqual([{ id: a, status: "approved" }, { id: b, status: "skipped", message: "Has warnings: review it on its own" }]);
  });
});

