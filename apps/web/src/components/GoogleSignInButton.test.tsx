import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { signInWithOAuth, signInWithPassword, signUp, refreshMe } = vi.hoisted(() => ({
  signInWithOAuth: vi.fn(), signInWithPassword: vi.fn(), signUp: vi.fn(), refreshMe: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ supabase: { auth: { signInWithOAuth, signInWithPassword, signUp } } }));
vi.mock("../auth/AuthProvider", () => ({ useAuth: () => ({ refreshMe, authError: null, clearAuthError: vi.fn() }) }));
vi.mock("../lib/api", () => ({ warmUp: vi.fn(async () => true) }));

describe("GoogleSignInButton", () => {
  afterEach(cleanup);

  beforeEach(() => {
    signInWithOAuth.mockReset().mockResolvedValue({ error: null });
    signInWithPassword.mockReset().mockResolvedValue({ error: null });
    signUp.mockReset().mockResolvedValue({ data: { session: null }, error: null });
    refreshMe.mockReset().mockResolvedValue(undefined);
  });

  it.each(["login", "signup"] as const)("shows the Google option on the %s screen", async (screenName) => {
    const Page = screenName === "login" ? (await import("../pages/Login")).Login : (await import("../pages/Signup")).Signup;
    render(<MemoryRouter><Page /></MemoryRouter>);

    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    }));
  });

  it("keeps email/password sign-in available", async () => {
    const { Login } = await import("../pages/Login");
    render(<MemoryRouter><Login /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "owner@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a secure password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(signInWithPassword).toHaveBeenCalledWith({ email: "owner@example.com", password: "a secure password" }));
    expect(refreshMe).toHaveBeenCalled();
  });

  it("supports email signup and leaves business creation to existing onboarding", async () => {
    const { Signup } = await import("../pages/Signup");
    render(<MemoryRouter><Signup /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new-owner@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "a secure password" } });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(signUp).toHaveBeenCalledWith({
      email: "new-owner@example.com",
      password: "a secure password",
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    }));
    expect(await screen.findByText(/follow it to continue setup/i)).toBeInTheDocument();
  });
});
