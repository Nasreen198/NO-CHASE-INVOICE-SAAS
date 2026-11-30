/**
 * Milestone 10b (D72 #7): Outlook beside Gmail through Composio (stand-ins here: nothing reaches Composio, Gmail or
 * Outlook). One business mailbox, Gmail or Outlook. TEST project only, synthetic data. Read only.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeMail, MailServiceError, outlookItem, outlookQuery, readNewMailEvent } from "../src/mail.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

const SECRET = "test-webhook-secret-10b";
let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U;
let biz = "", acme = "";
const gmail = new FakeMail();
const outlook = new FakeMail();
outlook.email = "billing@lumen.example.com";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const call = (u: U, method: "GET" | "POST" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
const sign = (body: string, ts = Math.floor(Date.now() / 1000), id = `msg_${Math.random().toString(36).slice(2)}`) => ({
  "webhook-id": id, "webhook-timestamp": String(ts),
  "webhook-signature": `v1,${createHmac("sha256", Buffer.from(SECRET, "utf8")).update(`${id}.${ts}.${body}`).digest("base64")}`,
});
const outlookEvent = (connectedAccountId: string, messageId: string) => JSON.stringify({
  id: "evt", type: "composio.trigger.message", metadata: { trigger_slug: "OUTLOOK_MESSAGE_TRIGGER", connected_account_id: connectedAccountId },
  data: { id: messageId, event_type: "created" },
});
const hook = (body: string) => app.inject({ method: "POST", url: "/webhooks/composio", headers: { "content-type": "application/json", ...sign(body) }, payload: body });
const graph = (id: string, from: string) => ({ id, conversationId: "conv-1", from: { emailAddress: { name: "AP Team", address: from } },
  toRecipients: [{ emailAddress: { address: "billing@lumen.example.com" } }], subject: "Re: invoice O-1", receivedDateTime: "2026-11-30T10:00:00Z", bodyPreview: "Paying Friday." });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000,
    mail: { provider: gmail, outlook, webhookSecret: SECRET, appUrl: "https://app.example.com" } });
  await app.ready();
  [admin, member, viewer] = (await Promise.all(["m10b-admin", "m10b-member", "m10b-viewer"].map((l) => createUser(l)))) as [U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Outlook Works", time_zone: "Asia/Kolkata", home_currency: "INR" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  const h = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
  const p = await call(admin, "POST", "/imports/invoices", { csv: `${h}\nO-1,Acme Studio,AP Team,ap@acme.example.com,INR,1000.00,,2026-11-01,,,` });
  await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {});
  acme = (await owner.query("select id from customers where business_id = $1 and name = 'Acme Studio'", [biz])).rows[0].id;
});
afterAll(async () => { await app?.close(); await db?.end(); await owner?.end(); });

describe("helpers", () => {
  it("reads Outlook messages, search hits and alerts; builds the search", () => {
    expect(outlookItem(graph("m1", "ap@acme.example.com"))).toMatchObject({ id: "m1", threadId: "conv-1", from: "AP Team <ap@acme.example.com>", to: "billing@lumen.example.com", subject: "Re: invoice O-1", preview: "Paying Friday." });
    expect(outlookItem({ hitId: "h1", resource: { subject: "x", from: { emailAddress: { address: "a@b.example.com" } } } })).toMatchObject({ id: "h1", from: "a@b.example.com" });
    expect(outlookQuery(["ap@acme.example.com"], new Date("2026-11-30T00:00:00Z"))).toBe('(from:"ap@acme.example.com" OR to:"ap@acme.example.com") AND received>=2026-09-01');
    expect(readNewMailEvent(JSON.parse(outlookEvent("ca_o", "m9")))).toMatchObject({ provider: "outlook", connectedAccountId: "ca_o", messageId: "m9", from: "" });
    expect(readNewMailEvent({ metadata: { trigger_slug: "OUTLOOK_MESSAGE_TRIGGER", connected_account_id: "ca" }, data: { outlook_message: graph("m2", "AP@Acme.example.com") } }))
      .toMatchObject({ messageId: "m2", from: "ap@acme.example.com", threadId: "conv-1", provider: "outlook" });
    expect(readNewMailEvent({ metadata: { trigger_slug: "OUTLOOK_SENT_MESSAGE_TRIGGER", connected_account_id: "ca" }, data: { id: "x" } })).toBeNull();
  });
});

describe("M10b: Outlook as the business mailbox", () => {
  let accountId = "";
  it("an Admin connects Outlook; both are offered; one mailbox at a time", async () => {
    expect((await call(viewer, "GET", "/mail/connection")).json()).toMatchObject({ available: true, providers: ["gmail", "outlook"], connection: null });
    expect((await call(member, "POST", "/mail/connect", { provider: "outlook" })).statusCode).toBe(403);
    expect((await call(admin, "POST", "/mail/connect", { provider: "yahoo" })).statusCode).toBe(400);
    expect((await call(admin, "POST", "/mail/connect", { provider: "outlook" })).statusCode).toBe(200);
    expect(outlook.links).toBe(1);
    expect(gmail.links).toBe(0);
    const c = await call(admin, "POST", "/mail/connection/confirm");
    expect(c.json()).toMatchObject({ status: "connected", mailbox_email: "billing@lumen.example.com", new_mail_alerts: "on" });
    expect((await call(viewer, "GET", "/mail/connection")).json().connection).toMatchObject({ provider: "outlook", status: "connected" });
    accountId = outlook.triggers[0]!;
    // Gmail can't be connected beside it
    expect((await call(admin, "POST", "/mail/connect", { provider: "gmail" })).json().code).toBe("other_mailbox_connected");
  });

  it("a client's emails come from Outlook with an Outlook search", async () => {
    outlook.messages = [outlookItem(graph("m1", "ap@acme.example.com"))!];
    const r = (await call(member, "GET", `/clients/${acme}/emails`)).json();
    expect(r).toMatchObject({ state: "ok", provider: "outlook", emails: [{ id: "m1", subject: "Re: invoice O-1" }] });
    expect(outlook.lastQuery).toMatch(/^\(from:"ap@acme\.example\.com" OR to:"ap@acme\.example\.com"\) AND received>=\d{4}-\d{2}-\d{2}$/);
    expect(gmail.lastQuery).toBe("");
    expect((await call(viewer, "GET", `/clients/${acme}/emails`)).statusCode).toBe(403);
  });

  it("an Outlook alert (id only): the sender is read from Outlook; only a client's email is kept, once", async () => {
    outlook.messages = [outlookItem(graph("m-new", "ap@acme.example.com"))!, outlookItem(graph("m-stranger", "someone@else.example.com"))!];
    expect((await hook(outlookEvent(accountId, "m-new"))).json()).toEqual({ kept: true });
    expect((await hook(outlookEvent(accountId, "m-new"))).json()).toEqual({ kept: false }); // repeat
    expect((await hook(outlookEvent(accountId, "m-stranger"))).json()).toEqual({ kept: false });
    expect((await hook(outlookEvent("ca_unknown", "m-new"))).json()).toEqual({ kept: false });
    // Outlook or Composio briefly down: 502, so Composio delivers it again (V10b-3)
    const real = outlook.message.bind(outlook);
    outlook.message = async () => { throw new MailServiceError(503, null); };
    expect((await hook(outlookEvent(accountId, "m-other"))).statusCode).toBe(502);
    // the message is gone (moved or deleted): answered normally, nothing kept, no endless retries
    outlook.message = async () => { throw new MailServiceError(404, null); };
    const gone = await hook(outlookEvent(accountId, "m-gone"));
    expect(gone.statusCode).toBe(200);
    expect(gone.json()).toEqual({ kept: false });
    // an unreadable or future date is never stored as is (V10b-2)
    outlook.message = async (_c, _b, id) => ({ ...(await real(_c, _b, "m-new"))!, id, date: "not a date" });
    expect((await hook(outlookEvent(accountId, "m-dateless"))).json()).toEqual({ kept: true });
    expect((await owner.query("select received_at is not null as ok from mail_messages where business_id = $1 and provider_message_id = 'm-dateless'", [biz])).rows[0].ok).toBe(true);
    outlook.message = real;
    const list = (await call(member, "GET", "/mail/new")).json().emails;
    expect(list).toHaveLength(2);
    expect(list.find((x: J) => x.from_email === "ap@acme.example.com")).toMatchObject({ customer_name: "Acme Studio", thread_id: "conv-1" });
    // nothing but the markers is stored
    expect((await owner.query("select count(*)::int n from mail_messages where business_id = $1", [biz])).rows[0].n).toBe(2);
  });

  it("disconnecting revokes the Outlook access", async () => {
    expect((await call(admin, "DELETE", "/mail/connection")).json()).toEqual({ status: "disconnected", revoke_failed: false });
    expect(outlook.disconnected).toContain(accountId);
    expect(gmail.disconnected).toEqual([]);
  });
});
