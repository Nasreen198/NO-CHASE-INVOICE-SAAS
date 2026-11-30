import { useMemo, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { browserTimeZone, currencies, timeZones } from "../lib/locale";
import { useAuth } from "../auth/AuthProvider";

const selectClass =
  "w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2";

/** Onboarding (W1): create the business. The time zone is suggested from the browser (no country default). */
export function Onboarding() {
  const { refreshMe, signOut, me } = useAuth();
  const zones = useMemo(() => timeZones(), []);
  const currencyList = useMemo(() => currencies(), []);
  const [name, setName] = useState("");
  const [timeZone, setTimeZone] = useState(browserTimeZone());
  const [currency, setCurrency] = useState("USD");
  const [replyTo, setReplyTo] = useState(me?.user.email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api("/businesses", {
        method: "POST",
        body: { name: name.trim(), time_zone: timeZone, home_currency: currency, reply_to_email: replyTo.trim() || null },
      });
      await refreshMe();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the business.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-full place-items-center p-4">
      <section className="w-full max-w-md rounded-[var(--radius-panel)] bg-panel p-6">
        <p className="text-[11px] font-medium uppercase tracking-wider text-dim">Get started</p>
        <h1 className="mt-1 text-lg font-semibold">Your business</h1>
        <p className="mb-5 mt-1 text-[12.5px] text-muted">You become the Admin. You can change these later in Settings.</p>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Business name" htmlFor="bname">
            <Input id="bname" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Orbit Digital" />
          </Field>
          <Field label="Time zone" htmlFor="tz" hint="Suggested from your browser. Used to decide what is overdue today.">
            <select id="tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className={selectClass}>
              {zones.map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Home currency" htmlFor="cur" hint="Headline totals use this currency. Invoices in other currencies keep their own amounts.">
            <select id="cur" value={currency} onChange={(e) => setCurrency(e.target.value)} className={selectClass}>
              {currencyList.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Accounts email" htmlFor="reply" hint="Clients' replies to reminders arrive here, and it's printed on your invoices.">
            <Input id="reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" onClick={signOut}>Sign out</Button>
            <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create business"}</Button>
          </div>
        </form>
      </section>
    </main>
  );
}
