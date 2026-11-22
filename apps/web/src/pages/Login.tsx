import { useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { warmUp } from "../lib/api";
import { supabase } from "../lib/supabase";
import { useAuth } from "../auth/AuthProvider";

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
    <main className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-7 flex items-center gap-2.5 text-xl font-bold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent text-[15px] text-white">N</span>
          NoChase
        </div>
        <section className="rounded-[var(--radius-panel)] bg-panel p-6">
          <h1 className="text-lg font-semibold">Sign in</h1>
          <p className="mb-5 mt-1 text-[12.5px] text-muted">Zero Chasing. Faster Payments.</p>
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <Field label="Email" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error ? <ErrorNote>{error}</ErrorNote> : null}
            <Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</Button>
          </form>
        </section>
        <p className="mt-3 text-center text-[11.5px] text-dim" aria-live="polite">
          {server === "waking" && "Waking the server… (the free plan can take up to a minute)"}
          {server === "ready" && "Server ready"}
          {server === "unreachable" && "The server is not answering yet. You can still sign in; screens will load when it wakes."}
        </p>
        <p className="mt-6 text-center text-[11px] text-dim">Demo mode · synthetic data · test inboxes only</p>
      </div>
    </main>
  );
}
