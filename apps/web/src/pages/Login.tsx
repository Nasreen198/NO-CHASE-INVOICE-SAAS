import { useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { warmUp } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";
import { AuthFrame } from "../components/AuthFrame";

type ServerState = "waking" | "ready" | "unreachable";

export function Login() {
  const { refreshMe } = useAuth();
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
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Button type="submit" variant="accent" className="mt-1 min-h-10" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          </form>
    </AuthFrame>
  );
}
