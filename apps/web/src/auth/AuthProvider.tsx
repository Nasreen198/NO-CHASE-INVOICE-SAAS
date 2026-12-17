import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { api, ApiError, clearReads, type Me } from "../lib/api";

interface AuthState {
  session: Session | null;
  me: Me | null;
  loading: boolean;
  error: string | null;
  refreshMe: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        setSession(data.session);
        if (data.session) await refreshMe();
      })
      .catch(() => setError("Could not check your sign-in. Reload the page to try again."))
      .finally(() => setLoading(false));
    let currentUser: string | undefined;
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (!s) {
        setMe(null);
        currentUser = undefined;
        return;
      }
      // Another tab signed in as a different user, or the user record changed: reload the account.
      // (Deferred: supabase-js advises not to await other calls inside this callback.)
      if ((event === "SIGNED_IN" || event === "USER_UPDATED") && s.user.id !== currentUser) {
        currentUser = s.user.id;
        setTimeout(() => void refreshMe(), 0);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [refreshMe]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    clearReads();
    setMe(null);
  }, []);

  return <Ctx.Provider value={{ session, me, loading, error, refreshMe, signOut }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
