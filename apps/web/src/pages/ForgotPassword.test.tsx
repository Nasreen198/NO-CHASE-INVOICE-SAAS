import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { resetPasswordForEmail } = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn() }));
vi.mock("../lib/supabase", () => ({ supabase: { auth: { resetPasswordForEmail } } }));

import { ForgotPassword } from "./ForgotPassword";

describe("ForgotPassword", () => {
  beforeEach(() => resetPasswordForEmail.mockReset().mockResolvedValue({ error: null }));

  it("requests a PKCE recovery email and avoids revealing whether an account exists", async () => {
    render(<MemoryRouter><ForgotPassword /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " owner@example.com " } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() => expect(resetPasswordForEmail).toHaveBeenCalledWith("owner@example.com", {
      redirectTo: `${window.location.origin}/reset-password`,
    }));
    expect(await screen.findByText(/If an account exists for that address/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a generic recoverable error when Supabase cannot send the email", async () => {
    resetPasswordForEmail.mockResolvedValue({ error: new Error("rate limited") });
    render(<MemoryRouter><ForgotPassword /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't send a reset email/i);
    expect(screen.queryByText(/rate limited/i)).not.toBeInTheDocument();
  });
});
