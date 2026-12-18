import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { AuthFrame } from "../components/AuthFrame";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { supabase } from "../lib/supabase";

const MIN_PASSWORD_LENGTH = 6;

export function ResetPassword() {
  const { passwordRecovery, authError, clearAuthError } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function finishSignOut() {
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) {
      setError("Your password was updated, but this session could not be closed. Please try again before continuing.");
      return;
    }
    navigate("/", { replace: true, state: { passwordResetSuccess: true } });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !passwordRecovery) return;
    clearAuthError();
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Your password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmation) {
      setError("The passwords don't match. Check both fields and try again.");
      return;
    }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setCompleted(true);
      setPassword("");
      setConfirmation("");
      await finishSignOut();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "We couldn't update your password.";
      setError(/password.*(weak|short|length|characters)/i.test(message)
        ? `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`
        : "We couldn't update your password. The reset link may have expired; request a new one and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!passwordRecovery) {
    return (
      <AuthFrame>
        <h1 className="text-[20px] font-semibold tracking-tight">Password reset link</h1>
        <p className="mb-5 mt-1 text-[12.5px] text-muted">Use the secure link from your latest password reset email to continue.</p>
        {authError ? <ErrorNote>{authError}</ErrorNote> : null}
        <div className="mt-4 flex flex-col gap-4">
          <Link className="text-center text-[12.5px] font-semibold text-accent2 underline" to="/forgot-password">Request a new reset link</Link>
          <Link className="text-center text-[12px] text-muted underline" to="/">Back to sign in</Link>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <h1 className="text-[20px] font-semibold tracking-tight">Choose a new password</h1>
      <p className="mb-5 mt-1 text-[12.5px] text-muted">Use at least {MIN_PASSWORD_LENGTH} characters. Your password is sent securely to Supabase Auth.</p>
      {completed ? (
        <div className="flex flex-col gap-4" role="status" aria-live="polite">
          <p className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-3 text-[12.5px] text-ink">Your password has been updated. Continue to sign in with it.</p>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button type="button" variant="accent" className="min-h-10" onClick={() => void finishSignOut()}>Continue to sign in</Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="New password" htmlFor="new-password">
            <Input id="new-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm-password">
            <Input id="confirm-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <Button type="submit" variant="accent" className="min-h-10" disabled={busy}>{busy ? "Updating password…" : "Update password"}</Button>
        </form>
      )}
    </AuthFrame>
  );
}
