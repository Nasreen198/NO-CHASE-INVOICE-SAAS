/** D83: the staff screen places WhatsApp messages that could be for more than one company. The API is mocked; synthetic data only. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 20_000 });

const calls: Array<{ path: string; body?: unknown }> = [];
let messages: unknown[] = [];
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  api: vi.fn(async (path: string, init: { method?: string; body?: unknown } = {}) => {
    if (init.method) { calls.push({ path, body: init.body }); messages = []; return { ok: true }; }
    return path === "/ops/whatsapp-held" ? { messages } : { businesses: [], fx: null, generated_at: "2026-12-16T10:00:00Z" };
  }),
}));
window.matchMedia ??= ((q: string) => ({ matches: true, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
const { Ops } = await import("./Ops");
afterEach(() => { cleanup(); calls.length = 0; });

describe("WhatsApp messages to place", () => {
  it("needs a company before it can be given away, then posts exactly that and leaves the list", async () => {
    messages = [{ id: "m-1", phone_end: "4321", kind: "text", body: "Can you call me?", received_at: "2026-12-16T09:00:00Z", businesses: [{ id: "b-1", name: "Orbit" }, { id: "b-2", name: "Harbor" }] }];
    const { container } = render(<Ops />);
    await screen.findByText("Can you call me?");
    const give = screen.getByRole("button", { name: "Give to this company" }) as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Company"), { target: { value: "b-2" } });
    expect((await axe.run(container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] }, rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
    fireEvent.click(give);
    await screen.findByText("Nothing to place.");
    expect(calls).toEqual([{ path: "/ops/whatsapp-held/m-1", body: { action: "assign", business_id: "b-2" } }]);
  });
  it("can be discarded", async () => {
    messages = [{ id: "m-2", phone_end: "1111", kind: "other", body: null, received_at: "2026-12-16T09:00:00Z", businesses: [] }];
    render(<Ops />);
    fireEvent.click(await screen.findByRole("button", { name: /discard/ }));
    await waitFor(() => expect(calls).toEqual([{ path: "/ops/whatsapp-held/m-2", body: { action: "dismiss" } }]));
  });
});
