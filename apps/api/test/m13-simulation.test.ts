/**
 * M13 simulation mode: WhatsApp on an on-screen phone, through the real NoChase logic, with nothing reaching Meta.
 * The provider here is the REAL MetaCloudWhatsApp class with a made-up token, and fetch is watched: one call to Meta fails the test.
 * TEST project only, synthetic data. No test here uses the job queue.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, words, plus, type Harness, type J } from "./m13-harness.js";
import { MetaCloudWhatsApp, SERVICE_TEXT, encodeAction } from "../src/whatsapp.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const CLIENTS = ["Mstory", "Mquery", "Mstop", "Moff", "Mwindow", "Mreal", "Mrole", "Mlimit"];
let h: Harness;
const metaCalls: string[] = [];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  h = await createHarness("m13m", CLIENTS);
  globalThis.fetch = (async (u: Parameters<typeof fetch>[0], i?: RequestInit) => {
    const url = String(u instanceof Request ? u.url : u);
    if (/facebook|whatsapp\.(com|net)/i.test(url)) { metaCalls.push(url); throw new Error("a test must never call Meta"); }
    return realFetch(u, i);
  }) as typeof fetch;
});
afterAll(async () => { globalThis.fetch = realFetch; await h?.close(); });
afterEach(async () => {
  expect(metaCalls).toEqual([]); // after EVERY test
  h.wa.provider = h.fakeWa;
  await h.call(h.admin, "PATCH", "/settings", { whatsapp_simulation: false, sending_enabled: true });
});

const set = async (body: object) => { const r = await h.call(h.admin, "PATCH", "/settings", body); expect(r.statusCode, r.body).toBe(200); };
/** Simulation on, with the real Meta class behind it, the kill switch OFF and no test phone allowed: the safest and the strictest set-up. */
const simulate = async () => { await set({ whatsapp_simulation: true, sending_enabled: false }); h.wa.provider = new MetaCloudWhatsApp("made-up-token", "1518667451324625"); };
const press = async (name: string, body: object, u = h.member) => h.call(u, "POST", "/whatsapp/simulator/messages", { contact_id: await h.contactOf(name), ...body });
const phone = async (name: string): Promise<J> => {
  const id = await h.contactOf(name);
  return (await h.call(h.viewer, "GET", "/whatsapp/simulator")).json().phones.find((p: J) => p.contact_id === id);
};
async function simReminder(name: string) {
  await h.enroll(name);
  const id = await h.draftFor(name);
  await h.approve(id);
  const s = await h.call(h.member, "POST", `/reminders/${id}/send`, {});
  expect(s.statusCode, s.body).toBe(200);
  return { id, res: s.json() as J };
}

describe("the whole story, with nothing sent to Meta", () => {
  it("reminder, 'I will pay', a date, the proposal, and a person's approval", async () => {
    const list = h.wa.allowlist; h.wa.allowlist = [];
    const limit = h.cfg.dailyLimit; h.cfg.dailyLimit = 0; // even a used-up daily limit does not stop a simulation
    try {
      await simulate();
      const { id, res } = await simReminder("Mstory");
      expect(res).toMatchObject({ status: "sent", simulated: true });
      expect(res.message).toMatch(/Nothing was sent to WhatsApp/);
      const d = (await h.owner.query("select provider, result::text, provider_message_id from deliveries where reminder_id = $1", [id])).rows;
      expect(d).toHaveLength(1);
      expect(d[0]).toMatchObject({ provider: "simulation", result: "sent" });
      expect(d[0].provider_message_id).toMatch(/^sim\./);
      const audit = (await h.owner.query("select after, reason from audit_events where entity_id = $1 and action = 'reminder_sent'", [id])).rows[0];
      expect(audit.after.simulated).toBe(true);
      expect(audit.reason).toMatch(/Simulation/);

      let p = await phone("Mstory");
      expect(p.messages).toHaveLength(1);
      expect(p.messages[0].body).toBe((await h.reminder(id)).body); // exactly the approved words
      expect(p.messages[0].options.map((o: J) => o.title)).toEqual(["I will pay", "Need more time", "I have a query", "More options"]);

      const tap = await press("Mstory", { option: encodeAction("pay", id) });
      expect(tap.statusCode, tap.body).toBe(200);
      const date = plus(h.today, 5);
      expect((await press("Mstory", { text: words(date) })).json().result).toBe("proposed");
      p = await phone("Mstory");
      expect(p.messages.map((m: J) => [m.direction, m.body])).toEqual([
        ["to_client", p.messages[0].body], ["from_client", "I will pay"], ["to_client", SERVICE_TEXT.ask_pay],
        ["from_client", words(date)], ["to_client", SERVICE_TEXT.ack("m13m WhatsApp Co")]]);
      const item = await h.lastItem("Mstory");
      expect(item).toMatchObject({ kind: "promise", status: "pending", proposed_date: date });
      const ok = await h.call(h.member, "POST", `/whatsapp/items/${item.id}/approve`, {});
      expect(ok.statusCode, ok.body).toBe(200);
      expect(await h.lastItem("Mstory")).toMatchObject({ status: "approved" });
      // a second send of the same reminder does nothing
      expect((await h.call(h.member, "POST", `/reminders/${id}/send`, {})).json().message).toMatch(/Already sent/);
      expect((await phone("Mstory")).messages).toHaveLength(5);
    } finally { h.wa.allowlist = list; h.cfg.dailyLimit = limit; }
  });

  it("'I have a query' pauses reminders, as for a real tap, and the actor in the audit is the person who pressed it", async () => {
    await simulate();
    const { id } = await simReminder("Mquery");
    expect((await press("Mquery", { option: encodeAction("query", id) })).statusCode).toBe(200);
    expect((await h.holds("Mquery", "customer_query")).filter((x: J) => !x.released_at)).toHaveLength(1);
    const a = (await h.owner.query("select actor from audit_events where entity = 'whatsapp_reply' and action = 'whatsapp_reply_received' and entity_id = $1", [(await h.lastItem("Mquery")).id])).rows[0];
    expect(a.actor).toBe(h.member.id);
  });

  it("More options, then Stop: the menu appears, the contact is opted out and the confirmation shows", async () => {
    await simulate();
    const { id } = await simReminder("Mstop");
    await press("Mstop", { option: encodeAction("more", id) });
    expect((await phone("Mstop")).messages.at(-1).options.map((o: J) => o.title)).toEqual(["Already paid", "Stop WhatsApp"]);
    expect((await press("Mstop", { option: encodeAction("stop", id) })).json().result).toBe("stopped");
    const p = await phone("Mstop");
    expect(p.opted_out).toBe(true);
    expect(p.messages.at(-1).body).toBe(SERVICE_TEXT.stop_ack("m13m WhatsApp Co"));
  });
});

describe("simulated and real never mix", () => {
  it("with the mode off the simulator refuses, and a reminder goes to the real provider again with every gate back", async () => {
    await h.enroll("Moff");
    const r = await press("Moff", { text: "hello" });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe("simulation_off");
    await set({ sending_enabled: false });
    const id = await h.draftFor("Moff");
    await h.approve(id);
    expect((await h.call(h.member, "POST", `/reminders/${id}/send`, {})).json().message).toMatch(/Sending is switched off/);
    await set({ sending_enabled: true });
    const before = h.fakeWa.sent.length;
    const s = (await h.call(h.member, "POST", `/reminders/${id}/send`, {})).json();
    expect(s.status).toBe("sent");
    expect(s.simulated).toBeUndefined();
    expect((await h.owner.query("select provider from deliveries where reminder_id = $1", [id])).rows).toEqual([{ provider: "fake" }]);
    expect(h.fakeWa.sent.length).toBe(before + 1);
    expect((await phone("Moff")).messages).toEqual([]);
  });

  it("a simulated client message does not open the real 24-hour window: the next real reminder needs the template", async () => {
    await simulate();
    await h.enroll("Mwindow");
    expect((await press("Mwindow", { text: "hello" })).statusCode).toBe(200);
    const open = async () => (await h.owner.query("select private.whatsapp_window_open($1, $2) as o", [h.biz, h.phoneOf("Mwindow")])).rows[0].o;
    expect(await open()).toBe(true);
    h.wa.provider = h.fakeWa;
    await set({ whatsapp_simulation: false, sending_enabled: true });
    expect(await open()).toBe(false);
    const { message } = await h.sendReminder("Mwindow");
    expect((message as J).kind).toBe("template");
  });

  it("a real message while the mode is on is recorded for a person, and nothing is answered to Meta", async () => {
    const { id } = await (async () => { await h.enroll("Mreal"); return h.sendReminder("Mreal"); })();
    await simulate();
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Mreal"), "pay", id, "I will pay")));
    expect((await h.outbound("Mreal")).at(-1)).toMatchObject({ kind: "ask_details", result: "skipped", skipped_reason: "Simulation mode is on: nothing is sent to WhatsApp" });
    expect((await phone("Mreal")).messages).toEqual([]); // the real client's words are not put on the on-screen phone
    // and a simulated text does not answer the real client's open question
    await press("Mreal", { text: words(plus(h.today, 3)) });
    expect((await h.items("Mreal")).find((i: J) => i.kind === "promise").proposed_date).toBeNull();
    // a real STOP still works while the mode is on
    await h.ok(h.hook(h.textMsg(h.phoneOf("Mreal"), "STOP")));
    expect((await phone("Mreal")).opted_out).toBe(true);
  });

  it("a simulated reminder never routes a real message from that number", async () => {
    const r = (await h.owner.query(
      "select private.whatsapp_route(d.recipient, r.id) ->> 'reminder_id' as rid from deliveries d join reminders r on r.id = d.reminder_id where d.business_id = $1 and d.provider = 'simulation'", [h.biz])).rows;
    expect(r.length).toBeGreaterThan(0);
    for (const x of r) expect(x.rid).toBeNull();
  });
});

describe("the daily limit for real messages is unchanged", () => {
  it("a simulated send is not counted, and a real one is still stopped at the limit", async () => {
    const src = (await h.owner.query("select prosrc from pg_proc where proname = 'messages_sent_today'")).rows[0].prosrc as string;
    expect(src.match(/provider <> 'simulation'/g)).toHaveLength(3); // reminders, replies and invoice sends (M15); other test runs send too, so the number itself can't be compared
    await h.enroll("Mlimit");
    const id = await h.draftFor("Mlimit");
    await h.approve(id);
    const limit = h.cfg.dailyLimit; h.cfg.dailyLimit = 0;
    try { expect((await h.call(h.member, "POST", `/reminders/${id}/send`, {})).json().message).toMatch(/Waiting for quota/); }
    finally { h.cfg.dailyLimit = limit; }
  });
});

describe("who may do what", () => {
  it("only an Admin switches the mode; it is off by default, audited, and shown in the status", async () => {
    expect((await h.call(h.viewer, "GET", "/settings")).json().whatsapp_simulation).toBe(false);
    for (const u of [h.member, h.viewer]) expect((await h.call(u, "PATCH", "/settings", { whatsapp_simulation: true })).statusCode).toBe(403);
    await set({ whatsapp_simulation: true });
    expect((await h.call(h.viewer, "GET", "/whatsapp/status")).json().simulation).toBe(true);
    const a = (await h.owner.query("select after from audit_events where business_id = $1 and entity = 'settings' order by id desc limit 1", [h.biz])).rows[0];
    expect(a.after).toMatchObject({ whatsapp_simulation: true });
  });

  it("a Viewer can look but not press; another business can't reach our contact or see our phone", async () => {
    await simulate();
    await h.enroll("Mrole");
    expect((await press("Mrole", { text: "hi" }, h.viewer)).statusCode).toBe(403);
    await h.call(h.outsider, "PATCH", "/settings", { whatsapp_simulation: true });
    expect((await press("Mrole", { text: "STOP" }, h.outsider)).statusCode).toBe(404);
    expect((await h.call(h.outsider, "GET", "/whatsapp/simulator")).json().phones).toEqual([]);
    expect((await phone("Mrole")).opted_out).toBe(false);
  });

  it("only a button on the screen can be pressed, and exactly one of text or option is accepted", async () => {
    await simulate();
    await h.enroll("Mrole");
    const bad = [{}, { text: "a", option: "b" }, { option: encodeAction("stop", "00000000-0000-4000-8000-000000000000") }, { text: "\u0000" }, { text: "x".repeat(1001) }, { text: 5 }];
    for (const b of bad) expect((await press("Mrole", b)).statusCode, JSON.stringify(b)).toBe(400);
  });
});
