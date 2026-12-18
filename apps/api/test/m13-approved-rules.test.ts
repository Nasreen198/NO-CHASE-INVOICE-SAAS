/**
 * M13: the rules Razeen approved on 2026-12-16 (D83 shared phones, D84 taps that get no question, D86 fair use) and
 * automatic replies ON by default for new businesses. TEST project only, synthetic data, FakeWhatsApp: nothing reaches Meta.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, plus, type Harness, type J } from "./m13-harness.js";
import { SERVICE_TEXT } from "../src/whatsapp.js";
import { AUTO_REPLY_CAP_PER_NUMBER, autoReplyLimit } from "../src/whatsapp-flow.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const CLIENTS = ["Rshared", "Rone", "Rafter", "Rexpire", "Rcap", "Rreserve", "Rfail", "Rearly", "Rdates", "Rreplace", "Rtwin", "Rsim", "Rmoved"];
let h: Harness;
let sharedContactB = "";
const B_REMINDER: { id: string } = { id: "" };

const contact = async (id: string) =>
  (await h.owner.query("select whatsapp_opted_out_at as out, whatsapp_opted_out_source as source, preferred_channel::text as via, opted_out from contacts where id = $1", [id])).rows[0] as J;
const visible = async () => ((await h.call(h.member, "GET", "/whatsapp/items")).json().items ?? []) as J[];
const held = async (phone: string) => (await h.owner.query("select * from private.whatsapp_held_messages where phone = $1 order by received_at", [phone])).rows as J[];

beforeAll(async () => {
  h = await createHarness("m13r", CLIENTS);
  // The SAME phone in a second business, which has also messaged it.
  const phone = h.phoneOf("Rshared");
  const c = (await h.owner.query("insert into customers (business_id, name) values ($1, 'Shared B') returning id", [h.otherBiz])).rows[0].id;
  sharedContactB = (await h.owner.query(
    `insert into contacts (business_id, customer_id, name, email, is_billing, phone_e164, whatsapp_opt_in_at, whatsapp_opt_in_source, whatsapp_opt_in_wording, preferred_channel)
     values ($1, $2, 'AP', 'ap@sharedb.m13r.example.com', true, $3, now(), 'form', 'I agree', 'whatsapp') returning id`, [h.otherBiz, c, phone])).rows[0].id;
  const inv = await h.call(h.outsider, "POST", "/imports/invoices", { csv: ["invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status",
    `RB-1,Shared B,AP,ap@sharedb.m13r.example.com,USD,300.00,${plus(h.today, -30)},${plus(h.today, -20)},,,`].join("\n") });
  expect(inv.json().errors ?? [], inv.body).toEqual([]);
  expect((await h.call(h.outsider, "POST", `/imports/${inv.json().batch_id}/commit`, {})).statusCode).toBe(200);
  const pay = await h.call(h.outsider, "POST", "/imports/payments", { csv: `invoice_number,amount,currency,paid_on,reference\nRB-1,1.00,USD,${h.today},FRESH` }); // fresh payment data (rule G9)
  expect((await h.call(h.outsider, "POST", `/imports/${pay.json().batch_id}/commit`, {})).statusCode, pay.body).toBe(200);
  const r = await h.call(h.outsider, "POST", "/reminders/generate", { customer_id: c });
  expect(r.statusCode, r.body).toBeLessThan(300);
  B_REMINDER.id = r.json().id;
  expect((await h.owner.query("select channel::text from reminders where id = $1", [B_REMINDER.id])).rows[0].channel).toBe("whatsapp");
  expect((await h.call(h.outsider, "POST", `/reminders/${B_REMINDER.id}/approve`, {})).statusCode).toBe(200);
  // the second business's earlier message to this phone
  await h.owner.query(
    `insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, recipient, content_hash, claimed_by, first_attempted_at, attempted_at)
     values ($1, $2, 'whatsapp', 'fake', $3, 'sent', $4, 'x', $5, now(), now())`, [h.otherBiz, B_REMINDER.id, `seed-${B_REMINDER.id}`, phone, h.outsider.id]);
});
afterAll(async () => {
  await h?.owner.query("delete from private.staff where user_id = $1", [h.admin.id]);
  await h?.owner.query("delete from private.whatsapp_held_messages where phone = any($1)", [CLIENTS.map(h.phoneOf)]);
  await h?.owner.query("delete from private.whatsapp_suppressed_phones where phone = any($1)", [CLIENTS.map(h.phoneOf)]);
  await h?.close();
});

describe("automatic replies are on by default for a new business", () => {
  it("the new business starts with the switch on", async () => {
    expect((await h.call(h.outsider, "GET", "/settings")).json().whatsapp_auto_replies).toBe(true);
  });
});

describe("D83: one phone, two businesses", () => {
  let reminderA = "";
  it("typed words that could be for either business are shown to neither, and nothing is sent", async () => {
    await h.enroll("Rshared");
    reminderA = (await h.sendReminder("Rshared")).id;
    const sent = h.fakeWa.sent.length;
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rshared"), "Can you call me about this?")));
    expect(await held(h.phoneOf("Rshared"))).toHaveLength(1);
    expect(await h.items("Rshared")).toHaveLength(0);
    expect((await h.owner.query("select 1 from whatsapp_reply_items where business_id = $1", [h.otherBiz])).rowCount).toBe(0);
    expect(h.fakeWa.sent.length).toBe(sent);
    for (const u of [h.admin, h.member, h.viewer, h.outsider]) {
      const r = await h.call(u, "GET", "/ops/whatsapp-held");
      expect(r.statusCode).toBe(403);
      expect(r.body).not.toContain("call me");
    }
  });

  it("the same message delivered twice is held once", async () => {
    const m = h.textMsg(h.phoneOf("Rshared"), "Hello again");
    await h.ok(h.hook(m)); await h.ok(h.hook(m));
    expect((await held(h.phoneOf("Rshared"))).filter((x) => x.body === "Hello again")).toHaveLength(1);
  });

  it("staff see it without the phone number, can only give it to a business that could be meant, and the words are then erased from the list", async () => {
    await h.owner.query("insert into private.staff (user_id) values ($1) on conflict do nothing", [h.admin.id]);
    const list = (await h.call(h.admin, "GET", "/ops/whatsapp-held")).json().messages as J[];
    const mine = list.find((x) => x.body === "Can you call me about this?");
    expect(mine.businesses.map((b: J) => b.id).sort()).toEqual([h.biz, h.otherBiz].sort());
    expect(JSON.stringify(list)).not.toContain(h.phoneOf("Rshared"));
    const no = await h.call(h.admin, "POST", `/ops/whatsapp-held/${mine.id}`, { action: "assign", business_id: "00000000-0000-4000-8000-000000000001" });
    expect(no.statusCode, no.body).toBe(400);
    const yes = await h.call(h.admin, "POST", `/ops/whatsapp-held/${mine.id}`, { action: "assign", business_id: h.biz });
    expect(yes.statusCode, yes.body).toBe(200);
    expect(await h.lastItem("Rshared")).toMatchObject({ kind: "other", status: "pending", detail: "Can you call me about this?" });
    expect((await h.call(h.admin, "POST", `/ops/whatsapp-held/${mine.id}`, { action: "assign", business_id: h.biz })).statusCode).toBe(409);
    const other = (await held(h.phoneOf("Rshared"))).find((x) => x.status === "held");
    expect((await h.call(h.admin, "POST", `/ops/whatsapp-held/${other!.id}`, { action: "dismiss" })).statusCode).toBe(200);
    expect((await held(h.phoneOf("Rshared"))).every((x) => x.body === null)).toBe(true);
    await h.owner.query("delete from private.staff where user_id = $1", [h.admin.id]);
  });

  it("a tap still goes to its own business; then the typed answer follows the one open question", async () => {
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rshared"), "pay", reminderA, "I will pay")));
    expect(await h.lastItem("Rshared")).toMatchObject({ kind: "promise", status: "collecting" });
    const answer = h.textMsg(h.phoneOf("Rshared"), plus(h.today, 5));
    await h.ok(h.hook(answer));
    expect(await h.lastItem("Rshared")).toMatchObject({ kind: "promise", status: "pending", proposed_date: plus(h.today, 5) });
    // RV-1: Meta repeats the same message. The question is closed by now, so routing would call it ambiguous: it must not be held for another business.
    const before = (await held(h.phoneOf("Rshared"))).length;
    await h.ok(h.hook(answer));
    expect(await held(h.phoneOf("Rshared"))).toHaveLength(before);
  });

  it("STOP closes the number in BOTH businesses at once, with one confirmation; email is untouched; waiting reminders are withdrawn", async () => {
    const acks = () => h.fakeWa.sent.filter((m: J) => m.to === h.phoneOf("Rshared") && /will not receive any more/.test(m.body ?? "")).length;
    // RV-2: a business that can't send must not use up the one confirmation
    await h.owner.query("update businesses set sending_enabled = (id = $2) where id in ($1, $2)", [h.biz, h.otherBiz]);
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rshared"), "stop")));
    await h.owner.query("update businesses set sending_enabled = true where id = $1", [h.biz]);
    for (const id of [await h.contactOf("Rshared"), sharedContactB]) {
      const c = await contact(id);
      expect(c.out).toBeTruthy();
      expect(c).toMatchObject({ source: "customer_stop", via: "email", opted_out: false });
    }
    expect(acks()).toBe(1);
    expect((await h.owner.query("select status::text from reminders where id = $1", [B_REMINDER.id])).rows[0].status).toBe("cancelled");
    for (const b of [h.biz, h.otherBiz]) {
      expect((await h.owner.query("select 1 from audit_events where business_id = $1 and action = 'whatsapp_opted_out'", [b])).rowCount).toBeGreaterThan(0);
    }
  });

  it("nobody can opt the number in again, not even through a new contact", async () => {
    const cust = await h.cid("Rtwin");
    const id = (await h.owner.query("insert into contacts (business_id, customer_id, name, email, is_billing, phone_e164) values ($1, $2, 'New', 'new@twin.m13r.example.com', false, $3) returning id",
      [h.biz, cust, h.phoneOf("Rshared")])).rows[0].id as string;
    expect((await contact(id)).source).toBe("customer_stop");
    const r = await h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree" });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("opted_out");
    await h.owner.query("update contacts set whatsapp_opted_out_at = null, whatsapp_opted_out_source = null where id = $1", [id]); // even straight in the database
    expect((await contact(id)).out).toBeTruthy();
  });

  it("with only one business behind a number, words go to it as before", async () => {
    await h.enroll("Rone");
    await h.sendReminder("Rone");
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rone"), "Thanks, noted")));
    expect(await h.lastItem("Rone")).toMatchObject({ kind: "other", status: "pending" });
    expect(await held(h.phoneOf("Rone"))).toHaveLength(0);
  });
});

describe("D84: a tap that gets no question is never hidden", () => {
  it("after STOP: the tap is shown at once with the reason, a query still pauses, and nothing is sent", async () => {
    await h.enroll("Rafter");
    const { id } = await h.sendReminder("Rafter");
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rafter"), "STOP")));
    const sent = h.fakeWa.sent.length;
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rafter"), "query", id, "I have a query")));
    expect(h.fakeWa.sent.length).toBe(sent);
    const it1 = await h.lastItem("Rafter");
    expect(it1).toMatchObject({ kind: "query", status: "pending" });
    expect(it1.detail).toMatch(/Contact them by email or phone/);
    expect((await visible()).some((x) => x.id === it1.id && x.pause_active)).toBe(true);
    expect((await h.holds("Rafter", "customer_query")).filter((x) => !x.released_at)).toHaveLength(1);
  });

  it("a question nobody answered in 24 hours appears for a person, who can handle it", async () => {
    await h.enroll("Rexpire");
    const { id } = await h.sendReminder("Rexpire");
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rexpire"), "query", id, "I have a query")));
    const q = await h.lastItem("Rexpire");
    expect((await visible()).some((x) => x.id === q.id)).toBe(false);
    await h.owner.query("update whatsapp_reply_items set expires_at = now() - interval '1 minute' where id = $1", [q.id]);
    const shown = (await visible()).find((x) => x.id === q.id);
    expect(shown).toMatchObject({ status: "pending", pause_active: true });
    expect(shown.detail).toMatch(/did not answer/);
    const r = await h.call(h.member, "POST", `/whatsapp/items/${q.id}/resolve`, { note: "Called the client", resume: true });
    expect(r.statusCode, r.body).toBe(200);
    expect((await h.holds("Rexpire", "customer_query")).filter((x) => !x.released_at)).toHaveLength(0);
  });

  it("a query replaced by another tap keeps its pause in view", async () => {
    await h.enroll("Rreplace");
    const { id } = await h.sendReminder("Rreplace");
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rreplace"), "query", id, "I have a query")));
    const q = await h.lastItem("Rreplace");
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rreplace"), "pay", id, "I will pay")));
    expect((await visible()).find((x) => x.id === q.id)).toMatchObject({ status: "pending", pause_active: true });
  });
});

describe("independent review, 2026-12-16", () => {
  it("RV-3: repeating STOP is confirmed once a day, so it can't use up the shared limit", async () => {
    const n = h.fakeWa.sent.length;
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rshared"), "STOP")));
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rafter"), "stop")));
    expect(h.fakeWa.sent.length).toBe(n);
    expect((await h.outbound("Rafter")).at(-1)).toMatchObject({ kind: "stop_ack", result: "skipped", skipped_reason: "This number's STOP was already confirmed today" });
  });

  it("RV-4: STOP is recorded on every contact with the number, also when the client we wrote to no longer has it", async () => {
    const first = await h.enroll("Rmoved");
    await h.sendReminder("Rmoved");
    await h.owner.query("update contacts set phone_e164 = null where id = $1", [first]);
    const other = (await h.owner.query(
      `insert into contacts (business_id, customer_id, name, email, is_billing, phone_e164, whatsapp_opt_in_at, whatsapp_opt_in_source, whatsapp_opt_in_wording)
       values ($1, $2, 'Moved', 'moved@twin.m13r.example.com', false, $3, now(), 'form', 'I agree') returning id`, [h.biz, await h.cid("Rtwin"), h.phoneOf("Rmoved")])).rows[0].id as string;
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rmoved"), "STOP")));
    expect(await contact(other)).toMatchObject({ source: "customer_stop" });
    expect((await h.owner.query("select 1 from whatsapp_reply_items where from_phone = $1 and detail like '%no contact has this number%'", [h.phoneOf("Rmoved")])).rowCount).toBe(0);
  });

  it("RV-5: a STOP pressed in the simulator can be undone by a new opt-in; a real STOP after it can't", async () => {
    const id = await h.enroll("Rsim");
    const optIn = () => h.call(h.member, "PATCH", `/contacts/${id}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree again" });
    await h.owner.query("update businesses set whatsapp_simulation = true where id = $1", [h.biz]);
    const s = await h.call(h.member, "POST", "/whatsapp/simulator/messages", { contact_id: id, text: "STOP" });
    await h.owner.query("update businesses set whatsapp_simulation = false where id = $1", [h.biz]);
    expect(s.statusCode, s.body).toBe(200);
    expect((await contact(id)).out).toBeTruthy();
    expect((await optIn()).statusCode).toBe(200);
    expect((await contact(id)).out).toBeNull();
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rsim"), "STOP")));
    expect((await contact(id)).out).toBeTruthy();
    expect((await optIn()).statusCode).toBe(409);
  });
});

describe("D86: fair use of the one daily limit, and own failures only", () => {
  it("one number gets at most the daily cap of automatic replies; STOP is still confirmed", async () => {
    await h.enroll("Rcap");
    const { id } = await h.sendReminder("Rcap");
    for (let i = 0; i < AUTO_REPLY_CAP_PER_NUMBER; i++) {
      await h.owner.query("insert into whatsapp_outbound (business_id, to_phone, kind, provider, idempotency_key, result) values ($1, $2, 'ack', 'fake', $3, 'sent')", [h.biz, h.phoneOf("Rcap"), `cap-${id}-${i}`]);
    }
    const sent = h.fakeWa.sent.length;
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rcap"), "pay", id, "I will pay")));
    expect(h.fakeWa.sent.length).toBe(sent);
    expect((await h.outbound("Rcap")).at(-1)!.skipped_reason).toMatch(/most automatic replies/);
    expect(await h.lastItem("Rcap")).toMatchObject({ kind: "promise", status: "pending" });
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rcap"), "STOP")));
    expect(h.fakeWa.sent.length).toBe(sent + 1);
  });

  it("the last fifth of the daily limit is kept for reminders", async () => {
    expect(autoReplyLimit(100)).toBe(80);
    await h.enroll("Rreserve");
    const { id } = await h.sendReminder("Rreserve");
    const today = Number((await h.owner.query("select private.messages_sent_today() as n")).rows[0].n);
    const keep = h.cfg.dailyLimit;
    h.cfg.dailyLimit = Math.ceil((today + 5) * 1.1); // inside the reserve: below the limit, above four fifths of it
    try {
      const sent = h.fakeWa.sent.length;
      await h.ok(h.hook(h.tapMsg(h.phoneOf("Rreserve"), "pay", id, "I will pay")));
      expect(h.fakeWa.sent.length).toBe(sent);
      expect((await h.outbound("Rreserve")).at(-1)!.skipped_reason).toMatch(/kept for reminders/);
    } finally { h.cfg.dailyLimit = keep; }
  });

  it("a failure is shown to the business it happened to, and to no other; the platform count is for staff", async () => {
    await h.enroll("Rfail");
    const { message } = await h.sendReminder("Rfail");
    void message;
    const pid = (await h.owner.query("select provider_message_id p from deliveries where business_id = $1 and recipient = $2 order by attempted_at desc limit 1", [h.biz, h.phoneOf("Rfail")])).rows[0].p;
    await h.ok(h.hook(h.statusMsg(pid, "failed", h.phoneOf("Rfail"), { code: 131031, title: "Business Account locked" })));
    const mine = (await h.call(h.member, "GET", "/whatsapp/status")).json();
    expect(mine.last_error).toMatchObject({ code: 131031, title: "Business Account locked" });
    expect(mine).not.toHaveProperty("platform_sent_today");
    const other = (await h.call(h.outsider, "GET", "/whatsapp/status")).json();
    expect(other.last_error).toBeNull();
  });
});

describe("smaller audit findings", () => {
  it("V13-04: a report that arrives before we stored the message id asks Meta to repeat it", async () => {
    await h.enroll("Rearly");
    await h.sendReminder("Rearly");
    const phone = h.phoneOf("Rearly");
    await h.owner.query("update deliveries set result = 'pending', attempted_at = now() where business_id = $1 and recipient = $2", [h.biz, phone]);
    expect((await h.hook(h.statusMsg("wamid.not-stored-yet", "delivered", phone))).statusCode).toBe(500);
    await h.owner.query("update deliveries set result = 'sent' where business_id = $1 and recipient = $2", [h.biz, phone]);
    expect((await h.hook(h.statusMsg("wamid.not-stored-yet", "delivered", phone))).statusCode).toBe(200); // not ours: nothing to repeat
  });

  it("V13-09: two different dates are not guessed", async () => {
    await h.enroll("Rdates");
    const { id } = await h.sendReminder("Rdates");
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Rdates"), "pay", id, "I will pay")));
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rdates"), `half on ${plus(h.today, 3)} and the rest on ${plus(h.today, 9)}`)));
    expect(h.lastText()).toBe(SERVICE_TEXT.retry_date);
    await h.ok(h.hook(h.textMsg(h.phoneOf("Rdates"), `half on ${plus(h.today, 3)} and the rest on ${plus(h.today, 9)}`)));
    const it1 = await h.lastItem("Rdates");
    expect(it1).toMatchObject({ status: "pending", proposed_date: null });
    expect(it1.detail).toContain("the rest on");
  });

  it("V13-13: a signed call about another sending number changes nothing", async () => {
    h.wa.phoneNumberId = "999999999999";
    try {
      const before = (await h.items("Rone")).length;
      await h.ok(h.hook(h.textMsg(h.phoneOf("Rone"), "Is this for you?")));
      expect((await h.items("Rone")).length).toBe(before);
    } finally { h.wa.phoneNumberId = null; }
  });
});
