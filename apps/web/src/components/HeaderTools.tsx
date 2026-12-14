/**
 * Title-bar tools (UI redesign Phase B, 2026-12-04): Ctrl+K search over invoices and clients, a bell that lists what
 * waits for a person, and the Create menu (existing actions only). Everything comes from existing read endpoints.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, ChevronDown, CornerDownLeft, FilePlus2, FileText, Inbox, LayoutGrid, ListOrdered, MailCheck, MessageSquare, Search, Settings, Upload, CreditCard, Users, CheckSquare } from "lucide-react";
import { useAuth } from "../auth/AuthProvider";
import { api, type Draft } from "../lib/api";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";
import { useRefresh } from "./Activity";
import { chime, newSinceLastCheck, unlockOnFirstGesture } from "../lib/sound";

/** Closes a small menu on a click outside, on Esc and when the page changes. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc); };
  }, [open]);
  return { open, setOpen, box };
}

/* ------------------------------------------------------------------ Ctrl+K search */

interface Hit { key: string; group: "Invoices" | "Clients" | "Go to"; title: string; sub?: string; to: string; icon: ReactNode }
const PAGES: Array<Omit<Hit, "key" | "group">> = [
  { title: "Dashboard", to: "/", icon: <LayoutGrid size={15} /> },
  { title: "Invoices", to: "/invoices", icon: <FileText size={15} /> },
  { title: "Priority", to: "/priority", icon: <ListOrdered size={15} /> },
  { title: "Approvals", to: "/approvals", icon: <CheckSquare size={15} /> },
  { title: "Clients", to: "/clients", icon: <Users size={15} /> },
  { title: "Replies", to: "/replies", icon: <MessageSquare size={15} /> },
  { title: "Payments", to: "/payments", icon: <CreditCard size={15} /> },
  { title: "Settings", to: "/settings/business", icon: <Settings size={15} /> },
];
const WRITE_PAGES: Array<Omit<Hit, "key" | "group">> = [
  { title: "New invoice", to: "/invoices/new", icon: <FilePlus2 size={15} /> },
  { title: "Import invoices", to: "/import", icon: <Upload size={15} /> },
  { title: "Import payments", to: "/payments/import", icon: <CreditCard size={15} /> },
];
interface InvHit { id: string; invoice_number: string; customer_name: string; balance_minor: string; currency: string; currency_exponent: number; status: { label: string } }
interface ClientHit { id: string; name: string; email: string | null; open_invoices: number }

export function CommandSearch() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const ticket = useRef(0);
  const opener = useRef<HTMLElement | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const listId = useId();
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);

  const show = useCallback(() => { opener.current = document.activeElement as HTMLElement | null; setOpen(true); setQ(""); setActive(0); setErr(null); }, []);
  const close = useCallback(() => { setOpen(false); opener.current?.focus?.(); }, []);
  // Ctrl+K / ⌘K anywhere opens it; again closes it
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (open) close(); else show(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, show, close]);
  useEffect(() => { if (open) setTimeout(() => input.current?.focus(), 0); }, [open]);

  const pages = [...(canWrite ? WRITE_PAGES : []), ...PAGES];
  const goTo = (term: string) => pages.filter((p) => !term || p.title.toLowerCase().includes(term.toLowerCase()))
    .map((p) => ({ ...p, key: `p${p.to}`, group: "Go to" as const }));
  // invoices and clients from the existing list endpoints; only the newest answer is shown
  useEffect(() => {
    if (!open) return;
    const term = q.trim();
    const t = ++ticket.current;
    setHits(goTo(term)); setActive(0); // never leave hits for older words on screen (Enter would open them)
    if (!term) { setBusy(false); return; }
    setBusy(true);
    const timer = setTimeout(() => {
      const enc = encodeURIComponent(term);
      Promise.all([
        api<{ items: InvHit[] }>(`/invoices?q=${enc}&limit=6`).then((r) => r.items ?? []),
        api<{ clients: ClientHit[] }>(`/clients/overview?q=${enc}&limit=5`).then((r) => r.clients ?? []),
      ]).then(([inv, cl]) => {
        if (t !== ticket.current) return;
        setErr(null);
        setHits([
          ...inv.map((i) => ({ key: `i${i.id}`, group: "Invoices" as const, title: `${i.invoice_number} · ${i.customer_name}`, sub: `${formatMoney(i.balance_minor, i.currency, i.currency_exponent)} owed · ${i.status.label}`, to: `/invoices/${i.id}`, icon: <FileText size={15} /> })),
          ...cl.map((c) => ({ key: `c${c.id}`, group: "Clients" as const, title: c.name, sub: [c.email, c.open_invoices ? `${c.open_invoices} open invoice${c.open_invoices === 1 ? "" : "s"}` : "no open invoices"].filter(Boolean).join(" · "), to: `/clients/${c.id}`, icon: <Users size={15} /> })),
          ...goTo(term),
        ]);
        setActive(0);
      }).catch((e) => { if (t === ticket.current) { setErr(e instanceof Error ? e.message : "Search failed"); setHits(goTo(term)); } })
        .finally(() => { if (t === ticket.current) setBusy(false); });
    }, 250);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, open]);

  const pick = (h: Hit) => { setOpen(false); nav(h.to); };
  function onKey(e: ReactKeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter" && hits[active]) { e.preventDefault(); pick(hits[active]!); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") e.preventDefault(); // focus stays in the search while it is open
  }
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const groups = ["Invoices", "Clients", "Go to"] as const;
  return (
    <>
      <button type="button" onClick={show} aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K"
        className="flex h-9 min-w-9 items-center justify-center gap-2 rounded-xl border border-side-line bg-side2 px-2 text-[12.5px] text-side-muted transition-colors hover:border-side-muted hover:text-side-ink xl:w-[240px] xl:justify-start xl:px-2.5 2xl:w-[280px]">
        <Search size={15} aria-hidden className="shrink-0" />
        <span className="hidden truncate xl:inline">Search…</span><span className="sr-only">Search invoices and clients</span>
        <kbd className="ml-auto hidden shrink-0 whitespace-nowrap rounded-md border border-side-line px-1.5 py-px font-sans text-[10.5px] text-side-muted xl:inline">{mac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      {open ? (
        <div className="nc-pop fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-3 pt-[12vh] text-ink" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div role="dialog" aria-modal="true" aria-label="Search invoices, clients and pages" className="w-full max-w-[560px] overflow-hidden rounded-[var(--radius-panel)] border border-edge bg-panel shadow-2xl">
            <div className="nc-search-row flex items-center gap-2.5 border-b-2 border-line px-3.5">
              <Search size={16} aria-hidden className="shrink-0 text-dim" />
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Invoice number, client, or a page…"
                role="combobox" aria-expanded aria-controls={listId} aria-activedescendant={hits[active] ? `${listId}-${hits[active]!.key}` : undefined} aria-autocomplete="list"
                aria-label="Search" className="h-12 min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-dim" maxLength={100} />
              <kbd className="rounded-md border border-edge px-1.5 py-px text-[10.5px] text-dim">Esc</kbd>
            </div>
            <div className="max-h-[min(420px,60vh)] overflow-y-auto p-1.5">
              <p className="sr-only" role="status">{busy ? "Searching…" : `${hits.length} results`}</p>
              {err ? <p className="px-2.5 py-2 text-[12px] text-accent2">Couldn't search invoices and clients: {err}</p> : null}
              {!busy && q.trim() && !hits.length ? <p className="px-2.5 py-6 text-center text-[12.5px] text-muted">Nothing matches “{q.trim()}”.</p> : null}
              <ul id={listId} role="listbox" aria-label="Results">
                {groups.map((g) => {
                  const items = hits.filter((h) => h.group === g);
                  if (!items.length) return null;
                  return (
                    <li key={g} role="presentation">
                      <p className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-dim">{g}</p>
                      <ul role="presentation">
                        {items.map((h) => {
                          const i = hits.indexOf(h);
                          return (
                            <li key={h.key} id={`${listId}-${h.key}`} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(h); }}
                              className={cn("flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2", i === active ? "bg-card2" : "")}>
                              <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-card text-muted">{h.icon}</span>
                              <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{h.title}</span>{h.sub ? <span className="num block truncate text-[11.5px] text-muted">{h.sub}</span> : null}</span>
                              {i === active ? <CornerDownLeft size={13} aria-hidden className="shrink-0 text-dim" /> : null}
                            </li>
                          );
                        })}
                      </ul>
                    </li>
                  );
                })}
              </ul>
              {busy ? <p className="px-2.5 py-2 text-[12px] text-dim" aria-hidden>Searching…</p> : null}
            </div>
            <p className="border-t border-line px-3.5 py-2 text-[11px] text-dim">↑ ↓ to move · Enter to open · Esc to close</p>
          </div>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ the bell */

interface NeedsItem { id: string; invoice_number: string; customer_name: string; next_step: string; chase?: { allowed: boolean } }
interface MailItem { id: string; customer_id: string; customer_name: string; from_email: string; received_at: string }
/** M13: a WhatsApp reply waiting for a person (or a query whose pause is still on) */
interface WaBell { id: string; kind: string; customer_name: string; status: string; pause_active: boolean }
const WA_WHAT: Record<string, string> = { promise: "Promise to pay: review it", more_time: "Asks for more time: review it", query: "Query: answer it, then resume follow-up", payment_report: "Says they paid: verify it", other: "WhatsApp message: check it" };
/** The latest accounting sync, when it failed (GET /accounting/connection; every role can read it). */
interface FailedSync { id: string; provider: string; error: string | null }
const BOOKS: Record<string, string> = { quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" };
/** How often the bell checks while the tab is visible (2026-12-08). */
export const BELL_CHECK_MS = 120_000;

/** What waits for a person, from the same lists the pages use; each line opens the place to deal with it. */
export function Notifications() {
  const { me } = useAuth();
  const canMail = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const { open, setOpen, box } = usePopover();
  const [todo, setTodo] = useState<NeedsItem[] | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [mail, setMail] = useState<MailItem[] | null>(null);
  const [wa, setWa] = useState<WaBell[] | null>(null);
  const [sync, setSync] = useState<FailedSync | null>(null);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);
  const scope = me?.business?.id ?? "";
  const { pathname } = useLocation();
  /**
   * Reads the lists. `announce`: a timed check (not one you caused by opening the bell, refreshing or moving page), so
   * something new since the last check may chime: a client email, a draft to approve, a To do item, a failed sync.
   * The bell shows them the same with the sound off.
   */
  const load = useCallback((announce = false) => {
    setFailed(false);
    // D76: plain "ready to chase" belongs to Who to remind next, not To do today
    const t = api<{ items: NeedsItem[] }>("/needs-you-today").then((r) => (r.items ?? []).filter((i) => !(i.chase?.allowed && i.next_step.startsWith("Ready to chase"))));
    const d = api<{ open: Draft[] }>("/reminders").then((r) => (r.open ?? []).filter((x) => x.status === "draft" || x.status === "blocked"));
    // new client emails: only when a mailbox is connected (an error here just means there are none to show)
    const m = canMail ? api<{ emails: MailItem[] }>("/mail/new").then((r) => (Array.isArray(r?.emails) ? r.emails : [])).catch((): MailItem[] => []) : Promise.resolve(null);
    const y = api<{ connection: { provider: string } | null; runs?: Array<{ id: string; provider: string; status: string; error: string | null }> }>("/accounting/connection")
      .then((r): FailedSync | null => { const run = r?.runs?.[0]; return r?.connection && run?.status === "failed" ? { id: run.id, provider: run.provider, error: run.error } : null; })
      .catch((): FailedSync | null => null);
    // payment data out of date (was the menu's "Update" badge): Admins and the Accounts team can import or confirm
    const p = canMail ? api<{ payments_stale?: boolean }>("/nav-counts").then((r) => Boolean(r?.payments_stale)).catch(() => false) : Promise.resolve(false);
    // M13: WhatsApp replies waiting for a person (an error here just means there are none to show)
    const w = api<{ items: WaBell[] }>("/whatsapp/items").then((r) => (Array.isArray(r?.items) ? r.items.filter((i) => i.status === "pending" || i.pause_active) : [])).catch((): WaBell[] => []);
    void Promise.allSettled([t, d, m, y, p, w]).then(([tr, dr, mr, yr, pr, wr]) => {
      const todoNow = tr.status === "fulfilled" ? tr.value : null;
      const draftsNow = dr.status === "fulfilled" ? dr.value : null;
      if (todoNow) setTodo(todoNow);
      if (draftsNow) setDrafts(draftsNow);
      if (!todoNow || !draftsNow) setFailed(true);
      const mailNow = mr.status === "fulfilled" ? mr.value : null;
      if (mailNow) setMail(mailNow);
      const waNow = wr.status === "fulfilled" ? wr.value : null;
      if (waNow) setWa(waNow);
      const syncNow = yr.status === "fulfilled" ? yr.value : null;
      setSync(syncNow);
      setStale(pr.status === "fulfilled" ? pr.value : false);
      // every item is remembered once, so it never chimes twice (in this tab, another tab or after a reload)
      const keys = [...(todoNow ?? []).map((i) => `todo:${i.id}`), ...(draftsNow ?? []).map((x) => `draft:${x.id}`),
        ...(mailNow ?? []).map((x) => `mail:${x.id}`), ...(waNow ?? []).map((x) => `wa:${x.id}:${x.status}`), ...(syncNow ? [`sync:${syncNow.id}`] : [])];
      const fresh = scope ? newSinceLastCheck(scope, keys) : [];
      if (announce && fresh.length) chime();
    });
  }, [canMail, scope]);
  const quiet = useCallback(() => load(false), [load]);
  useRefresh(quiet);
  // on load, and on moving page (e.g. after you prepare a reminder yourself): read quietly, so your own drafts never chime
  useEffect(() => { quiet(); }, [pathname, quiet]);
  useEffect(() => { if (open) quiet(); }, [open, quiet]);
  // a check every 2 minutes while the tab is visible, and when you come back to it
  useEffect(() => {
    unlockOnFirstGesture();
    const tick = () => { if (document.visibilityState === "visible") load(true); };
    const id = window.setInterval(tick, BELL_CHECK_MS);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, [load]);
  const n = (todo?.length ?? 0) + (drafts?.length ?? 0) + (mail?.length ?? 0) + (wa?.length ?? 0) + (sync ? 1 : 0) + (stale ? 1 : 0);
  const loading = todo === null || drafts === null;
  const Section = ({ title, to, items, empty }: { title: string; to: string; items: Array<{ key: string; to: string; icon: ReactNode; title: string; sub: string }>; empty: string }) => (
    <section className="border-t border-line px-1.5 py-2 first:border-t-0">
      <h3 className="flex items-center justify-between px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-dim">{title}<Link to={to} className="font-medium normal-case tracking-normal text-accent2 underline">Open</Link></h3>
      {items.length ? (
        <ul>{items.slice(0, 4).map((i) => (
          <li key={i.key}><Link to={i.to} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-card2">
            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-card text-muted">{i.icon}</span>
            <span className="min-w-0"><span className="block truncate text-[12.5px] font-medium">{i.title}</span><span className="block truncate text-[11.5px] text-muted">{i.sub}</span></span>
          </Link></li>
        ))}{items.length > 4 ? <li className="px-2 pt-0.5 text-[11.5px] text-dim">and {items.length - 4} more</li> : null}</ul>
      ) : <p className="px-2 text-[12px] text-muted">{empty}</p>}
    </section>
  );
  return (
    <div ref={box} className="sm:relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open}
        aria-label={loading ? "Things waiting for you" : `${n} thing${n === 1 ? "" : "s"} waiting for you`}
        className="relative grid h-9 w-9 place-items-center rounded-xl border border-side-line text-side-muted transition-colors hover:border-side-muted hover:bg-side2 hover:text-side-ink">
        <Bell size={16} aria-hidden />
        {n > 0 ? <span aria-hidden className="num absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10.5px] font-bold text-on-accent ring-2 ring-side">{n > 99 ? "99+" : n}</span> : null}
      </button>
      {open ? (
        <div role="dialog" aria-label="Waiting for you" className="nc-pop absolute inset-x-2 top-full z-40 mt-1.5 rounded-[var(--radius-panel)] border border-edge bg-panel text-ink shadow-xl sm:inset-x-auto sm:right-0 sm:top-[46px] sm:mt-0 sm:w-[340px]">
          <p className="border-b border-line px-3.5 py-2.5 text-[13px] font-semibold">Waiting for you</p>
          {failed ? <p className="px-3.5 pt-2 text-[12px] text-accent2">Some of this couldn't load. <button type="button" className="underline" onClick={quiet}>Try again</button></p> : null}
          <div className="max-h-[min(460px,70vh)] overflow-y-auto">
            {sync || stale ? (
              <section className="px-1.5 py-2">
                <h3 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-dim">Alerts</h3>
                <ul>
                  {sync ? (
                    <li><Link to="/integrations/xero" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-card2">
                      <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent2"><AlertTriangle size={14} /></span>
                      <span className="min-w-0"><span className="block truncate text-[12.5px] font-medium">{BOOKS[sync.provider] ?? "Accounting"} sync failed</span><span className="block truncate text-[11.5px] text-muted">{sync.error ?? "Open Integrations to see why"}</span></span>
                    </Link></li>
                  ) : null}
                  {stale ? (
                    <li><Link to="/payments/import" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-card2">
                      <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-accent/15 text-accent2"><CreditCard size={14} /></span>
                      <span className="min-w-0"><span className="block truncate text-[12.5px] font-medium">Payment data isn't up to date</span><span className="block truncate text-[11.5px] text-muted">Import payments, or confirm they're current</span></span>
                    </Link></li>
                  ) : null}
                </ul>
              </section>
            ) : null}
            <Section title="To do today" to="/" empty={todo ? "Nothing unusual today." : "Loading…"}
              items={(todo ?? []).map((i) => ({ key: i.id, to: `/invoices/${i.id}`, icon: <Inbox size={14} />, title: i.customer_name, sub: `${i.invoice_number} · ${i.next_step}` }))} />
            <Section title="Approvals waiting" to="/approvals" empty={drafts ? "No drafts waiting." : "Loading…"}
              items={(drafts ?? []).map((d) => ({ key: d.id, to: `/approvals/${d.id}`, icon: <MailCheck size={14} />, title: d.customer_name, sub: d.status === "blocked" ? `Needs fixing: ${d.block_reason ?? "a check failed"}` : "Ready to approve" }))} />
            {wa?.length ? (
              <Section title="WhatsApp replies waiting" to="/replies" empty=""
                items={wa.map((x) => ({ key: x.id, to: "/replies", icon: <MessageSquare size={14} />, title: x.customer_name, sub: WA_WHAT[x.kind] ?? "WhatsApp reply" }))} />
            ) : null}
            {canMail ? (
              <Section title="New client emails" to="/replies" empty={mail ? "No new emails (or no mailbox connected)." : "Loading…"}
                items={(mail ?? []).map((m) => ({ key: m.id, to: `/clients/${m.customer_id}`, icon: <MessageSquare size={14} />, title: m.customer_name, sub: m.from_email }))} />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Create menu */

/** New invoice, plus the two imports (existing actions only). Admins and the Accounts team. */
export function CreateMenu() {
  const { open, setOpen, box } = usePopover();
  const menuId = useId();
  return (
    <div ref={box} className="relative flex">
      <Link to="/invoices/new" className="inline-flex h-9 items-center gap-1.5 rounded-l-xl bg-accent px-2.5 text-[12.5px] font-semibold sm:px-3 text-on-accent transition-[filter] duration-150 hover:brightness-105">
        <FilePlus2 size={15} aria-hidden /><span className="hidden md:inline">New invoice</span><span className="sr-only md:hidden">New invoice</span>
      </Link>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={menuId} aria-label="More ways to add invoices and payments" onClick={() => setOpen(!open)}
        className="grid w-8 place-items-center rounded-r-xl border-l border-on-accent/20 bg-accent text-on-accent transition-[filter] duration-150 hover:brightness-105">
        <ChevronDown size={15} aria-hidden />
      </button>
      {open ? (
        <ul id={menuId} role="menu" className="nc-pop absolute right-0 top-[46px] z-40 w-56 rounded-[var(--radius-panel)] border border-edge bg-panel p-1.5 text-ink shadow-xl">
          {[["/invoices/new", "New invoice", <FilePlus2 size={15} />], ["/import", "Import invoices (CSV)", <Upload size={15} />], ["/payments/import", "Import payments (CSV)", <CreditCard size={15} />]].map(([to, label, icon]) => (
            <li key={to as string} role="none"><Link role="menuitem" to={to as string} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] hover:bg-card2">{icon}{label}</Link></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
