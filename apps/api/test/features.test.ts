/**
 * FlagCore (2026-12-29): the flag "ai-invoice" decides who has "Create with AI". GET /features tells the invoice form, and
 * POST /ai/invoice-draft refuses when it is off. No database, no FlagCore and no AI service: all three are stand-ins.
 */
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { FakeAi } from "../src/ai.js";
import { buildApp, type AppDeps } from "../src/app.js";
import type { Db } from "../src/db.js";
import { unauthorized } from "../src/errors.js";

/** Answers the few queries of these two routes: everyone is the Admin of one business with AI help left today. */
const query = async (sql: string) => ({
  rows: /from public\.memberships/.test(sql) ? [{ business_id: "b1", role: "admin" }]
    : /from public\.businesses/.test(sql) ? [{ today: "2026-12-29", home_currency: "USD" }]
    : /ai_take_slot/.test(sql) ? [{ ok: true, reason: null, business_limit: 50, call_id: "call-1" }] : [],
});
const db = { connect: async () => ({ query, on() {}, removeListener() {}, release() {} }) } as unknown as Db;

let app: FastifyInstance;
let ai: FakeAi;
const start = async (flags?: AppDeps["flags"]) => {
  ai = new FakeAi(() => JSON.stringify({ client_name: "Acme Studio" }));
  // the stand-in sign-in: the token is the user's ID
  const verify: AppDeps["verify"] = async (req) => {
    const id = req.headers.authorization?.replace("Bearer ", "");
    if (!id) throw unauthorized();
    return { id, claims: { sub: id } };
  };
  app = await buildApp({ db, verify, corsOrigins: [], ai: { provider: ai }, flags });
};
const features = (user: string) => app.inject({ url: "/features", headers: { authorization: `Bearer ${user}` } });
const draft = (user: string) => app.inject({ method: "POST", url: "/ai/invoice-draft", headers: { authorization: `Bearer ${user}` }, payload: { text: "Bill Acme Studio for design" } });
afterEach(async () => { await app?.close(); });

describe("the flag ai-invoice", () => {
  it("without FlagCore the feature is on, as before", async () => {
    await start();
    expect((await features("user-1")).json()).toEqual({ ai_invoice: true });
    expect((await draft("user-1")).json()).toMatchObject({ available: true, fields: { client_name: "Acme Studio" } });
  });

  it("on: the form may show the box and the AI answers; asked with the user's ID and the fallback off", async () => {
    const isEnabled = vi.fn(async () => true);
    await start({ isEnabled });
    expect((await features("user-1")).json()).toEqual({ ai_invoice: true });
    expect((await draft("user-1")).json()).toMatchObject({ available: true });
    expect(isEnabled.mock.calls).toEqual([["ai-invoice", "user-1", false], ["ai-invoice", "user-1", false]]);
  });

  it("off: the box is hidden, and a direct call is refused politely before anything reaches the AI", async () => {
    await start({ isEnabled: async () => false });
    expect((await features("user-1")).json()).toEqual({ ai_invoice: false });
    const r = await draft("user-1");
    expect(r.statusCode).toBe(403);
    expect(r.json()).toEqual({ code: "feature_off", message: "Create with AI is switched off right now. Fill in the invoice yourself; everything else works as usual.", details: null });
    expect(ai.calls).toEqual([]);
  });

  it("each user gets their own answer: on for one user, off for another", async () => {
    await start({ isEnabled: async (_key, user) => user === "user-1" });
    expect((await features("user-1")).json()).toEqual({ ai_invoice: true });
    expect((await features("user-2")).json()).toEqual({ ai_invoice: false });
    expect((await draft("user-1")).statusCode).toBe(200);
    expect((await draft("user-2")).statusCode).toBe(403);
  });

  it("tells the web app who is in a running test, and nobody else gets the header", async () => {
    const testHeaders = vi.fn(async (user: string): Promise<Record<string, string>> => user === "user-1" ? { "flagcore-test": "pass" } : {});
    await start({ isEnabled: async () => true, testHeaders });
    const [first, second] = [await features("user-1"), await features("user-2")];
    expect([first.headers["flagcore-test"], second.headers["flagcore-test"], first.json()]).toEqual(["pass", undefined, { ai_invoice: true }]);
    expect(testHeaders.mock.calls).toEqual([["user-1", ["ai-invoice"]], ["user-2", ["ai-invoice"]]]);
  });

  it("asks for sign-in", async () => {
    await start({ isEnabled: async () => true });
    expect((await app.inject({ url: "/features" })).statusCode).toBe(401);
  });

  it("only the two entry points load the SDK: server.ts from npm's folder, the Edge Function from its own copy", () => {
    const src = resolve(import.meta.dirname, "../src");
    const loads = (f: string) => /from "flagcore-sdk"/.test(readFileSync(resolve(src, f), "utf8"));
    expect(readdirSync(src).filter(loads)).toEqual(["server.ts"]);
    const edge = readFileSync(resolve(src, "../../../supabase/functions/api/index.ts"), "utf8");
    expect(edge).toContain('from "./_app/flagcore-sdk/index.js"');
    expect(edge).toMatch(/sdkKey && baseUrl \? createFlagCoreClient\(\{ sdkKey, baseUrl, shareUserIds: true \}\) : undefined/);
  });
});
