import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AuthFrame } from "../components/AuthFrame";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { oauthCallbackUrl } from "../auth/oauth";
import { supabase } from "../lib/supabase";

export function Signup() {
  const { authError, clearAuthError, refreshMe } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSent, setConfirmationSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    clearAuthError();
    try {
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: oauthCallbackUrl() },
      });
      if (signUpError) throw signUpError;
      if (data.session) await refreshMe();
      else setConfirmationSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create your account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <h1 className="text-[20px] font-semibold tracking-tight">Create your account</h1>
      <p className="mb-5 mt-1 text-[12.5px] text-muted">Start using NoChase for your business.</p>
      {confirmationSent ? (
        <div className="flex flex-col gap-4" role="status">
          <p className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-3 text-[12.5px] text-ink">If this address can be registered, Supabase will email you a confirmation link. Follow it to continue setup.</p>
          <Link className="text-center text-[12.5px] font-semibold text-accent2 underline" to="/">Back to sign in</Link>
        </div>
      ) : (
        <>
          <GoogleSignInButton />
          <div className="my-4 flex items-center gap-3 text-[11px] text-dim"><span className="h-px flex-1 bg-line" /><span>or sign up with email</span><span className="h-px flex-1 bg-line" /></div>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field label="Email" htmlFor="signup-email"><Input id="signup-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label="Password" htmlFor="signup-password" hint="Use at least 6 characters."><Input id="signup-password" type="password" autoComplete="new-password" minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            {authError ? <ErrorNote>{authError}</ErrorNote> : null}
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Button type="submit" variant="accent" className="mt-1 min-h-10" disabled={busy}>{busy ? "Creating account…" : "Create account"}</Button>
          </form>
          <p className="mt-4 text-center text-[12px] text-muted">Already have an account? <Link className="font-semibold text-accent2 underline" to="/">Sign in</Link></p>
        </>
      )}
    </AuthFrame>
  );
}
