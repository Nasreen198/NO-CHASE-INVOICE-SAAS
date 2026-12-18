/**
 * Milestone 13, the edge cases: duplicate, delayed and malformed events, replies we can't place, the shared 7-day gap and
 * daily limit, the final pre-send checks, email fallback, kill switch / allowlist / provider, delivery failures, and who may do what.
 * TEST project only, synthetic data, FakeWhatsApp and FakeEmail: nothing reaches Meta or Resend.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, VERIFY, SECRET, plus, words, type Harness, type J } from "./m13-harness.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const CLIENTS = ["Edup", "Edelay", "Eunk", "Emulti", "Egap1", "Egap2", "Elimit", "Efinal1", "Efinal2", "Ekill", "Eallow", "Eprov", "Estat", "Efail1", "Efail2",
  "Eretry", "Eoptin", "Eemail", "Efirst", "Elimit2"];
let h: Harness;

beforeAll(async () => { h = await createHarness("m13e", CLIENTS); });
afterAll(async () => { await h?.close(); });

const sentCount = () => h.fakeWa.sent.length;
const itemCount = async (name: string) => (await h.items(name)).length;

// ============================================================================================== duplicate, delayed, malformed
describe("E1. duplicate, delayed and malformed events are handled safely", () => {
  it("M13-T20: the same webhook delivered twice changes nothing the second time", async () => {
    await h.enroll("Edup");
    const { id } = await h.sendReminder("Edup");
    const tap = h.tapMsg(h.phoneOf("Edup"), "pay", id, "I will pay");
    await h.ok(h.hook(tap));
    const [items1, sent1, out1] = [await itemCount("Edup"), sentCount(), (await h.outbound("Edup")).length];
    expect(items1).toBe(1);
    await h.ok(h.hook(tap)); // Meta retries: exactly the same message id
    await h.ok(h.hook(tap));
    expect(await itemCount("Edup")).toBe(items1);
    expect(sentCount()).toBe(sent1);
    expect((await h.outbound("Edup")).length).toBe(out1);
  });

  it("the same option tapped again a moment later asks nothing twice", async () => {
    const { id } = await h.sendReminder("Edup");
    const sent = sentCount();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Edup"), "pay", id, "I will pay"))); // a NEW message id, same option, within 2 minutes
    expect(sentCount()).toBe(sent);
    expect(await itemCount("Edup")).toBe(1);
  });

  it("an unsigned, wrongly signed or unsigned-header call is refused (401) and stores nothing", async () => {
    const before = await itemCount("Edup");
    const markers = async () => (await h.owner.query("select count(*)::int n from whatsapp_messages where business_id = $1 and from_phone = $2", [h.biz, h.phoneOf("Edup")])).rows[0].n as number;
    const markersBefore = await markers();
    const { id } = await h.sendReminder("Edup");
    const body = h.tapMsg(h.phoneOf("Edup"), "query", id);
    expect((await h.hook(body, { noSignature: true })).statusCode).toBe(401);
    expect((await h.hook(body, { secret: "not-the-secret" })).statusCode).toBe(401);
    expect(await itemCount("Edup")).toBe(before);
    expect(await markers()).toBe(markersBefore); // nothing was stored by the refused calls
  });

  it("malformed or strange (but signed) payloads never crash it", async () => {
    expect((await h.hook({}, { raw: '{"entry":[{"changes":[{"value":{"messages":[{"id":"x"' })).statusCode).toBe(200); // cut-off JSON
    expect((await h.hook({}, { raw: JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ id: 5, from: {} }, null, 3], statuses: [null, { id: "x" }] } }] }] }) })).statusCode).toBe(200);
    expect((await h.hook({}, { raw: "" })).statusCode).toBe(200);
    expect((await h.hook({}, { raw: "[1,2,3]" })).statusCode).toBe(200);
    // a number we never wrote to: nothing stored
    const stranger = "+917000000001";
    await h.ok(h.hook(h.textMsg(stranger, "hello")));
    expect((await h.owner.query("select count(*)::int n from whatsapp_messages where from_phone = $1", [stranger])).rows[0].n).toBe(0);
  });

  it("a delayed event is placed by when it happened: the window is closed, so no question goes out and a person sees the tap at once (D84); the client's next message is shown too", async () => {
    await h.enroll("Edelay");
    const { id } = await h.sendReminder("Edelay");
    const threeDaysAgo = String(Math.floor(Date.now() / 1000) - 3 * 86_400);
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Edelay"), "pay", id, "I will pay", threeDaysAgo)));
    const tap = await h.lastItem("Edelay");
    expect(tap).toMatchObject({ kind: "promise", status: "pending", proposed_date: null });
    expect(tap.detail).toMatch(/Contact the client yourself/);
    const out = await h.outbound("Edelay");
    expect(out[out.length - 1]).toMatchObject({ kind: "ask_details", result: "skipped", skipped_reason: "The 24-hour window is closed" });
    // the client writes now: no question was asked, so the words are shown to a person and no promise is made from them
    const said = words(plus(h.today, 9));
    await h.ok(h.hook(h.textMsg(h.phoneOf("Edelay"), said)));
    expect(await h.lastItem("Edelay")).toMatchObject({ kind: "other", status: "pending", detail: said });
  });

  it("an answer that arrives with no open question is a note for a person, not a guess", async () => {
    // (the earlier question to this client is closed first, so there is truly nothing open)
    await h.owner.query("update whatsapp_reply_items set status = 'dismissed' where business_id = $1 and from_phone = $2 and status = 'collecting'", [h.biz, h.phoneOf("Edup")]);
    await h.ok(h.hook(h.textMsg(h.phoneOf("Edup"), "Hello, is anyone there?")));
    const it = await h.lastItem("Edup");
    expect(it).toMatchObject({ kind: "other", status: "pending", detail: "Hello, is anyone there?" });
    expect(it.invoice_ids).toEqual([]);
  });
});

// ============================================================================================== unknown or ambiguous invoice
describe("E2. a reply we cannot place confidently goes to manual review", () => {
  it("a tap that belongs to another client's reminder is not applied to this client", async () => {
    await h.enroll("Eunk");
    await h.sendReminder("Eunk");
    const other = await h.sendReminder("Edup"); // someone else's reminder id on Eunk's phone
    const sent = sentCount();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Eunk"), "query", other.id, "I have a query")));
    const it = await h.lastItem("Eunk");
    expect(it).toMatchObject({ kind: "other", status: "pending" });
    expect(it.invoice_ids).toEqual([]);
    expect(await h.holds("Eunk")).toHaveLength(0); // nothing is paused on a guess
    expect(await h.holds("Edup", "customer_query")).toHaveLength(0);
    expect(sentCount()).toBe(sent); // and nothing is asked
  });

  it("an unreadable button code is a note for a person", async () => {
    await h.ok(h.hook({ messages: [{ id: h.wamid(), from: h.phoneOf("Eunk").slice(1), timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive",
      interactive: { type: "list_reply", list_reply: { id: "something-else", title: "Whatever" } } }] }));
    const it = await h.lastItem("Eunk");
    expect(it).toMatchObject({ kind: "other", status: "pending" });
    expect(it.detail).toMatch(/could not be matched/);
  });

  it("free words that name an invoice of the matched reminder attach to it; words that don't name one attach to none", async () => {
    await h.ok(h.hook(h.textMsg(h.phoneOf("Eunk"), "About EUNK-1: can you resend it?")));
    expect((await h.lastItem("Eunk")).invoice_ids).toEqual([await h.invoiceOf("Eunk")]);
    await h.ok(h.hook(h.textMsg(h.phoneOf("Eunk"), "Hello again")));
    expect((await h.lastItem("Eunk")).invoice_ids).toEqual([]);
    await h.ok(h.hook(h.textMsg(h.phoneOf("Eunk"), "what about EUNK-10 and XEUNK-1?"))); // not the same token: no match
    expect((await h.lastItem("Eunk")).invoice_ids).toEqual([]);
  });

  it("a promise with no invoice needs a person to pick one, and only this client's invoices are accepted", async () => {
    const cust = await h.cid("Eunk");
    const ins = await h.owner.query(
      `insert into whatsapp_reply_items (business_id, customer_id, from_phone, kind, status, proposed_date, date_sure, detail)
       values ($1, $2, $3, 'promise', 'pending', $4, true, 'manual') returning id`, [h.biz, cust, h.phoneOf("Eunk"), plus(h.today, 5)]);
    const id = ins.rows[0].id as string;
    expect((await h.call(h.member, "POST", `/whatsapp/items/${id}/approve`, {})).statusCode).toBe(400);
    const foreign = await h.invoiceOf("Edup");
    expect((await h.call(h.member, "POST", `/whatsapp/items/${id}/approve`, { invoice_ids: [foreign] })).statusCode).toBe(400);
    const good = await h.call(h.member, "POST", `/whatsapp/items/${id}/approve`, { invoice_ids: [await h.invoiceOf("Eunk")] });
    expect(good.statusCode, good.body).toBe(200);
    expect((await h.owner.query("select status::text, promised_date::text from promises where invoice_id = $1", [await h.invoiceOf("Eunk")])).rows[0])
      .toMatchObject({ status: "open", promised_date: plus(h.today, 5) });
  });

  it("an 'other' note is closed with Resolve (never approved); a query or payment report is never rejected", async () => {
    const note = await h.lastItem("Eunk");
    const ids = (await h.items("Eunk")).filter((x: J) => x.kind === "other" && x.status === "pending");
    expect(ids.length).toBeGreaterThan(0);
    expect((await h.call(h.member, "POST", `/whatsapp/items/${ids[0].id}/approve`, {})).statusCode).toBe(409);
    const r = await h.call(h.member, "POST", `/whatsapp/items/${ids[0].id}/resolve`, { note: "Called them" });
    expect(r.statusCode, r.body).toBe(200);
    void note;
  });

  it("one reminder for two invoices: the reply covers both, and approval records a promise on each", async () => {
    await h.commit("/imports/invoices", `invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status\nEMULTI-2,Emulti,AP,${h.mail("Emulti")},USD,111.00,${plus(h.today, -40)},${plus(h.today, -25)},,,`);
    await h.enroll("Emulti");
    const { id, message } = await h.sendReminder("Emulti");
    expect(message.bodyParams[1]).toBe("Invoices EMULTI-2 and EMULTI-1"); // the invoice due longest first
    expect(message.bodyParams[2]).toMatch(/in total$/);
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Emulti"), "pay", id)));
    await h.ok(h.hook(h.textMsg(h.phoneOf("Emulti"), words(plus(h.today, 12)))));
    const it = await h.lastItem("Emulti");
    expect(it.invoice_ids).toHaveLength(2);
    const a = await h.call(h.member, "POST", `/whatsapp/items/${it.id}/approve`, {});
    expect(a.statusCode, a.body).toBe(200);
    expect((await h.owner.query("select count(*)::int n from promises p join invoices i on i.id = p.invoice_id where i.business_id = $1 and i.customer_id = $2 and p.status = 'open'", [h.biz, await h.cid("Emulti")])).rows[0].n).toBe(2);
  });
});

// ============================================================================================== the shared 7-day gap
describe("E3. one reminder per client per cycle, across email and WhatsApp", () => {
  it("M13-T13: after a WhatsApp reminder, an email reminder is refused for 7 days", async () => {
    await h.enroll("Egap1");
    await h.sendReminder("Egap1");
    const id = await h.contactOf("Egap1");
    expect((await h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, { action: "remind_by", channel: "email" })).statusCode).toBe(200);
    const g = await h.call(h.member, "POST", "/reminders/generate", { customer_id: await h.cid("Egap1") });
    expect(g.statusCode).toBe(409);
    expect(g.json().message).toMatch(/Reminded recently/);
  });

  it("and the other way round: after an email reminder, a WhatsApp reminder waits too", async () => {
    await h.enroll("Egap2", "email"); // opted in, but reminded by email
    const eid = await h.draftFor("Egap2");
    expect((await h.reminder(eid)).channel).toBe("email");
    await h.approve(eid);
    const s = await h.call(h.member, "POST", `/reminders/${eid}/send`, {});
    expect(s.json().status, s.body).toBe("sent");
    expect(h.fakeEmail.sent.length).toBeGreaterThan(0);
    expect((await h.call(h.member, "PATCH", `/contacts/${await h.contactOf("Egap2")}/whatsapp`, { action: "remind_by", channel: "whatsapp" })).statusCode).toBe(200);
    const g = await h.call(h.member, "POST", "/reminders/generate", { customer_id: await h.cid("Egap2") });
    expect(g.statusCode).toBe(409);
    expect(g.json().message).toMatch(/Reminded recently/);
  });
});

// ============================================================================================== one daily limit
describe("E4. the daily limit is one for the whole account: email, WhatsApp and our own replies together", () => {
  it("M13-T10: when the limit is reached a WhatsApp reminder, an email reminder and a service reply all wait", async () => {
    await h.enroll("Elimit");
    const used = (await h.owner.query("select private.messages_sent_today() n")).rows[0].n as number;
    h.cfg.dailyLimit = used + 1;
    try {
      const { id } = await h.sendReminder("Elimit"); // takes the last place
      // another WhatsApp reminder: waits
      await h.enroll("Elimit2");
      const w = await h.draftFor("Elimit2");
      await h.approve(w);
      const sw = await h.call(h.member, "POST", `/reminders/${w}/send`, {});
      expect(sw.json()).toMatchObject({ status: "queued" });
      expect(sw.json().message).toMatch(/^Waiting for quota/);
      // an email reminder: waits for the same limit
      await h.enroll("Efirst", "email");
      const e = await h.draftFor("Efirst");
      await h.approve(e);
      const se = await h.call(h.member, "POST", `/reminders/${e}/send`, {});
      expect(se.json().message).toMatch(/^Waiting for quota/);
      // our own fixed-wording reply to a tap: not sent either, and the reason is recorded
      const sent = sentCount();
      await h.ok(h.hook(h.tapMsg(h.phoneOf("Elimit"), "pay", id)));
      expect(sentCount()).toBe(sent);
      const out = await h.outbound("Elimit");
      expect(out[out.length - 1]).toMatchObject({ result: "skipped", skipped_reason: "The daily limit is reached" });
    } finally {
      h.cfg.dailyLimit = 1_000_000;
    }
  });
});

// ============================================================================================== final pre-send checks
describe("E5. the final re-check runs again right before every WhatsApp send", () => {
  it("M13-T07: a payment after approval that settles the invoice blocks the send; nothing goes out", async () => {
    await h.enroll("Efinal1");
    const id = await h.draftFor("Efinal1");
    await h.approve(id);
    const inv = await h.invoiceOf("Efinal1");
    const bal = (await h.owner.query("select balance_minor::text b from invoice_balances where invoice_id = $1", [inv])).rows[0].b as string;
    const pay = await h.call(h.member, "POST", `/invoices/${inv}/payments`, { amount: `${bal.slice(0, -2)}.${bal.slice(-2)}`, currency: "USD", paid_on: h.today });
    expect(pay.statusCode, pay.body).toBe(201);
    const sent = sentCount();
    const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
    expect(s.json().status, s.body).toBe("blocked");
    expect(s.json().message).toMatch(/Settled/);
    expect(sentCount()).toBe(sent);
  });

  it("a part payment after approval: nothing is sent, a new WhatsApp draft with the new amount needs a new approval", async () => {
    await h.enroll("Efinal2");
    const id = await h.draftFor("Efinal2");
    await h.approve(id);
    const inv = await h.invoiceOf("Efinal2");
    expect((await h.call(h.member, "POST", `/invoices/${inv}/payments`, { amount: "50.00", currency: "USD", paid_on: h.today })).statusCode).toBe(201);
    const sent = sentCount();
    const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
    expect(s.statusCode, s.body).toBe(409);
    expect(s.json().code).toBe("facts_changed");
    expect(sentCount()).toBe(sent);
    const fresh = await h.reminder(s.json().details.new_draft_id);
    expect(fresh).toMatchObject({ channel: "whatsapp", status: "draft" });
    expect(fresh.body).toContain("USD 1"); // the new balance (the old amount is gone)
  });
});

// ============================================================================================== email stays the default and the fallback
describe("E6. email is the default and the fallback", () => {
  it("opted in but set to email: an email draft; no phone: WhatsApp can't be chosen or opted in", async () => {
    // Eemail: opted in, reminded by email
    await h.enroll("Eemail", "email");
    expect((await h.reminder(await h.draftFor("Eemail"))).channel).toBe("email");
    // no phone on this contact
    const id = await h.contactOf("Efirst");
    await h.owner.query("update contacts set phone_e164 = null where id = $1", [id]);
    const a = await h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree" });
    expect(a.statusCode).toBe(409);
    expect(a.json().code).toBe("no_phone");
    expect((await h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, { action: "remind_by", channel: "whatsapp" })).json().code).toBe("no_phone");
  });
});

// ============================================================================================== kill switch, allowlist, provider
describe("E7. the kill switch, the test-phone allowlist and the provider are enforced by the backend", () => {
  it("M13-T09: with the kill switch off nothing is sent (the reminder waits), our replies are skipped, and STOP still works", async () => {
    await h.enroll("Ekill");
    const { id } = await h.sendReminder("Ekill"); // sent while on, so a tap can be routed
    await h.call(h.admin, "PATCH", "/settings", { sending_enabled: false });
    try {
      // a new reminder waits
      await h.ageReminders("Ekill", 10);
      const d = await h.draftFor("Ekill");
      await h.approve(d);
      const sent = sentCount();
      const s = await h.call(h.member, "POST", `/reminders/${d}/send`, {});
      expect(s.json()).toMatchObject({ status: "queued" });
      expect(s.json().message).toMatch(/switched off/);
      expect(sentCount()).toBe(sent);
      // a tap is recorded, but our question is NOT sent
      await h.ok(h.hook(h.tapMsg(h.phoneOf("Ekill"), "pay", id)));
      expect(await h.lastItem("Ekill")).toMatchObject({ kind: "promise", status: "pending" }); // no question went out, so a person sees it (D84)
      const out = await h.outbound("Ekill");
      expect(out[out.length - 1]).toMatchObject({ result: "skipped", skipped_reason: "Sending is switched off" });
      expect(sentCount()).toBe(sent);
      // STOP protects the client whatever the switch says
      await h.ok(h.hook(h.textMsg(h.phoneOf("Ekill"), "STOP")));
      expect((await h.owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await h.contactOf("Ekill")])).rows[0].whatsapp_opted_out_at).toBeTruthy();
      expect(sentCount()).toBe(sent);
    } finally {
      await h.call(h.admin, "PATCH", "/settings", { sending_enabled: true });
    }
  });

  it("M13-T08: a phone outside the allowlist is blocked ('Live sending not enabled'); nothing is sent", async () => {
    await h.enroll("Eallow");
    const id = await h.draftFor("Eallow");
    await h.approve(id);
    const keep = [...h.wa.allowlist];
    h.wa.allowlist = keep.filter((p) => p !== h.phoneOf("Eallow"));
    try {
      const sent = sentCount();
      const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
      expect(s.json().status, s.body).toBe("blocked");
      expect(s.json().message).toMatch(/Live sending not enabled/);
      expect(sentCount()).toBe(sent);
    } finally {
      h.wa.allowlist = keep;
    }
  });

  it("with no provider configured the reminder waits ('not set up'); nothing is sent", async () => {
    await h.enroll("Eprov");
    const id = await h.draftFor("Eprov");
    await h.approve(id);
    const provider = h.wa.provider;
    h.wa.provider = null;
    try {
      const sent = sentCount();
      const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
      expect(s.json()).toMatchObject({ status: "queued" });
      expect(s.json().message).toMatch(/not set up/);
      expect(sentCount()).toBe(sent);
    } finally {
      h.wa.provider = provider;
    }
  });
});

// ============================================================================================== delivery statuses and failures
describe("E8. what Meta says happened to a message", () => {
  const providerId = async (rid: string) => (await h.owner.query("select provider_message_id p from deliveries where reminder_id = $1", [rid])).rows[0].p as string;
  const deliveryStatus = async (rid: string) => (await h.owner.query("select delivery_status, result::text r from deliveries where reminder_id = $1", [rid])).rows[0] as J;

  it("M13-T17: sent, delivered and read update the delivery; repeats and unknown ids change nothing", async () => {
    await h.enroll("Estat");
    const { id } = await h.sendReminder("Estat");
    const pid = await providerId(id);
    const accepted = (await h.call(h.member, "GET", `/reminders/${id}`)).json();
    expect(accepted).toMatchObject({ status: "sent", delivery_status: null });
    await h.ok(h.hook(h.statusMsg(pid, "delivered", h.phoneOf("Estat"))));
    expect((await deliveryStatus(id)).delivery_status).toBe("delivered");
    expect((await h.call(h.member, "GET", `/reminders/${id}`)).json().delivery_status).toBe("delivered");
    const client = (await h.call(h.member, "GET", `/clients/${await h.cid("Estat")}`)).json();
    expect(client.reminders.find((r: J) => r.id === id).delivery_status).toBe("delivered");
    await h.ok(h.hook(h.statusMsg(pid, "read", h.phoneOf("Estat"))));
    expect((await deliveryStatus(id)).delivery_status).toBe("read");
    expect((await h.call(h.member, "GET", `/reminders/${id}`)).json().delivery_status).toBe("read");
    await h.ok(h.hook(h.statusMsg(pid, "delivered", h.phoneOf("Estat")))); // late, out of order: never goes backwards
    expect((await deliveryStatus(id)).delivery_status).toBe("read");
    await h.ok(h.hook(h.statusMsg("wamid.unknown", "failed", h.phoneOf("Estat"), { code: 131031, title: "x" })));
    expect((await deliveryStatus(id)).r).toBe("sent");
  });

  it("M13-T19: 131031 (account locked) after Meta accepted it: the reminder turns 'failed', the 7-day window is given back, the Admin sees the error", async () => {
    await h.enroll("Efail1");
    const { id } = await h.sendReminder("Efail1");
    const pid = await providerId(id);
    await h.ok(h.hook(h.statusMsg(pid, "failed", h.phoneOf("Efail1"), { code: 131031, title: "Business Account locked" })));
    expect(await deliveryStatus(id)).toMatchObject({ delivery_status: "failed", r: "failed" });
    const r = await h.reminder(id);
    expect(r.status).toBe("failed");
    expect(r.block_reason).toMatch(/131031/);
    expect((await h.call(h.member, "GET", `/reminders/${id}`)).json()).toMatchObject({ status: "failed", delivery_status: "failed" });
    const st = (await h.call(h.admin, "GET", "/whatsapp/status")).json();
    expect(st.last_error).toMatchObject({ code: 131031, title: "Business Account locked" });
    // a message that never arrived must not count as "reminded". The failed reminder is still there to retry or discard,
    // as for email; once a person discards it, a new reminder can be prepared at once (no 7-day wait).
    const waiting = await h.call(h.member, "POST", "/reminders/generate", { customer_id: await h.cid("Efail1") });
    expect(waiting.json().code).toBe("reminder_waiting");
    await h.owner.query("update reminders set status = 'cancelled' where id = $1", [id]);
    const g = await h.call(h.member, "POST", "/reminders/generate", { customer_id: await h.cid("Efail1") });
    expect(g.statusCode, g.body).toBeLessThan(300);
  });

  it("M13-T18: 131026 (not on WhatsApp): this contact is moved to email, and the next reminder is an email", async () => {
    await h.enroll("Efail2");
    const { id } = await h.sendReminder("Efail2");
    await h.ok(h.hook(h.statusMsg(await providerId(id), "failed", h.phoneOf("Efail2"), { code: 131026, title: "Message undeliverable" })));
    expect((await h.owner.query("select preferred_channel::text pc from contacts where id = $1", [await h.contactOf("Efail2")])).rows[0].pc).toBe("email");
    expect((await h.reminder(id)).status).toBe("cancelled"); // it can never be delivered on WhatsApp
    const next = await h.draftFor("Efail2");
    expect((await h.reminder(next)).channel).toBe("email");
  });
});

// ============================================================================================== an unclear outcome is never retried
describe("E9. WhatsApp has no duplicate protection, so an unclear outcome is never retried", () => {
  it("M13-T12: a lost answer is 'unknown'; pressing Send again sends nothing and tells the person to check the phone", async () => {
    await h.enroll("Eretry");
    const id = await h.draftFor("Eretry");
    await h.approve(id);
    h.fakeWa.mode = "lostReply";
    try {
      const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
      expect(s.json().status).toBe("failed");
      expect(s.json().message).toMatch(/Not sure it was sent/);
      expect((await h.owner.query("select result::text r from deliveries where reminder_id = $1", [id])).rows[0].r).toBe("unknown");
    } finally {
      h.fakeWa.mode = "ok";
    }
    const sent = sentCount();
    const again = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
    expect(sentCount()).toBe(sent);
    expect(JSON.stringify(again.json())).toMatch(/Check the (test )?phone|check the phone/i);
  });
});

// ============================================================================================== status, handshake, permissions
describe("E10. the status tile, the handshake, and who may do what", () => {
  it("M13-T24: the status never contains a secret", async () => {
    const r = await h.call(h.member, "GET", "/whatsapp/status");
    expect(r.statusCode).toBe(200);
    const text = r.body;
    for (const secret of [SECRET, VERIFY]) expect(text).not.toContain(secret);
    expect(r.json()).toMatchObject({ provider: "fake", webhook_ready: true, template_set: true, sending_enabled: true });
    expect(Object.keys(r.json())).not.toContain("token");
  });

  it("M13-T15: Meta's handshake answers only for the right token", async () => {
    const ok = await h.app.inject({ method: "GET", url: `/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158831646` });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe("1158831646");
    for (const q of [`hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`, `hub.mode=subscribe&hub.challenge=1`, `hub.mode=unsubscribe&hub.verify_token=${VERIFY}&hub.challenge=1`,
      `hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=%3Cscript%3E`]) {
      expect((await h.app.inject({ method: "GET", url: `/webhooks/whatsapp?${q}` })).statusCode, q).toBe(403);
    }
  });

  it("M13-T25: a viewer can read but not act; another business sees and changes nothing of ours", async () => {
    const it = (await h.items("Eunk"))[0] as J;
    expect((await h.call(h.viewer, "GET", "/whatsapp/items")).statusCode).toBe(200);
    expect((await h.call(h.viewer, "POST", `/whatsapp/items/${it.id}/resolve`, { note: "x" })).statusCode).toBe(403);
    expect((await h.call(h.viewer, "PATCH", `/contacts/${await h.contactOf("Eunk")}/whatsapp`, { action: "withdraw" })).statusCode).toBe(403);
    // the outsider belongs to ANOTHER business
    expect((await h.call(h.outsider, "GET", "/whatsapp/items")).json().items).toEqual([]);
    expect((await h.call(h.outsider, "POST", `/whatsapp/items/${it.id}/reject`, {})).statusCode).toBe(404);
    expect((await h.call(h.outsider, "PATCH", `/contacts/${await h.contactOf("Eunk")}/whatsapp`, { action: "withdraw" })).statusCode).toBe(404);
    // RLS: the browser role can't read our rows either
    const rows = await h.owner.query("select count(*)::int n from whatsapp_reply_items where business_id = $1", [h.otherBiz]);
    expect(rows.rows[0].n).toBe(0);
  });
});

// ============================================================================================== opt-in rules
describe("E11. recording and withdrawing a WhatsApp opt-in", () => {
  it("M13-T01/T02/T03: opt-in needs a phone, a source and the wording; Remind by WhatsApp needs an opt-in; a business withdrawal is final", async () => {
    const id = await h.contactOf("Eoptin");
    await h.owner.query("update contacts set phone_e164 = $2 where id = $1", [id, h.phoneOf("Eoptin")]);
    const patch = (b: unknown) => h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, b);
    expect((await patch({ action: "remind_by", channel: "whatsapp" })).json().code).toBe("no_opt_in");
    expect((await patch({ action: "withdraw" })).json().code).toBe("not_opted_in");
    expect((await patch({ action: "opt_in", source: "carrier pigeon", wording: "I agree" })).statusCode).toBe(400);
    expect((await patch({ action: "opt_in", source: "form", wording: "ok" })).statusCode).toBe(400);
    expect((await patch({ action: "opt_in", source: "form", wording: "I agree to WhatsApp reminders", extra: 1 })).statusCode).toBe(400);
    const o = await patch({ action: "opt_in", source: "verbal_noted", wording: "On the phone on 14 Dec: yes to WhatsApp reminders" });
    expect(o.statusCode, o.body).toBe(200);
    const c = (await h.owner.query("select whatsapp_opt_in_source, whatsapp_opt_in_wording, whatsapp_opt_in_by, whatsapp_opt_in_at from contacts where id = $1", [id])).rows[0];
    expect(c).toMatchObject({ whatsapp_opt_in_source: "verbal_noted", whatsapp_opt_in_by: h.member.id });
    expect(c.whatsapp_opt_in_wording).toMatch(/14 Dec/);
    expect((await patch({ action: "remind_by", channel: "whatsapp" })).statusCode).toBe(200);
    expect((await patch({ action: "withdraw" })).statusCode).toBe(200);
    const w = (await h.owner.query("select whatsapp_opted_out_source s, preferred_channel::text pc from contacts where id = $1", [id])).rows[0];
    expect(w).toEqual({ s: "business", pc: "email" });
    expect((await patch({ action: "opt_in", source: "form", wording: "I agree again" })).json().code).toBe("opted_out");
    expect((await patch({ action: "remind_by", channel: "whatsapp" })).json().code).toBe("opted_out");
    const ev = (await h.owner.query("select action from audit_events where business_id = $1 and entity_id = $2 order by id", [h.biz, id])).rows.map((r: J) => r.action);
    expect(ev).toEqual(expect.arrayContaining(["whatsapp_opt_in_recorded", "remind_by_changed", "whatsapp_opted_out"]));
  });
});
