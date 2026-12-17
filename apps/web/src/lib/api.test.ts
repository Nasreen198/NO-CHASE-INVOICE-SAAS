import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./supabase", () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } } }));
const { api, clearReads } = await import("./api");

describe("reads asked for twice at the same time", () => {
  let n = 0;
  beforeEach(() => { n = 0; clearReads(); vi.stubGlobal("fetch", vi.fn(async () => { const k = ++n; await new Promise((r) => setTimeout(r, 10)); return new Response(JSON.stringify({ k })); })); });

  it("share one request, and a later read asks again", async () => {
    expect(await Promise.all([api("/nav-counts"), api("/nav-counts")])).toEqual([{ k: 1 }, { k: 1 }]);
    expect(await api("/nav-counts")).toEqual({ k: 2 });
  });
  it("a read after a change never gets the answer from before it", async () => {
    const before = api("/invoices");
    await api("/invoices", { method: "POST", body: {} });
    await before;
    expect(await api("/invoices")).toEqual({ k: 3 });
    const early = api("/tasks");
    const change = api("/tasks/1/done", { method: "POST" });
    const during = api("/tasks");
    await change;
    const after = api("/tasks");
    const [a, b, c] = await Promise.all([early, during, after]);
    expect(new Set([a, b, c].map((x) => (x as { k: number }).k)).size).toBe(3);
  });
  it("changes are never shared", async () => {
    await Promise.all([api("/x", { method: "POST" }), api("/x", { method: "POST" })]);
    expect(n).toBe(2);
  });
});
