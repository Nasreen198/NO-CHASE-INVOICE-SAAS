/**
 * M13 web tests (test.md M13-W01..W03): the WhatsApp contact card, the replies waiting for a person, the Settings tile and the
 * draft options. The API is mocked; no network. Accessibility is checked with axe-core. Synthetic data only.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.setConfig({ testTimeout: 20_000 });

const me = { user: { id: "u1", email: "dev-admin@example.com" }, membership: { role: "admin" as const }, business: { id: "b1", name: "Orbit Digital (test)", time_zone: "UTC", home_currency: "USD" } };
const role = { value: "admin" as "admin" | "member" | "viewer" };
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ session: {}, me: { ...me, membership: { role: role.value } }, loading: false, error: null, refreshMe: vi.fn(), signOut: vi.fn() }) }));

type Call = { path: string; method: string; body?: unknown };
const calls: Call[] = [];
const inv = { id: "inv-1", number: "INV-007", currency: "USD", balance_minor: "30000", exponent: 2, due_date: "2026-11-01" };
const base = { proposed_date: null, date_sure: false, detail: null, reference: null, created_at: "2026-12-10T10:00:00Z", decided_at: null, decision_note: null, resumed_at: null,
  customer_id: "c-1", customer_name: "Harbor Logistics", invoices: [inv], pause_active: false, check_date: null, status: "pending" as const };
const itemsList = { value: [] as unknown[] };
const waStatus = { value: {} as unknown };
vi.mock("../lib/api", async (orig) => ({
  ...(await orig<typeof import("../lib/api")>()),
  api: vi.fn(async (path: string, init: { method?: string; body?: unknown } = {}) => {
    calls.push({ path, method: init.method ?? "GET", body: init.body });
    if (path === "/whatsapp/items") return { items: itemsList.value };
    if (path === "/whatsapp/status") return waStatus.value;
    if (path.startsWith("/clients/")) return { invoices: [{ id: "inv-2", invoice_number: "INV-009", lifecycle: "open" }, { id: "inv-3", invoice_number: "INV-010", lifecycle: "settled" }] };
    return {};
  }),
}));
const { WhatsAppContact, WhatsAppReplies, WhatsAppTile, WhatsAppOptionsPreview, ChannelPill } = await import("./WhatsApp");

const violations = async (el: HTMLElement) => (await axe.run(el, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] }, rules: { "color-contrast": { enabled: false } } })).violations;
const shell = (el: React.ReactNode) => render(<MemoryRouter>{el}</MemoryRouter>);
const posted = (suffix: string) => calls.find((c) => c.method !== "GET" && c.path.endsWith(suffix));
beforeEach(() => { calls.length = 0; role.value = "admin"; itemsList.value = []; });
afterEach(() => cleanup()); // each test starts from an empty page

describe("M13-W01: the contact's WhatsApp card", () => {
  const contact = { id: "k-1", phone_e164: "+919876543210", is_billing: true, preferred_channel: "email" };
  it("no opt-in yet: Record opt-in asks where and what they agreed to, then posts exactly that", async () => {
    const onChanged = vi.fn();
    const { container } = shell(<WhatsAppContact c={contact} canWrite onChanged={onChanged} />);
    expect(screen.getByText("No WhatsApp opt-in recorded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Record WhatsApp opt-in" }));
    const record = screen.getByRole("button", { name: "Record opt-in" }) as HTMLButtonElement;
    expect(record.disabled).toBe(true); // the wording is required
    fireEvent.change(screen.getByLabelText(/What they agreed to/), { target: { value: "I agree to payment reminders on WhatsApp" } });
    fireEvent.change(screen.getByLabelText("Where did they agree?"), { target: { value: "email" } });
    expect(await violations(container)).toEqual([]);
    fireEvent.click(record);
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(posted("/whatsapp")).toMatchObject({ method: "PATCH", path: "/contacts/k-1/whatsapp", body: { action: "opt_in", source: "email", wording: "I agree to payment reminders on WhatsApp" } });
  });

  it("opted in: shows the evidence, lets a person choose how reminders go, and withdraw", async () => {
    const c = { ...contact, whatsapp_opt_in_at: "2026-12-01T00:00:00Z", whatsapp_opt_in_source: "form", whatsapp_opt_in_wording: "Yes to WhatsApp" };
    const { container } = shell(<WhatsAppContact c={c} canWrite onChanged={vi.fn()} />);
    expect(screen.getByText("Agreed to WhatsApp")).toBeTruthy();
    expect(screen.getByText(/Yes to WhatsApp/)).toBeTruthy();
    const email = screen.getByRole("button", { name: "Email" });
    const wa = screen.getByRole("button", { name: "WhatsApp" });
    expect(email.getAttribute("aria-pressed")).toBe("true");
    expect(wa.getAttribute("aria-pressed")).toBe("false");
    expect(await violations(container)).toEqual([]);
    fireEvent.click(wa);
    await waitFor(() => expect(posted("/whatsapp")?.body).toEqual({ action: "remind_by", channel: "whatsapp" }));
    fireEvent.click(screen.getByRole("button", { name: "Withdraw WhatsApp" }));
    await waitFor(() => expect(calls.filter((x) => x.method === "PATCH")).toHaveLength(2));
    expect(calls.filter((x) => x.method === "PATCH")[1]!.body).toEqual({ action: "withdraw" });
  });

  it("the client sent STOP: WhatsApp is off, nothing can switch it on, and email is said to be separate", () => {
    const c = { ...contact, whatsapp_opt_in_at: "2026-12-01T00:00:00Z", whatsapp_opted_out_at: "2026-12-05T00:00:00Z", whatsapp_opted_out_source: "customer_stop" };
    shell(<WhatsAppContact c={c} canWrite onChanged={vi.fn()} />);
    expect(screen.getByText("WhatsApp off")).toBeTruthy();
    expect(screen.getByText(/The client sent STOP/)).toBeTruthy();
    expect(screen.getByText(/Email is separate/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Record WhatsApp opt-in|Withdraw WhatsApp/ })).toBeNull();
  });

  it("no phone: it says so, and offers nothing to record; a viewer sees the status only", () => {
    const { rerender } = shell(<WhatsAppContact c={{ ...contact, phone_e164: null }} canWrite onChanged={vi.fn()} />);
    expect(screen.getByText(/No phone number on this contact/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Record WhatsApp opt-in" })).toBeNull();
    rerender(<MemoryRouter><WhatsAppContact c={contact} canWrite={false} onChanged={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "Record WhatsApp opt-in" })).toBeNull();
  });
});

describe("M13-W04: the phone number's country code", () => {
  const none = { id: "k-1", phone_e164: null, is_billing: true, preferred_channel: "email" };
  const open = (c: Parameters<typeof WhatsAppContact>[0]["c"], button: string) => {
    const r = shell(<WhatsAppContact c={c} canWrite onChanged={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    return { ...r, code: screen.getByLabelText("Country code") as HTMLSelectElement, number: screen.getByLabelText("Phone number") as HTMLInputElement, save: screen.getByRole("button", { name: "Save number" }) as HTMLButtonElement };
  };
  it("starts at the business's country, shows the full number, and saves it with the chosen code", async () => {
    const { container, code, number, save } = open(none, "Add phone number");
    expect(code.value).toBe("US"); // home currency USD
    expect(save.disabled).toBe(true);
    fireEvent.change(code, { target: { value: "IN" } });
    fireEvent.change(number, { target: { value: "098765 43210" } });
    expect(screen.getByText("Will be saved as +919876543210")).toBeTruthy();
    expect(await violations(container)).toEqual([]);
    fireEvent.click(save);
    await waitFor(() => expect(posted("/whatsapp")).toMatchObject({ body: { action: "set_phone", phone: "+919876543210" } }));
  });
  it("a number pasted with its code picks the country", () => {
    const { code, number } = open(none, "Add phone number");
    fireEvent.change(number, { target: { value: "+44 7700 900123" } });
    expect([code.value, number.value]).toEqual(["GB", "7700900123"]);
  });
  it("a code typed twice is refused with the reason; 00 works like +", () => {
    const { code, number, save } = open(none, "Add phone number");
    fireEvent.change(code, { target: { value: "IN" } });
    fireEvent.change(number, { target: { value: "91 98765 43210" } });
    expect(save.disabled).toBe(true);
    expect(screen.getByText(/This number is too long/)).toBeTruthy();
    fireEvent.change(number, { target: { value: "0044 7700 900123" } });
    expect(screen.getByText("Will be saved as +447700900123")).toBeTruthy();
    fireEvent.change(number, { target: { value: "91987 65432" } }); // a real 10-digit number that happens to start with 91
    expect(screen.getByText("Will be saved as +919198765432")).toBeTruthy();
  });
  it("a +1 number opens as the United States, not Canada, for a US business", () => {
    expect(open({ ...none, phone_e164: "+12125550100" }, "Change phone number").code.value).toBe("US");
  });
  it("changing a saved number starts from that number; one from a country not in the list is kept whole", () => {
    const a = open({ ...none, phone_e164: "+919876543210" }, "Change phone number");
    expect([a.code.value, a.number.value]).toEqual(["IN", "9876543210"]);
    cleanup();
    open({ ...none, phone_e164: "+37061234567" }, "Change phone number");
    expect(screen.getByText("Will be saved as +37061234567")).toBeTruthy();
  });
  it("an Italian landline keeps its first 0", () => {
    open({ ...none, phone_e164: "+390612345678" }, "Change phone number");
    expect(screen.getByText("Will be saved as +390612345678")).toBeTruthy();
  });
});

describe("M13-W02: WhatsApp replies waiting for a person", () => {
  it("shows nothing at all for a business with no WhatsApp activity", async () => {
    const { container } = shell(<WhatsAppReplies />);
    await waitFor(() => expect(calls.some((c) => c.path === "/whatsapp/items")).toBe(true));
    await waitFor(() => expect(container.querySelector("section, [aria-label]")).toBeNull());
  });

  it("a promise to pay is a proposal: the date is prefilled for checking; Approve posts it, Reject posts a note", async () => {
    itemsList.value = [{ ...base, id: "w-1", kind: "promise", proposed_date: "2026-12-20", date_sure: true, detail: "after my client pays me" }];
    const { container } = shell(<WhatsAppReplies />);
    await screen.findByText("Promise to pay (proposed)");
    expect(screen.getByText(/A client's answer is only a proposal/)).toBeTruthy();
    expect(screen.getByText(/INV-007/)).toBeTruthy();
    expect(screen.getByText(/after my client pays me/)).toBeTruthy();
    expect((screen.getByLabelText("Promised date") as HTMLInputElement).value).toBe("2026-12-20");
    expect(screen.getByText(/please check it/)).toBeTruthy();
    expect(await violations(container)).toEqual([]);
    fireEvent.change(screen.getByLabelText("Promised date"), { target: { value: "2026-12-22" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve the promise" }));
    await waitFor(() => expect(posted("/approve")).toBeTruthy());
    expect(posted("/approve")).toMatchObject({ path: "/whatsapp/items/w-1/approve", body: { date: "2026-12-22" } });
  });

  it("a reply that names no invoice makes the person pick one; nothing is guessed", async () => {
    itemsList.value = [{ ...base, id: "w-2", kind: "promise", proposed_date: "2026-12-20", invoices: [], detail: "I will pay soon" }];
    shell(<WhatsAppReplies />);
    await screen.findByText(/could not tell which invoice/);
    const approve = screen.getByRole("button", { name: "Approve the promise" }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(await screen.findByLabelText("INV-009"));
    expect(screen.queryByLabelText("INV-010")).toBeNull(); // a settled invoice is not offered
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(posted("/approve")?.body).toMatchObject({ invoice_ids: ["inv-2"] }));
  });

  it("a query pauses reminders: it needs a note, and 'resolve' and 'resume' are separate choices", async () => {
    itemsList.value = [{ ...base, id: "w-3", kind: "query", detail: "Why is it different from the quote?", pause_active: true }];
    shell(<WhatsAppReplies />);
    await screen.findByText("Query");
    expect(screen.getByText(/Reminders are paused until you resolve this and resume follow-up/)).toBeTruthy();
    const keep = screen.getByRole("button", { name: "Resolve, keep reminders paused" }) as HTMLButtonElement;
    const resume = screen.getByRole("button", { name: "Resolve and resume follow-up" }) as HTMLButtonElement;
    expect(keep.disabled && resume.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("What you did (required)"), { target: { value: "Sent the quote again" } });
    fireEvent.click(keep);
    await waitFor(() => expect(posted("/resolve")?.body).toEqual({ note: "Sent the quote again", resume: false }));
  });

  it("a resolved query whose pause is still on offers an explicit Resume follow-up", async () => {
    itemsList.value = [{ ...base, id: "w-4", kind: "query", status: "resolved", pause_active: true, decision_note: "Quote resent", decided_at: "2026-12-11T10:00:00Z" }];
    shell(<WhatsAppReplies />);
    fireEvent.click(await screen.findByRole("button", { name: "Resume follow-up" }));
    await waitFor(() => expect(posted("/resume")).toMatchObject({ path: "/whatsapp/items/w-4/resume" }));
  });

  it("a payment report says verification is required, never says paid, and links to the invoice to record the payment", async () => {
    itemsList.value = [{ ...base, id: "w-5", kind: "payment_report", proposed_date: "2026-12-08", reference: "reference 48213", check_date: "2026-12-15", pause_active: true }];
    const { container } = shell(<WhatsAppReplies />);
    await screen.findByText("Payment reported: verification required");
    expect(screen.getByText((_, el) => el?.tagName === "P" && /The invoice is not marked paid/.test(el.textContent ?? ""))).toBeTruthy();
    expect(screen.getByText(/Reference: reference 48213/)).toBeTruthy();
    expect(screen.getByText(/Check date: (15 Dec|Dec 15,) 2026/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the invoice to record the payment" }).getAttribute("href")).toBe("/invoices/inv-1");
    expect(await violations(container)).toEqual([]);
    fireEvent.change(screen.getByLabelText("What you found (required)"), { target: { value: "Cannot find it" } });
    fireEvent.click(screen.getByRole("button", { name: "I can't verify it: resume follow-up" }));
    await waitFor(() => expect(posted("/resolve")?.body).toEqual({ note: "Cannot find it", resume: true }));
  });

  it("a viewer can read the replies but has no buttons", async () => {
    role.value = "viewer";
    itemsList.value = [{ ...base, id: "w-6", kind: "promise", proposed_date: "2026-12-20" }];
    shell(<WhatsAppReplies />);
    await screen.findByText("Promise to pay (proposed)");
    expect(screen.queryByRole("button", { name: /Approve|Reject|Resolve|Resume/ })).toBeNull();
  });
});

describe("M13-W03: the Settings tile and the draft options", () => {
  const st = { provider: "fake", display_number: "+1 555 636 8434", allowlist_count: 2, webhook_ready: true, template_set: true, daily_limit: 100, sending_enabled: true, sent_today: 4, last_error: null, last_ok_at: null };
  it("not set up: says reminders go by email", async () => {
    waStatus.value = { ...st, provider: null };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Not set up");
    expect(screen.getByText(/Not connected yet: reminders go by email/)).toBeTruthy();
  });
  it("Kapso's test number: named as such, and says the tester must write first", async () => {
    waStatus.value = { ...st, provider: "kapso", template_set: false };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Ready (Kapso test number)");
    expect(screen.getByText(/not possible on the test number \(the tester must join it and write first\)/)).toBeTruthy();
  });
  it("ready: shows what is set up and the one daily limit, and never a secret", async () => {
    waStatus.value = st;
    const { container } = shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Ready (test mode)");
    expect(screen.getByText(/Test phones allowed: 2/)).toBeTruthy();
    expect(screen.getByText(/Sent today by your company: 4 \(email and WhatsApp together\)\. The limit of 100 a day is shared/)).toBeTruthy();
    expect(container.textContent).not.toMatch(/token|secret/i);
    expect(await violations(container)).toEqual([]);
  });
  it("D82: the tile says whether automatic replies are on, and that a tap becomes a note when they are off", async () => {
    waStatus.value = { ...st, auto_replies: true };
    const on = shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Ready (test mode)");
    expect(screen.getByText(/Automatic replies to a client's tap: on/)).toBeTruthy();
    on.unmount();
    waStatus.value = { ...st, auto_replies: false };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Ready (test mode)");
    expect(screen.getByText(/Automatic replies to a client's tap: off \(a tap becomes a note for you; the STOP confirmation still goes\)/)).toBeTruthy();
  });
  it("needs attention: shows Meta's error, and for 131031 says where to look", async () => {
    waStatus.value = { ...st, last_error: { code: 131031, title: "Business Account locked", at: "2026-12-10T10:00:00Z" } };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Needs attention");
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/\(error 131031\): Business Account locked/)).toBeTruthy();
    expect(within(alert).getByText(/Business Support Home/)).toBeTruthy();
  });
  it("not set up: an old error left in the account health is not shown as an alert", async () => {
    waStatus.value = { ...st, provider: null, last_error: { code: 131026, title: "Message undeliverable", at: "2026-12-10T10:00:00Z" } };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Not set up");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("a recovered error (a later success) is not shown as a problem", async () => {
    waStatus.value = { ...st, last_error: { code: 131031, title: "x", at: "2026-12-10T10:00:00Z" }, last_ok_at: "2026-12-11T10:00:00Z" };
    shell(<ul><WhatsAppTile /></ul>);
    await screen.findByText("Ready (test mode)");
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("the draft shows the channel and the four options the client will see", () => {
    const { container } = shell(<><ChannelPill channel="whatsapp" /><ChannelPill /><WhatsAppOptionsPreview /></>);
    expect(screen.getByText("WhatsApp")).toBeTruthy();
    expect(screen.getByText("Email")).toBeTruthy();
    for (const t of ["I will pay", "Need more time", "I have a query", /More options: Already paid · Stop WhatsApp messages/]) expect(screen.getByText(t)).toBeTruthy();
    return violations(container).then((v) => expect(v).toEqual([]));
  });
  it("shows missing-PDF status and attach link when a client requests an unavailable invoice PDF", async () => {
    itemsList.value = [{
      ...base,
      id: "w-pdf-1",
      kind: "other",
      detail: "Can you share a copy of invoice T6-006?\n(PDF is unavailable for T6-006: missing line/tax details and no original PDF attached. Attach the original PDF on the invoice page.)",
      invoices: [{ id: "inv-t6", number: "T6-006", currency: "GBP", balance_minor: "420000", exponent: 2, due_date: "2026-12-31" }],
    }];
    shell(<WhatsAppReplies />);
    await screen.findByText(/PDF is unavailable for T6-006/);
    const attachLink = screen.getByRole("link", { name: "Attach original PDF on T6-006" });
    expect(attachLink.getAttribute("href")).toBe("/invoices/inv-t6");
  });
});
