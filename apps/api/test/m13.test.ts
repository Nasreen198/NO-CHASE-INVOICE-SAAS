/**
 * Milestone 13: WhatsApp reminders and the customer reply workflow (docs/implementation/milestone-13-whatsapp).
 * TEST project only, synthetic data. FakeWhatsApp and FakeEmail: nothing ever reaches Meta or Resend.
 * Every client reply arrives as a SIGNED webhook payload, exactly as Meta would send it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import { FakeWhatsApp, decodeAction, encodeAction, signBody, type ReplyAction, type WhatsAppConfig } from "../src/whatsapp.js";
import { renderWhatsApp } from "../src/templates.js";
import { runJobs } from "../src/jobs.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const SECRET = "m13-test-app-secret";
const VERIFY = "m13-test-verify-token";

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, outsider: U;
let biz = "", otherBiz = "";
let today = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const fakeEmail = new FakeEmail();
const cfg: EmailConfig = { provider: fakeEmail, allowlist: [], dailyLimit: 1_000_000 };
const fakeWa = new FakeWhatsApp();
const wa: WhatsAppConfig = { provider: fakeWa, allowlist: [], appSecret: SECRET, verifyToken: VERIFY, template: { name: "payment_reminder", language: "en" }, displayNumber: "+1 555 636 8434" };

const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const CLIENTS = ["Wapay", "Watime", "Wareject", "Waquery", "Waquery2", "Wapaid", "Wapaid2", "Wastop", "Wastop2", "Wamulti", "Wagap", "Wagap2", "Walimit", "Wafinal", "Wafall", "Wacheck",
  "Wadup", "Waunk", "Wastat", "Waedit", "Wawin", "Waretry", "Waswitch"];
const mail = (c: string) => `ap@${c.toLowerCase()}.m13.example.com`;
const base = 9_000_000_000 + Math.floor(Math.random() * 90_000_000); // per-run numbers: a reply can't be routed to leftover test data
const phoneOf = (c: string) => `+91${base + CLIENTS.indexOf(c)}`;
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const words = (iso: string) => `${Number(iso.slice(8))} ${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
async function commit(url: string, csv: string) {
  const p = await call(admin, "POST", url, { csv });
  expect(p.json().errors ?? [], JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}
const cid = async (name: string) => (await owner.query("select id from customers where business_id = $1 and name = $2", [biz, name])).rows[0].id as string;
const iid = async (n: string) => (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).rows[0].id as string;
const contactOf = async (name: string) => (await owner.query("select id from contacts where business_id = $1 and customer_id = $2 and is_billing", [biz, await cid(name)])).rows[0].id as string;
const invoiceOf = async (name: string) => iid(`${name.toUpperCase()}-1`);
const reminder = async (id: string) => (await call(member, "GET", `/reminders/${id}`)).json() as J;
const detail = async (name: string) => (await call(member, "GET", `/invoices/${await invoiceOf(name)}/detail`)).json() as J;

/** opt in, choose WhatsApp (through the real endpoints) */
async function enroll(name: string, remindBy: "whatsapp" | "email" = "whatsapp") {
  const id = await contactOf(name);
  await owner.query("update contacts set phone_e164 = $2 where id = $1", [id, phoneOf(name)]);
  const o = await call(member, "PATCH", `/contacts/${id}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree to payment reminders on WhatsApp" });
  expect(o.statusCode, o.body).toBe(200);
  if (remindBy === "whatsapp") {
    const r = await call(member, "PATCH", `/contacts/${id}/whatsapp`, { action: "remind_by", channel: "whatsapp" });
    expect(r.statusCode, r.body).toBe(200);
  }
  return id;
}
async function draftFor(name: string): Promise<string> {
  await owner.query("update reminders set status = 'cancelled' where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked')", [biz, await cid(name)]);
  const r = await call(member, "POST", "/reminders/generate", { customer_id: await cid(name) });
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r.json().id as string;
}
const approve = async (id: string) => { const a = await call(member, "POST", `/reminders/${id}/approve`, {}); expect(a.statusCode, a.body).toBe(200); };
/**
 * A WhatsApp reminder, approved and sent through the fake: returns its id and the message that "went out".
 * One per client per run: a second one would (rightly) be refused by the shared 7-day gap.
 */
const sentCache = new Map<string, { id: string; message: J }>();
async function sendReminder(name: string) {
  const cached = sentCache.get(name);
  if (cached) return cached;
  const before = fakeWa.sent.length;
  const id = await draftFor(name);
  expect((await reminder(id)).channel).toBe("whatsapp");
  await approve(id);
  const s = await call(member, "POST", `/reminders/${id}/send`, {});
  expect(s.statusCode, s.body).toBe(200);
  expect(s.json().status, s.body).toBe("sent");
  expect(fakeWa.sent.length).toBe(before + 1);
  const out = { id, message: fakeWa.sent[fakeWa.sent.length - 1]! as J };
  sentCache.set(name, out);
  return out;
}

// ---- the signed webhook, as Meta sends it ----
let seq = 0;
const runTag = Math.random().toString(36).slice(2, 8);
const wamid = () => `wamid.m13-${runTag}-${++seq}`;
const wrap = (value: unknown) => ({ object: "whatsapp_business_account", entry: [{ id: "waba", changes: [{ field: "messages",
  value: { messaging_product: "whatsapp", metadata: { display_phone_number: "15556368434", phone_number_id: "1518667451324625" }, ...(value as object) } }] }] });
async function hook(value: unknown, o: { secret?: string; raw?: string } = {}) {
  const body = o.raw ?? JSON.stringify(wrap(value));
  return app.inject({ method: "POST", url: "/webhooks/whatsapp", headers: { "content-type": "application/json", "x-hub-signature-256": signBody(body, o.secret ?? SECRET) }, payload: body });
}
const nowSec = () => String(Math.floor(Date.now() / 1000));
const textMsg = (phone: string, body: string, at = nowSec()) => ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: at, type: "text", text: { body } }] });
const tapMsg = (phone: string, action: ReplyAction, rid: string, title = "x", at = nowSec()) =>
  ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: at, type: "interactive", interactive: { type: "list_reply", list_reply: { id: encodeAction(action, rid), title } } }] });
const tapBtn = (phone: string, action: ReplyAction, rid: string) =>
  ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: nowSec(), type: "interactive", interactive: { type: "button_reply", button_reply: { id: encodeAction(action, rid), title: action } } }] });
const statusMsg = (providerId: string, status: string, phone: string, error?: { code: number; title: string }) =>
  ({ statuses: [{ id: providerId, status, recipient_id: phone.slice(1), timestamp: nowSec(), ...(error ? { errors: [error] } : {}) }] });
const ok = async (p: Promise<{ statusCode: number; body: string }>) => { const r = await p; expect(r.statusCode, r.body).toBe(200); return r; };

const items = async (name: string) =>
  (await owner.query("select w.*, w.proposed_date::text as proposed_date_text from whatsapp_reply_items w where business_id = $1 and customer_id = $2 order by created_at", [biz, await cid(name)]))
    .rows.map((r: J) => ({ ...r, proposed_date: r.proposed_date_text })) as J[];
const lastItem = async (name: string) => { const r = await items(name); return r[r.length - 1] as J; };
const outbound = async (name: string) =>
  (await owner.query("select kind, result, skipped_reason from whatsapp_outbound where business_id = $1 and to_phone = $2 order by created_at", [biz, phoneOf(name)])).rows as J[];
const holds = async (name: string, type?: string) =>
  (await owner.query("select h.id, h.type::text, h.until_date::text, h.reason, h.released_at from holds h join invoices i on i.id = h.invoice_id where i.business_id = $1 and i.customer_id = $2 and ($3::text is null or h.type::text = $3) order by h.created_at",
    [biz, await cid(name), type ?? null])).rows as J[];
const lastText = () => { const m = fakeWa.sent[fakeWa.sent.length - 1] as J; return m?.body as string; };
/**
 * The daily check, as a real day goes: one call does the first batch of 10 clients and queues the rest, which the job runner finishes.
 * (A previous run's queued batch may still be running in the background: the check then answers "already running"; wait and retry.)
 */
const daily = async () => {
  // This route allows 5 calls a minute (routes-m6.ts), so waiting is part of the job. 409 = a previous batch is still running;
  // 429 = our own retries used up the minute's allowance (M13-33). Both mean "try again later", never a product failure.
  // The waits are long enough to stay under 5 calls a minute, and the loop is bounded by time, not by a count of tries.
  const until = Date.now() + 150_000;
  while (Date.now() < until) {
    const r = await call(admin, "POST", "/jobs/daily/run", {});
    if (r.statusCode === 200) return;
    if (r.statusCode !== 409 && r.statusCode !== 429) expect(r.statusCode, r.body).toBe(200);
    await new Promise((res) => setTimeout(res, r.statusCode === 429 ? 20_000 : 15_000));
  }
  throw new Error("the daily check kept answering 'already running' or 'too many requests'");
};
const openDraft = async (name: string) =>
  (await owner.query("select id, channel::text, status::text from reminders where business_id = $1 and customer_id = $2 and status in ('draft','blocked') order by created_at desc limit 1", [biz, await cid(name)])).rows[0] as J | undefined;
/** run the daily check, then the queued batches, until this client has its draft (or give up and let the test say so) */
async function dailyUntilDraft(name: string) {
  // The TEST project's own worker also takes these jobs. A check started while an older one is still being finished loses its
  // later batches (M13-76), so start only when none is left, and start once more if that happened all the same.
  const left = async () => (await owner.query("select count(*)::int n from pgmq.q_nochase_jobs where message->'payload'->>'business_id' = $1", [biz])).rows[0].n as number;
  const settle = async () => { for (let i = 0; i < 24 && (await left()); i++) { await runJobs(db, { max: 5 }); if (await left()) await new Promise((r) => setTimeout(r, 5_000)); } };
  for (let round = 0; round < 2 && !(await openDraft(name)); round++) { await settle(); await daily(); await settle(); }
  return openDraft(name);
}
/** time passes: the reminders already sent to this client are `days` old (the 7-day gap counts from them, on either channel) */
async function ageReminders(name: string, days: number) {
  // "last reminded" is read from the deliveries (every channel counts), so age those too
  await owner.query("update deliveries d set attempted_at = now() - make_interval(days => $3) from reminders r where r.id = d.reminder_id and r.business_id = $1 and r.customer_id = $2", [biz, await cid(name), days]);
  await owner.query("update reminders set sent_at = now() - make_interval(days => $3) where business_id = $1 and customer_id = $2 and status = 'sent'", [biz, await cid(name), days]);
  await owner.query("update invoices set last_reminder_at = now() - make_interval(days => $3) where business_id = $1 and customer_id = $2 and last_reminder_at is not null", [biz, await cid(name), days]);
}

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 100000, email: cfg, whatsapp: wa });
  await app.ready();
  [admin, member, viewer, outsider] = (await Promise.all(["m13-admin", "m13-member", "m13-viewer", "m13-outsider"].map((l) => createUser(l)))) as [U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "M13 WhatsApp Co", time_zone: "UTC", home_currency: "USD", reply_to_email: "accounts@m13.example.com" })).json().business.id;
  otherBiz = (await call(outsider, "POST", "/businesses", { name: "M13 Other Co", time_zone: "UTC", home_currency: "USD", reply_to_email: "o@m13.example.com" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'member'), ($3, $2, 'viewer')", [member.id, biz, viewer.id]);
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;
  const d30 = plus(today, -30), d20 = plus(today, -20);
  await commit("/imports/invoices", [HEAD, ...CLIENTS.map((c, i) => `${c.toUpperCase()}-1,${c},AP,${mail(c)},USD,${200 + i}.00,${d30},${d20},,,`)].join("\n"));
  await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nWAPAY-1,1.00,USD,${today},FRESH`); // fresh payment data (rule G9)
  cfg.allowlist = CLIENTS.map(mail);
  wa.allowlist = CLIENTS.map(phoneOf);
  expect((await call(admin, "GET", "/settings")).json()).toMatchObject({ sending_enabled: true, whatsapp_auto_replies: true });
  const sw = await call(admin, "PATCH", "/settings", { sending_enabled: true, whatsapp_auto_replies: true });
  expect(sw.statusCode, sw.body).toBe(200);
});
afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

// =============================================================================================== 1. the reminder
describe("1. the WhatsApp reminder: what the client receives", () => {
  it("M13-T04: a contact set to WhatsApp gets a WhatsApp draft with fixed wording, no subject, the phone as recipient", async () => {
    await enroll("Wapay");
    const id = await draftFor("Wapay");
    const d = await reminder(id);
    expect(d).toMatchObject({ channel: "whatsapp", recipient: phoneOf("Wapay"), subject: "" });
    const want = renderWhatsApp(d.facts_snapshot);
    expect(d.body).toBe(want.body);
    // M15 (D89): the client's name first, then the business, invoice number, amount + currency and due date
    expect(d.body).toMatch(/^Hello [^,]+, a reminder from M13 WhatsApp Co: invoice WAPAY-1 for USD 199\.00 was due on /); // 200.00 minus the 1.00 fresh-data payment
    expect(d.body).toContain(`due on ${words(plus(today, -20)).replace(/^0/, "")}.`);
    expect(want.params).toHaveLength(5);
    expect(want.params.every((p) => p.trim() !== "" && !/\n|\t| {4}/.test(p))).toBe(true); // Meta refuses empty or multi-line variables
    expect(d.checks.ok, JSON.stringify(d.checks)).toBe(true);
  });

  it("M13-T06/T14: outside the 24-hour window the approved template goes out, with the four option payloads for THIS reminder", async () => {
    const { id, message } = await sendReminder("Wapay");
    expect(message).toMatchObject({ kind: "template", to: phoneOf("Wapay"), name: "payment_reminder", language: "en" });
    const m = message as J;
    expect(m.bodyParams).toHaveLength(5);
    expect(m.bodyParams[1]).toBe("M13 WhatsApp Co");
    expect(m.quickReplyPayloads.map((p: string) => decodeAction(p)?.action)).toEqual(["pay", "time", "query", "more"]);
    for (const p of m.quickReplyPayloads) expect(decodeAction(p)?.reminderId).toBe(id);
    const dl = (await owner.query("select channel::text, provider, result::text, recipient from deliveries where reminder_id = $1", [id])).rows[0];
    expect(dl).toMatchObject({ channel: "whatsapp", provider: "fake", result: "sent", recipient: phoneOf("Wapay") });
  });

  it("inside the window the same words go as a list with exactly the four options, in order", async () => {
    await enroll("Watime");
    // the client wrote to us a moment ago: the window is open (free text and interactive lists are allowed)
    await owner.query("insert into whatsapp_messages (business_id, customer_id, from_phone, provider_message_id, kind, received_at) values ($1, $2, $3, $4, 'text', now())",
      [biz, await cid("Watime"), phoneOf("Watime"), wamid()]);
    const { message } = await sendReminder("Watime");
    expect(message).toMatchObject({ kind: "list", buttonLabel: "Reply options" });
    expect((message as J).rows.map((r: J) => r.title)).toEqual(["I will pay", "Need more time", "I have a query", "More options"]);
    expect((message as J).body).toContain("invoice WATIME-1"); // M15 wording
  });

  it("a WhatsApp reminder's wording is fixed: it can't be edited or AI-reworded", async () => {
    await enroll("Waedit");
    const id = await draftFor("Waedit");
    const e = await call(member, "PATCH", `/reminders/${id}`, { body: "Hello, pay up" });
    expect(e.statusCode).toBe(409);
    expect(e.json().code).toBe("whatsapp_fixed_wording");
    const r = await call(member, "POST", `/reminders/${id}/reword`, {});
    expect(r.json().code ?? r.json().message).toBeTruthy();
    expect([409, 503]).toContain(r.statusCode); // refused (fixed wording), or AI is off here: either way nothing is reworded
  });
});

// =============================================================================================== 2A. I will pay
describe("2A. I will pay: ask for a date, propose a promise, business approves, reminders pause, then follow up", () => {
  it("a tap asks for a date; the date becomes a PROPOSAL; nothing is confirmed and nothing is paused", async () => {
    const rid = (await sendReminder("Wapay")).id; // the reminder sent in group 1
    const sentBefore = fakeWa.sent.length;
    await ok(hook(tapMsg(phoneOf("Wapay"), "pay", rid, "I will pay")));
    const it1 = await lastItem("Wapay");
    expect(it1).toMatchObject({ kind: "promise", status: "collecting", reminder_id: rid });
    expect(it1.invoice_ids).toEqual([await invoiceOf("Wapay")]);
    expect(fakeWa.sent.length).toBe(sentBefore + 1);
    expect(lastText()).toMatch(/On what date will you pay/);

    const promised = plus(today, 10);
    await ok(hook(textMsg(phoneOf("Wapay"), `${words(promised)}, after my client pays me`)));
    const it2 = await lastItem("Wapay");
    expect(it2).toMatchObject({ status: "pending", proposed_date: promised, date_sure: true, detail: "after my client pays me" });
    expect(lastText()).toMatch(/will review it/);
    // NOT confirmed: no promise exists, the invoice is still just overdue and chasable
    expect((await owner.query("select count(*)::int n from promises where invoice_id = $1", [await invoiceOf("Wapay")])).rows[0].n).toBe(0);
    expect((await detail("Wapay")).status.code).not.toBe("promised");
    // it shows in Replies for review, with the customer, the invoice and the proposed action
    const list = (await call(member, "GET", "/whatsapp/items")).json().items as J[];
    const shown = list.find((x) => x.id === it2.id)!;
    expect(shown).toMatchObject({ kind: "promise", status: "pending", customer_name: "Wapay", proposed_date: promised });
    expect(shown.invoices[0]).toMatchObject({ number: "WAPAY-1", currency: "USD" });
  });

  it("approval creates the confirmed promise through the existing rules; reminders pause until the date; it is audited", async () => {
    const it = await lastItem("Wapay");
    expect((await call(viewer, "POST", `/whatsapp/items/${it.id}/approve`, {})).statusCode).toBe(403);
    const a = await call(member, "POST", `/whatsapp/items/${it.id}/approve`, { note: "Spoke to them: fine" });
    expect(a.statusCode, a.body).toBe(200);
    expect(a.json()).toMatchObject({ status: "approved", date: it.proposed_date });
    const p = (await owner.query("select status::text, promised_date::text, channel from promises where invoice_id = $1", [await invoiceOf("Wapay")])).rows;
    expect(p).toEqual([{ status: "open", promised_date: it.proposed_date, channel: "whatsapp" }]);
    expect((await detail("Wapay")).status.code).toBe("promised");
    // a second decision on the same item is refused
    expect((await call(member, "POST", `/whatsapp/items/${it.id}/approve`, {})).statusCode).toBe(409);
    const ev = (await owner.query("select action from audit_events where business_id = $1 and entity = 'whatsapp_reply' and entity_id = $2 order by id", [biz, it.id])).rows.map((r: J) => r.action);
    expect(ev).toEqual(expect.arrayContaining(["whatsapp_reply_received", "whatsapp_reply_proposed", "whatsapp_reply_approved"]));
    // no reminder can be prepared while promised
    const g = await call(member, "POST", "/reminders/generate", { customer_id: await cid("Wapay") });
    expect(g.statusCode).toBeGreaterThanOrEqual(400);
  });

  it("on the promised date plus the grace days, still unpaid: a FRESH reminder is prepared for approval (never sent)", async () => {
    const inv = await invoiceOf("Wapay");
    // time passes: the promise date is now 4 days ago (grace is 3 days)
    await owner.query("update promises set promised_date = $2 where invoice_id = $1 and status = 'open'", [inv, plus(today, -4)]);
    await ageReminders("Wapay", 12); // the reminder sent at the start is now 12 days old, so the 7-day gap has passed
    expect((await detail("Wapay")).status.code).toBe("broken_promise");
    const sentBefore = fakeWa.sent.length;
    const d = await dailyUntilDraft("Wapay");
    expect((await owner.query("select status::text from promises where invoice_id = $1 order by created_at desc limit 1", [inv])).rows[0].status).toBe("broken");
    expect(d).toMatchObject({ channel: "whatsapp", status: "draft" });
    expect(fakeWa.sent.length).toBe(sentBefore); // prepared for approval, NOT sent
  });
});

// =============================================================================================== 2B. Need more time
describe("2B. Need more time: ask for a date and a reason, a hold REQUEST, business accepts or rejects", () => {
  it("date and reason become a proposal; nothing is held until the business accepts", async () => {
    const { id } = await sendReminder("Watime");
    await ok(hook(tapMsg(phoneOf("Watime"), "time", id, "Need more time")));
    expect(lastText()).toMatch(/By what date do you need/);
    const until = plus(today, 8);
    await ok(hook(textMsg(phoneOf("Watime"), `${words(until)} - waiting for my bank`)));
    expect(await lastItem("Watime")).toMatchObject({ kind: "more_time", status: "pending", proposed_date: until, detail: "waiting for my bank" });
    expect((await holds("Watime", "manual")).length).toBe(0);
    expect((await detail("Watime")).status.code).not.toBe("on_hold");
  });

  it("accepting creates a dated hold through the existing rules; when it ends and it is still unpaid, a fresh draft is prepared", async () => {
    const it = await lastItem("Watime");
    const a = await call(member, "POST", `/whatsapp/items/${it.id}/approve`, {});
    expect(a.statusCode, a.body).toBe(200);
    const h = await holds("Watime", "manual");
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ until_date: it.proposed_date, released_at: null });
    expect(h[0].reason).toMatch(/More time asked on WhatsApp: waiting for my bank/);
    expect((await detail("Watime")).status.code).toBe("on_hold");
    // the date passes
    await owner.query("update holds set until_date = $2 where id = $1", [h[0].id, plus(today, -1)]);
    await ageReminders("Watime", 12);
    const d = await dailyUntilDraft("Watime");
    expect(d).toMatchObject({ channel: "whatsapp", status: "draft" });
  });

  it("rejecting creates nothing and records the decision", async () => {
    await enroll("Wareject");
    const { id } = await sendReminder("Wareject");
    await ok(hook(tapMsg(phoneOf("Wareject"), "time", id)));
    await ok(hook(textMsg(phoneOf("Wareject"), words(plus(today, 30)))));
    const it = await lastItem("Wareject");
    expect(it.status).toBe("pending");
    const r = await call(member, "POST", `/whatsapp/items/${it.id}/reject`, { note: "Too long" });
    expect(r.statusCode, r.body).toBe(200);
    expect(await lastItem("Wareject")).toMatchObject({ status: "rejected", decision_note: "Too long" });
    expect((await holds("Wareject")).length).toBe(0);
    expect((await call(member, "POST", `/whatsapp/items/${it.id}/reject`, {})).statusCode).toBe(409);
  });
});

// =============================================================================================== 2C. I have a query
describe("2C. I have a query: save it, pause reminders at once, a person resolves AND explicitly resumes", () => {
  it("the query is saved against the invoice and flagged; reminders pause immediately", async () => {
    await enroll("Waquery");
    const { id } = await sendReminder("Waquery");
    await ok(hook(tapMsg(phoneOf("Waquery"), "query", id, "I have a query")));
    expect(lastText()).toMatch(/write your question/);
    // paused at the tap, before the question even arrives
    expect((await holds("Waquery", "customer_query")).filter((h) => !h.released_at)).toHaveLength(1);
    await ok(hook(textMsg(phoneOf("Waquery"), "Why is the amount different from the quote?")));
    const it = await lastItem("Waquery");
    expect(it).toMatchObject({ kind: "query", status: "pending", detail: "Why is the amount different from the quote?" });
    expect(it.invoice_ids).toEqual([await invoiceOf("Waquery")]);
    const d = await detail("Waquery");
    expect(d.status.label).toMatch(/customer query/i);
    // no new reminder can be prepared while the query is open
    const g = await call(member, "POST", "/reminders/generate", { customer_id: await cid("Waquery") });
    expect(g.statusCode).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(g.json())).toMatch(/Customer query/i);
    // it is on "To do today" with its next action (the existing list, driven by the new hold)
    const todo = (await call(member, "GET", "/needs-you-today")).json().items as J[];
    const mine = todo.find((x) => x.invoice_number === "WAQUERY-1");
    expect(mine, "the query should be on the To do list").toBeTruthy();
    expect(mine.next_step).toBe("Answer the client's query, then resume follow-up");
    // and in the Replies list with the invoice and that the pause is still on
    const shown = ((await call(member, "GET", "/whatsapp/items")).json().items as J[]).find((x) => x.id === it.id)!;
    expect(shown).toMatchObject({ kind: "query", status: "pending", pause_active: true });
  });

  it("resolving WITHOUT resuming keeps the pause; resuming is a separate, explicit step", async () => {
    const it = await lastItem("Waquery");
    const noNote = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { resume: false });
    expect(noNote.statusCode).toBe(400); // say what you did
    const r = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Sent the quote again", resume: false });
    expect(r.statusCode, r.body).toBe(200);
    expect((await lastItem("Waquery")).status).toBe("resolved");
    expect((await holds("Waquery", "customer_query")).filter((h) => !h.released_at)).toHaveLength(1); // STILL paused
    expect((await call(member, "POST", "/reminders/generate", { customer_id: await cid("Waquery") })).statusCode).toBeGreaterThanOrEqual(400);
    const res = await call(member, "POST", `/whatsapp/items/${it.id}/resume`, { note: "Client is happy" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await holds("Waquery", "customer_query")).filter((h) => !h.released_at)).toHaveLength(0);
    expect((await lastItem("Waquery")).resumed_at).toBeTruthy();
    await ageReminders("Waquery", 10); // the pause is over; once the 7-day gap has also passed, follow-up is possible again
    const g = await call(member, "POST", "/reminders/generate", { customer_id: await cid("Waquery") });
    expect(g.statusCode, g.body).toBeLessThan(300); // follow-up is possible again
  });

  it("'Resolve and resume' in one step also works", async () => {
    await enroll("Waquery2");
    const { id } = await sendReminder("Waquery2");
    await ok(hook(tapMsg(phoneOf("Waquery2"), "query", id)));
    await ok(hook(textMsg(phoneOf("Waquery2"), "Can I pay in two parts?")));
    const it = await lastItem("Waquery2");
    const r = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Agreed two parts", resume: true });
    expect(r.statusCode, r.body).toBe(200);
    expect((await holds("Waquery2", "customer_query")).filter((h) => !h.released_at)).toHaveLength(0);
  });
});

// =============================================================================================== 2D. Already paid
describe("2D. Already paid: ask for the date and a reference, 'payment reported', pause, NEVER mark paid automatically", () => {
  it("the report is recorded and reminders pause; the invoice stays unpaid", async () => {
    await enroll("Wapaid");
    const { id } = await sendReminder("Wapaid");
    // More options first, as a client would: the second menu offers Already paid and Stop WhatsApp
    await ok(hook(tapMsg(phoneOf("Wapaid"), "more", id, "More options")));
    expect(fakeWa.sent[fakeWa.sent.length - 1]).toMatchObject({ kind: "buttons", to: phoneOf("Wapaid") });
    expect(((fakeWa.sent[fakeWa.sent.length - 1]) as J).buttons.map((b: J) => b.title)).toEqual(["Already paid", "Stop WhatsApp"]);
    await ok(hook(tapBtn(phoneOf("Wapaid"), "paid", id)));
    expect(lastText()).toMatch(/What date did you pay/);
    expect((await holds("Wapaid", "claimed_paid")).filter((h) => !h.released_at)).toHaveLength(1);
    const paidOn = plus(today, -2);
    await ok(hook(textMsg(phoneOf("Wapaid"), `${words(paidOn)}, reference 48213`)));
    const it = await lastItem("Wapaid");
    expect(it).toMatchObject({ kind: "payment_report", status: "pending", proposed_date: paidOn, reference: "reference 48213" });
    const inv = await owner.query("select lifecycle::text, (select count(*)::int from payments p where p.invoice_id = i.id) pays from invoices i where id = $1", [await invoiceOf("Wapaid")]);
    expect(inv.rows[0]).toEqual({ lifecycle: "open", pays: 0 }); // never marked paid by a customer's message
    expect((await detail("Wapaid")).status.label).toMatch(/client says paid/i);
    // the verification is listed with its check date and the pause still on
    const row = ((await call(member, "GET", "/whatsapp/items")).json().items as J[]).find((x) => x.id === it.id)!;
    expect(row).toMatchObject({ kind: "payment_report", status: "pending", pause_active: true });
    expect(row.check_date).toBeTruthy();
    expect(row.proposed_date).toBe(paidOn);
    expect((await call(member, "POST", "/reminders/generate", { customer_id: await cid("Wapaid") })).statusCode).toBeGreaterThanOrEqual(400);
  });

  it("'verified' is allowed only after the payment is recorded; then the item resolves", async () => {
    const it = await lastItem("Wapaid");
    const early = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Looks right", resume: false });
    expect(early.statusCode).toBe(409);
    expect(early.json().code).toBe("payment_not_recorded");
    const pay = await call(member, "POST", `/invoices/${await invoiceOf("Wapaid")}/payments`, { amount: "204.00", currency: "USD", paid_on: plus(today, -2), reference: "48213" });
    expect(pay.statusCode, pay.body).toBe(201);
    const r = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Payment recorded", resume: false });
    expect(r.statusCode, r.body).toBe(200);
    expect((await lastItem("Wapaid")).status).toBe("resolved");
  });

  it("if it cannot be verified: resume follow-up only on or after the check date, with a note", async () => {
    await enroll("Wapaid2");
    const { id } = await sendReminder("Wapaid2");
    await ok(hook(tapBtn(phoneOf("Wapaid2"), "paid", id)));
    await ok(hook(textMsg(phoneOf("Wapaid2"), `${words(plus(today, -1))} no reference`)));
    const it = await lastItem("Wapaid2");
    const tooSoon = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Cannot find it", resume: true });
    expect(tooSoon.statusCode).toBe(409);
    expect(tooSoon.json().code).toBe("claim_check_pending"); // the existing hard stop: no override
    const h = (await holds("Wapaid2", "claimed_paid"))[0];
    await owner.query("update holds set until_date = $2 where id = $1", [h.id, plus(today, -1)]); // the check date has passed
    const ok2 = await call(member, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "Cannot find it", resume: true });
    expect(ok2.statusCode, ok2.body).toBe(200);
    expect((await holds("Wapaid2", "claimed_paid")).filter((x) => !x.released_at)).toHaveLength(0);
    await ageReminders("Wapaid2", 10);
    expect((await call(member, "POST", "/reminders/generate", { customer_id: await cid("Wapaid2") })).statusCode).toBeLessThan(300);
  });
});

// =============================================================================================== 2E. Stop WhatsApp messages
describe("2E. Stop WhatsApp messages: immediate WhatsApp opt-out, evidence kept, email untouched", () => {
  it("the Stop button switches WhatsApp off at once, keeps the evidence, and leaves email alone", async () => {
    await enroll("Wastop2");
    const { id } = await sendReminder("Wastop2");
    const stopId = wamid();
    await ok(hook({ messages: [{ id: stopId, from: phoneOf("Wastop2").slice(1), timestamp: nowSec(), type: "interactive",
      interactive: { type: "button_reply", button_reply: { id: encodeAction("stop", id), title: "Stop WhatsApp" } } }] }));
    const c = (await owner.query("select whatsapp_opted_out_at, whatsapp_opted_out_source, whatsapp_opt_out_message_id, preferred_channel::text pc, opted_out, whatsapp_opt_in_at from contacts where id = $1", [await contactOf("Wastop2")])).rows[0];
    expect(c.whatsapp_opted_out_at).toBeTruthy();
    expect(c).toMatchObject({ whatsapp_opted_out_source: "customer_stop", whatsapp_opt_out_message_id: stopId, pc: "email", opted_out: false });
    expect(c.whatsapp_opt_in_at).toBeTruthy(); // the earlier opt-in evidence is preserved
    expect(lastText()).toMatch(/will not receive any more WhatsApp messages from M13 WhatsApp Co/);
    // WhatsApp can't be switched back on by a person; the audit trail has exactly one opt-out
    const again = await call(member, "PATCH", `/contacts/${await contactOf("Wastop2")}/whatsapp`, { action: "opt_in", source: "form", wording: "Asked again" });
    expect(again.statusCode).toBe(409);
    expect((await owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'whatsapp_opted_out' and entity_id = $2", [biz, await contactOf("Wastop2")])).rows[0].n).toBe(1);
    // email is a separate channel: once the 7-day gap has passed the next reminder is an EMAIL
    await ageReminders("Wastop2", 10);
    const next = await draftFor("Wastop2");
    expect((await reminder(next)).channel).toBe("email");
  });

  it("STOP typed by a contact who was never messaged on WhatsApp is honoured too; an approved WhatsApp reminder waiting to go is withdrawn", async () => {
    await enroll("Wastop");
    const queued = await draftFor("Wastop");
    await approve(queued); // approved and waiting; nothing has been sent to this number yet
    const sentBefore = fakeWa.sent.length;
    await ok(hook(textMsg(phoneOf("Wastop"), "STOP")));
    expect((await owner.query("select whatsapp_opted_out_at, whatsapp_opted_out_source from contacts where id = $1", [await contactOf("Wastop")])).rows[0])
      .toMatchObject({ whatsapp_opted_out_source: "customer_stop" });
    expect((await reminder(queued)).status).toBe("cancelled");
    expect((await call(member, "POST", `/reminders/${queued}/send`, {})).statusCode).toBe(409);
    expect(fakeWa.sent.filter((m) => (m as J).kind === "list" || (m as J).kind === "template").length).toBe(fakeWa.sent.slice(0, sentBefore).filter((m) => (m as J).kind === "list" || (m as J).kind === "template").length);
    expect((await reminder(await draftFor("Wastop"))).channel).toBe("email");
  });

  it("the word STOP typed (any case, with punctuation) does the same; 'please don't stop' does not", async () => {
    await enroll("Wacheck");
    await sendReminder("Wacheck");
    await ok(hook(textMsg(phoneOf("Wacheck"), "please don't stop")));
    expect((await owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await contactOf("Wacheck")])).rows[0].whatsapp_opted_out_at).toBeNull();
    await ok(hook(textMsg(phoneOf("Wacheck"), " Stop. ")));
    expect((await owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await contactOf("Wacheck")])).rows[0].whatsapp_opted_out_at).toBeTruthy();
  });
});
