import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, NavLink, useLocation, useParams } from "react-router-dom";
import { Activity, Briefcase, Building2, CircleUser, ClipboardList, Palette, PlugZap, Send, SlidersHorizontal, UserCog } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { WhatsAppTile } from "../components/WhatsApp";
import { personName, ThemeSwitch } from "../components/AppShell";
import { supabase } from "../lib/supabase";
import { api, ApiError, type Settings as S } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { currencies, timeZones } from "../lib/locale";
import { previewSound, setSoundOn, SOUND_EVENT, soundOn } from "../lib/sound";
import { cn } from "../lib/cn";
import { Team } from "./Team";
import { Audit } from "./Audit";
import { Ops } from "./Ops";
import { MailboxCard } from "../components/Mailbox";
import { BooksLinkCard } from "../components/Accounting";
import { ServicesSettings } from "../components/Services";
import { DIAL_CODES, defaultDialIso, toE164 } from "../lib/dialCodes";

const selectClass = fieldClass;

const NUMBERS: Array<{ key: keyof S; label: string; min: number; max: number; hint: string }> = [
  { key: "grace_days", label: "Promise grace (days)", min: 0, max: 14, hint: "Wait this long after a promised date before chasing." },
  { key: "min_gap_days", label: "Minimum gap between reminders (days)", min: 3, max: 30, hint: "Never remind the same client more often." },
  { key: "claim_check_days", label: "'Client says paid' check (business days)", min: 1, max: 20, hint: "Hold before asking you to verify." },
  { key: "freshness_days", label: "Payment data freshness (days)", min: 1, max: 7, hint: "Older payment data blocks sending." },
  { key: "escalation_after", label: "Escalate after (reminders)", min: 1, max: 10, hint: "Then a person takes over." },
];

type SectionKey = "business" | "rules" | "sending" | "appearance" | "team" | "activity" | "integrations" | "health";
interface Section { key: SectionKey; label: string; hint: string; icon: typeof Building2; staffOnly?: boolean }
const SECTIONS: Section[] = [
  // You, your company's details and what it sells, in one place (Nasreen, 2026-11-30)
  { key: "business", label: "Business profile", hint: "You, your company, services", icon: Building2 },
  { key: "rules", label: "Reminder rules", hint: "When NoChase may chase", icon: SlidersHorizontal },
  { key: "sending", label: "Sending", hint: "Kill switch", icon: Send },
  { key: "appearance", label: "Appearance", hint: "Theme, menu and sound", icon: Palette },
  { key: "team", label: "Team", hint: "People and roles", icon: UserCog },
  // 2026-12-08: the Audit log is now the Activity log (Nasreen); /settings/audit still works
  { key: "activity", label: "Activity log", hint: "Who did what, and when", icon: ClipboardList },
  { key: "integrations", label: "Integrations", hint: "Email, accounting, WhatsApp", icon: PlugZap },
  { key: "health", label: "NoChase health", hint: "Staff only", icon: Activity, staffOnly: true },
];

/** D59: one Settings area with sections (Admins edit; members and viewers see values read-only). */
export function SettingsArea() {
  const { section } = useParams();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const { me } = useAuth();
  const visible = SECTIONS.filter((s) => !s.staffOnly || me?.user.is_staff);
  // the old separate pages now live in "Business profile"
  if (section === "profile" || section === "company" || section === "services") return <Navigate to="/settings/business" replace />;
  // the old address of the Activity log, with its filters (?customer=, ?entity_id=)
  if (section === "audit") return <Navigate to={`/settings/activity${search}`} replace />;
  // back from the accounting sign-in (the API sends people here): the Xero page confirms it
  if (section === "integrations" && params.get("accounting") === "back") return <Navigate to={`/integrations/xero${search}`} replace />;
  const current = visible.find((s) => s.key === section);
  if (!current) return <Navigate to="/settings/business" replace />;
  return (
    // The Settings menu sits on the side at every size and stays put under the title bar while the page scrolls
    // (Nasreen, 2026-12-01): icons only on phones, labels from tablets, labels and hints on laptops.
    <div className="grid grid-cols-[52px_minmax(0,1fr)] items-start gap-2.5 sm:grid-cols-[180px_minmax(0,1fr)] lg:grid-cols-[230px_minmax(0,1fr)]">
      <Panel className="sticky top-[94px] max-h-[calc(100dvh-104px)] min-w-0 overflow-y-auto p-1.5 sm:p-2">
        <h2 className="sr-only px-2 pb-1.5 pt-1 text-xs font-medium text-muted sm:not-sr-only sm:block">Settings</h2>
        <nav aria-label="Settings sections" className="flex flex-col gap-1">
          {visible.map((s) => {
            const Icon = s.icon;
            return (
              <NavLink key={s.key} to={`/settings/${s.key}`}
                title={s.label}
                className={({ isActive }) => cn("flex min-h-10 min-w-0 items-center justify-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-muted hover:bg-card hover:text-ink sm:justify-start sm:px-2.5",
                  isActive && "bg-card2 font-semibold text-ink")}>
                <Icon size={17} className="shrink-0" />
                <span className="sr-only flex min-w-0 flex-col sm:not-sr-only sm:flex">
                  <span className="break-words">{s.label}</span>
                  <span className="hidden truncate text-[11px] font-normal text-dim lg:block">{s.hint}</span>
                </span>
              </NavLink>
            );
          })}
        </nav>
      </Panel>
      <div className="min-w-0">
        {current.key === "team" ? <Team /> : current.key === "activity" ? <Audit /> : current.key === "health" ? <Ops />
          : current.key === "appearance" ? <Appearance /> : current.key === "integrations" ? <Integrations />
          : <BusinessSettings key={current.key} section={current.key} />}
      </div>
    </div>
  );
}

/** Business, Reminder rules and Sending: the same settings record, one part per section. */
function BusinessSettings({ section }: { section: "business" | "rules" | "sending" }) {
  const { me, refreshMe } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [s, setS] = useState<S | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  // approved reminders sent back for review after the accounts email changed (gap report A1)
  const [paused, setPaused] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);
  const { session } = useAuth();
  const [personNameDraft, setPersonNameDraft] = useState(() => personName(session));
  const [phone, setPhone] = useState<{ iso: string; number: string } | null>(null);
  // a saved number split back into its country and the rest, for the two fields
  const splitPhone = (e164: string | null | undefined) => {
    if (!e164) return { iso: defaultDialIso(s?.home_currency), number: "" };
    const d = [...DIAL_CODES].sort((a, b) => b.dial.length - a.dial.length).find((x) => e164.startsWith(`+${x.dial}`));
    return d ? { iso: d.iso, number: e164.slice(d.dial.length + 1) } : { iso: defaultDialIso(s?.home_currency), number: e164 };
  };

  useEffect(() => {
    api<S>("/settings").then(setS).catch((e) => setError(e instanceof Error ? e.message : "Could not load settings"));
  }, []);
  useEffect(() => { setSaved(false); setError(null); setConfirmKill(false); setPaused(0); }, [section]);

  async function save(changes: Partial<S>) {
    setBusy(true);
    setError(null);
    setSaved(false);
    setPaused(0);
    try {
      const r = await api<S & { paused_reminders?: number }>("/settings", { method: "PATCH", body: changes });
      setPaused(r.paused_reminders ?? 0);
      setS(r);
      setSaved(true);
      await refreshMe();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <Panel>{error ? <ErrorNote>{error}</ErrorNote> : <p className="text-muted">Loading settings…</p>}</Panel>;
  const roleNote = isAdmin ? "Admin" : "Read-only for your role";
  const footer = (
    <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
      {isAdmin ? <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button> : null}
      {saved ? <span className="text-[12px] text-ok" role="status">Saved. Changes apply at the next evaluation.</span> : null}
      {error ? <div className="w-full"><ErrorNote>{error}</ErrorNote></div> : null}
    </div>
  );

  if (section === "business") {
    const phoneTyped = phone ?? splitPhone(s.phone_e164);
    const submit = async (e: FormEvent) => {
      e.preventDefault();
      setError(null);
      const v = personNameDraft.trim();
      if (v.length > 80) { setError("Keep your name under 80 characters."); return; }
      let phoneE164: string | null = null;
      if (phoneTyped.number.trim()) {
        phoneE164 = toE164(phoneTyped.iso, phoneTyped.number);
        if (!phoneE164) { setError("Check the contact number: type it without the country code and choose the code from the list."); return; }
      }
      if (v !== personName(session)) {
        const { error: err } = await supabase.auth.updateUser({ data: { full_name: v } });
        if (err) { setError("Couldn't save your name. Try again."); return; }
      }
      if (isAdmin) {
        await save({ name: s.name, time_zone: s.time_zone, home_currency: s.home_currency, reply_to_email: s.reply_to_email, phone_e164: phoneE164,
          address: s.address ?? null, tax_number: s.tax_number ?? null, billing_email: s.billing_email ? s.billing_email.trim() || null : null, invoice_prefix: s.invoice_prefix ?? "INV-" });
        setPhone(null);
      } else setSaved(true);
    };
    return (
      <Panel>
        {/* D74 (Nasreen, 2026-12-01): one form for the business using NoChase: you, the company, its contact number,
            and the services it sells. Clients' details are on their own pages. */}
        <PanelTitle aside={roleNote}>Business profile</PanelTitle>
        <form onSubmit={(e) => void submit(e)} className="grid gap-4 lg:grid-cols-2">
          <Field label="Your name" htmlFor="pname" hint="Used in the greeting and the account menu. Only you can change it.">
            <Input id="pname" maxLength={80} autoComplete="name" value={personNameDraft} onChange={(e) => { setPersonNameDraft(e.target.value); setSaved(false); }} />
          </Field>
          <Field label="Your sign-in email" htmlFor="pemail" hint="NoChase can't change it.">
            <Input id="pemail" value={me?.user.email ?? ""} disabled readOnly />
          </Field>
          <Field label="Business name" htmlFor="name"><Input id="name" required disabled={!isAdmin} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label="Contact number" htmlFor="bphone" hint="Printed on your invoices.">
            <div className="flex gap-2">
              <select aria-label="Country code" disabled={!isAdmin} className={`${selectClass.replace("w-full ", "")} w-[112px] shrink-0 xl:w-[150px]`} value={phoneTyped.iso}
                onChange={(e) => setPhone({ ...phoneTyped, iso: e.target.value })}>
                {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
              </select>
              <Input id="bphone" className="min-w-0 flex-1" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} disabled={!isAdmin} placeholder="98765 43210"
                value={phoneTyped.number} aria-invalid={phoneTyped.number !== "" && !toE164(phoneTyped.iso, phoneTyped.number)}
                onChange={(e) => setPhone({ ...phoneTyped, number: e.target.value })} />
            </div>
          </Field>
          {/* One accounts email (Nasreen, 2026-11-30): replies to reminders land here, and it's printed on invoices. */}
          <Field label="Accounts email" htmlFor="rt" hint="Clients' replies to reminders arrive here, and it's printed on your invoices. Use the mailbox you connect in Integrations. Needed before any reminder is sent.">
            <Input id="rt" type="email" disabled={!isAdmin} value={s.reply_to_email ?? ""} onChange={(e) => setS({ ...s, reply_to_email: e.target.value || null })} />
          </Field>
          <Field label="Invoice number prefix" htmlFor="prefix" hint="New invoices get this plus a running number, e.g. INV-0001.">
            <Input id="prefix" maxLength={12} pattern="[A-Za-z0-9\/_.\-]{0,12}" disabled={!isAdmin} value={s.invoice_prefix ?? "INV-"} onChange={(e) => setS({ ...s, invoice_prefix: e.target.value })} />
          </Field>
          <Field label="Address (optional)" htmlFor="addr" hint="Printed at the top of your invoices.">
            <textarea id="addr" rows={2} maxLength={500} disabled={!isAdmin} className={fieldClass}
              value={s.address ?? ""} onChange={(e) => setS({ ...s, address: e.target.value || null })} />
          </Field>
          <Field label="Tax number (optional)" htmlFor="taxno" hint="GSTIN, VAT, ABN or similar.">
            <Input id="taxno" maxLength={50} disabled={!isAdmin} value={s.tax_number ?? ""} onChange={(e) => setS({ ...s, tax_number: e.target.value || null })} />
          </Field>
          <Field label="Time zone" htmlFor="tz" hint="Decides what 'today' means for due dates and the daily check.">
            <select id="tz" className={selectClass} disabled={!isAdmin} value={s.time_zone} onChange={(e) => setS({ ...s, time_zone: e.target.value })}>
              {timeZones(s.time_zone).map((z) => <option key={z} value={z}>{z.replaceAll("_", " ")}</option>)}
            </select>
          </Field>
          <Field label="Home currency" htmlFor="hc" hint="The dashboard shows totals converted into this currency (approximate, daily rates).">
            <select id="hc" className={selectClass} disabled={!isAdmin} value={s.home_currency} onChange={(e) => setS({ ...s, home_currency: e.target.value })}>
              {currencies().map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <label className="flex min-h-11 items-center gap-2 text-[13px]">
              <input type="checkbox" disabled={!isAdmin} checked={s.billing_email != null}
                onChange={(e) => setS({ ...s, billing_email: e.target.checked ? (s.billing_email ?? "") : null })} />
              Show a different email on invoices
            </label>
            {s.billing_email != null ? (
              <Field label="Email on invoices" htmlFor="bill" hint="Printed on invoices instead of the accounts email, for questions about paying.">
                <Input id="bill" type="email" maxLength={254} required disabled={!isAdmin} value={s.billing_email} onChange={(e) => setS({ ...s, billing_email: e.target.value })} />
              </Field>
            ) : null}
          </div>
          {/* everyone saves their own name here; only Admins change the business fields */}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : isAdmin ? "Save changes" : "Save my name"}</Button>
            {saved ? <span className="text-[12px] text-ok" role="status">Saved.</span> : null}
            {paused ? <PausedNote count={paused} why="the accounts email changed" /> : null}
            {error ? <div className="w-full"><ErrorNote>{error}</ErrorNote></div> : null}
          </div>
        </form>
        <div className="mt-5 border-t border-line pt-4">
          <ServicesSettings embedded />
        </div>
      </Panel>
    );
  }

  if (section === "rules") {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      const empty = NUMBERS.filter((n) => Number.isNaN(s[n.key] as number));
      if (empty.length) { setError(`Please fill in: ${empty.map((n) => n.label).join(", ")}.`); return; }
      void save({ ...Object.fromEntries(NUMBERS.map((n) => [n.key, s[n.key]])), admin_only_approval: s.admin_only_approval } as Partial<S>);
    };
    return (
      <Panel>
        <PanelTitle aside={roleNote}>Reminder rules</PanelTitle>
        <p className="mb-4 text-[12px] text-muted">Every reminder still needs approval.</p>
        <form onSubmit={submit} className="grid gap-4 lg:grid-cols-2">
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
          {footer}
        </form>
      </Panel>
    );
  }

  const autoReplies = s.whatsapp_auto_replies === true; // off until an Admin switches it on
  return (
    <Panel>
      <PanelTitle>Sending (kill switch)</PanelTitle>
      <div className="mb-3 flex items-center gap-2">
        <span className="text-[13px]">Status:</span>
        {s.sending_enabled ? <Pill tone="ok">Sending on</Pill> : <Pill tone="warn">Sending off</Pill>}
      </div>
      <p className="mb-4 max-w-2xl text-[12px] text-muted">
        When off, nothing is sent. Approved reminders wait: after switching it on, press Send on each one again. Even when on, every email needs a
        person's approval and passes the final re-check, and in the demo only test inboxes can receive it.
      </p>
      {isAdmin ? (
        confirmKill ? (
          // On-page confirmation (browser pop-ups are blocked in some embedded browsers, so window.confirm is not used).
          <div role="group" aria-label="Confirm" className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
            <span>{s.sending_enabled ? "Turn sending OFF? Nothing will be sent until it is turned back on." : "Turn sending ON? Approved reminders can then be sent (to test inboxes only)."}</span>
            <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => { setConfirmKill(false); void save({ sending_enabled: !s.sending_enabled }); }}>Yes</Button>
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setConfirmKill(false)}>No</Button>
          </div>
        ) : (
          <Button variant={s.sending_enabled ? "accent" : "ghost"} disabled={busy} onClick={() => setConfirmKill(true)}>
            {s.sending_enabled ? "Turn sending off" : "Turn sending on"}
          </Button>
        )
      ) : (
        <p className="text-[12px] text-dim">Only Admins can change this.</p>
      )}
      <div className="mt-6 border-t border-line pt-4">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="text-[13px] font-semibold">Automatic WhatsApp replies</h3>
          {autoReplies ? <Pill tone="ok">On</Pill> : <Pill tone="warn">Off</Pill>}
        </div>
        <p className="mb-3 max-w-2xl text-[12px] text-muted">
          Off until an Admin turns it on. When on and a client taps a button on a WhatsApp reminder, NoChase sends one fixed reply at once (for example "On what date will you pay?").
          Reminders themselves are never automatic. When this is off, no such reply is sent: the client's tap appears in Replies as a note and you
          contact them yourself. The confirmation of a STOP is always sent.
        </p>
        {isAdmin ? (
          <Button variant={autoReplies ? "accent" : "ghost"} disabled={busy} onClick={() => void save({ whatsapp_auto_replies: !autoReplies })}>
            {autoReplies ? "Turn automatic replies off" : "Turn automatic replies on"}
          </Button>
        ) : (
          <p className="text-[12px] text-dim">Only Admins can change this.</p>
        )}
      </div>
      <div className="mt-6 border-t border-line pt-4">
        <div className="mb-2 flex items-center gap-2">
          <h3 className="text-[13px] font-semibold">WhatsApp simulation mode</h3>
          {s.whatsapp_simulation ? <Pill tone="warn">On: nothing goes to WhatsApp</Pill> : <Pill>Off</Pill>}
        </div>
        <p className="mb-3 max-w-2xl text-[12px] text-muted">
          For testing and demonstrations. When on, WhatsApp reminders and replies appear on an on-screen phone and nothing is sent to WhatsApp, even
          if sending is on. Everything else is real: a simulated reminder still needs approval, is marked as sent and counts for the gap between
          reminders. Emails are not simulated: they follow the sending switch above.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {isAdmin ? (
            <Button variant={s.whatsapp_simulation ? "accent" : "ghost"} disabled={busy} onClick={() => void save({ whatsapp_simulation: !s.whatsapp_simulation })}>
              {s.whatsapp_simulation ? "Turn simulation off" : "Turn simulation on"}
            </Button>
          ) : (
            <p className="text-[12px] text-dim">Only Admins can change this.</p>
          )}
          {s.whatsapp_simulation ? <Link className="text-[12.5px] text-accent2 underline" to="/whatsapp-simulator">Open the simulator</Link> : null}
        </div>
      </div>
      {saved ? <p className="mt-3 text-[12px] text-ok" role="status">Saved.</p> : null}
      {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
    </Panel>
  );
}

/** Your own name (shown on the account card). Saved on your sign-in account, not on the business. */
/** Theme and sound: remembered in this browser only. */
function Appearance() {
  return (
    <Panel>
      <PanelTitle aside="This browser only">Appearance</PanelTitle>
      <div className="flex flex-col gap-5">
        <Row title="Theme" text="Light or dark."><ThemeSwitch /></Row>
        <SoundRow />
      </div>
    </Panel>
  );
}

/**
 * Notification sound (2026-12-08): on or off in this browser, with a preview. It plays only after you've clicked or
 * typed on the page (browsers block sound before that), for new things in the bell; the bell works the same without it.
 */
function SoundRow() {
  const [on, setOn] = useState(() => soundOn());
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    const ev = (e: Event) => setOn(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(SOUND_EVENT, ev);
    return () => window.removeEventListener(SOUND_EVENT, ev);
  }, []);
  async function preview() {
    const r = await previewSound();
    setNote(r === "played" ? { ok: true, text: "Played. If you heard nothing, check your device's volume." }
      : r === "unsupported" ? { ok: false, text: "This browser can't play sounds. The bell still shows everything new." }
      : { ok: false, text: "Your browser blocked the sound. Allow sound for this site in the browser's site settings, then try again. The bell still shows everything new." });
  }
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-md">
          <p className="text-[13px] font-semibold">Notification sound</p>
          <p className="text-[12px] text-muted">A short chime when something new reaches the bell.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2.5">
          <label className="flex min-h-11 items-center gap-2.5 text-[13px]">
            <input type="checkbox" className="h-6 w-6 accent-accent" checked={on} onChange={(e) => { setSoundOn(e.target.checked); setNote(null); }} />
            Play a sound
          </label>
          <Button type="button" variant="ghost" disabled={!on} onClick={() => void preview()}>Play a preview</Button>
        </div>
      </div>
      {note ? <p role="status" className={cn("text-[12px]", note.ok ? "text-ok" : "text-accent2")}>{note.text}</p> : null}
    </div>
  );
}

function Row({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="min-w-0 max-w-md"><p className="text-[13px] font-semibold">{title}</p><p className="text-[12px] text-muted">{text}</p></div>
      <div className="ml-auto">{children}</div>
    </div>
  );
}

/** What can be connected (D60): the mailbox (M10), the accounting tool (M11), and what is on hold. */
function Integrations() {
  const items: Array<{ name: string; what: string; state: ReactNode }> = [
    { name: "Exchange rates", what: "Daily rates for the dashboard's totals in your home currency. Rates by Exchange Rate API.", state: <Pill tone="ok">On</Pill> },
  ];
  return (
    <Panel>
      <PanelTitle>Integrations</PanelTitle>
      <p className="-mt-1 mb-3 max-w-3xl text-[12.5px] text-muted">Read only: NoChase never sends from your mailbox or changes your books.</p>
      {/* Phase B: one card per integration (the cards keep their own content and actions) */}
      <ul className="grid gap-2.5 lg:grid-cols-2 [&>li]:!rounded-xl [&>li]:!border [&>li]:!border-edge [&>li]:!bg-raised [&>li]:!px-4 [&>li]:!py-3.5">
        <MailboxCard />
        <BooksLinkCard />
        <WhatsAppTile />
        {items.map((i) => (
          <li key={i.name} className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 max-w-xl"><p className="text-[13px] font-semibold">{i.name}</p><p className="text-[12px] text-muted">{i.what}</p></div>
            {i.state}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Approved reminders went back to Approvals (gap report A1): they need a person's check before they can be sent. */
export function PausedNote({ count, why }: { count: number; why: string }) {
  return (
    <p role="status" className="w-full text-[12px] font-semibold text-accent2">
      {count === 1 ? "1 approved reminder was" : `${count} approved reminders were`} paused because {why}.{" "}
      <Link to="/approvals" className="underline">Check {count === 1 ? "it" : "them"} in Approvals</Link> and approve again; nothing is sent until you do.
    </p>
  );
}
