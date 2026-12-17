import { NavLink, Outlet, useLocation, Link } from "react-router-dom";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { Moon, Sun, CheckSquare, ChevronDown, CreditCard, ListOrdered, FileText, Handshake, LayoutGrid, LogOut, Menu, MessageSquare, PlugZap, Settings, Users, X } from "lucide-react";
import type { ComponentType } from "react";
import { PageSkeleton } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { applyTheme, storedTheme, THEME_EVENT, type Theme } from "../lib/theme";
import { Logo } from "./Logo";
import { CommandSearch, CreateMenu, Notifications, usePopover } from "./HeaderTools";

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

/** The person's own name, kept on their sign-in account (Settings > Profile). Empty if not set. */
export function personName(session: { user?: { user_metadata?: Record<string, unknown> } } | null): string {
  const v = session?.user?.user_metadata?.full_name;
  return typeof v === "string" ? v.trim() : "";
}

export function ThemeSwitch({ onDark = false }: { onDark?: boolean }) {
  const [theme, pick] = useTheme();
  return (
    <div className={cn("flex rounded-[10px] p-[3px]", onDark ? "bg-side2" : "bg-card")} role="group" aria-label="Colour theme">
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          onClick={() => pick(t)}
          className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-[7px] px-2.5 py-1.5 text-xs",
            onDark ? "text-side-muted hover:text-side-ink" : "text-muted",
            theme === t && (onDark ? "bg-side-on font-semibold text-side-gold hover:text-side-gold" : "bg-panel text-ink shadow-sm"))}
        >
          {t === "light" ? <Sun size={13} /> : <Moon size={13} />} {t === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

/**
 * The round initial at the top right (top-menu redesign, 2026-12-09): who you are, the theme, Settings
 * and Log out. Closes on a tap outside, Esc or moving page.
 */
function AccountMenu() {
  const { me, session, signOut } = useAuth();
  const { open, setOpen, box } = usePopover();
  const email = me?.user.email ?? "";
  const name = personName(session);
  const initial = (name || email || "N").slice(0, 1).toUpperCase();
  const role = me?.membership?.role ? ROLE_LABEL[me.membership.role] : null;
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="dialog" aria-expanded={open} aria-controls="account-card"
        aria-label={`Your account: ${name ? `${name}, ` : ""}${email}`} title={name || email}
        className="grid h-9 w-9 place-items-center rounded-full bg-accent font-bold text-on-accent ring-side-gold/60 ring-offset-2 ring-offset-side hover:ring-2">
        {initial}
      </button>
      {open ? (
        <div id="account-card" role="dialog" aria-label="Your account"
          className="nc-pop absolute right-0 top-[46px] z-40 w-[min(280px,calc(100vw-24px))] rounded-[var(--radius-panel)] border border-edge bg-panel p-2 text-ink shadow-xl">
          <div className="px-2 pb-2 pt-1">
            {name ? <p className="break-words text-[14px] font-semibold">{name}</p> : null}
            <p className={cn("break-all", name ? "text-[12px] text-muted" : "text-[13px] font-semibold")}>{email}</p>
            {me?.business?.name ? <p className="mt-0.5 text-[11.5px] text-dim">{[me.business.name, role].filter(Boolean).join(" · ")}</p> : null}
          </div>
          <div className="px-1 pb-1"><ThemeSwitch /></div>
          <ul className="border-t border-line pt-1">
            <li><Link to="/settings" className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-card2"><Settings size={15} aria-hidden />Settings</Link></li>
            <li><button type="button" onClick={signOut} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-muted hover:bg-card2 hover:text-ink"><LogOut size={15} aria-hidden />Log out</button></li>
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/** One menu entry. `active` overrides the usual "this page or below it" rule. */
interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number; className?: string }>; active?: (pathname: string) => boolean; title?: string }
/** The title of a page other than the dashboard: the most specific match wins (e.g. Activity log over Settings). */
function pageTitle(pathname: string): string {
  if (/^\/invoices\/[^/]+\/edit$/.test(pathname)) return "Edit draft invoice";
  const titles: Array<[string, string]> = [
    ...NAV_GROUPS.flatMap((g) => g.items.map((n): [string, string] => [n.to, n.title ?? n.label])),
    ["/invoices/new", "New invoice"], ["/import", "Import invoices"], ["/payments/import", "Import payments"], [SETTINGS_ITEM.to, SETTINGS_ITEM.label], ["/settings/activity", "Activity log"], ["/audit", "Activity log"], ["/team", "Team"], ["/ops", "NoChase health"], ["/whatsapp-simulator", "WhatsApp simulator"],
  ];
  const found = titles.filter(([to]) => to !== "/" && (pathname === to || pathname.startsWith(`${to}/`))).sort((a, b) => b[0].length - a[0].length)[0];
  return found?.[1] ?? "NoChase";
}

/** Menu counts from GET /nav-counts (read-only). */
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
    case "/approvals": return { text: String(c.drafts_open), hot: c.drafts_open > 0, words: `${c.drafts_open} reminder${c.drafts_open === 1 ? "" : "s"} waiting${c.drafts_blocked ? `, ${c.drafts_blocked} need fixing` : ""}` };
    default: return null;
  }
}
/**
 * The menu in groups (Nasreen's brief, 2026-12-08); Reports is left out for now. Top-menu redesign (2026-12-09): on
 * laptops the groups sit in one bar across the top (Follow-up opens as a list); on phones and tablets the whole menu
 * opens as a drawer. Settings is in the account menu (the round initial); the Activity log is inside Settings.
 */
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
    { to: "/promises", label: "Promises", icon: Handshake }, // Task 8: every promise to pay; in the menu at Nasreen's word, 2026-12-10
  ] },
  { id: "financial", label: "Financial", items: [
    { to: "/payments", label: "Payments", icon: CreditCard },
  ] },
  { id: "integrations", label: "Integrations", items: [
    { to: "/integrations/xero", label: "Xero", icon: PlugZap },
  ] },
];
/** In the account menu, and at the bottom of the phone menu right above Log out; lit on every Settings section. */
export const SETTINGS_ITEM: NavItem = { to: "/settings", label: "Settings", icon: Settings };

const under = (pathname: string, to: string) => (to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`));

function BadgeMark({ badge, dark }: { badge: Badge | null; dark: boolean }) {
  if (!badge) return null;
  return (
    <>
      <span aria-hidden className={cn("ml-auto rounded-full px-[7px] text-[11px] tabular-nums", badge.hot ? "bg-accent font-bold text-on-accent" : dark ? "bg-side-on text-side-muted" : "bg-card2 text-muted")}>{badge.text}</span>
      <span className="sr-only">({badge.words})</span>
    </>
  );
}

/** One link in the top bar. */
function TopLink({ item, badge }: { item: NavItem; badge: Badge | null }) {
  return (
    <NavLink to={item.to} end={item.to === "/"}
      className={({ isActive }) => cn("flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors",
        isActive ? "bg-side-on text-side-gold" : "text-side-muted hover:bg-side2 hover:text-side-ink")}>
      {item.label}
      <BadgeMark badge={badge} dark />
    </NavLink>
  );
}

/** A group of the top bar (Follow-up) that opens as a short list of links. */
function TopGroup({ label, items, counts }: { label: string; items: NavItem[]; counts: NavCounts | null }) {
  const { open, setOpen, box } = usePopover();
  const { pathname } = useLocation();
  const listId = useId();
  const lit = items.some((n) => under(pathname, n.to));
  const hot = items.map((n) => badgeFor(n.to, counts)).filter((b): b is Badge => Boolean(b?.hot));
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}
        className={cn("flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-semibold transition-colors",
          lit ? "bg-side-on text-side-gold" : "text-side-muted hover:bg-side2 hover:text-side-ink")}>
        {label}
        {hot.length ? <><span aria-hidden className="h-2 w-2 rounded-full bg-accent" /><span className="sr-only">({hot.map((b) => b.words).join("; ")})</span></> : null}
        <ChevronDown size={14} aria-hidden className={cn("transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <ul id={listId} className="nc-pop absolute left-0 top-[46px] z-40 w-60 rounded-[var(--radius-panel)] border border-edge bg-panel p-1.5 text-ink shadow-xl">
          {items.map((n) => {
            const Icon = n.icon;
            return (
              <li key={n.to}>
                <NavLink to={n.to} className={({ isActive }) => cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] hover:bg-card2", isActive && "bg-card2 font-semibold")}>
                  <Icon size={15} className="shrink-0 text-muted" />{n.label}<BadgeMark badge={badgeFor(n.to, counts)} dark={false} />
                </NavLink>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/** One link in the phone and tablet drawer. */
function DrawerLink({ item, badge }: { item: NavItem; badge: Badge | null }) {
  const Icon = item.icon;
  return (
    <NavLink to={item.to} end={item.to === "/"}
      className={({ isActive }) => cn("relative flex items-center gap-2.5 whitespace-nowrap rounded-xl px-2.5 py-2.5 text-[13.5px] text-side-muted transition-colors hover:bg-side2 hover:text-side-ink",
        isActive && "bg-side-on font-semibold text-side-gold hover:text-side-gold")}>
      <Icon size={16} className="shrink-0" />
      <span>{item.label}</span>
      <BadgeMark badge={badge} dark />
    </NavLink>
  );
}

const NARROW = "(max-width: 1023px)";

export function AppShell() {
  const { me, signOut, session } = useAuth();
  const { pathname } = useLocation();
  const [counts, setCounts] = useState<NavCounts | null>(null);
  // Laptops: the menu is the bar across the top. Phones and tablets (< 1024 px): the menu button opens the whole menu
  // as a drawer over the page; a link, a tap outside, Esc or the close button shuts it, and focus goes back to the button.
  const [narrow, setNarrow] = useState(() => typeof window.matchMedia === "function" && window.matchMedia(NARROW).matches);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(NARROW);
    const onMq = () => { setNarrow(mq.matches); setOpen(false); };
    // Older Safari (< 14) only has addListener (audit V8-W9).
    if (mq.addEventListener) mq.addEventListener("change", onMq); else mq.addListener(onMq);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", onMq); else mq.removeListener(onMq); };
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
    drawer.current?.querySelector<HTMLElement>("nav a")?.focus();
    return () => window.removeEventListener("keydown", esc);
  }, [open]);
  // The page behind the open menu doesn't scroll (audit V8-W3).
  useEffect(() => {
    if (!(narrow && open)) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [narrow, open]);
  const overlay = narrow && open;

  // Refreshed when the section changes and when the tab gets focus, not on every invoice opened. A failure hides the numbers.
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
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const isHome = pathname === "/";
  return (
    <div className="flex min-h-full flex-col">
      {overlay ? <button type="button" aria-label="Close the menu" tabIndex={-1} onClick={closeDrawer} className="fixed inset-0 z-40 cursor-default bg-black/45" /> : null}
      {overlay ? (
        <aside ref={drawer} id="main-nav" role="dialog" aria-modal="true" aria-label="Main navigation"
          className="nc-drawer fixed left-0 top-0 z-50 flex h-[100dvh] w-[min(290px,86vw)] flex-col gap-1 overflow-y-auto rounded-r-[var(--radius-panel)] bg-side px-3 py-4 text-side-ink shadow-2xl"
          // tapping any link (even the page you're on) closes the drawer (audit V8-W10)
          onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
          <div className="mb-3 flex items-center justify-between px-1">
            <Logo onDark size={30} />
            <button type="button" onClick={closeDrawer} aria-label="Close the menu" className="grid h-9 w-9 place-items-center rounded-lg text-side-muted hover:bg-side2 hover:text-side-ink"><X size={18} /></button>
          </div>
          <nav className="flex flex-col">
            {NAV_GROUPS.map((g, k) => (
              <section key={g.id} aria-labelledby={`nav-${g.id}`} className={cn(k > 0 && "mt-4")}>
                <h2 id={`nav-${g.id}`} className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-side-muted/80">{g.label}</h2>
                <ul className="flex flex-col gap-0.5">
                  {g.items.map((n) => <li key={n.to}><DrawerLink item={n} badge={badgeFor(n.to, counts)} /></li>)}
                </ul>
              </section>
            ))}
          </nav>
          <div className="mt-auto flex flex-col gap-1 pt-4">
            <ThemeSwitch onDark />
            <DrawerLink item={SETTINGS_ITEM} badge={null} />
            <button type="button" onClick={signOut} className="flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-[13.5px] text-side-muted hover:bg-side2 hover:text-side-ink">
              <LogOut size={16} /> Log out
            </button>
          </div>
        </aside>
      ) : null}

      {/* The bar stays at the top while the page scrolls. */}
      <header className="nc-bar sticky top-0 z-30 bg-side text-side-ink shadow-[0_10px_24px_-18px_rgba(10,16,32,0.7)]" inert={overlay || undefined}>
        <div className="mx-auto flex h-16 w-full max-w-[1480px] items-center gap-2 px-3 sm:gap-3 sm:px-5">
          {narrow ? (
            <button ref={menuButton} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="main-nav" aria-label="Open the menu"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-side-line text-side-ink hover:bg-side2">
              <Menu size={18} />
            </button>
          ) : null}
          <Link to="/" aria-label="NoChase, dashboard" className="shrink-0 rounded-lg">
            <span className="sm:hidden"><Logo markOnly size={32} /></span>
            <span className="hidden sm:block"><Logo onDark size={32} /></span>
          </Link>
          {!narrow ? (
            <nav aria-label="Main navigation" className="ml-4 flex items-center gap-1">
              <TopLink item={NAV_GROUPS[0]!.items[0]!} badge={null} />
              <TopLink item={NAV_GROUPS[0]!.items[1]!} badge={badgeFor("/invoices", counts)} />
              <TopLink item={NAV_GROUPS[0]!.items[2]!} badge={null} />
              <TopGroup label="Follow-up" items={NAV_GROUPS[1]!.items} counts={counts} />
              <TopLink item={NAV_GROUPS[2]!.items[0]!} badge={badgeFor("/payments", counts)} />
              <TopLink item={NAV_GROUPS[3]!.items[0]!} badge={null} />
            </nav>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <CommandSearch />
            <Notifications />
            {canWrite ? <CreateMenu /> : null}
            <AccountMenu />
          </div>
        </div>
      </header>

      {/* While the phone menu is open the page behind is inert: no focus, no screen reader, no clicks (audit V8-W3). */}
      <main className="mx-auto flex w-full min-w-0 max-w-[1480px] flex-1 flex-col gap-3 px-3 pb-10 pt-5 sm:px-5" inert={overlay || undefined}>
        <div className="px-1">
          <h1 className="text-[22px] font-bold leading-tight tracking-tight sm:text-[26px]">{isHome ? greeting(me?.business?.time_zone, personName(session)) : pageTitle(pathname)}</h1>
          {isHome ? (
            <p className="mt-0.5 text-[12.5px] text-muted">{[me?.business?.name, today(me?.business?.time_zone)].filter(Boolean).join(" · ")}</p>
          ) : null}
        </div>
        <div key={pathname.split("/")[1] ?? ""} className="nc-page flex min-w-0 flex-col gap-3"><Suspense fallback={<PageSkeleton />}><Outlet /></Suspense></div>
      </main>
    </div>
  );
}
