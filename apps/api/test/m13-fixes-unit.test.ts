/**
 * M13 audit-fix unit tests (no database, no network): the regression tests for V13-08 (unsafe characters in a client's text)
 * and V13-24 (the debug flag). validation-report.md, "Fix verification".
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanText, m13Debug, parseWebhook } from "../src/whatsapp.js";

const wrap = (value: unknown) => ({ entry: [{ changes: [{ value }] }] });
const textOf = (body: string) => parseWebhook(wrap({ messages: [{ id: "w1", from: "919876543210", type: "text", text: { body } }] })).messages[0]!.text;

describe("V13-08: client text is made safe to store, and never throws", () => {
  it("a NUL character (which Postgres refuses) is removed from a typed message", () => {
    expect(textOf("I will pay on 20 December\u0000 ref A1")).toBe("I will pay on 20 December ref A1");
    expect(textOf("\u0000\u0000a\u0000b\u0000")).toBe("ab");
  });
  it("other control characters go, but new lines, carriage returns and tabs stay", () => {
    expect(textOf("a\u0001b\u0008c\u000Bd\u000Ce\u001Ff\u007Fg")).toBe("abcdefg");
    expect(textOf("line one\nline two\r\n\tthree")).toBe("line one\nline two\r\n\tthree");
  });
  it("words in any language, accents and emoji are left exactly as written", () => {
    for (const t of ["शुक्रवार को भुगतान करूँगा", "سأدفع يوم الخميس", "Zahlung am 20. Dezember, danke ü", "paid \u{1F600}\u{1F44D} ok", "付款日期 12月20日"]) expect(textOf(t)).toBe(t);
  });
  it("a lone half of a surrogate pair (not valid text) becomes the replacement character; a real pair is untouched", () => {
    expect(textOf("a\uD800b")).toBe("a�b");
    expect(textOf("a\uDC00b")).toBe("a�b");
    expect(textOf("ok \u{1F600}")).toBe("ok \u{1F600}");
  });
  it("a message of nothing but unsafe characters is an empty message (no text), not a crash", () => {
    expect(textOf("\u0000\u0001")).toBeNull();
    expect(parseWebhook(wrap({ messages: [{ id: "w2", from: "919876543210", type: "text", text: { body: "\u0000" } }] })).messages).toHaveLength(1);
  });
  it("the length cap never leaves half a pair behind", () => {
    const cut = textOf("x".repeat(4095) + "\u{1F600}")!; // the cap falls in the middle of the emoji
    expect(cut.length).toBe(4096);
    expect(cut.endsWith("�")).toBe(true);
    expect(/[\uD800-\uDBFF]$/.test(cut)).toBe(false);
  });
  it("button titles, ids and the error title of a status are cleaned too", () => {
    const tap = parseWebhook(wrap({ messages: [{ id: "w\u00003", from: "919876543210", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "nc1.pay.x", title: "I will\u0000 pay" } } }] })).messages[0]!;
    expect(tap).toMatchObject({ id: "w3", text: "I will pay", payload: "nc1.pay.x" });
    const st = parseWebhook(wrap({ statuses: [{ id: "wamid.s\u00001", status: "failed", recipient_id: "919876543210", errors: [{ code: 131031, title: "Account\u0000 locked" }] }] })).statuses[0]!;
    expect(st).toMatchObject({ id: "wamid.s1", code: 131031, title: "Account locked" });
  });
  it("cleanText on its own", () => {
    expect(cleanText("a\u0000b")).toBe("ab");
    expect(cleanText("")).toBe("");
  });
});

describe("V13-24: the M13 debug printout is off unless set to exactly 1, and never in production", () => {
  const saved = { d: process.env.M13_DEBUG, n: process.env.NODE_ENV };
  afterEach(() => {
    if (saved.d === undefined) delete process.env.M13_DEBUG; else process.env.M13_DEBUG = saved.d;
    if (saved.n === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.n;
  });
  it("unset, 0, false, empty, true and yes are all OFF (before, any non-empty value turned it on)", () => {
    delete process.env.M13_DEBUG;
    expect(m13Debug()).toBe(false);
    for (const v of ["0", "false", "", "true", "yes", "on", " 1"]) { process.env.M13_DEBUG = v; expect(m13Debug(), `M13_DEBUG=${JSON.stringify(v)}`).toBe(false); }
  });
  it("exactly 1 turns it on outside production, and production refuses it", () => {
    process.env.M13_DEBUG = "1";
    process.env.NODE_ENV = "test";
    expect(m13Debug()).toBe(true);
    delete process.env.NODE_ENV;
    expect(m13Debug()).toBe(true);
    process.env.NODE_ENV = "production";
    expect(m13Debug()).toBe(false);
  });
});
