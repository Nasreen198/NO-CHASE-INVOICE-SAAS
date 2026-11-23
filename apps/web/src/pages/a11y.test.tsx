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

const outstanding = {
  today: "2026-11-23", home_currency: "USD", invoice_count: 3,
  currencies: [
    { currency: "USD", exponent: 2, total_minor: "965000", invoices: 6, buckets: {
      not_due: { total_minor: "200000", invoices: 2 }, d1_30: { total_minor: "765000", invoices: 4 }, d31_60: { total_minor: "0", invoices: 0 },
      d61_90: { total_minor: "0", invoices: 0 }, d90_plus: { total_minor: "0", invoices: 0 } } },
    { currency: "EUR", exponent: 2, total_minor: "980000", invoices: 1, buckets: {
      not_due: { total_minor: "0", invoices: 0 }, d1_30: { total_minor: "0", invoices: 0 }, d31_60: { total_minor: "0", invoices: 0 },
      d61_90: { total_minor: "0", invoices: 0 }, d90_plus: { total_minor: "980000", invoices: 1 } } },
  ],
};

const invoiceList = {
  total: 2,
  items: [
    { id: "11111111-1111-1111-1111-111111111111", invoice_number: "INV-007", customer_name: "Harbor Logistics", contact_email: "ap@harbor.example.com",
      currency: "USD", currency_exponent: 2, total_minor: "400000", paid_minor: "100000", credit_minor: "0", reversed_minor: "0", balance_minor: "300000",
      issue_date: "2026-10-01", due_date: "2026-10-31", po_number: null, lifecycle: "open" },
    { id: "22222222-2222-2222-2222-222222222222", invoice_number: "INV-016", customer_name: "Sakura Works", contact_email: null,
      currency: "JPY", currency_exponent: 0, total_minor: "125000", paid_minor: "0", credit_minor: "0", reversed_minor: "0", balance_minor: "125000",
      issue_date: "2026-10-10", due_date: "2026-11-09", po_number: null, lifecycle: "settled" },
  ],
};

vi.mock("../auth/AuthProvider", () => ({
  useAuth: () => ({ session: {}, me, loading: false, error: null, refreshMe: vi.fn(), signOut: vi.fn() }),
}));
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  warmUp: vi.fn(async () => true),
  api: vi.fn(async (path: string) => (path === "/settings" ? settings : path.startsWith("/invoices") ? invoiceList : path === "/dashboard/outstanding" ? outstanding : me)),
}));

const { Login } = await import("./Login");
const { Onboarding } = await import("./Onboarding");
const { Dashboard } = await import("./Dashboard");
const { Settings } = await import("./Settings");
const { AppShell } = await import("../components/AppShell");
const { Invoices } = await import("./Invoices");
const { Import } = await import("./Import");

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

  it("dashboard inside the app shell has no violations (with real figures)", async () => {
    const { container, findByText } = render(inShell(<Dashboard />));
    await findByText(/Also outstanding in other currencies/);
    expect(await violations(container)).toEqual([]);
  });

  it("settings page inside the app shell has no violations", async () => {
    const { container, findByLabelText } = render(inShell(<Settings />));
    await findByLabelText("Promise grace (days)");
    // The page has ~700 dropdown options (all time zones and currencies), so one scan takes a few seconds.
    expect(await violations(container)).toEqual([]);
  }, 30_000);

  it("invoices page (with rows) inside the app shell has no violations", async () => {
    const { container, findByText } = render(inShell(<Invoices />));
    await findByText("INV-007");
    expect(await violations(container)).toEqual([]);
  });

  it("import page inside the app shell has no violations", async () => {
    const { container } = render(inShell(<Import />));
    expect(await violations(container)).toEqual([]);
  });
});
