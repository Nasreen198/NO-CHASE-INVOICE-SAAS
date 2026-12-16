/**
 * M13, decision D82 (Razeen approved 2026-12-16, relayed by Nasreen, on four conditions): the per-business OFF-SWITCH for the
 * automatic fixed-wording WhatsApp replies (condition 2) and the rule that the STOP confirmation always goes (condition 4).
 * TEST project only, synthetic data, FakeWhatsApp: nothing reaches Meta. No test here uses the job queue.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, type Harness, type J } from "./m13-harness.js";
import { SERVICE_TEXT } from "../src/whatsapp.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const CLIENTS = ["Sdef", "Soff", "Squery", "Smore", "Sstop", "Sback", "Srepeat"];
const OFF = "Automatic WhatsApp replies are switched off for this business";
let h: Harness;

beforeAll(async () => { h = await createHarness("m13s", CLIENTS); });
afterAll(async () => { await h?.close(); });
afterEach(async () => { await h.call(h.admin, "PATCH", "/settings", { whatsapp_auto_replies: true }); }); // every test ends with the switch ON again

const setSwitch = async (on: boolean) => {
  const r = await h.call(h.admin, "PATCH", "/settings", { whatsapp_auto_replies: on });
  expect(r.statusCode, r.body).toBe(200);
  expect(r.json().whatsapp_auto_replies).toBe(on);
};
const visibleItems = async () => ((await h.call(h.member, "GET", "/whatsapp/items")).json().items ?? []) as J[];
const sent = () => h.fakeWa.sent.length;

describe("D82 condition 2: the switch itself", () => {
  it("is readable by every member, changeable by Admins only, audited, and per business", async () => {
    const g = await h.call(h.viewer, "GET", "/settings");
    expect(g.statusCode, g.body).toBe(200);
    expect(g.json().whatsapp_auto_replies).toBe(true); // the harness switched it on; the default is off (m13-approved-rules)
    for (const u of [h.member, h.viewer]) {
      const r = await h.call(u, "PATCH", "/settings", { whatsapp_auto_replies: false });
      expect(r.statusCode, r.body).toBe(403);
    }
    expect((await h.call(h.member, "GET", "/settings")).json().whatsapp_auto_replies).toBe(true);
    // another business's Admin changing THEIR switch does not touch ours
    const other = await h.call(h.outsider, "PATCH", "/settings", { whatsapp_auto_replies: false });
    expect(other.statusCode, other.body).toBe(200);
    expect((await h.call(h.member, "GET", "/settings")).json().whatsapp_auto_replies).toBe(true);
    await h.call(h.outsider, "PATCH", "/settings", { whatsapp_auto_replies: true });
    // an Admin switches ours off: the answer, the status the tile reads and the audit trail all say so
    await setSwitch(false);
    expect((await h.call(h.member, "GET", "/whatsapp/status")).json().auto_replies).toBe(false);
    const audit = (await h.owner.query(
      "select before, after from audit_events where business_id = $1 and entity = 'settings' and action = 'updated' order by id desc limit 1", [h.biz])).rows[0];
    expect(audit.before).toMatchObject({ whatsapp_auto_replies: true });
    expect(audit.after).toMatchObject({ whatsapp_auto_replies: false });
    await setSwitch(true);
    expect((await h.call(h.member, "GET", "/whatsapp/status")).json().auto_replies).toBe(true);
  });

  it("a value that is not true or false is refused", async () => {
    const r = await h.call(h.admin, "PATCH", "/settings", { whatsapp_auto_replies: "yes" });
    expect(r.statusCode, r.body).toBe(400);
  });
});

describe("D82 condition 2: with the switch OFF no automatic reply is sent, and nothing is lost", () => {
  it("a tap on 'I will pay' sends no question, records a skipped reply with the reason, and becomes a visible note for a person", async () => {
    await h.enroll("Soff");
    const { id } = await h.sendReminder("Soff");
    await setSwitch(false);
    const before = sent();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Soff"), "pay", id, "I will pay")));
    expect(sent()).toBe(before); // not one message to the client
    expect((await h.outbound("Soff")).at(-1)).toMatchObject({ kind: "ask_details", result: "skipped", skipped_reason: OFF });
    const item = await h.lastItem("Soff");
    expect(item).toMatchObject({ kind: "promise", status: "pending" }); // not hidden in "collecting"
    expect(item.detail).toMatch(/switched off/);
    expect(item.detail).toMatch(/I will pay/);
    expect((await visibleItems()).some((i) => i.id === item.id)).toBe(true); // the Replies list shows it
  });

  it("a tap on 'I have a query' still pauses reminders, and is visible", async () => {
    await h.enroll("Squery");
    const { id } = await h.sendReminder("Squery");
    await setSwitch(false);
    const before = sent();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Squery"), "query", id, "I have a query")));
    expect(sent()).toBe(before);
    expect((await h.holds("Squery", "customer_query")).filter((x: J) => !x.released_at)).toHaveLength(1); // the safety pause is unchanged
    const item = await h.lastItem("Squery");
    expect(item).toMatchObject({ kind: "query", status: "pending" });
    expect((await visibleItems()).some((i) => i.id === item.id)).toBe(true);
  });

  it("'More options' sends no menu and becomes a note for a person", async () => {
    await h.enroll("Smore");
    const { id } = await h.sendReminder("Smore");
    await setSwitch(false);
    const before = sent();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Smore"), "more", id, "More options")));
    expect(sent()).toBe(before);
    expect((await h.outbound("Smore")).at(-1)).toMatchObject({ kind: "options", result: "skipped", skipped_reason: OFF });
    expect(await h.lastItem("Smore")).toMatchObject({ kind: "other", status: "pending" });
  });

  it("the same option tapped twice in a row makes one note, not two", async () => {
    await h.enroll("Srepeat");
    const { id } = await h.sendReminder("Srepeat");
    await setSwitch(false);
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Srepeat"), "pay", id, "I will pay")));
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Srepeat"), "pay", id, "I will pay"))); // a new message id, within two minutes
    expect((await h.items("Srepeat")).filter((i: J) => i.kind === "promise")).toHaveLength(1);
  });
});

describe("D82 condition 4: the STOP confirmation always goes", () => {
  it("with the switch off, a typed STOP is honoured AND confirmed", async () => {
    await h.enroll("Sstop");
    await h.sendReminder("Sstop");
    await setSwitch(false);
    const before = sent();
    await h.ok(h.hook(h.textMsg(h.phoneOf("Sstop"), "STOP")));
    expect((await h.owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await h.contactOf("Sstop")])).rows[0].whatsapp_opted_out_at).toBeTruthy();
    expect(sent()).toBe(before + 1);
    expect(h.lastText()).toBe(SERVICE_TEXT.stop_ack("m13s WhatsApp Co"));
    expect((await h.outbound("Sstop")).at(-1)).toMatchObject({ kind: "stop_ack", result: "sent" });
  });
});

describe("switching back on", () => {
  it("the next tap gets its question again", async () => {
    await h.enroll("Sback");
    const { id } = await h.sendReminder("Sback");
    await setSwitch(false);
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Sback"), "pay", id, "I will pay")));
    await setSwitch(true);
    const before = sent();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Sback"), "time", id, "Need more time")));
    expect(sent()).toBe(before + 1);
    expect(h.lastText()).toBe(SERVICE_TEXT.ask_time);
  });

  it("with the switch on, nothing about the normal flow changed (the question goes and the item collects details)", async () => {
    await h.enroll("Sdef");
    const { id } = await h.sendReminder("Sdef");
    const before = sent();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Sdef"), "pay", id, "I will pay")));
    expect(sent()).toBe(before + 1);
    expect(h.lastText()).toBe(SERVICE_TEXT.ask_pay);
    expect(await h.lastItem("Sdef")).toMatchObject({ kind: "promise", status: "collecting" });
  });
});
