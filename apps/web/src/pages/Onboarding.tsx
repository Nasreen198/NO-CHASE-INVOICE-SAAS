import { useMemo, useState, type FormEvent } from "react";
import { AuthFrame } from "../components/AuthFrame";
import { Button, ErrorNote, Field, fieldClass, Input } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { browserTimeZone, currencies, timeZones } from "../lib/locale";
import { useAuth } from "../auth/AuthProvider";
import { DIAL_CODES, defaultDialIso, toE164 } from "../lib/dialCodes";

const selectClass = fieldClass;

/** Onboarding (W1): create the business. The time zone is suggested from the browser (no country default). */
export function Onboarding() {
  const { refreshMe, signOut, me } = useAuth();
  const zones = useMemo(() => timeZones(), []);
  const currencyList = useMemo(() => currencies(), []);
  const [name, setName] = useState("");
  const [timeZone, setTimeZone] = useState(browserTimeZone());
  const [currency, setCurrency] = useState("USD");
  const [replyTo, setReplyTo] = useState(me?.user.email ?? "");
  // Phase B: the business's contact number (required at setup; the same rule as Settings, sent as phone_e164)
  const [dial, setDial] = useState(defaultDialIso("USD"));
  const [dialTouched, setDialTouched] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!phone.trim()) { setError("Add a contact number: it is printed on your invoices so clients can reach you."); return; }
    const phoneE164 = toE164(dial, phone);
    if (!phoneE164) { setError("Check the contact number: type it without the country code and choose the code from the list."); return; }
    setBusy(true);
    try {
      await api("/businesses", {
        method: "POST",
        body: { name: name.trim(), time_zone: timeZone, home_currency: currency, reply_to_email: replyTo.trim() || null, phone_e164: phoneE164 },
      });
      await refreshMe();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create the business.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame wide>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-accent2">Get started</p>
        <h1 className="mt-1 text-[20px] font-semibold tracking-tight">Your business</h1>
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
            <select id="cur" value={currency} onChange={(e) => { setCurrency(e.target.value); if (!dialTouched) setDial(defaultDialIso(e.target.value)); }} className={selectClass}>
              {currencyList.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Accounts email" htmlFor="reply" hint="Clients' replies to reminders arrive here, and it's printed on your invoices.">
            <Input id="reply" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
          </Field>
          <Field label="Contact number" htmlFor="bphone" hint="Printed on your invoices. Type it without the country code; you can change it later in Settings.">
            <div className="flex gap-2">
              <select aria-label="Country code" className={`${selectClass.replace("w-full ", "")} w-[112px] shrink-0 sm:w-[150px]`} value={dial} onChange={(e) => { setDial(e.target.value); setDialTouched(true); }}>
                {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
              </select>
              <Input id="bphone" className="min-w-0 flex-1" type="tel" inputMode="tel" autoComplete="tel-national" required maxLength={20} placeholder="98765 43210" value={phone}
                aria-invalid={phone.trim() !== "" && !toE164(dial, phone)} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </Field>
          {error ? <ErrorNote>{error}</ErrorNote> : null}
          <div className="flex items-center justify-between gap-2">
            <Button type="button" variant="ghost" onClick={signOut}>Sign out</Button>
            <Button type="submit" variant="accent" className="min-h-10" disabled={busy}>{busy ? "Creating…" : "Create business"}</Button>
          </div>
        </form>
    </AuthFrame>
  );
}
