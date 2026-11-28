/** M7 audit W10: the AI buttons. Errors are information (the form stays usable); nothing is saved by the AI. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const apiMock = vi.fn();
vi.mock("../lib/api", async (orig) => ({ ...(await orig<typeof import("../lib/api")>()), api: (...a: unknown[]) => apiMock(...a) }));
const { ApiError } = await import("../lib/api");
const { AiReplySuggest, AiWording } = await import("./AiHelp");

beforeEach(() => apiMock.mockReset());
afterEach(cleanup);

describe("AiReplySuggest", () => {
  it.each([
    ["ai_off", "AI help isn't set up. Choose the details yourself; everything else works as usual."],
    ["ai_limit", "Today's AI help is used up (10 a day for your business). Choose the details yourself; it resets tomorrow."],
    ["ai_unavailable", "AI help isn't available right now. Choose the details yourself; everything else works as usual."],
    ["rate_limited", "Too many requests. Please wait a moment and try again."],
  ])("%s is shown as information and the button stays usable", async (code, message) => {
    apiMock.mockRejectedValueOnce(new ApiError(code === "rate_limited" ? 429 : 503, code, message));
    const onSuggest = vi.fn();
    render(<AiReplySuggest onSuggest={onSuggest} />);
    fireEvent.change(screen.getByLabelText(/Paste the client's reply/), { target: { value: "We will pay next week." } });
    fireEvent.click(screen.getByRole("button", { name: /Suggest with AI/ }));
    const p = await screen.findByText(message);
    expect(p.className).not.toMatch(/font-semibold/); // information, not an error
    expect(onSuggest).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Suggest with AI/ })).toBeEnabled();
  });

  it("a suggestion only fills the form (onSuggest) and shows the quote it is based on", async () => {
    apiMock.mockResolvedValueOnce({ suggestion: { category: "promise", quote: "We will pay next week.", promise_date: "2026-12-04", promise_amount: null, until: null, dispute_reason: null, summary: "Will pay next week" } });
    const onSuggest = vi.fn();
    render(<AiReplySuggest onSuggest={onSuggest} />);
    fireEvent.change(screen.getByLabelText(/Paste the client's reply/), { target: { value: "We will pay next week." } });
    fireEvent.click(screen.getByRole("button", { name: /Suggest with AI/ }));
    await waitFor(() => expect(onSuggest).toHaveBeenCalledWith(expect.objectContaining({ category: "promise", promise_date: "2026-12-04" })));
    expect(apiMock).toHaveBeenCalledWith("/responses/suggest", { method: "POST", body: { text: "We will pay next week." } });
    expect(await screen.findByText("We will pay next week.", { selector: "q" })).toBeInTheDocument();
  });
});

describe("AiWording", () => {
  it("is locked while the message has unsaved edits (the AI works from the saved text)", () => {
    render(<AiWording reminderId="r1" dirty onUse={vi.fn()} />);
    expect(screen.getByRole("button", { name: /friendlier wording/ })).toBeDisabled();
    expect(screen.getByText(/Save your changes first/)).toBeInTheDocument();
  });

  it("'Use this wording' only hands the text back; it is offered only when the checks pass", async () => {
    apiMock.mockResolvedValueOnce({ body: "Hello Acme,\n\nInvoice NC-1 for $5.00 is due.\n\nMany thanks", checks: { ok: true, problems: [] } });
    const onUse = vi.fn();
    render(<AiWording reminderId="r1" onUse={onUse} />);
    fireEvent.click(screen.getByRole("button", { name: /friendlier wording/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Use this wording" }));
    expect(onUse).toHaveBeenCalledWith(expect.stringContaining("Many thanks"));
    expect(apiMock).toHaveBeenCalledTimes(1); // nothing saved: no PATCH from here
    expect(await screen.findByText(/Press "Save and re-check" to keep it/)).toBeInTheDocument();
  });

  it("no 'Use this wording' when the checks fail; a refused wording is information", async () => {
    apiMock.mockResolvedValueOnce({ body: "x", checks: { ok: false, problems: ["The amount doesn't match"] } });
    render(<AiWording reminderId="r1" onUse={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /friendlier wording/ }));
    expect(await screen.findByText(/The checks found problems/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Use this wording" })).toBeNull();
    apiMock.mockRejectedValueOnce(new ApiError(422, "ai_changed_facts", "The AI's wording changed or added a fact, so it wasn't used. The original wording stays."));
    fireEvent.click(screen.getByRole("button", { name: /friendlier wording/ }));
    expect((await screen.findByText(/changed or added a fact/)).className).not.toMatch(/font-semibold/);
  });

  it("a draft changed elsewhere (not_editable) asks the page to reload", async () => {
    apiMock.mockRejectedValueOnce(new ApiError(409, "not_editable", "Only an open draft can be reworded."));
    const onStale = vi.fn();
    render(<AiWording reminderId="r1" onUse={vi.fn()} onStale={onStale} />);
    fireEvent.click(screen.getByRole("button", { name: /friendlier wording/ }));
    await waitFor(() => expect(onStale).toHaveBeenCalled());
  });
});
