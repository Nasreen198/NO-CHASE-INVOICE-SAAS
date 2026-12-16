/**
 * Milestone 10 (D67): the business mailbox through Composio (a stand-in here: nothing reaches Composio or Gmail).
 * TEST project only, synthetic data. Read only: nothing is sent from the mailbox.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { cleanPreview, emailOf, eventTime, FakeMail, readNewMailEvent, verifyWebhook } from "../src/mail.js";
import { clientQuery, SAFE_EMAIL } from "../src/routes-m10.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const SECRET = "test-webhook-secret";
let app: FastifyInstance, noMail: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "", otherBiz = "", acme = "";
const fake = new FakeMail();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "DELETE", url: string, payload?: unknown, a: FastifyInstance = app) =>
  a.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const sign = (body: string, ts = Math.floor(Date.now() / 1000), id = `msg_${Math.random().toString(36).slice(2)}`) => ({
  "webhook-id": id, "webhook-timestamp": String(ts),
  "webhook-signature": `v1,${createHmac("sha256", Buffer.from(SECRET, "utf8")).update(`${id}.${ts}.${body}`).digest("base64")}`,
});
const event = (connectedAccountId: string, messageId: string, from: string) => JSON.stringify({
  id: "evt", type: "composio.trigger.message", timestamp: new Date().toISOString(),
  metadata: { trigger_slug: "GMAIL_NEW_GMAIL_MESSAGE", connected_account_id: connectedAccountId },
  data: { message_id: messageId, thread_id: "t1", sender: from, message_timestamp: String(Date.now()) },
});
const hook = (body: string, headers: Record<string, string>) =>
  app.inject({ method: "POST", url: "/webhooks/composio", headers: { "content-type": "application/json", ...headers }, payload: body });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  const base = { db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 };
  app = await buildApp({ ...base, mail: { provider: fake, webhookSecret: SECRET, appUrl: "https://app.example.com" } });
  noMail = await buildApp(base);
  await Promise.all([app.ready(), noMail.ready()]);
  [admin, member, viewer, other] = (await Promise.all(["m10-admin", "m10-member", "m10-viewer", "m10-other"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Mail Works", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  otherBiz = (await call(other, "POST", "/businesses", { name: "Other Mail Co", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
  const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\nM-1,Acme Studio,AP Team,ap@acme.example.com,INR,1000.00,,2026-11-01,,,` });
  await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
  acme = (await owner.query("select id from customers where business_id = $1 and name = 'Acme Studio'", [biz])).rows[0].id;
});
afterAll(async () => {
  await app?.close();
  await noMail?.close();
  await db?.end();
  await owner?.end();
});

describe("helpers", () => {
  it("reads sender addresses, cleans previews, checks signatures and reads events", () => {
    expect(emailOf("Priya <AP@Acme.example.com>")).toBe("ap@acme.example.com");
    expect(cleanPreview("<p>Hi&nbsp;there</p>\n\nOn Mon, 1 Dec 2026 someone wrote:\n> old stuff")).toBe("Hi there");
    expect(cleanPreview("<p>First line</p><p>Second<br>third</p>")).toBe("First line\nSecond\nthird");
    expect(cleanPreview("x".repeat(5000))).toHaveLength(3600); // with a 300-character subject it fits the AI's 4,000
    const body = event("ca_1", "m1", "x@y.example.com");
    expect(verifyWebhook(sign(body), body, SECRET)).toBe(true);
    expect(verifyWebhook(sign(body), body + " ", SECRET)).toBe(false);
    expect(verifyWebhook(sign(body, Math.floor(Date.now() / 1000) - 1000), body, SECRET)).toBe(false); // too old
    expect(verifyWebhook({}, body, SECRET)).toBe(false);
    expect(readNewMailEvent(JSON.parse(body))).toMatchObject({ connectedAccountId: "ca_1", messageId: "m1", from: "x@y.example.com" });
    expect(readNewMailEvent({ metadata: { trigger_slug: "SOMETHING_ELSE" }, data: {} })).toBeNull();
  });
});

describe("M10-T01/T02: connect, status, disconnect", () => {
  it("only an Admin connects; every role sees the status", async () => {
    expect((await call(member, "POST", "/mail/connect")).statusCode).toBe(403);
    expect((await call(viewer, "POST", "/mail/connect")).statusCode).toBe(403);
    const r = await call(admin, "POST", "/mail/connect");
    expect(r.json().redirect_url).toMatch(/^https:\/\/connect\.example\.com\//);
    expect((await call(viewer, "GET", "/mail/connection")).json().connection.status).toBe("pending");
    const c = await call(admin, "POST", "/mail/connection/confirm");
    expect(c.json()).toEqual({ status: "connected", mailbox_email: "billing@test.example.com", new_mail_alerts: "on" });
    expect(fake.triggers).toHaveLength(1);
    expect((await call(member, "GET", "/mail/connection")).json()).toMatchObject({ available: true, connection: { status: "connected", mailbox_email: "billing@test.example.com" } });
    expect((await call(member, "DELETE", "/mail/connection")).statusCode).toBe(403);
  });
  it("without Composio settings, email is simply off", async () => {
    expect((await call(admin, "GET", "/mail/connection", undefined, noMail)).json().available).toBe(false);
    expect((await call(admin, "POST", "/mail/connect", undefined, noMail)).json().code).toBe("mail_off");
  });
});

describe("M10-T03/T07: a client's emails, live; nothing stored", () => {
  it("searches the mailbox for the client's contact emails and returns the messages", async () => {
    fake.messages = [{ id: "g1", threadId: "t1", from: "AP Team <ap@acme.example.com>", to: "billing@test.example.com", subject: "Re: invoice M-1", date: "2026-11-29T10:00:00Z", preview: "We will pay on Friday." }];
    expect((await call(viewer, "GET", `/clients/${acme}/emails`)).statusCode).toBe(403); // Viewers see no emails (D68 #5)
    const r = (await call(member, "GET", `/clients/${acme}/emails`)).json();
    expect(r).toMatchObject({ state: "ok", emails: [{ id: "g1", subject: "Re: invoice M-1", preview: "We will pay on Friday." }] });
    expect(fake.lastQuery).toBe('(from:("ap@acme.example.com") OR to:("ap@acme.example.com")) newer_than:90d');
    const cols = (await owner.query("select column_name from information_schema.columns where table_schema = 'public' and table_name in ('mail_messages', 'mail_connections')")).rows.map((x: J) => x.column_name);
    expect(cols.some((c: string) => /subject|body|text|preview|snippet/.test(c))).toBe(false);
  });
  it("a mailbox failure is a plain error; another business's client is 404", async () => {
    fake.fail = true;
    expect((await call(admin, "GET", `/clients/${acme}/emails`)).json().code).toBe("mail_unavailable");
    fake.fail = false;
    expect((await call(other, "GET", `/clients/${acme}/emails`)).statusCode).toBe(404);
    expect((await call(other, "GET", `/clients/${(await owner.query("select id from customers where business_id = $1 limit 1", [biz])).rows[0].id}/emails`)).statusCode).toBe(404);
  });
});

describe("M10-T04/T05: new client emails from the webhook", () => {
  let cid = "";
  it("a signed email from a client contact is kept once; strangers, repeats and bad signatures aren't", async () => {
    cid = (await owner.query("select connected_account_id from mail_connections where business_id = $1", [biz])).rows[0].connected_account_id;
    const body = event(cid, "gmail-msg-1", "AP Team <ap@acme.example.com>");
    expect((await hook(body, sign(body))).json()).toEqual({ kept: true });
    expect((await hook(body, sign(body))).json()).toEqual({ kept: false }); // the same message again
    const stranger = event(cid, "gmail-msg-2", "someone@else.example.com");
    expect((await hook(stranger, sign(stranger))).json()).toEqual({ kept: false });
    expect((await hook(body, { "webhook-id": "x", "webhook-timestamp": String(Math.floor(Date.now() / 1000)), "webhook-signature": "v1,AAAA" })).statusCode).toBe(401);
    expect((await hook(body, {})).statusCode).toBe(401);
    const unknown = event("ca_nobody", "gmail-msg-3", "ap@acme.example.com");
    expect((await hook(unknown, sign(unknown))).json()).toEqual({ kept: false });
    expect((await owner.query("select count(*)::int n from mail_messages where business_id = $1", [biz])).rows[0].n).toBe(1);
  });
  it("the email is listed, read live, recorded as a reply, and can't be handled twice or by another business", async () => {
    expect((await call(viewer, "GET", "/mail/new")).statusCode).toBe(403); // Viewers see no emails (D68 #5)
    const list = (await call(member, "GET", "/mail/new")).json().emails;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ customer_name: "Acme Studio", from_email: "ap@acme.example.com" });
    const id = list[0].id;
    fake.messages = [{ id: "gmail-msg-1", threadId: "t1", from: "ap@acme.example.com", to: "", subject: "Payment", date: null, preview: "Paying half on the 20th." }];
    expect((await call(member, "GET", `/mail/messages/${id}`)).json().email.preview).toBe("Paying half on the 20th.");
    expect((await call(other, "GET", `/mail/messages/${id}`)).statusCode).toBe(404);
    expect((await call(viewer, "GET", `/mail/messages/${id}`)).statusCode).toBe(403);
    expect((await call(viewer, "POST", `/mail/messages/${id}/handled`, { outcome: "dismissed" })).statusCode).toBe(403);
    const reply = await call(member, "POST", "/responses", { customer_id: acme, category: "question", note: "Asked about the payment date" });
    expect(reply.statusCode).toBe(201);
    const r = await call(member, "POST", `/mail/messages/${id}/handled`, { outcome: "recorded", response_id: reply.json().id });
    expect(r.json()).toEqual({ id, status: "recorded" });
    expect((await call(member, "POST", `/mail/messages/${id}/handled`, { outcome: "dismissed" })).json().code).toBe("already_handled");
    expect((await call(admin, "GET", "/mail/new")).json().emails).toHaveLength(0);
    const n = (await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'cross_tenant_access_refused'", [otherBiz])).rows[0].n;
    expect(n).toBeGreaterThanOrEqual(1);
  });
  it("after disconnecting, new emails aren't kept and the client page asks to connect", async () => {
    expect((await call(admin, "DELETE", "/mail/connection")).json()).toEqual({ status: "disconnected", revoke_failed: false });
    expect(fake.disconnected).toContain(cid);
    const body = event(cid, "gmail-msg-9", "ap@acme.example.com");
    expect((await hook(body, sign(body))).json()).toEqual({ kept: false });
    expect((await call(admin, "GET", `/clients/${acme}/emails`)).json().state).toBe("not_connected");
  });
});

describe("M10 audit (V10-A1..A12)", () => {
  it("search addresses can't widen the search; times are read safely; only Gmail's trigger counts", () => {
    for (const bad of ["-ap@acme.example.com", "ap@-acme.example.com", '"x"@y.com', "a b@c.com", "OR@x"]) expect(SAFE_EMAIL.test(bad), bad).toBe(false);
    expect(SAFE_EMAIL.test("ap.team+inv@acme.example.com")).toBe(true);
    expect(clientQuery(["a@x.com", "b@y.com"])).toBe('(from:("a@x.com" OR "b@y.com") OR to:("a@x.com" OR "b@y.com")) newer_than:90d');
    const now = Date.parse("2026-11-30T10:00:00Z");
    expect(eventTime("1795999999", now)).toBe(new Date(1795999999000).toISOString()); // seconds
    expect(eventTime("1795999999000", now)).toBe(new Date(1795999999000).toISOString()); // milliseconds
    expect(eventTime("Mon, 30 Nov 2026 09:00:00 +0000", now)).toBe("2026-11-30T09:00:00.000Z");
    expect(eventTime("not a date", now)).toBeNull();
    expect(eventTime(String(now + 3 * 86_400_000), now)).toBeNull(); // far in the future
    expect(readNewMailEvent({ type: "composio.trigger.message", metadata: { connected_account_id: "x" }, data: { message_id: "m", sender: "a@b.com" } })).toBeNull();
  });

  it("connecting again keeps the working mailbox until the new sign-in is confirmed; the old grant is then revoked", async () => {
    await call(admin, "POST", "/mail/connect");
    await call(admin, "POST", "/mail/connection/confirm");
    const before = (await owner.query("select connected_account_id from mail_connections where business_id = $1", [biz])).rows[0].connected_account_id;
    await call(admin, "POST", "/mail/connect"); // a second sign-in starts
    expect((await call(viewer, "GET", "/mail/connection")).json().connection.status).toBe("connected"); // still working
    const r = await call(admin, "POST", "/mail/connection/confirm");
    expect(r.json().status).toBe("connected");
    const after = (await owner.query("select connected_account_id, pending_account_id from mail_connections where business_id = $1", [biz])).rows[0];
    expect(after.connected_account_id).not.toBe(before);
    expect(after.pending_account_id).toBeNull();
    expect(fake.disconnected).toContain(before);
    expect((await call(member, "POST", "/mail/connection/confirm")).statusCode).toBe(403);
  });

  it("handling is limited to the same business and the same client; a dismissed email keeps no link", async () => {
    const cid = (await owner.query("select connected_account_id from mail_connections where business_id = $1", [biz])).rows[0].connected_account_id;
    const body = event(cid, "gmail-msg-audit", "ap@acme.example.com");
    expect((await hook(body, sign(body))).json()).toEqual({ kept: true });
    const id = (await owner.query("select id from mail_messages where business_id = $1 and provider_message_id = 'gmail-msg-audit'", [biz])).rows[0].id;
    expect((await call(other, "POST", `/mail/messages/${id}/handled`, { outcome: "dismissed" })).statusCode).toBe(404);
    // a reply of another client of the same business can't be linked
    const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}
B-1,Beta Co,AP,ap@beta.example.com,INR,10.00,,2026-11-01,,,` });
    await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
    const beta = (await owner.query("select id from customers where business_id = $1 and name = 'Beta Co'", [biz])).rows[0].id;
    const betaReply = (await call(member, "POST", "/responses", { customer_id: beta, category: "question", note: "x" })).json().id;
    expect((await call(member, "POST", `/mail/messages/${id}/handled`, { outcome: "recorded", response_id: betaReply })).statusCode).toBe(400);
    expect((await call(member, "POST", `/mail/messages/${id}/handled`, { outcome: "dismissed", response_id: betaReply })).json().status).toBe("dismissed");
    expect((await owner.query("select response_id from mail_messages where id = $1", [id])).rows[0].response_id).toBeNull();
  });

  it("other routes still read JSON normally next to the webhook's own reader", async () => {
    const r = await call(member, "POST", "/responses", { customer_id: acme, category: "other", note: "json still works" });
    expect(r.statusCode).toBe(201);
  });
});
