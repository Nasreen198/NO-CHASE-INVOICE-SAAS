import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle } from "./ui";
import { supabase } from "../lib/supabase";

// Keep consistent with the existing email signup and password reset screens.
const MIN_PASSWORD_LENGTH = 6;

export function ChangePassword() {
  const { session } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(false);
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`Your new password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmation) {
      setError("The new passwords don't match. Check both fields and try again.");
      return;
    }
    const userId = session?.user?.id;
    const email = session?.user?.email;
    if (!userId || !email) {
      setError("We couldn't verify this account's email. Sign in again and retry.");
      return;
    }

    setBusy(true);
    try {
      // Reauthenticate with the user's current email and password before changing credentials.
      const { data: verified, error: verifyError } = await supabase.auth.signInWithPassword({
        email,
        password: currentPassword,
      });
      if (verifyError) {
        setError(/invalid login credentials/i.test(verifyError.message)
          ? "The current password is incorrect. If you normally use Google Sign-In and haven't set a password, use Forgot password to set one first."
          : "We couldn't verify your current password. Please try again.");
        return;
      }
      if (verified.user.id !== userId) {
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        setError("The account changed while verifying your password. Sign in again before retrying.");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        setError(/password.*(weak|short|length|characters)/i.test(updateError.message)
          ? `Choose a stronger password with at least ${MIN_PASSWORD_LENGTH} characters.`
          : "We couldn't change your password. Check your connection and try again.");
        return;
      }
      setSuccess(true);
    } catch {
      setError("We couldn't change your password. Check your connection and try again.");
    } finally {
      // Passwords are kept only in component memory while the user is completing this form.
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setBusy(false);
    }
  }

  return (
    <Panel>
      <PanelTitle>Security</PanelTitle>
      <div className="mb-4">
        <h3 className="text-[13px] font-semibold">Change password</h3>
        <p className="mt-1 max-w-2xl text-[12px] text-muted">Confirm your current password before setting a new one. Passwords are sent directly to Supabase Auth and are not saved in NoChase.</p>
      </div>
      <form onSubmit={onSubmit} className="flex max-w-lg flex-col gap-4">
        <Field label="Current password" htmlFor="current-password">
          <Input id="current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
        </Field>
        <Field label="New password" htmlFor="change-new-password" hint={`Use at least ${MIN_PASSWORD_LENGTH} characters.`}>
          <Input id="change-new-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
        </Field>
        <Field label="Confirm new password" htmlFor="change-confirm-password">
          <Input id="change-confirm-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD_LENGTH} required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {success ? <p className="rounded-xl border border-ok/30 bg-ok/10 px-3 py-2 text-[12.5px] text-ink" role="status">Your password has been changed.</p> : null}
        <Button type="submit" variant="accent" className="min-h-10 self-start" disabled={busy}>{busy ? "Changing password…" : "Change password"}</Button>
        <p className="text-[12px] text-muted">Forgot your current password? <Link to="/forgot-password" className="font-semibold text-accent2 underline">Reset it by email</Link>.</p>
      </form>
    </Panel>
  );
}
