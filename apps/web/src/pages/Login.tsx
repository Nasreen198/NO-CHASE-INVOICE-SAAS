import { useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { warmUp } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import { AuthFrame } from "../components/AuthFrame";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { Link, useLocation } from "react-router-dom";

type ServerState = "waking" | "ready" | "unreachable";

export function Login() {
  const { refreshMe, authError, clearAuthError } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState<ServerState>("waking");

  // Wake the free backend while the user types (it sleeps after 15 minutes idle).
  useEffect(() => {
    let alive = true;
    warmUp().then((ok) => alive && setServer(ok ? "ready" : "unreachable"));
    return () => {
      alive = false;
    };
  }, []);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    clearAuthError();
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    if (err) {
      setError(err.message === "Invalid login credentials" ? "Email or password is incorrect." : err.message);
      setBusy(false);
      return;
    }
    await refreshMe();
    setBusy(false);
  }

  return (
    <AuthFrame footer={
      <p className="mt-3 text-center text-[11.5px] text-dim" aria-live="polite">
        {server === "waking" && "Connecting to NoChase…"}
        {server === "ready" && "Connected"}
        {server === "unreachable" && "NoChase isn't answering right now. Check your internet connection, then try again."}
      </p>
    }>
          <h1 className="text-[20px] font-semibold tracking-tight">Sign in</h1>
          <p className="mb-5 mt-1 text-[12.5px] text-muted">Zero Chasing. Faster Payments.</p>
          <GoogleSignInButton />
          <div className="my-4 flex items-center gap-3 text-[11px] text-dim"><span className="h-px flex-1 bg-line" /><span>or sign in with email</span><span className="h-px flex-1 bg-line" /></div>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <div className="-mt-2 self-end text-[12px]"><Link className="font-semibold text-accent2 underline" to="/forgot-password">Forgot password?</Link></div>
            {location.state?.passwordResetSuccess ? <p role="status" className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-[12.5px] text-ink">Password updated. Sign in with your new password.</p> : null}
            {authError ? <ErrorNote>{authError}</ErrorNote> : null}
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Button type="submit" variant="accent" className="mt-1 min-h-10" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          </form>
          <p className="mt-4 text-center text-[12px] text-muted">New to NoChase? <Link className="font-semibold text-accent2 underline" to="/signup">Create an account</Link></p>
    </AuthFrame>
  );
}
