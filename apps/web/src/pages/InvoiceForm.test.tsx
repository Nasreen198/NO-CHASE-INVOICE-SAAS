/**
 * FlagCore (2026-12-29): the invoice form shows "Create with AI" only while the flag "ai-invoice" is on for me
 * (GET /features), and asks again while it is open. Synthetic data; the API is a stand-in.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { InvoiceForm } from "./InvoiceForm";

let features: () => unknown; // what GET /features answers; swapped per check
const asked = vi.fn();
vi.mock("../auth/AuthProvider", () => {
  const me = { user: { id: "u1", email: "dev-admin@example.com" }, membership: { role: "admin" }, business: { id: "b1", name: "Orbit Digital (test)", time_zone: "UTC", home_currency: "USD" } };
  return { useAuth: () => ({ me }) };
});
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  api: vi.fn(async (path: string) => {
    if (path === "/features") { asked(); return features(); }
    return path === "/clients" ? { clients: [] } : path === "/services" ? { services: [] }
      : { invoice_number: "NC-1", source: "created", lifecycle: "draft", customer_id: "c1", currency: "USD", currency_exponent: 2, lines: [] };
  }),
}));

const open = async (at = "/invoices/new") => {
  render(<MemoryRouter initialEntries={[at]}><Routes>
    <Route path="/invoices/new" element={<InvoiceForm />} /><Route path="/invoices/:id/edit" element={<InvoiceForm />} />
  </Routes></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); }); // the first answers
};
const nextCheck = () => act(async () => { await vi.advanceTimersByTimeAsync(5000); });
const box = () => screen.queryByRole("button", { name: /Create with AI/ });
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

describe("the flag ai-invoice on the invoice form", () => {
  beforeEach(() => { vi.useFakeTimers(); asked.mockClear(); });
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it("on: the box is there, marked with the flag's key", async () => {
    features = () => ({ ai_invoice: true });
    await open();
    expect(box()!.closest("[data-flag]")!.getAttribute("data-flag")).toBe("ai-invoice");
  });

  it("off: no box, and the rest of the form is there", async () => {
    features = () => ({ ai_invoice: false });
    await open();
    expect(box()).toBeNull();
    expect(screen.getByLabelText("Item 1: Description")).toBeInTheDocument();
  });

  it("switched off while the form is open: the box goes without a reload and typed values stay; on again: it is back", async () => {
    features = () => ({ ai_invoice: true });
    await open();
    const typed = { "Client company": "Orbit Labs", "Item 1: Description": "Website design", "Item 1: Unit price": "1500" };
    for (const [label, v] of Object.entries(typed)) fireEvent.change(screen.getByLabelText(label), { target: { value: v } });
    features = () => ({ ai_invoice: false });
    await nextCheck();
    expect(box()).toBeNull();
    for (const [label, v] of Object.entries(typed)) expect(value(label)).toBe(v);
    features = () => ({ ai_invoice: true });
    await nextCheck();
    expect(box()).toBeInTheDocument();
    for (const [label, v] of Object.entries(typed)) expect(value(label)).toBe(v);
  });

  it("a check that fails keeps the last answer", async () => {
    for (const on of [true, false]) {
      features = () => ({ ai_invoice: on });
      await open();
      features = () => { throw new ApiError(0, "network", "Can't reach the NoChase server right now."); };
      await nextCheck();
      expect(Boolean(box())).toBe(on);
      cleanup();
    }
    expect(asked).toHaveBeenCalledTimes(4);
  });

  it("an API without this route (the online Edge API): the box is there as before, and it isn't asked again", async () => {
    features = () => { throw new ApiError(404, "not_found", "Not found"); };
    await open();
    expect(box()).toBeInTheDocument();
    await nextCheck();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it("closing the form stops the checks; editing a draft has no box and never asks", async () => {
    features = () => ({ ai_invoice: true });
    await open();
    cleanup();
    await nextCheck();
    expect(asked).toHaveBeenCalledTimes(1);
    await open("/invoices/i1/edit");
    await nextCheck();
    expect(screen.getByLabelText("PO number (optional)")).toBeInTheDocument();
    expect(box()).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
