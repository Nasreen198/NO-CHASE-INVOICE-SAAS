import { useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { api, ApiError, type Settings as S } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { currencies, timeZones } from "../lib/locale";

const selectClass =
  "w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60";

const NUMBERS: Array<{ key: keyof S; label: string; min: number; max: number; hint: string }> = [
  { key: "grace_days", label: "Promise grace (days)", min: 0, max: 14, hint: "Wait this long after a promised date before chasing." },
  { key: "min_gap_days", label: "Minimum gap between reminders (days)", min: 3, max: 30, hint: "Never remind the same client more often." },
  { key: "claim_check_days", label: "'Client says paid' check (business days)", min: 1, max: 20, hint: "Hold before asking you to verify." },
  { key: "freshness_days", label: "Payment data freshness (days)", min: 1, max: 7, hint: "Older payment data blocks sending." },
  { key: "escalation_after", label: "Escalate after (reminders)", min: 1, max: 10, hint: "Then a person takes over." },
];

/** FR-22: settings and kill switch. Admins edit; members and viewers see values read-only. */
export function Settings() {
  const { me, refreshMe } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<S>("/settings").then(setS).catch((e) => setError(e instanceof Error ? e.message : "Could not load settings"));
  }, []);

  async function save(changes: Partial<S>) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      setS(await api<S>("/settings", { method: "PATCH", body: changes }));
      setSaved(true);
      await refreshMe();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!s) return;
    const empty = NUMBERS.filter((n) => Number.isNaN(s[n.key] as number));
    if (empty.length) {
      setError(`Please fill in: ${empty.map((n) => n.label).join(", ")}.`);
      return;
    }
    const { sending_enabled: _ks, ...rest } = s;
    void save(rest);
  }

  if (!s) return <Panel>{error ? <ErrorNote>{error}</ErrorNote> : <p className="text-muted">Loading settings…</p>}</Panel>;

  return (
    <div className="grid gap-2.5 lg:grid-cols-[2fr_1fr]">
      <Panel>
        <PanelTitle aside={isAdmin ? "Admin" : "Read-only for your role"}>Business settings</PanelTitle>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" htmlFor="name"><Input id="name" disabled={!isAdmin} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label="Time zone" htmlFor="tz">
            <select id="tz" className={selectClass} disabled={!isAdmin} value={s.time_zone} onChange={(e) => setS({ ...s, time_zone: e.target.value })}>
              {timeZones(s.time_zone).map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Home currency" htmlFor="hc">
            <select id="hc" className={selectClass} disabled={!isAdmin} value={s.home_currency} onChange={(e) => setS({ ...s, home_currency: e.target.value })}>
              {currencies().map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Reply-to email" htmlFor="rt"><Input id="rt" type="email" disabled={!isAdmin} value={s.reply_to_email ?? ""} onChange={(e) => setS({ ...s, reply_to_email: e.target.value || null })} /></Field>
          {NUMBERS.map((n) => (
            <Field key={n.key} label={n.label} htmlFor={n.key} hint={`${n.hint} (${n.min}–${n.max})`}>
              <Input id={n.key} type="number" min={n.min} max={n.max} step={1} required disabled={!isAdmin}
                value={Number.isNaN(s[n.key] as number) ? "" : String(s[n.key])}
                onChange={(e) => setS({ ...s, [n.key]: e.target.value === "" ? Number.NaN : Number(e.target.value) })} />
            </Field>
          ))}
          <label className="flex min-h-11 items-center gap-2.5 text-[13px] sm:col-span-2">
            <input type="checkbox" className="h-6 w-6 accent-accent" disabled={!isAdmin} checked={s.admin_only_approval} onChange={(e) => setS({ ...s, admin_only_approval: e.target.checked })} />
            Only Admins can approve reminders
          </label>
          <div className="flex items-center gap-3 sm:col-span-2">
            {isAdmin ? <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button> : null}
            {saved ? <span className="text-[12px] text-ok" role="status">Saved. Changes apply at the next evaluation.</span> : null}
          </div>
          {error ? <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div> : null}
        </form>
      </Panel>
      <Panel>
        <PanelTitle>Sending (kill switch)</PanelTitle>
        <div className="mb-3 flex items-center gap-2">
          <span className="text-[13px]">Status:</span>
          {s.sending_enabled ? <Pill tone="ok">Sending on</Pill> : <Pill tone="warn">Sending off</Pill>}
        </div>
        <p className="mb-4 text-[12px] text-muted">
          When off, nothing is sent: approved reminders stay queued. Sending itself is built in Milestone 5; until then nothing can be sent either way.
        </p>
        {isAdmin ? (
          <Button
            variant={s.sending_enabled ? "accent" : "ghost"}
            disabled={busy}
            onClick={() => {
              const next = !s.sending_enabled;
              if (window.confirm(next ? "Turn sending ON? Once sending is built (Milestone 5), approved reminders could then be sent to test inboxes." : "Turn sending OFF? Nothing will be sent until you turn it back on.")) {
                void save({ sending_enabled: next });
              }
            }}
          >
            {s.sending_enabled ? "Turn sending off" : "Turn sending on"}
          </Button>
        ) : (
          <p className="text-[12px] text-dim">Only Admins can change this.</p>
        )}
      </Panel>
    </div>
  );
}
