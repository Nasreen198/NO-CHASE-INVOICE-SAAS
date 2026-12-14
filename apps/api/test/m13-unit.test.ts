/**
 * M13 unit tests (no database, no network): the WhatsApp provider shapes, webhook signature and reader, STOP words,
 * button codes, and reading a date from a client's words. test.md M13-U01..U08.
 */
import { describe, expect, it } from "vitest";
import {
  FakeWhatsApp, MetaCloudWhatsApp, OPTION_TITLES, decodeAction, encodeAction, isStopKeyword, moreOptions, normalisePhone,
  parseReplyDate, parseWebhook, reminderOptions, signBody, verifySignature, whatsappConfigFromEnv, type OutgoingWhatsApp,
} from "../src/whatsapp.js";

const RID = "123e4567-e89b-42d3-a456-426614174000";
const SECRET = "test-app-secret";

describe("M13-U01: the fake provider and Meta's request shapes", () => {
  it("FakeWhatsApp records what it is given; modes fail, hang and lost reply behave like the dangerous cases", async () => {
    const f = new FakeWhatsApp();
    const m: OutgoingWhatsApp = { kind: "text", to: "+919876543210", body: "hi" };
    expect(await f.send(m)).toMatchObject({ ok: true });
    expect(f.sent).toHaveLength(1);
    f.mode = "fail";
    expect(await f.send(m)).toMatchObject({ ok: false, uncertain: false });
    f.mode = "hang";
    expect(await f.send(m)).toMatchObject({ ok: false, uncertain: true });
    f.mode = "lostReply";
    expect(await f.send(m)).toMatchObject({ ok: false, uncertain: true }); // it WAS sent, the answer was lost
    expect(f.sent).toHaveLength(2);
  });

  it("Meta payloads: list, reply buttons, template with quick-reply payloads; the number has digits only", () => {
    const meta = new MetaCloudWhatsApp("tok", "1234567890");
    const list = meta.payloadFor({ kind: "list", to: "+91 98765 43210", body: "b", buttonLabel: "Reply options", rows: reminderOptions(RID) }) as any;
    expect(list.to).toBe("919876543210");
    expect(list.interactive.type).toBe("list");
    expect(list.interactive.action.sections[0].rows.map((r: any) => r.title)).toEqual(["I will pay", "Need more time", "I have a query", "More options"]);
    const btn = meta.payloadFor({ kind: "buttons", to: "+919876543210", body: "b", buttons: moreOptions(RID) }) as any;
    expect(btn.interactive.type).toBe("button");
    expect(btn.interactive.action.buttons).toHaveLength(2);
    const tpl = meta.payloadFor({ kind: "template", to: "+919876543210", name: "payment_reminder", language: "en", bodyParams: ["A", "B", "C", "D"],
      quickReplyPayloads: reminderOptions(RID).map((o) => o.id) }) as any;
    expect(tpl.template.components[0].parameters).toHaveLength(4);
    expect(tpl.template.components.filter((c: any) => c.sub_type === "quick_reply")).toHaveLength(4);
  });

  it("WhatsApp length limits: list row titles 24, reply button titles 20, at most 3 reply buttons", () => {
    for (const o of reminderOptions(RID)) expect(o.title.length).toBeLessThanOrEqual(24);
    for (const o of moreOptions(RID)) expect(o.title.length).toBeLessThanOrEqual(20);
    expect(moreOptions(RID).length).toBeLessThanOrEqual(3);
    expect(Object.keys(OPTION_TITLES)).toHaveLength(6);
  });
});

describe("M13-U02: webhook signature", () => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
  it("a correct signature passes; wrong secret, tampered body, missing or malformed header all fail", () => {
    expect(verifySignature(body, signBody(body, SECRET), SECRET)).toBe(true);
    expect(verifySignature(body, signBody(body, "other"), SECRET)).toBe(false);
    expect(verifySignature(body + " ", signBody(body, SECRET), SECRET)).toBe(false);
    expect(verifySignature(body, undefined, SECRET)).toBe(false);
    expect(verifySignature(body, "sha256=zz", SECRET)).toBe(false);
    expect(verifySignature(body, signBody(body, SECRET).replace("sha256=", "sha1="), SECRET)).toBe(false);
    expect(verifySignature(body, signBody(body, SECRET), null)).toBe(false); // no secret set = nothing is trusted
  });
});

describe("M13-U03: reading Meta's payload", () => {
  const wrap = (value: unknown) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value }] }] });
  it("reads text, list taps, reply-button taps, template-button taps and other types", () => {
    const r = parseWebhook(wrap({ messages: [
      { id: "m1", from: "919876543210", timestamp: "1796800000", type: "text", text: { body: "20 December" } },
      { id: "m2", from: "919876543210", timestamp: "1796800001", type: "interactive", interactive: { type: "list_reply", list_reply: { id: `nc1.pay.${RID}`, title: "I will pay" } } },
      { id: "m3", from: "919876543210", timestamp: "1796800002", type: "interactive", interactive: { type: "button_reply", button_reply: { id: `nc1.stop.${RID}`, title: "Stop WhatsApp" } } },
      { id: "m4", from: "919876543210", timestamp: "1796800003", type: "button", button: { text: "I will pay", payload: `nc1.pay.${RID}` } },
      { id: "m5", from: "919876543210", timestamp: "1796800004", type: "image", image: {} },
    ] }));
    expect(r.messages.map((m) => m.type)).toEqual(["text", "tap", "tap", "tap", "other"]);
    expect(r.messages[0]).toMatchObject({ phone: "+919876543210", text: "20 December" });
    expect(r.messages[1]!.payload).toBe(`nc1.pay.${RID}`);
    expect(r.messages[3]!.payload).toBe(`nc1.pay.${RID}`);
  });
  it("reads statuses with Meta's error code (131031, account locked); unknown shapes are ignored without throwing", () => {
    const r = parseWebhook(wrap({ statuses: [
      { id: "wamid.A", status: "failed", recipient_id: "919876543210", timestamp: "1796827717", errors: [{ code: 131031, title: "Business Account locked" }] },
      { id: "wamid.B", status: "delivered", recipient_id: "919876543210", timestamp: "1796827718" },
      { id: "wamid.C", status: "weird" },
    ] }));
    expect(r.statuses).toHaveLength(2);
    expect(r.statuses[0]).toMatchObject({ status: "failed", code: 131031, title: "Business Account locked" });
    for (const junk of [null, undefined, 5, "x", [], {}, { entry: "no" }, { entry: [null, 1, { changes: "x" }] }, wrap({ messages: [{ id: "x" }, null, 3] })]) {
      expect(() => parseWebhook(junk)).not.toThrow();
      expect(parseWebhook(junk).messages).toEqual([]);
    }
  });
});

describe("M13-U04: STOP words", () => {
  it("the whole message must be a stop word", () => {
    for (const s of ["STOP", "stop", " Stop ", "Stop.", "unsubscribe", "CANCEL", "End", "quit", "stop!"]) expect(isStopKeyword(s), s).toBe(true);
    for (const s of ["please don't stop", "stop paying", "stopping", "20 December", "", "I will not stop", "cancel my order please"]) expect(isStopKeyword(s), s).toBe(false);
    expect(isStopKeyword(null)).toBe(false);
  });
});

describe("M13-U05: button codes", () => {
  it("encode and decode round-trip; anything else is refused", () => {
    expect(decodeAction(encodeAction("pay", RID))).toEqual({ action: "pay", reminderId: RID });
    for (const a of ["pay", "time", "query", "more", "paid", "stop"] as const) expect(decodeAction(encodeAction(a, RID))?.action).toBe(a);
    for (const bad of [null, undefined, "", "nc1.pay", "nc1.hack." + RID, "nc2.pay." + RID, `nc1.pay.${RID}x`, "nc1.pay.not-a-uuid", `x nc1.pay.${RID}`]) {
      expect(decodeAction(bad as string | null), String(bad)).toBeNull();
    }
  });
});

describe("M13-U06: reading a date from a client's words (a proposal for a person to check, never a decision)", () => {
  const today = "2026-12-14";
  const d = (t: string, p: "future" | "past" = "future") => parseReplyDate(t, today, p);
  it("understands clear dates and returns the rest of the words", () => {
    expect(d("20 December")).toEqual({ date: "2026-12-20", rest: "" });
    expect(d("20th Dec 2026, waiting for my bank")).toEqual({ date: "2026-12-20", rest: "waiting for my bank" });
    expect(d("December 20")).toMatchObject({ date: "2026-12-20" });
    expect(d("Dec 20, 2026")).toMatchObject({ date: "2026-12-20" });
    expect(d("2026-12-20 thanks")).toEqual({ date: "2026-12-20", rest: "thanks" });
    expect(d("tomorrow")).toMatchObject({ date: "2026-12-15" });
    expect(d("today", "past")).toMatchObject({ date: today });
  });
  it("a date with no year takes the year closest to today in the wanted direction", () => {
    expect(d("5 January").date).toBe("2027-01-05");              // a promise: the next 5 January
    expect(d("12 December", "past").date).toBe("2026-12-12");    // a payment already made: the last 12 December
    expect(d("20 December", "past").date).toBe("2025-12-20");    // not in the future for a payment already made
  });
  it("never guesses: ambiguous numbers, vague words and impossible dates give no date", () => {
    for (const s of ["5/12", "05-12-2026", "next week", "end of the month", "soon", "31 February", "2026-02-30", "I will pay", ""]) {
      expect(d(s).date, s).toBeNull();
    }
    expect(d("tomorrow", "past").date).toBeNull();               // "tomorrow" can't be a payment date already made
  });
  it("keeps a transaction reference in the rest", () => {
    expect(d("12 December, ref 48213", "past")).toEqual({ date: "2026-12-12", rest: "ref 48213" });
  });
});

describe("M13-U07: configuration from the environment", () => {
  it("nothing set = WhatsApp off", () => {
    const c = whatsappConfigFromEnv(() => undefined);
    expect(c).toMatchObject({ provider: null, allowlist: [], appSecret: null, verifyToken: null, template: null });
  });
  it("a token and a phone number id make the real provider; the allowlist is normalised; nothing is shown as a secret", () => {
    const env: Record<string, string> = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "1518667451324625",
      WHATSAPP_ALLOWLIST: "+91 98765 43210, 447700900123 , nonsense, ", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v",
      WHATSAPP_TEMPLATE_REMINDER: "payment_reminder" };
    const c = whatsappConfigFromEnv((k) => env[k]);
    expect(c.provider?.name).toBe("meta");
    expect(c.allowlist).toEqual(["+919876543210", "+447700900123"]);
    expect(c.template).toEqual({ name: "payment_reminder", language: "en" });
    expect(whatsappConfigFromEnv((k) => ({ WHATSAPP_ACCESS_TOKEN: "tok" } as Record<string, string>)[k]).provider).toBeNull(); // no phone number id
  });
  it("normalisePhone", () => {
    expect(normalisePhone("+91 98765-43210")).toBe("+919876543210");
    expect(normalisePhone("12345")).toBeNull();
    expect(normalisePhone("")).toBeNull();
  });
});
