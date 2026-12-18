import type { SupabaseClient, Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

export const oauthCallbackUrl = () => `${window.location.origin}/auth/callback`;

export type OAuthCallbackResult = {
  handled: boolean;
  session: Session | null;
  error: string | null;
  purpose: "oauth" | "recovery" | null;
};

/** Exchange Supabase's one-time PKCE code; never read access tokens from the URL. */
export async function completeOAuthRedirect(client: SupabaseClient = supabase): Promise<OAuthCallbackResult> {
  const url = new URL(window.location.href);
  const purpose = url.pathname === "/reset-password" ? "recovery" : url.pathname === "/auth/callback" ? "oauth" : null;
  if (!purpose) return { handled: false, session: null, error: null, purpose: null };
  const code = url.searchParams.get("code");
  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error") ?? url.searchParams.get("error_code");
  if (!code && !providerError) return { handled: false, session: null, error: null, purpose };
  const flowId = url.searchParams.get("sb_flow_id") ?? undefined;

  url.searchParams.delete("code");
  url.searchParams.delete("state");
  url.searchParams.delete("sb_flow_id");
  url.searchParams.delete("error");
  url.searchParams.delete("error_code");
  url.searchParams.delete("error_description");
  const path = url.pathname === "/auth/callback" ? "/" : url.pathname;
  window.history.replaceState(window.history.state, "", `${path}${url.search}${url.hash}`);

  if (providerError) {
    return { handled: true, session: null, error: purpose === "recovery"
      ? "This password reset link is invalid or has expired. Request a new reset email to continue."
      : "Sign-in was not completed. You can try again or use email and password.", purpose };
  }
  if (!code) return { handled: true, session: null, error: purpose === "recovery"
    ? "This password reset link is invalid or has expired. Request a new reset email to continue."
    : "Sign-in could not be completed. Please try again.", purpose };

  try {
    const { data, error } = flowId
      ? await client.auth.exchangeCodeForSession(code, { flowId })
      : await client.auth.exchangeCodeForSession(code);
    if (error || !data.session) {
      return { handled: true, session: null, error: purpose === "recovery"
        ? "This password reset link is invalid or has expired. Request a new reset email to continue."
        : "Sign-in could not be completed. Please try again.", purpose };
    }
    return { handled: true, session: data.session, error: null, purpose };
  } catch {
    return { handled: true, session: null, error: purpose === "recovery"
      ? "This password reset link is invalid or has expired. Request a new reset email to continue."
      : "Sign-in could not be completed. Please try again.", purpose };
  }
}

/** Keep recovery URLs on the current site so development, preview and production use their own origin. */
export const passwordRecoveryUrl = () => `${window.location.origin}/reset-password`;
