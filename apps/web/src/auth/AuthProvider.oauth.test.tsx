import { render, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const authMocks = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  onAuthChange: undefined as ((event: string, session: Session | null) => void) | undefined,
  signOut: vi.fn(),
  api: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({ supabase: { auth: authMocks } }));
vi.mock("../lib/api", () => ({
  api: authMocks.api,
  clearReads: vi.fn(),
  ApiError: class ApiError extends Error { status = 401; },
}));

describe("AuthProvider OAuth callback", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/auth/callback?code=pkce-code");
    window.sessionStorage.clear();
    authMocks.exchangeCodeForSession.mockReset();
    authMocks.getSession.mockReset();
    authMocks.onAuthStateChange.mockReset().mockImplementation((listener: (event: string, session: Session | null) => void) => {
      authMocks.onAuthChange = listener;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    authMocks.signOut.mockReset().mockResolvedValue({ error: null });
    authMocks.api.mockReset().mockResolvedValue({
      user: { id: "existing-user", email: "owner@example.com", is_staff: false },
      membership: { role: "admin" },
      business: { id: "existing-business", name: "Existing Business", time_zone: "UTC", home_currency: "USD" },
    });
  });

  it("exchanges the callback and loads the existing user's business membership", async () => {
    const session = { user: { id: "existing-user" }, access_token: "test-token" } as Session;
    authMocks.exchangeCodeForSession.mockResolvedValue({ data: { session }, error: null });
    const { AuthProvider, useAuth } = await import("./AuthProvider");
    function Probe() {
      const { session: activeSession, me, loading } = useAuth();
      return <p>{loading ? "loading" : `${activeSession?.user.id}:${me?.business?.id}`}</p>;
    }

    render(<AuthProvider><Probe /></AuthProvider>);

    expect(await screen.findByText("existing-user:existing-business")).toBeInTheDocument();
    expect(authMocks.exchangeCodeForSession).toHaveBeenCalledWith("pkce-code");
    expect(authMocks.getSession).not.toHaveBeenCalled();
    await waitFor(() => expect(authMocks.api).toHaveBeenCalledWith("/me"));
    expect(window.location.pathname).toBe("/");
  });

  it("recognizes a recovery code as PASSWORD_RECOVERY and skips normal account loading", async () => {
    window.history.replaceState({}, "", "/reset-password?code=recovery-code");
    const session = { user: { id: "recovery-user" }, access_token: "test-token" } as Session;
    authMocks.exchangeCodeForSession.mockImplementation(async () => {
      authMocks.onAuthChange?.("PASSWORD_RECOVERY", session);
      return { data: { session }, error: null };
    });
    const { AuthProvider, useAuth } = await import("./AuthProvider");
    function Probe() {
      const { session: activeSession, passwordRecovery, loading } = useAuth();
      return <p>{loading ? "loading" : `${activeSession?.user.id}:${passwordRecovery}`}</p>;
    }

    render(<AuthProvider><Probe /></AuthProvider>);

    expect(await screen.findByText("recovery-user:true")).toBeInTheDocument();
    expect(authMocks.exchangeCodeForSession).toHaveBeenCalledWith("recovery-code");
    expect(authMocks.getSession).not.toHaveBeenCalled();
    expect(authMocks.api).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/reset-password");
  });

  it("restores the same-tab recovery state after a refresh without loading business data", async () => {
    window.history.replaceState({}, "", "/reset-password");
    const session = { user: { id: "recovery-user" }, access_token: "test-token" } as Session;
    window.sessionStorage.setItem("nochase.password-recovery-user", session.user.id);
    authMocks.getSession.mockResolvedValue({ data: { session }, error: null });
    const { AuthProvider, useAuth } = await import("./AuthProvider");
    function Probe() {
      const { session: activeSession, passwordRecovery, loading } = useAuth();
      return <p>{loading ? "loading" : `${activeSession?.user.id}:${passwordRecovery}`}</p>;
    }

    render(<AuthProvider><Probe /></AuthProvider>);

    expect(await screen.findByText("recovery-user:true")).toBeInTheDocument();
    expect(authMocks.api).not.toHaveBeenCalled();
  });
});
