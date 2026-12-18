import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({ signInWithPassword: vi.fn(), updateUser: vi.fn(), signOut: vi.fn() }));
const authState = vi.hoisted(() => ({
  session: { user: { id: "account-1", email: "owner@example.com" } },
}));
vi.mock("../lib/supabase", () => ({ supabase: { auth: authMocks } }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => authState }));

import { ChangePassword } from "./ChangePassword";

function renderForm() {
  return render(<MemoryRouter><ChangePassword /></MemoryRouter>);
}

function fillPasswords(current: string, next: string, confirm = next) {
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: current } });
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: next } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: confirm } });
}

describe("ChangePassword", () => {
  beforeEach(() => {
    cleanup();
    window.localStorage.clear();
    window.sessionStorage.clear();
    authMocks.signInWithPassword.mockReset().mockResolvedValue({ data: { user: { id: "account-1" } }, error: null });
    authMocks.updateUser.mockReset().mockResolvedValue({ error: null });
    authMocks.signOut.mockReset().mockResolvedValue({ error: null });
  });

  it("verifies the current password before updating and shows success", async () => {
    renderForm();
    fillPasswords("current-pass", "new-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    await waitFor(() => expect(authMocks.signInWithPassword).toHaveBeenCalledWith({
      email: "owner@example.com",
      password: "current-pass",
    }));
    await waitFor(() => expect(authMocks.updateUser).toHaveBeenCalledWith({ password: "new-password" }));
    expect(authMocks.signInWithPassword.mock.invocationCallOrder[0]).toBeLessThan(authMocks.updateUser.mock.invocationCallOrder[0]!);
    expect(await screen.findByRole("status")).toHaveTextContent("Your password has been changed.");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("checks minimum length and confirmation before sending credentials", async () => {
    renderForm();
    fillPasswords("current-pass", "short", "other");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/at least 6 characters/i);
    expect(authMocks.signInWithPassword).not.toHaveBeenCalled();

    fillPasswords("current-pass", "new-password", "different-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/don't match/i);
    expect(authMocks.signInWithPassword).not.toHaveBeenCalled();
    expect(authMocks.updateUser).not.toHaveBeenCalled();
  });

  it("does not update when the current password is incorrect", async () => {
    authMocks.signInWithPassword.mockResolvedValue({ data: { user: null }, error: new Error("Invalid login credentials") });
    renderForm();
    fillPasswords("wrong-password", "new-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/current password is incorrect/i);
    expect(authMocks.updateUser).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Current password")).toHaveValue("");
  });

  it("does not update if reauthentication returns a different Auth user", async () => {
    authMocks.signInWithPassword.mockResolvedValue({ data: { user: { id: "different-account" } }, error: null });
    renderForm();
    fillPasswords("current-pass", "new-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/account changed/i);
    expect(authMocks.updateUser).not.toHaveBeenCalled();
    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("shows a safe error when Supabase rejects the password change", async () => {
    authMocks.updateUser.mockResolvedValue({ error: new Error("internal auth detail") });
    renderForm();
    fillPasswords("current-pass", "new-password");
    fireEvent.click(screen.getByRole("button", { name: "Change password" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't change your password/i);
    expect(screen.queryByText(/internal auth detail/i)).not.toBeInTheDocument();
  });
});
