import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { completeOAuthRedirect, oauthCallbackUrl } from "./oauth";

function mockClient(response: { data?: { session: Session | null }; error?: Error | null }) {
  const exchangeCodeForSession = vi.fn(async () => ({
    data: response.data ?? { session: null },
    error: response.error ?? null,
  }));
  return { client: { auth: { exchangeCodeForSession } } as unknown as SupabaseClient, exchangeCodeForSession };
}

describe("Supabase PKCE OAuth callback", () => {
  beforeEach(() => window.history.replaceState({}, "", "/"));

  it("builds a same-origin callback URL", () => {
    expect(oauthCallbackUrl()).toBe(`${window.location.origin}/auth/callback`);
  });

  it("does nothing when the current URL is not an auth callback", async () => {
    const { client, exchangeCodeForSession } = mockClient({});
    expect(await completeOAuthRedirect(client)).toEqual({ handled: false, session: null, error: null, purpose: null });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("exchanges the one-time code and removes auth parameters before continuing", async () => {
    const session = { user: { id: "existing-user" } } as Session;
    const { client, exchangeCodeForSession } = mockClient({ data: { session } });
    window.history.replaceState({}, "", "/auth/callback?code=one-time-code&state=opaque&keep=yes");

    const result = await completeOAuthRedirect(client);

    expect(exchangeCodeForSession).toHaveBeenCalledWith("one-time-code");
    expect(result).toEqual({ handled: true, session, error: null, purpose: "oauth" });
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe("?keep=yes");
  });

  it("does not exchange a denied or failed provider response", async () => {
    const { client, exchangeCodeForSession } = mockClient({});
    window.history.replaceState({}, "", "/auth/callback?error=access_denied&error_description=cancelled&state=opaque");

    const result = await completeOAuthRedirect(client);

    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(result.handled).toBe(true);
    expect(result.session).toBeNull();
    expect(result.error).toMatch(/not completed/i);
    expect(window.location.search).toBe("");
  });

  it("returns a safe message if code exchange fails", async () => {
    const { client } = mockClient({ error: new Error("provider secret detail") });
    window.history.replaceState({}, "", "/auth/callback?code=bad-code");

    const result = await completeOAuthRedirect(client);

    expect(result.error).toMatch(/could not be completed/i);
    expect(result.error).not.toContain("provider secret detail");
  });

  it("exchanges a recovery PKCE code and keeps the password reset route", async () => {
    const session = { user: { id: "recovery-user" } } as Session;
    const { client, exchangeCodeForSession } = mockClient({ data: { session } });
    window.history.replaceState({}, "", "/reset-password?code=recovery-code&sb_flow_id=recovery-flow&keep=yes");

    const result = await completeOAuthRedirect(client);

    expect(exchangeCodeForSession).toHaveBeenCalledWith("recovery-code", { flowId: "recovery-flow" });
    expect(result).toEqual({ handled: true, session, error: null, purpose: "recovery" });
    expect(window.location.pathname).toBe("/reset-password");
    expect(window.location.search).toBe("?keep=yes");
  });

  it("shows a safe expired-link message when a recovery code is rejected", async () => {
    const { client } = mockClient({ error: new Error("single use code was already redeemed") });
    window.history.replaceState({}, "", "/reset-password?code=expired-code");

    const result = await completeOAuthRedirect(client);

    expect(result.purpose).toBe("recovery");
    expect(result.error).toMatch(/invalid or has expired/i);
    expect(result.error).not.toContain("already redeemed");
    expect(window.location.search).toBe("");
  });

  it("handles expired recovery links that provide only an error code", async () => {
    const { client, exchangeCodeForSession } = mockClient({});
    window.history.replaceState({}, "", "/reset-password?error_code=otp_expired");

    const result = await completeOAuthRedirect(client);

    expect(result.handled).toBe(true);
    expect(result.purpose).toBe("recovery");
    expect(result.error).toMatch(/invalid or has expired/i);
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
  });

  it("does not consume codes from unrelated routes", async () => {
    const { client, exchangeCodeForSession } = mockClient({});
    window.history.replaceState({}, "", "/invoices?code=not-an-auth-code");

    expect(await completeOAuthRedirect(client)).toEqual({ handled: false, session: null, error: null, purpose: null });
    expect(exchangeCodeForSession).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?code=not-an-auth-code");
  });
});
