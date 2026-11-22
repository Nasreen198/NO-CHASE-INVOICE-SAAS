/**
 * M1-T13: automated accessibility checks (axe-core, WCAG 2.x A/AA rules) on the Milestone 1 screens.
 * jsdom cannot measure colour contrast, so contrast is checked separately against the design tokens
 * (see milestone-01 validation report).
 */
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const me = {
  user: { id: "u1", email: "dev-admin@example.com" },
  membership: { role: "admin" as const },
  business: { id: "b1", name: "Orbit Digital (test)", time_zone: "Europe/London", home_currency: "USD" },
};
const settings = {
  name: "Orbit Digital (test)", time_zone: "Europe/London", home_currency: "USD", reply_to_email: null,
  grace_days: 3, min_gap_days: 7, claim_check_days: 5, freshness_days: 3, escalation_after: 3,
  admin_only_approval: false, sending_enabled: false,
};

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ session: {}, me, loading: false, error: null, refreshMe: vi.fn(), signOut: vi.fn() }),
}));
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  warmUp: vi.fn(async () => true),
  api: vi.fn(async (path: string) => (path === "/settings" ? settings : me)),
}));

const { Login } = await import("./Login");
const { Onboarding } = await import("./Onboarding");
const { Dashboard } = await import("./Dashboard");
const { Settings } = await import("./Settings");
const { AppShell } = await import("../components/AppShell");

async function violations(container: HTMLElement) {
  const r = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: false } }, // not measurable in jsdom
  });
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

function inShell(page: React.ReactNode) {
  return (
    <MemoryRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="*" element={page} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("M1-T13 accessibility (axe-core)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("login page has no violations", async () => {
    const { container } = render(<Login />);
    expect(await violations(container)).toEqual([]);
  });

  it("onboarding page has no violations", async () => {
    const { container } = render(<Onboarding />);
    expect(await violations(container)).toEqual([]);
  });

  it("dashboard inside the app shell has no violations", async () => {
    const { container } = render(inShell(<Dashboard />));
    expect(await violations(container)).toEqual([]);
  });

  it("settings page inside the app shell has no violations", async () => {
    const { container, findByLabelText } = render(inShell(<Settings />));
    await findByLabelText("Promise grace (days)");
    // The page has ~700 dropdown options (all time zones and currencies), so one scan takes a few seconds.
    expect(await violations(container)).toEqual([]);
  }, 30_000);
});
