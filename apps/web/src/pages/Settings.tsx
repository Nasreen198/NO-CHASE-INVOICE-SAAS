import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Navigate, NavLink, useParams } from "react-router-dom";
import { Activity, Briefcase, Building2, CircleUser, ClipboardList, Palette, PlugZap, Send, SlidersHorizontal, UserCog } from "lucide-react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { personName, ThemeSwitch } from "../components/AppShell";
import { supabase } from "../lib/supabase";
import { api, ApiError, type Settings as S } from "../lib/api";
import { useAuth } from "../auth/AuthProvider";
import { currencies, timeZones } from "../lib/locale";
import { NAV_EVENT, navFolded, setNavFolded } from "../lib/nav";
import { cn } from "../lib/cn";
import { Team } from "./Team";
import { Audit } from "./Audit";
import { Ops } from "./Ops";
import { MailboxCard } from "../components/Mailbox";
import { AccountingCard } from "../components/Accounting";
import { ServicesSettings } from "../components/Services";

const selectClass =
  "w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60";

const NUMBERS: Array<{ key: keyof S; label: string; min: number; max: number; hint: string }> = [
  { key: "grace_days", label: "Promise grace (days)", min: 0, max: 14, hint: "Wait this long after a promised date before chasing." },
  { key: "min_gap_days", label: "Minimum gap between reminders (days)", min: 3, max: 30, hint: "Never remind the same client more often." },
  { key: "claim_check_days", label: "'Client says paid' check (business days)", min: 1, max: 20, hint: "Hold before asking you to verify." },
  { key: "freshness_days", label: "Payment data freshness (days)", min: 1, max: 7, hint: "Older payment data blocks sending." },
  { key: "escalation_after", label: "Escalate after (reminders)", min: 1, max: 10, hint: "Then a person takes over." },
];

type SectionKey = "company" | "rules" | "sending" | "appearance" | "team" | "audit" | "integrations" | "health";
interface Section { key: SectionKey; label: string; hint: string; icon: typeof Building2; staffOnly?: boolean }
const SECTIONS: Section[] = [
  // You, your company's details and what it sells, in one place (Nasreen, 2026-11-30)
  { key: "company", label: "Your company", hint: "You, company details, services", icon: Building2 },
  { key: "rules", label: "Reminder rules", hint: "When NoChase may chase", icon: SlidersHorizontal },
  { key: "sending", label: "Sending", hint: "Kill switch", icon: Send },
  { key: "appearance", label: "Appearance", hint: "Theme and menu", icon: Palette },
  { key: "team", label: "Team", hint: "People and roles", icon: UserCog },
  { key: "audit", label: "Audit log", hint: "Every change, who and when", icon: ClipboardList },
  { key: "integrations", label: "Integrations", hint: "Email, accounting, WhatsApp", icon: PlugZap },
  { key: "health", label: "NoChase health", hint: "Staff only", icon: Activity, staffOnly: true },
];

/** D59: one Settings area with sections (Admins edit; members and viewers see values read-only). */
export function SettingsArea() {
  const { section } = useParams();
  const { me } = useAuth();
  const visible = SECTIONS.filter((s) => !s.staffOnly || me?.user.is_staff);
  // the old separate pages now live in "Your company"
  if (section === "profile" || section === "business" || section === "services") return <Navigate to="/settings/company" replace />;
  const current = visible.find((s) => s.key === section);
  if (!current) return <Navigate to="/settings/company" replace />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 lg:grid-cols-[230px_minmax(0,1fr)]">
      {/* Laptops: the menu stays put while the page scrolls. Phones and tablets: every section visible at once, in a grid
          that wraps, never a sideways slider (Nasreen, 2026-11-30). */}
      <Panel className="h-fit min-w-0 p-2 lg:sticky lg:top-2.5 lg:max-h-[calc(100dvh-20px)] lg:overflow-y-auto">
        <h2 className="px-2 pb-1.5 pt-1 text-xs font-medium text-muted">Settings</h2>
        <nav aria-label="Settings sections" className="grid grid-cols-2 gap-1 min-[560px]:grid-cols-3 lg:flex lg:flex-col">
          {visible.map((s) => {
            const Icon = s.icon;
            return (
              <NavLink key={s.key} to={`/settings/${s.key}`}
                className={({ isActive }) => cn("flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted hover:bg-card hover:text-ink",
                  isActive && "bg-card2 font-semibold text-ink")}>
                <Icon size={16} className="shrink-0" />
                <span className="flex min-w-0 flex-col">
                  <span className="break-words">{s.label}</span>
                  <span className="hidden truncate text-[11px] font-normal text-dim lg:block">{s.hint}</span>
                </span>
              </NavLink>
            );
          })}
        </nav>
      </Panel>
      <div className="min-w-0">
        {current.key === "team" ? <Team /> : current.key === "audit" ? <Audit /> : current.key === "health" ? <Ops />
          : current.key === "company" ? <YourCompany />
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
  const [busy, setBusy] = useState(false);
  const [confirmKill, setConfirmKill] = useState(false);

  useEffect(() => {
    api<S>("/settings").then(setS).catch((e) => setError(e instanceof Error ? e.message : "Could not load settings"));
  }, []);
  useEffect(() => { setSaved(false); setError(null); setConfirmKill(false); }, [section]);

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
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void save({ name: s.name, time_zone: s.time_zone, home_currency: s.home_currency, reply_to_email: s.reply_to_email,
        address: s.address ?? null, tax_number: s.tax_number ?? null, billing_email: s.billing_email ? s.billing_email.trim() || null : null, invoice_prefix: s.invoice_prefix ?? "INV-" });
    };
    return (
      <Panel>
        <PanelTitle aside={roleNote}>Company details</PanelTitle>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" htmlFor="name"><Input id="name" disabled={!isAdmin} value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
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
          <p className="text-[12px] font-semibold text-ink sm:col-span-2">On your invoices (M9)</p>
          <Field label="Address (optional)" htmlFor="addr" hint="Printed at the top of invoices you make in NoChase.">
            <textarea id="addr" rows={2} maxLength={500} disabled={!isAdmin} className="w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60"
              value={s.address ?? ""} onChange={(e) => setS({ ...s, address: e.target.value || null })} />
          </Field>
          <Field label="Tax number (optional)" htmlFor="taxno" hint="GSTIN, VAT, ABN or similar.">
            <Input id="taxno" maxLength={50} disabled={!isAdmin} value={s.tax_number ?? ""} onChange={(e) => setS({ ...s, tax_number: e.target.value || null })} />
          </Field>
          <Field label="Invoice number prefix" htmlFor="prefix" hint="New invoices get this plus a running number, e.g. INV-0001.">
            <Input id="prefix" maxLength={12} pattern="[A-Za-z0-9\/_.\-]{0,12}" disabled={!isAdmin} value={s.invoice_prefix ?? "INV-"} onChange={(e) => setS({ ...s, invoice_prefix: e.target.value })} />
          </Field>
          {/* One accounts email (Nasreen, 2026-11-30): replies to reminders land here, and it's printed on invoices.
              A different address on invoices is optional. */}
          <Field label="Accounts email" htmlFor="rt" hint="Clients' replies to reminders arrive here, and it's printed on your invoices. Use the mailbox you connect in Integrations. Needed before any reminder is sent.">
            <Input id="rt" type="email" disabled={!isAdmin} value={s.reply_to_email ?? ""} onChange={(e) => setS({ ...s, reply_to_email: e.target.value || null })} />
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
          {footer}
        </form>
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
        <p className="mb-4 text-[12px] text-muted">These numbers decide when NoChase may prepare a reminder. Every reminder still needs a person's approval.</p>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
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
      {saved ? <p className="mt-3 text-[12px] text-ok" role="status">Saved.</p> : null}
      {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
    </Panel>
  );
}

/** Your own name (shown on the account card). Saved on your sign-in account, not on the business. */
/** "Your company": you, your own company's details, and the services it invoices for. Clients are under Clients. */
function YourCompany() {
  return (
    <div className="flex flex-col gap-2.5">
      <p className="rounded-[var(--radius-panel)] bg-panel px-4 py-3 text-[12.5px] text-muted">
        This is about <b className="text-ink">your own business</b>, the one sending the invoices: your name, your company's details (shown on
        invoices and used for reminders) and the services you sell. Your clients' details are on each client's page under <b className="text-ink">Clients</b>.
      </p>
      <Profile />
      <BusinessSettings key="business" section="business" />
      <ServicesSettings />
    </div>
  );
}

function Profile() {
  const { me, session } = useAuth();
  const [name, setName] = useState(() => personName(session));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const v = name.trim();
    if (v.length > 80) { setError("Keep the name under 80 characters."); return; }
    setBusy(true); setError(null); setSaved(false);
    const { error: err } = await supabase.auth.updateUser({ data: { full_name: v } });
    setBusy(false);
    if (err) setError("Couldn't save your name. Try again."); else setSaved(true);
  }
  return (
    <Panel>
      <PanelTitle aside="Only you can change this">You</PanelTitle>
      <form onSubmit={submit} className="grid max-w-md gap-4">
        <Field label="Your name" htmlFor="pname" hint="Shown when you open the round initial at the top right.">
          <Input id="pname" maxLength={80} autoComplete="name" value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
        </Field>
        <Field label="Email" htmlFor="pemail" hint="Your sign-in email. NoChase can't change it.">
          <Input id="pemail" value={me?.user.email ?? ""} disabled readOnly />
        </Field>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>{busy ? "Saving\u2026" : "Save name"}</Button>
          {saved ? <span className="text-[12px] text-ok" role="status">Saved.</span> : null}
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </form>
    </Panel>
  );
}

/** Theme and menu: remembered in this browser only. */
function Appearance() {
  const [folded, setFolded] = useState(() => navFolded());
  useEffect(() => {
    const on = (e: Event) => setFolded(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(NAV_EVENT, on);
    return () => window.removeEventListener(NAV_EVENT, on);
  }, []);
  return (
    <Panel>
      <PanelTitle aside="This browser only">Appearance</PanelTitle>
      <div className="flex flex-col gap-5">
        <Row title="Theme" text="Light or dark. Both use the midnight blue and gold colours."><ThemeSwitch /></Row>
        <Row title="Side menu" text="Fold the menu to icons for more room; hover an icon to see its name. On phones the menu always starts folded.">
          <label className="flex min-h-11 items-center gap-2.5 text-[13px]">
            <input type="checkbox" className="h-6 w-6 accent-accent" checked={folded} onChange={(e) => setNavFolded(e.target.checked)} />
            Show icons only
          </label>
        </Row>
      </div>
    </Panel>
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
    { name: "WhatsApp", what: "Send reminders and receive replies on WhatsApp.", state: <Pill tone="warn">On hold</Pill> },
    { name: "Exchange rates", what: "Daily rates for the dashboard's totals in your home currency. Rates by Exchange Rate API.", state: <Pill tone="ok">On</Pill> },
  ];
  return (
    <Panel>
      <PanelTitle>Integrations</PanelTitle>
      <ul className="flex flex-col">
        <MailboxCard />
        <AccountingCard />
        {items.map((i) => (
          <li key={i.name} className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-3 first:border-t-0">
            <div className="min-w-0 max-w-xl"><p className="text-[13px] font-semibold">{i.name}</p><p className="text-[12px] text-muted">{i.what}</p></div>
            {i.state}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
