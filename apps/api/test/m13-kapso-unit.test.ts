/** Kapso's sandbox (D88): the request we send, how its answers are read, its signature and its payloads. No network, no database. */
import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KapsoWhatsApp, MetaCloudWhatsApp, canHearReplies, parseKapsoWebhook, signBody, verifyKapsoSignature, whatsappConfigFromEnv, type OutgoingWhatsApp } from "../src/whatsapp.js";

const NUM = "597907523413541";
const list: OutgoingWhatsApp = { kind: "list", to: "+919000000001", body: "Hello", buttonLabel: "Reply options", rows: [{ id: "nc1.pay.x", title: "I will pay" }] };
const answer = (status: number, body: unknown) => vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status }));
afterEach(() => vi.restoreAllMocks());

describe("M13-K1: sending through Kapso", () => {
  it("goes to Kapso's address with Kapso's key and exactly Meta's message body", async () => {
    const f = answer(200, { messages: [{ id: "wamid.k1" }] });
    expect(await new KapsoWhatsApp("key", NUM).send(list)).toEqual({ ok: true, providerId: "wamid.k1" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`https://api.kapso.ai/meta/whatsapp/v24.0/${NUM}/messages`);
    expect(init!.headers).toMatchObject({ "X-API-Key": "key" });
    expect(init!.redirect).toBe("error");
    expect(JSON.parse(init!.body as string)).toEqual(new MetaCloudWhatsApp("", "").payloadFor(list));
  });
  it("a template is refused without a call: the sandbox has none", async () => {
    const f = answer(200, {});
    expect(await new KapsoWhatsApp("key", NUM).send({ kind: "template", to: "+919000000001", name: "t", language: "en", bodyParams: [], quickReplyPayloads: [] })).toMatchObject({ ok: false, uncertain: false });
    expect(f).not.toHaveBeenCalled();
  });
  it("a refusal is 'not sent' (Kapso's plain text and Meta's object); a server error, a timeout code or a missing id is 'not sure'", async () => {
    const send = () => new KapsoWhatsApp("key", NUM).send(list);
    answer(422, { error: "Active sandbox session required to send messages" });
    expect(await send()).toEqual({ ok: false, uncertain: false, error: "WhatsApp 422: Active sandbox session required to send messages" });
    vi.restoreAllMocks(); answer(400, { error: { code: 131047, message: "Re-engagement message" } });
    expect(await send()).toEqual({ ok: false, uncertain: false, error: "WhatsApp 400 (131047): Re-engagement message" });
    for (const status of [500, 503, 408, 200]) { vi.restoreAllMocks(); answer(status, {}); expect(await send(), String(status)).toMatchObject({ ok: false, uncertain: true }); }
    for (const status of [402, 409, 429]) { vi.restoreAllMocks(); answer(status, { error: "x" }); expect(await send(), String(status)).toMatchObject({ ok: false, uncertain: false }); }
    vi.restoreAllMocks(); answer(200, null);
    expect(await send()).toMatchObject({ ok: false, uncertain: true });
    vi.restoreAllMocks(); vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("reset"));
    expect(await send()).toMatchObject({ ok: false, uncertain: true });
  });
});

describe("M13-K2: settings", () => {
  const meta = { WHATSAPP_ACCESS_TOKEN: "tok", WHATSAPP_PHONE_NUMBER_ID: "1518667451324625", WHATSAPP_APP_SECRET: "s", WHATSAPP_VERIFY_TOKEN: "v", WHATSAPP_TEMPLATE_REMINDER: "payment_reminder" };
  const kapso = { KAPSO_API_KEY: "k", KAPSO_PHONE_NUMBER_ID: NUM, KAPSO_WEBHOOK_SECRET: "ks" };
  const cfg = (env: Record<string, string>) => whatsappConfigFromEnv((k) => env[k]);
  it("Meta stays the sender until Kapso is named, and Kapso's keys alone change nothing about sending", () => {
    expect(cfg(meta).provider?.name).toBe("meta");
    expect(cfg(meta).kapso).toBeNull();
    expect(cfg({ ...meta, ...kapso }).provider?.name).toBe("meta");
    expect(cfg({ ...meta, ...kapso }).kapso).toEqual({ webhookSecret: "ks", phoneNumberId: NUM }); // a STOP is still heard
  });
  it("named: Kapso sends and there is no template; with its key missing nothing is sent (never Meta by surprise)", () => {
    const on = cfg({ ...meta, ...kapso, WHATSAPP_PROVIDER: "Kapso" });
    expect(on.provider?.name).toBe("kapso");
    expect(on.template).toBeNull();
    expect(canHearReplies(on)).toBe(true);
    expect(cfg({ ...meta, WHATSAPP_PROVIDER: "kapso" }).provider).toBeNull();
  });
  it("a name we don't know sends nothing, even with Meta's keys there; 'meta' is Meta", () => {
    expect(cfg({ ...meta, ...kapso, WHATSAPP_PROVIDER: "kapso-sandbox" }).provider).toBeNull();
    expect(cfg({ ...meta, WHATSAPP_PROVIDER: "Meta" }).provider?.name).toBe("meta");
  });
  it("without Kapso's webhook secret a STOP could not be heard, whatever Meta's secret is", () => {
    expect(canHearReplies(cfg({ ...meta, ...kapso, KAPSO_WEBHOOK_SECRET: "", WHATSAPP_PROVIDER: "kapso" }))).toBe(false);
  });
});

describe("M13-K3: Kapso's signature", () => {
  it("accepts the bare hex of the exact body; refuses another body, another secret, nothing, and Meta's form", () => {
    const body = '{"a":1}';
    const sig = createHmac("sha256", "ks").update(body).digest("hex");
    expect(verifyKapsoSignature(body, sig, "ks")).toBe(true);
    expect(verifyKapsoSignature(body + " ", sig, "ks")).toBe(false);
    expect(verifyKapsoSignature(body, sig, "other")).toBe(false);
    expect(verifyKapsoSignature(body, undefined, "ks")).toBe(false);
    expect(verifyKapsoSignature(body, sig, null)).toBe(false);
    expect(verifyKapsoSignature(body, signBody(body, "ks"), "ks")).toBe(false);
  });
});

describe("M13-K4: Kapso's payloads", () => {
  const inbound = (over: object = {}, item: object = {}) => ({ message: { id: "wamid.1", timestamp: "1730092800", type: "text", from: "919000000001", text: { body: "Hello" }, kapso: { direction: "inbound", status: "received" }, ...over },
    conversation: { id: "c", phone_number: "919000000001", phone_number_id: NUM }, phone_number_id: NUM, ...item });
  const msg = { id: "wamid.1", phone: "+919000000001", at: 1730092800, type: "text", text: "Hello", payload: null };
  it("a text, a tap, and a batch that leaves out the sender", () => {
    expect(parseKapsoWebhook(inbound(), NUM).messages).toEqual([msg]);
    expect(parseKapsoWebhook(inbound({ type: "interactive", interactive: { type: "list_reply", list_reply: { id: "nc1.pay.x", title: "I will pay" } } }), NUM).messages[0]).toMatchObject({ type: "tap", payload: "nc1.pay.x" });
    expect(parseKapsoWebhook({ batch: true, data: [inbound({ from: undefined }), inbound({ id: "wamid.2" })] }, NUM).messages.map((m) => [m.id, m.phone])).toEqual([["wamid.1", "+919000000001"], ["wamid.2", "+919000000001"]]);
  });
  it("a report: the current status with its error, or the bare status when there is no history", () => {
    const out = (status: string, statuses?: unknown) => ({ message: { id: "wamid.9", timestamp: "5", to: "919000000001", type: "text", kapso: { direction: "outbound", status, ...(statuses ? { statuses } : {}) } }, phone_number_id: NUM });
    expect(parseKapsoWebhook(out("failed", [{ id: "wamid.9", status: "sent", timestamp: "1", recipient_id: "919000000001" },
      { id: "wamid.9", status: "failed", timestamp: "2", recipient_id: "919000000001", errors: [{ code: 131047, title: "Re-engagement message" }] }]), NUM).statuses)
      .toEqual([{ id: "wamid.9", status: "failed", recipient: "919000000001", at: 2, code: 131047, title: "Re-engagement message" }]);
    expect(parseKapsoWebhook(out("delivered"), NUM).statuses).toEqual([{ id: "wamid.9", status: "delivered", recipient: "919000000001", at: 5, code: null, title: null }]);
  });
  it("a failure report without the client's number takes it from the message or the conversation", () => {
    const failed = (to?: string) => ({ message: { id: "wamid.9", ...(to ? { to } : {}), kapso: { direction: "outbound", status: "failed", statuses: [{ id: "wamid.9", status: "failed", errors: [{ code: 1, title: "x" }] }] } },
      conversation: { phone_number: "919000000002" }, phone_number_id: NUM });
    expect(parseKapsoWebhook(failed("919000000001"), NUM).statuses[0]).toMatchObject({ recipient: "919000000001", code: 1 });
    expect(parseKapsoWebhook(failed(), NUM).statuses[0]).toMatchObject({ recipient: "919000000002", code: 1 });
  });
  it("a STOP is never dropped quietly: an empty sender, a message another app handles, and no number at all", () => {
    const stop = { text: { body: "STOP" } };
    expect(parseKapsoWebhook(inbound({ ...stop, from: "" }), NUM).messages).toMatchObject([{ phone: "+919000000001", text: "STOP" }]);
    expect(parseKapsoWebhook(inbound({ ...stop, kapso: { direction: "inbound", passive: true } }), NUM).messages).toHaveLength(1);
    const tap = { type: "interactive", text: undefined, interactive: { type: "button_reply", button_reply: { id: "nc1.stop.11111111-1111-4111-8111-111111111111", title: "Stop WhatsApp" } } };
    expect(parseKapsoWebhook(inbound({ ...tap, kapso: { direction: "inbound", passive: true } }), NUM).messages).toHaveLength(1);
    expect(parseKapsoWebhook(inbound({ ...stop, from: undefined }, { conversation: { phone_number: null } }), NUM)).toEqual({ statuses: [], messages: [], unplaced: 1 });
  });
  it("Meta's own payload, passed on unchanged, is read too", () => {
    const v = { metadata: { phone_number_id: NUM }, messages: [{ id: "wamid.1", from: "919000000001", timestamp: "1730092800", type: "text", text: { body: "Hello" } }] };
    expect(parseKapsoWebhook({ entry: [{ changes: [{ value: v }] }] }, NUM).messages).toEqual([msg]);
  });
  it("ignored: another number on the shared sandbox, an unmarked number, another app's message, our own echo as a client message, odd shapes", () => {
    const none = { statuses: [], messages: [] };
    expect(parseKapsoWebhook(inbound({}, { phone_number_id: "111111" }), NUM)).toEqual(none);
    expect(parseKapsoWebhook({ message: inbound().message }, NUM)).toEqual(none);
    expect(parseKapsoWebhook(inbound({ kapso: { direction: "inbound", passive: true } }), NUM)).toEqual(none);
    expect(parseKapsoWebhook(inbound({ kapso: { direction: "outbound", status: "sent" } }), NUM).messages).toEqual([]);
    for (const odd of [null, 1, "x", [], {}, { data: [null, 1, {}] }, { message: {} }, { message: { kapso: { direction: "inbound" } } }]) expect(parseKapsoWebhook(odd, NUM)).toEqual(none);
  });
});
