import { NavLink, Outlet, useLocation, Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { Moon, Sun, CheckSquare, ClipboardList, CreditCard, ListOrdered, FileText, LayoutGrid, LogOut, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, PlugZap, Settings, Users, X } from "lucide-react";
import type { ComponentType } from "react";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { applyTheme, storedTheme, THEME_EVENT, type Theme } from "../lib/theme";
import { NAV_EVENT, navFolded, setNavFolded } from "../lib/nav";
import { Logo } from "./Logo";
import { CommandSearch, CreateMenu, Notifications } from "./HeaderTools";

/** How each role is shown in the header. */
export const ROLE_LABEL: Record<"admin" | "member" | "viewer", string> = { admin: "Admin", member: "Accounts team", viewer: "Viewer (read-only)" };

/**
 * By the business's clock, like the date next to it. Each word capitalised (Nasreen, 2026-11-29); with the person's
 * first name when they have set one in Settings > Profile, e.g. "Good Morning, Nasreen".
 */
function greeting(timeZone?: string, name?: string) {
  let h = new Date().getHours();
  try { h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date())); } catch { /* unknown zone: browser clock */ }
  const g = h < 12 ? "Good Morning" : h < 18 ? "Good Afternoon" : "Good Evening";
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first ? `${g}, ${first}` : g;
}
/** Today's date in the business's time zone, e.g. "Tue 24 Nov 2026". */
function today(timeZone: string | undefined) {
  try {
    return new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone });
  } catch {
    return new Date().toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  }
}

/** Light/dark switch (design v7). Light is the default; the choice is remembered in this browser. */
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => storedTheme());
  useEffect(() => { applyTheme(theme, false); }, [theme]);
  useEffect(() => {
    const on = (e: Event) => setTheme((e as CustomEvent<Theme>).detail);
    window.addEventListener(THEME_EVENT, on);
    return () => window.removeEventListener(THEME_EVENT, on);
  }, []);
  return [theme, (t: Theme) => { setTheme(t); applyTheme(t); }];
}

/** Light/dark in the side menu (Nasreen, 2026-11-29). Folded: one button that switches to the other theme. */
function SideThemeSwitch({ iconsOnly }: { iconsOnly: boolean }) {
  const [theme, pick] = useTheme();
  if (iconsOnly) {
    const next = theme === "light" ? "dark" : "light";
    return (
      <button type="button" onClick={() => pick(next)} title={next === "dark" ? "Dark theme" : "Light theme"}
        aria-label={next === "dark" ? "Switch to the dark theme" : "Switch to the light theme"}
        className="flex justify-center rounded-lg py-2 text-side-muted hover:bg-side2 hover:text-side-ink">
        {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
      </button>
    );
  }
  return (
    <div className="mb-1 flex rounded-[10px] bg-side2 p-[3px]" role="group" aria-label="Colour theme">
      {(["light", "dark"] as const).map((t) => (
        <button key={t} type="button" aria-pressed={theme === t} onClick={() => pick(t)}
          className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-xs text-side-muted hover:text-side-ink",
            theme === t && "bg-side-on font-semibold text-side-gold hover:text-side-gold")}>
          {t === "light" ? <Sun size={13} /> : <Moon size={13} />} {t === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

/**
 * The round initial at the top right opens a small card with the person's name and email, nothing else
 * (Nasreen, 2026-11-29). The name is set in Settings > Profile. Closes on a tap outside or Esc.
 */
function AccountMenu() {
  const { me, session } = useAuth();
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
  const email = me?.user.email ?? "";
  const name = personName(session);
  const initial = (name || email || "N").slice(0, 1).toUpperCase();
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} aria-controls="account-card"
        aria-label={`Your account: ${name ? `${name}, ` : ""}${email}`} title={name || email}
        className="grid h-[34px] w-[34px] place-items-center rounded-full bg-ink font-bold text-panel ring-accent hover:ring-2 focus-visible:ring-2">
        {initial}
      </button>
      {open ? (
        <div id="account-card" className="absolute right-0 top-[42px] z-30 w-[min(280px,calc(100vw-90px))] rounded-[var(--radius-panel)] border border-line bg-panel p-3 shadow-xl">
          {name ? <p className="break-words text-[14px] font-semibold">{name}</p> : null}
          <p className={cn("break-all", name ? "mt-0.5 text-[12px] text-muted" : "text-[13px] font-semibold")}>{email}</p>
        </div>
      ) : null}
    </div>
  );
}

/** The person's own name, kept on their sign-in account (Settings > Profile). Empty if not set. */
export function personName(session: { user?: { user_metadata?: Record<string, unknown> } } | null): string {
  const v = session?.user?.user_metadata?.full_name;
  return typeof v === "string" ? v.trim() : "";
}

export function ThemeSwitch() {
  const [theme, pickTheme] = useTheme();
  const pick = pickTheme;
  return (
    <div className="flex rounded-[10px] bg-card p-[3px]" role="group" aria-label="Colour theme">
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          onClick={() => pick(t)}
          className={cn("flex items-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-xs text-muted", theme === t && "bg-panel text-ink shadow-sm")}
        >
          {t === "light" ? <Sun size={13} /> : <Moon size={13} />} {t === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

/**
 * One menu entry. `active` overrides the usual "this page or below it" rule, for entries that share a page: Activity
 * Log and Xero are sections of Settings, so Settings isn't lit on them.
 */
interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number; className?: string }>; active?: (pathname: string) => boolean; title?: string }
/** The header title of a page other than the dashboard: the most specific match wins (e.g. Activity Log over Settings). */
function pageTitle(pathname: string): string {
  const titles: Array<[string, string]> = [
    ...NAV_GROUPS.flatMap((g) => g.items.map((n): [string, string] => [n.to, n.title ?? n.label])),
    ["/import", "Import invoices"], ["/payments/import", "Import payments"], ["/settings", "Settings"], ["/audit", "Audit log"], ["/team", "Team"], ["/ops", "NoChase health"],
  ];
  const found = titles.filter(([to]) => to !== "/" && (pathname === to || pathname.startsWith(`${to}/`))).sort((a, b) => b[0].length - a[0].length)[0];
  return found?.[1] ?? "NoChase";
}

/** Sidebar counts from GET /nav-counts (read-only). */
export interface NavCounts {
  total_invoices: number; open_invoices: number; ready_clients: number; drafts_open: number; drafts_blocked: number;
  payments_stale: boolean; payments_fresh_on: string | null;
}
/** A small badge beside a menu item; "hot" (gold) means something waits for a person. Screen readers get the words. */
interface Badge { text: string; hot: boolean; words: string }
function badgeFor(to: string, c: NavCounts | null): Badge | null {
  if (!c) return null;
  switch (to) {
    case "/invoices": return { text: String(c.total_invoices), hot: false, words: `${c.total_invoices} invoice${c.total_invoices === 1 ? "" : "s"}, ${c.open_invoices} open` };
    case "/priority": return c.ready_clients ? { text: String(c.ready_clients), hot: true, words: `${c.ready_clients} client${c.ready_clients === 1 ? "" : "s"} ready to chase` } : null;
    case "/payments": return c.payments_stale ? { text: "Update", hot: true, words: "payment data needs updating" } : null;
    case "/approvals": return { text: String(c.drafts_open), hot: c.drafts_open > 0, words: `${c.drafts_open} draft${c.drafts_open === 1 ? "" : "s"} waiting${c.drafts_blocked ? `, ${c.drafts_blocked} need fixing` : ""}` };
    default: return null;
  }
}
/**
 * The menu in groups (Nasreen's brief, 2026-12-08). Imports aren't in the menu any more: they're in the Create menu in
 * the title bar and on the Invoices page. Xero is the accounting card in Settings > Integrations and Activity Log is the
 * audit log in Settings: the existing pages, no new ones. Financial has the payments list (GET /payments, approved by the
 * coordinator 2026-12-08); Reports is left out for now (Nasreen).
 */
const inSettings = (section: string) => (p: string) => p === `/settings/${section}` || p.startsWith(`/settings/${section}/`);
export const NAV_GROUPS: Array<{ id: string; label: string; items: NavItem[] }> = [
  { id: "workspace", label: "Workspace", items: [
    { to: "/", label: "Dashboard", icon: LayoutGrid },
    { to: "/invoices", label: "Invoices", icon: FileText },
    { to: "/clients", label: "Clients", icon: Users },
  ] },
  { id: "follow-up", label: "Follow-up", items: [
    { to: "/priority", label: "Priority Queue", icon: ListOrdered },
    { to: "/approvals", label: "Approvals", icon: CheckSquare },
    { to: "/replies", label: "Replies", icon: MessageSquare },
  ] },
  { id: "financial", label: "Financial", items: [
    { to: "/payments", label: "Payments", icon: CreditCard },
  ] },
  { id: "integrations", label: "Integrations", items: [
    { to: "/settings/integrations", label: "Xero", title: "Integrations", icon: PlugZap, active: inSettings("integrations") },
  ] },
  { id: "system", label: "System", items: [
    { to: "/settings/audit", label: "Activity Log", icon: ClipboardList, active: inSettings("audit") },
    { to: "/settings", label: "Settings", icon: Settings,
      active: (p) => (p === "/settings" || p.startsWith("/settings/")) && !inSettings("audit")(p) && !inSettings("integrations")(p) },
  ] },
];

/** One sidebar link (midnight-blue sidebar, D58). Folded: icon only, the label is the tooltip and the accessible name. */
function Item({ item, badge, folded }: { item: NavItem; badge: Badge | null; folded: boolean }) {
  const Icon = item.icon;
  const { pathname } = useLocation();
  const own = item.active?.(pathname);
  return (
    <NavLink
      to={item.to}
      end={item.to === "/"}
      title={folded ? item.label : undefined}
      // an entry with its own rule decides aria-current too, so only one entry is ever "the current page"
      aria-current={own === undefined ? undefined : own ? "page" : false}
      className={({ isActive }) =>
        cn("relative flex items-center gap-2.5 whitespace-nowrap rounded-xl py-2 text-[13px] text-side-muted transition-colors duration-150 hover:bg-side2 hover:text-side-ink",
          folded ? "justify-center px-0" : "px-2.5",
          (own ?? isActive) && "bg-side-on font-semibold text-side-gold hover:text-side-gold before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-side-gold")
      }
    >
      <Icon size={folded ? 18 : 16} className="shrink-0" />
      <span className={folded ? "sr-only" : undefined}>{item.label}</span>
      {badge ? (
        folded ? (
          <>
            {badge.hot ? <span aria-hidden className="absolute right-2 top-1.5 h-2 w-2 rounded-full bg-accent ring-2 ring-side" /> : null}
            <span className="sr-only">({badge.words})</span>
          </>
        ) : (
          <>
            <span aria-hidden className={cn("ml-auto rounded-full px-[7px] text-[11px] tabular-nums", badge.hot ? "bg-accent font-bold text-on-accent" : "bg-side-on text-side-muted")}>{badge.text}</span>
            <span className="sr-only">({badge.words})</span>
          </>
        )
      ) : null}
    </NavLink>
  );
}

export function AppShell() {
  const { me, signOut, session } = useAuth();
  const { pathname } = useLocation();
  const [counts, setCounts] = useState<NavCounts | null>(null);
  const [folded, setFolded] = useState(() => navFolded());
  // Phones (< 768 px): no menu on screen; the menu button in the title bar opens the whole menu as a drawer over the
  // page (Nasreen, 2026-12-08). A link, a tap outside, Esc or the close button shuts it, and focus goes back to the
  // button. Tablets and laptops keep the side menu that folds to icons (remembered).
  const [narrow, setNarrow] = useState(() => typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setFolded(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(NAV_EVENT, on);
    if (typeof window.matchMedia !== "function") return () => window.removeEventListener(NAV_EVENT, on);
    const mq = window.matchMedia("(max-width: 767px)");
    const onMq = () => { setNarrow(mq.matches); setOpen(false); };
    // Older Safari (< 14) only has addListener (audit V8-W9).
    if (mq.addEventListener) mq.addEventListener("change", onMq); else mq.addListener(onMq);
    return () => { window.removeEventListener(NAV_EVENT, on); if (mq.removeEventListener) mq.removeEventListener("change", onMq); else mq.removeListener(onMq); };
  }, []);
  useEffect(() => { setOpen(false); }, [pathname]);
  const menuButton = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLElement>(null);
  // focus goes back to the menu button once the page behind stops being inert (after the render that closes it)
  const refocus = useRef(false);
  const closeDrawer = () => { refocus.current = true; setOpen(false); };
  useEffect(() => { if (!open && refocus.current) { refocus.current = false; menuButton.current?.focus(); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") closeDrawer(); };
    window.addEventListener("keydown", esc);
    // focus moves into the drawer, onto its first link
    drawer.current?.querySelector<HTMLElement>("nav a")?.focus();
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  // The page behind the open phone menu doesn't scroll (audit V8-W3).
  useEffect(() => {
    if (!(narrow && open)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [narrow, open]);
  const iconsOnly = narrow ? false : folded;
  const overlay = narrow && open;
  const toggle = () => (narrow ? closeDrawer() : setNavFolded(!folded));

  // Refreshed when the section changes (e.g. after an import you move to Invoices) and when the tab gets focus,
  // not on every invoice opened. A failure just hides the numbers.
  const section = pathname.split("/")[1] ?? "";
  useEffect(() => {
    let live = true;
    const load = () => {
      api<NavCounts>("/nav-counts").then((c) => { if (live) setCounts(c); }).catch(() => { if (live) setCounts(null); });
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener("nochase:refresh", load); // after a daily run, a reply or a task (Activity.refreshAll)
    return () => { live = false; window.removeEventListener("focus", load); window.removeEventListener("nochase:refresh", load); };
  }, [section]);
  return (
    <div className={cn("grid min-h-full gap-2.5 p-2.5", narrow ? "grid-cols-[minmax(0,1fr)]" : folded ? "grid-cols-[68px_minmax(0,1fr)]" : "grid-cols-[232px_minmax(0,1fr)]")}>
      {overlay ? <button type="button" aria-label="Close the menu" tabIndex={-1} onClick={closeDrawer} className="fixed inset-0 z-30 cursor-default bg-black/45" /> : null}
      {/* Fixed while the page scrolls (D58); scrolls on its own if the window is short. Phones: only as the drawer. */}
      {!narrow || overlay ? (
      <aside ref={drawer} id="main-nav" className={cn("flex flex-col gap-1 overflow-y-auto bg-side py-4 text-side-ink ring-1 ring-side-line",
        overlay ? "nc-drawer fixed left-0 top-0 z-40 h-[100dvh] w-[min(280px,86vw)] rounded-r-[var(--radius-panel)] px-3 shadow-2xl"
          : "sticky top-2.5 h-[calc(100dvh-20px)] rounded-[var(--radius-panel)]",
        !overlay && (iconsOnly ? "px-2" : "px-3"))} aria-label="Main navigation"
        {...(overlay ? { role: "dialog", "aria-modal": true } : {})}
        // Phones: tapping any link (even the page you're on) closes the drawer (audit V8-W10).
        onClick={(e) => { if (overlay && (e.target as HTMLElement).closest("a")) setOpen(false); }}>
        <div className={cn("mb-4 flex items-center gap-2", iconsOnly ? "flex-col" : "justify-between px-1")}>
          <Logo onDark markOnly={iconsOnly} size={30} />
          <button type="button" onClick={toggle} aria-expanded={narrow ? true : !iconsOnly} aria-controls={narrow ? "main-nav" : undefined}
            aria-label={narrow ? "Close the menu" : iconsOnly ? "Show the menu with labels" : "Fold the menu to icons"}
            title={narrow ? "Close" : iconsOnly ? "Show labels" : "Fold to icons"}
            className="grid h-8 w-8 place-items-center rounded-lg text-side-muted hover:bg-side2 hover:text-side-ink">
            {narrow ? <X size={18} /> : iconsOnly ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        <nav className="flex flex-col">
          {NAV_GROUPS.map((g, k) => (
            <section key={g.id} aria-labelledby={`nav-${g.id}`} className={cn(k > 0 && (iconsOnly ? "mt-2 border-t border-side-line pt-2" : "mt-4"))}>
              <h2 id={`nav-${g.id}`} className={cn("pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-side-muted/80", iconsOnly ? "sr-only" : "px-2.5")}>{g.label}</h2>
              <ul className="flex flex-col gap-0.5">
                {g.items.map((n) => <li key={n.to}><Item item={n} folded={iconsOnly} badge={badgeFor(n.to, counts)} /></li>)}
              </ul>
            </section>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-0.5 pt-4">
          {!iconsOnly ? (
            <div className="mb-2.5 rounded-xl bg-side2 p-3 text-[11px] text-side-muted">
              <b className="mb-0.5 block text-xs text-side-ink">Demo mode</b>
              Test inboxes and sandbox phones only. Synthetic data.
            </div>
          ) : null}
          <SideThemeSwitch iconsOnly={iconsOnly} />
          <button type="button" onClick={signOut} title={iconsOnly ? "Log out" : undefined}
            className={cn("flex items-center gap-2.5 rounded-lg py-2 text-left text-[13px] text-side-muted hover:bg-side2 hover:text-side-ink", iconsOnly ? "justify-center" : "px-2.5")}>
            <LogOut size={iconsOnly ? 18 : 16} /> <span className={iconsOnly ? "sr-only" : undefined}>Log out</span>
          </button>
        </div>
      </aside>
      ) : null}
      {/* Capped at 1600 px so fields and cards stay readable on very wide screens (audit P4). */}
      {/* While the phone menu is open the page behind is inert: no focus, no screen reader, no clicks (audit V8-W3). */}
      <div className="flex w-full min-w-0 max-w-[1600px] flex-col justify-self-center gap-2.5" inert={overlay || undefined}>
        {/* The title bar stays put; only the page under it scrolls (Nasreen, 2026-11-30). The strip of page colour above
            it covers content scrolling behind the gap. */}
        <div className="sticky top-0 z-20 -mt-2.5 bg-bg pt-2.5">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-panel)] border border-edge bg-panel px-4 py-3.5 shadow-[0_8px_18px_-14px_rgba(10,16,32,0.45)] md:flex-nowrap md:px-5">
          {narrow ? (
            <button ref={menuButton} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="main-nav" aria-label="Open the menu"
              className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-edge text-ink hover:bg-card">
              <Menu size={18} />
            </button>
          ) : null}
          <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-52px)]">
            {/* "Good Morning" only on the dashboard (Nasreen, 2026-11-30); other pages show their name */}
            <h1 className="truncate text-[19px] font-semibold tracking-tight">{pathname === "/" ? greeting(me?.business?.time_zone, personName(session)) : pageTitle(pathname)}</h1>
            <p className="truncate text-xs text-muted">
              {[me?.business?.name, me?.membership?.role ? ROLE_LABEL[me.membership.role] : null, today(me?.business?.time_zone)].filter(Boolean).join(" \u00b7 ")}
            </p>
          </div>
          {/* Phase B: search everywhere (Ctrl+K), what waits for you, and the Create menu (existing actions only) */}
          <div className="flex shrink-0 items-center gap-2 max-sm:ml-auto">
            <CommandSearch />
            <Notifications />
            {me?.membership?.role === "admin" || me?.membership?.role === "member" ? <CreateMenu /> : null}
            <AccountMenu />
          </div>
        </header>
        </div>
        <div key={pathname.split("/")[1] ?? ""} className="nc-page flex min-w-0 flex-col gap-2.5"><Outlet /></div>
      </div>
    </div>
  );
}
