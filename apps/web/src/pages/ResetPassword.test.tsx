import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  passwordRecovery: true,
  authError: null as string | null,
  clearAuthError: vi.fn(),
}));
const authMocks = vi.hoisted(() => ({ updateUser: vi.fn(), signOut: vi.fn() }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => authState }));
vi.mock("../lib/supabase", () => ({ supabase: { auth: authMocks } }));

import { ResetPassword } from "./ResetPassword";

function renderReset() {
  return render(
    <MemoryRouter initialEntries={["/reset-password"]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/" element={<p>Login screen</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ResetPassword", () => {
  beforeEach(() => {
    cleanup();
    authState.passwordRecovery = true;
    authState.authError = null;
    authState.clearAuthError.mockReset();
    authMocks.updateUser.mockReset().mockResolvedValue({ error: null });
    authMocks.signOut.mockReset().mockResolvedValue({ error: null });
  });

  it("validates the minimum length and password confirmation before updating", async () => {
    renderReset();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 6 characters/i);
    expect(authMocks.updateUser).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "different-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/don't match/i);
    expect(authMocks.updateUser).not.toHaveBeenCalled();
  });

  it("updates the password, closes only the local recovery session and returns to login", async () => {
    renderReset();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "a-strong-new-password" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "a-strong-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    await waitFor(() => expect(authMocks.updateUser).toHaveBeenCalledWith({ password: "a-strong-new-password" }));
    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(await screen.findByText("Login screen")).toBeInTheDocument();
  });

  it("does not allow a normal session to use the reset form", () => {
    authState.passwordRecovery = false;
    renderReset();
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Request a new reset link" })).toHaveAttribute("href", "/forgot-password");
    expect(authMocks.updateUser).not.toHaveBeenCalled();
  });

  it("explains an expired or reused recovery link without exposing auth details", () => {
    authState.passwordRecovery = false;
    authState.authError = "This password reset link is invalid or has expired. Request a new reset email to continue.";
    renderReset();
    expect(screen.getByRole("alert")).toHaveTextContent(/invalid or has expired/i);
  });

  it("shows a safe error if Supabase rejects the password", async () => {
    authMocks.updateUser.mockResolvedValue({ error: new Error("password too weak") });
    renderReset();
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "valid-size" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "valid-size" } });
    fireEvent.click(screen.getByRole("button", { name: "Update password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/choose a stronger password/i);
    expect(screen.queryByText(/too weak/i)).not.toBeInTheDocument();
  });
});
