/**
 * UI redesign Phase B: the title-bar tools. Ctrl+K search reads the existing list endpoints and opens what is picked;
 * the bell lists only real waiting items; the Create menu has the three existing actions. Synthetic data only.
 */
import { act, fireEvent, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 20_000 });

const me = { user: { id: "u1", email: "dev-admin@example.com" }, membership: { role: "admin" as const }, business: { id: "b1", name: "Orbit Digital (test)", time_zone: "Europe/London", home_currency: "USD" } };
const invoices = { total: 1, items: [{ id: "i-1", invoice_number: "INV-007", customer_name: "Harbor Logistics", balance_minor: "300000", currency: "USD", currency_exponent: 2, status: { label: "Overdue" } }] };
const clients = { total: 1, clients: [{ id: "c-1", name: "Harbor Logistics", email: "ap@harbor.example.com", open_invoices: 2 }] };
const needs = { items: [
  { id: "i-1", invoice_number: "INV-007", customer_name: "Harbor Logistics", next_step: "Check the payment claim", chase: { allowed: false } },
  { id: "i-2", invoice_number: "INV-008", customer_name: "Kite Studio", next_step: "Ready to chase: draft a reminder", chase: { allowed: true } },
] };
const reminders = { open: [
  { id: "r-1", customer_name: "Kite Studio", status: "draft", block_reason: null },
  { id: "r-2", customer_name: "Sakura Works", status: "blocked", block_reason: "No billing email" },
  { id: "r-3", customer_name: "Old Client", status: "approved", block_reason: null },
] };
const mail = { emails: [{ id: "m-1", customer_id: "c-1", customer_name: "Harbor Logistics", from_email: "ap@harbor.example.com", received_at: "2026-12-01 10:00:00+00" }] };

// 2026-12-08: the bell's alerts (a failed accounting sync, stale payment data); swapped per check
const books: { value: unknown } = { value: { connection: null, runs: [] } };
const navCounts: { value: unknown } = { value: { payments_stale: false } };
const chime = vi.fn(() => true);
vi.mock("../lib/sound", async (orig) => ({ ...(await orig<typeof import("../lib/sound")>()), chime: () => chime(), unlockOnFirstGesture: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ session: {}, me, loading: false, error: null, refreshMe: vi.fn(), signOut: vi.fn() }) }));
const api = vi.fn(async (path = ""): Promise<unknown> => (path.startsWith("/invoices?") ? invoices : path.startsWith("/clients/overview") ? clients
  : path === "/needs-you-today" ? needs : path === "/reminders" ? reminders : path === "/mail/new" ? mail
  : path === "/accounting/connection" ? books.value : path === "/nav-counts" ? navCounts.value : {}));
vi.mock("../lib/api", async (orig) => ({ ...(await orig<typeof import("../lib/api")>()), api: (p: string) => api(p) }));
const { CommandSearch, Notifications, CreateMenu } = await import("./HeaderTools");

function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
const shell = (el: React.ReactNode) => (
  <MemoryRouter><Routes><Route path="*" element={<>{el}<Where /></>} /></Routes></MemoryRouter>
);
async function violations(container: HTMLElement) {
  const r = await axe.run(container, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] }, rules: { "color-contrast": { enabled: false } } });
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

describe("title-bar tools", () => {
  beforeEach(() => api.mockClear());

  it("Ctrl+K opens search; typing searches invoices and clients; Enter opens the picked one", async () => {
    const view = render(shell(<CommandSearch />));
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const box = await view.findByRole("combobox", { name: "Search" });
    expect(view.getByText("Dashboard")).toBeTruthy(); // go-to pages before typing
    fireEvent.change(box, { target: { value: "harbor" } });
    await view.findByText("INV-007 · Harbor Logistics");
    expect(api).toHaveBeenCalledWith("/invoices?q=harbor&limit=6");
    expect(api).toHaveBeenCalledWith("/clients/overview?q=harbor&limit=5");
    expect(view.getByText("$3,000.00 owed · Overdue")).toBeTruthy();
    expect(await violations(view.container)).toEqual([]);
    fireEvent.keyDown(box, { key: "ArrowDown" }); // second hit: the client
    fireEvent.keyDown(box, { key: "Enter" });
    expect(view.getByTestId("where").textContent).toBe("/clients/c-1");
    expect(view.queryByRole("dialog")).toBeNull();
    view.unmount();
  });

  it("Esc closes the search", async () => {
    const view = render(shell(<CommandSearch />));
    fireEvent.click(view.getByRole("button", { name: /Search invoices/ }));
    const box = await view.findByRole("combobox");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(view.queryByRole("dialog")).toBeNull();
    view.unmount();
  });

  it("the bell counts only real waiting items and links to each", async () => {
    const view = render(shell(<Notifications />));
    // 1 to-do (plain "ready to chase" is left to Who to remind next) + 3 open reminders (an approved one still needs a person to press Send) + 1 email
    const bell = await view.findByRole("button", { name: "5 things waiting for you" });
    await act(async () => { fireEvent.click(bell); });
    expect(view.getByText("INV-007 · Check the payment claim").closest("a")?.getAttribute("href")).toBe("/invoices/i-1");
    expect(view.queryByText(/INV-008/)).toBeNull();
    expect(view.getByText("Needs fixing: No billing email").closest("a")?.getAttribute("href")).toBe("/approvals/r-2");
    expect(view.getByText("Approved: press Send").closest("a")?.getAttribute("href")).toBe("/approvals/r-3");
    expect(view.getByText("ap@harbor.example.com").closest("a")?.getAttribute("href")).toBe("/clients/c-1");
    expect(await violations(view.container)).toEqual([]);
    view.unmount();
  });

  it("the bell checks every 2 minutes and chimes once for something new, never on load or for old items", async () => {
    localStorage.clear();
    chime.mockClear();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const view = render(shell(<Notifications />));
      await view.findByRole("button", { name: "5 things waiting for you" });
      expect(chime).not.toHaveBeenCalled(); // what's there on load is only recorded
      await act(async () => { vi.advanceTimersByTime(120_000); });
      expect(chime).not.toHaveBeenCalled(); // nothing new
      reminders.open.push({ id: "r-9", customer_name: "Nova Partners", status: "draft", block_reason: null });
      await act(async () => { vi.advanceTimersByTime(120_000); });
      await view.findByRole("button", { name: "6 things waiting for you" });
      expect(chime).toHaveBeenCalledTimes(1);
      await act(async () => { vi.advanceTimersByTime(120_000); });
      expect(chime).toHaveBeenCalledTimes(1); // the same draft never chimes again
      // a tab in the background isn't checked
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      const calls = api.mock.calls.length;
      await act(async () => { vi.advanceTimersByTime(120_000); });
      expect(api.mock.calls.length).toBe(calls);
      view.unmount();
    } finally {
      reminders.open.pop();
      vi.useRealTimers();
      Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    }
  });

  it("the bell shows a failed accounting sync and stale payment data, with or without sound", async () => {
    books.value = { connection: { provider: "xero" }, runs: [{ id: "s-1", provider: "xero", status: "failed", error: "Xero said the sign-in expired" }] };
    navCounts.value = { payments_stale: true };
    try {
      const view = render(shell(<Notifications />));
      const bell = await view.findByRole("button", { name: "7 things waiting for you" });
      await act(async () => { fireEvent.click(bell); });
      expect(view.getByText("Xero sync failed").closest("a")?.getAttribute("href")).toBe("/integrations/xero");
      expect(view.getByText("Xero said the sign-in expired")).toBeTruthy();
      expect(view.getByText("Payment data isn't up to date").closest("a")?.getAttribute("href")).toBe("/payments/import");
      expect(await violations(view.container)).toEqual([]);
      view.unmount();
    } finally {
      books.value = { connection: null, runs: [] };
      navCounts.value = { payments_stale: false };
    }
  });

  it("the Create menu has the three existing actions", async () => {
    const view = render(shell(<CreateMenu />));
    fireEvent.click(view.getByRole("button", { name: /More ways/ }));
    const items = view.getAllByRole("menuitem").map((a) => [a.textContent, a.getAttribute("href")]);
    expect(items).toEqual([["New invoice", "/invoices/new"], ["Import invoices (CSV)", "/import"], ["Import payments (CSV)", "/payments/import"]]);
    expect(await violations(view.container)).toEqual([]);
    view.unmount();
  });
});
