/**
 * Kapso's sandbox from end to end (D88): the real KapsoWhatsApp class with its address answered by this file, so nothing
 * leaves the computer. TEST project only, synthetic data.
 */
import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { KapsoWhatsApp, encodeAction, signBody } from "../src/whatsapp.js";
import { SECRET, createHarness, type Harness, type J } from "./m13-harness.js";

const NUM = "597907523413541", KSECRET = "kapso-test-webhook-secret";
let h: Harness;
const calls: J[] = [];
let refuse: string | null = null;
const tag = Math.random().toString(36).slice(2, 8);

const hook = (body: unknown, o: { header?: string; url?: string; sig?: string } = {}) => {
  const raw = JSON.stringify(body);
  return h.app.inject({ method: "POST", url: o.url ?? "/webhooks/whatsapp/kapso", payload: raw,
    headers: { "content-type": "application/json", [o.header ?? "x-webhook-signature"]: o.sig ?? createHmac("sha256", KSECRET).update(raw).digest("hex") } });
};
let n = 0;
const from = (name: string, message: object, number = NUM) => ({ message: { id: `wamid.kin-${tag}-${++n}`, timestamp: String(Math.floor(Date.now() / 1000)), from: h.phoneOf(name).slice(1), kapso: { direction: "inbound", status: "received" }, ...message },
  conversation: { phone_number: h.phoneOf(name).slice(1), phone_number_id: number }, phone_number_id: number });
const text = (name: string, body: string, number?: string) => from(name, { type: "text", text: { body } }, number);
const send = async (id: string) => (await h.call(h.member, "POST", `/reminders/${id}/send`, {})).json() as J;
const delivery = async (id: string) => (await h.owner.query("select provider, result::text, error, delivery_status, delivery_error_code, provider_message_id from deliveries where reminder_id = $1", [id])).rows as J[];
const ready = async (name: string) => { await h.enroll(name); const id = await h.draftFor(name); await h.approve(id); return id; };

beforeAll(async () => {
  h = await createHarness("kapso", ["Kfresh", "Kstory", "Kstop", "Kout", "Krefuse", "Kother"]);
  h.wa.provider = new KapsoWhatsApp("test-key", NUM);
  h.wa.kapso = { webhookSecret: KSECRET, phoneNumberId: NUM };
  h.wa.template = null;
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("graph.facebook.com")) throw new Error("Meta must not be called");
    if (!url.startsWith("https://api.kapso.ai/")) return real(input, init);
    if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: 422 });
    calls.push(JSON.parse(init!.body as string));
    return new Response(JSON.stringify({ messages: [{ id: `wamid.kout-${tag}-${calls.length}` }] }), { status: 200 });
  });
}, 120_000);
afterAll(async () => { vi.restoreAllMocks(); await h.close(); });

describe("M13-K5: Kapso end to end", { timeout: 120_000 }, () => {
  it("a tester who has not written first: the approved reminder waits, and says what to do", async () => {
    const id = await ready("Kfresh");
    const s = await send(id);
    expect(s).toMatchObject({ status: "queued" });
    expect(s.message).toMatch(/ask the tester to send it a message/);
    expect(calls).toHaveLength(0);
    expect(await delivery(id)).toHaveLength(0);
  });

  it("the tester writes, the reminder goes with its four choices, the report and the tap come back", async () => {
    const id = await ready("Kstory");
    expect((await hook(text("Kstory", "hi"))).statusCode).toBe(200);
    const before = calls.length;
    expect(await send(id)).toMatchObject({ status: "sent" });
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)).toMatchObject({ to: h.phoneOf("Kstory").slice(1), type: "interactive", interactive: { type: "list" } });
    expect(calls.at(-1).interactive.action.sections[0].rows).toHaveLength(4);
    const [d] = await delivery(id);
    expect(d).toMatchObject({ provider: "kapso", result: "sent" });
    const report = { message: { id: d.provider_message_id, timestamp: "1", to: h.phoneOf("Kstory").slice(1), type: "interactive", kapso: { direction: "outbound", status: "delivered" } }, phone_number_id: NUM };
    expect((await hook(report)).statusCode).toBe(200);
    expect((await delivery(id))[0]).toMatchObject({ delivery_status: "delivered" });

    const tap = from("Kstory", { type: "interactive", interactive: { type: "list_reply", list_reply: { id: encodeAction("pay", id), title: "I will pay" } } });
    expect((await hook(tap)).statusCode).toBe(200);
    expect(await h.lastItem("Kstory")).toMatchObject({ kind: "promise" });
    const count = (await h.items("Kstory")).length, sent = calls.length;
    expect((await hook(tap)).statusCode).toBe(200); // Kapso repeats a call it got no answer to
    expect(await h.items("Kstory")).toHaveLength(count);
    expect(calls).toHaveLength(sent);
  });

  it("STOP through Kapso switches WhatsApp off at once and is confirmed through Kapso", async () => {
    await h.enroll("Kstop");
    expect((await hook(text("Kstop", "STOP"))).statusCode).toBe(200);
    expect(await h.outbound("Kstop")).toEqual([expect.objectContaining({ kind: "stop_ack", result: "sent" })]);
    const c = (await h.owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await h.contactOf("Kstop")])).rows[0];
    expect(c.whatsapp_opted_out_at).not.toBeNull();
  });

  it("the same gates as Meta: the test-phone list, the kill switch, and being able to hear a STOP", async () => {
    const id = await ready("Kout");
    await hook(text("Kout", "hi"));
    const before = calls.length;
    const k = h.wa.kapso; h.wa.kapso = null;
    expect((await send(id)).status).toBe("queued");
    h.wa.kapso = k;
    await h.call(h.admin, "PATCH", "/settings", { sending_enabled: false });
    expect((await send(id)).message).toMatch(/switched off/);
    await h.call(h.admin, "PATCH", "/settings", { sending_enabled: true });
    const list = h.wa.allowlist; h.wa.allowlist = list.filter((p) => p !== h.phoneOf("Kout"));
    expect((await send(id)).status).toBe("blocked");
    h.wa.allowlist = list;
    expect(calls).toHaveLength(before);
  });

  it("a phone that has not joined the sandbox: Kapso's reason is shown in Settings and the reminder is not counted as sent", async () => {
    const id = await ready("Krefuse");
    await hook(text("Krefuse", "hi"));
    refuse = "Active sandbox session required to send messages";
    try { await send(id); } finally { refuse = null; }
    expect((await delivery(id))[0]).toMatchObject({ result: "failed", error: expect.stringMatching(/Active sandbox session required/) });
    expect((await h.reminder(id)).block_reason).toMatch(/^Not sent: WhatsApp refused it/);
    expect((await h.call(h.admin, "GET", "/whatsapp/status")).json().last_error.title).toMatch(/Active sandbox session required/); // an Admin can read why
  });

  it("refused or ignored: no signature, Meta's signature, Kapso's signature at Meta's address, another sandbox number", async () => {
    await h.enroll("Kother");
    const body = text("Kother", "STOP");
    expect((await hook(body, { sig: "0".repeat(64) })).statusCode).toBe(401);
    expect((await hook(body, { header: "x-hub-signature-256", sig: signBody(JSON.stringify(body), SECRET) })).statusCode).toBe(401);
    expect((await hook(body, { url: "/webhooks/whatsapp" })).statusCode).toBe(401);
    expect((await hook(text("Kother", "STOP", "1111111"))).json()).toMatchObject({ messages: 0 });
    const c = (await h.owner.query("select whatsapp_opted_out_at from contacts where id = $1", [await h.contactOf("Kother")])).rows[0];
    expect(c.whatsapp_opted_out_at).toBeNull();
  });

  it("the Settings tile says Kapso, replies ready, no template", async () => {
    expect((await h.call(h.admin, "GET", "/whatsapp/status")).json()).toMatchObject({ provider: "kapso", webhook_ready: true, template_set: false });
  });
});
