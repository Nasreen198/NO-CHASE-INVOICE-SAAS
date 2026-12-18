import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { api, ApiError, clearReads, type Me } from "../lib/api";
import { completeOAuthRedirect } from "./oauth";

interface AuthState {
  session: Session | null;
  me: Me | null;
  loading: boolean;
  error: string | null;
  authError: string | null;
  passwordRecovery: boolean;
  clearAuthError: () => void;
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
const PASSWORD_RECOVERY_USER_KEY = "nochase.password-recovery-user";

function rememberPasswordRecovery(userId: string) {
  try { window.sessionStorage.setItem(PASSWORD_RECOVERY_USER_KEY, userId); } catch { /* Storage may be disabled. */ }
}

function clearPasswordRecovery() {
  try { window.sessionStorage.removeItem(PASSWORD_RECOVERY_USER_KEY); } catch { /* Storage may be disabled. */ }
}

function isPasswordRecoveryFor(userId: string | undefined) {
  if (!userId) return false;
  try { return window.sessionStorage.getItem(PASSWORD_RECOVERY_USER_KEY) === userId; } catch { return false; }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  const refreshMe = useCallback(async () => {
    try {
      setError(null);
      setMe(await api<Me>("/me"));
    } catch (e) {
      setMe(null);
      // A rejected session (e.g. revoked token) must not leave the user stuck: sign out back to the login page.
      if (e instanceof ApiError && e.status === 401) {
        await supabase.auth.signOut().catch(() => undefined);
        setSession(null);
        return;
      }
      setError(e instanceof Error ? e.message : "Could not load your account");
    }
  }, []);

  useEffect(() => {
    let currentUser: string | undefined;
    let handlingOAuthCallback = ["/auth/callback", "/reset-password"].includes(new URL(window.location.href).pathname);
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (!s) {
        setMe(null);
        clearPasswordRecovery();
        setPasswordRecovery(false);
        currentUser = undefined;
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        currentUser = s.user.id;
        rememberPasswordRecovery(s.user.id);
        setPasswordRecovery(true);
        setAuthError(null);
        return;
      }
      if (event === "SIGNED_IN" && !handlingOAuthCallback) {
        clearPasswordRecovery();
        setPasswordRecovery(false);
      }
      // Another tab signed in as a different user, or the user record changed: reload the account.
      // (Deferred: supabase-js advises not to await other calls inside this callback.)
      if ((event === "SIGNED_IN" || event === "USER_UPDATED") && s.user.id !== currentUser) {
        currentUser = s.user.id;
        if (!handlingOAuthCallback) setTimeout(() => void refreshMe(), 0);
      }
    });

    void (async () => {
      try {
        const callback = await completeOAuthRedirect();
        if (callback.handled) {
          if (callback.error) setAuthError(callback.error);
          if (callback.session) {
            currentUser = callback.session.user.id;
            setSession(callback.session);
            const isRecovery = callback.purpose === "recovery";
            if (isRecovery) rememberPasswordRecovery(callback.session.user.id);
            else clearPasswordRecovery();
            setPasswordRecovery(isRecovery || isPasswordRecoveryFor(callback.session.user.id));
            if (!isRecovery && !isPasswordRecoveryFor(callback.session.user.id)) await refreshMe();
          } else {
            setSession(null);
            setMe(null);
            if (callback.purpose === "recovery") {
              clearPasswordRecovery();
              setPasswordRecovery(false);
            }
          }
        } else {
          const { data, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) throw sessionError;
          currentUser = data.session?.user.id;
          setSession(data.session);
          const isRecovery = isPasswordRecoveryFor(data.session?.user.id);
          setPasswordRecovery(isRecovery);
          if (data.session && !isRecovery) await refreshMe();
        }
      } catch {
        setError("Could not check your sign-in. Reload the page to try again.");
      } finally {
        handlingOAuthCallback = false;
        setLoading(false);
      }
    })();

    return () => sub.subscription.unsubscribe();
  }, [refreshMe]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    clearReads();
    setMe(null);
    clearPasswordRecovery();
    setPasswordRecovery(false);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return <Ctx.Provider value={{ session, me, loading, error, authError, passwordRecovery, clearAuthError, refreshMe, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
