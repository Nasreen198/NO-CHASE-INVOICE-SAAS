/**
 * The API also runs on the Supabase Edge runtime (Deno), where Node's `Buffer` is NOT a global. A file that uses it without
 * importing it passes every Node test and then crashes live (M13-42: the WhatsApp handshake and signature check answered 500).
 * No database, no network.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { signBody, verifySignature } from "../src/whatsapp.js";

const SRC = resolve(import.meta.dirname, "../src");

describe("M13-42: no source file relies on Node's global Buffer", () => {
  it("every file that uses Buffer imports it from node:buffer", () => {
    const bad = readdirSync(SRC).filter((f) => f.endsWith(".ts")).filter((f) => {
      const code = readFileSync(resolve(SRC, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      return /\bBuffer\s*\./.test(code) && !/import\s*\{[^}]*\bBuffer\b[^}]*\}\s*from\s*"node:buffer"/.test(code);
    });
    expect(bad).toEqual([]);
  });

  const saved = globalThis.Buffer;
  afterEach(() => { globalThis.Buffer = saved; });
  it("the webhook signature check works when Buffer is not a global, as on the live server", () => {
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    const good = signBody(body, "test-secret");
    // @ts-expect-error simulating the Edge runtime
    delete globalThis.Buffer;
    const right = verifySignature(body, good, "test-secret");
    const wrong = verifySignature(body, `sha256=${"0".repeat(64)}`, "test-secret");
    globalThis.Buffer = saved;
    expect(right).toBe(true);
    expect(wrong).toBe(false);
  });
});
