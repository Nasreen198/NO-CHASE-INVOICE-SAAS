import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { AuthFrame } from "../components/AuthFrame";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { passwordRecoveryUrl } from "../auth/oauth";
import { supabase } from "../lib/supabase";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { error: authError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: passwordRecoveryUrl(),
      });
      if (authError) throw authError;
      // Keep this response the same for registered and unregistered addresses.
      setSent(true);
    } catch {
      setError("We couldn't send a reset email right now. Check the address and try again shortly.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <h1 className="text-[20px] font-semibold tracking-tight">Reset your password</h1>
      <p className="mb-5 mt-1 text-[12.5px] text-muted">Enter your account email and we'll send you a secure reset link.</p>
      {sent ? (
        <div className="flex flex-col gap-4" role="status" aria-live="polite">
          <p className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-3 text-[12.5px] text-ink">
            If an account exists for that address, a password reset email is on its way. The link can only be used once and expires for your security.
          </p>
          <Link className="text-center text-[12.5px] font-semibold text-accent2 underline" to="/">Back to sign in</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Email" htmlFor="recovery-email">
            <Input id="recovery-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button type="submit" variant="accent" className="min-h-10" disabled={busy}>{busy ? "Sending link…" : "Send reset link"}</Button>
          <Link className="text-center text-[12px] font-semibold text-accent2 underline" to="/">Back to sign in</Link>
        </form>
      )}
    </AuthFrame>
  );
}
