import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { Moon, Sun, CheckSquare, ListOrdered, CreditCard, FileText, LayoutGrid, LogOut, MessageSquare, PanelLeftClose, PanelLeftOpen, Settings, Upload, Users } from "lucide-react";
import type { ComponentType } from "react";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { applyTheme, storedTheme, type Theme } from "../lib/theme";
import { NAV_EVENT, navFolded, setNavFolded } from "../lib/nav";
import { Logo } from "./Logo";

/** How each role is shown in the header. */
export const ROLE_LABEL: Record<"admin" | "member" | "viewer", string> = { admin: "Admin", member: "Accounts team", viewer: "Viewer (read-only)" };

/** By the business's clock, like the date next to it. */
function greeting(timeZone?: string) {
  let h = new Date().getHours();
  try { h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(new Date())); } catch { /* unknown zone: browser clock */ }
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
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
export function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>(() => storedTheme());
  useEffect(() => { applyTheme(theme, false); }, [theme]);
  const pick = (t: Theme) => { setTheme(t); applyTheme(t); };
  return (
    <div className="ml-auto flex rounded-[10px] bg-card p-[3px]" role="group" aria-label="Colour theme">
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

interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number; className?: string }>; ready: boolean }
const IMPORTS: NavItem[] = [
  { to: "/import", label: "Import invoices", icon: Upload, ready: true },
  { to: "/payments", label: "Import payments", icon: CreditCard, ready: true },
];

/** Sidebar counts from GET /nav-counts (read-only). */
export interface NavCounts {
  total_invoices: number; open_invoices: number; ready_clients: number; drafts_open: number; drafts_blocked: number;
  payments_stale: boolean; payments_fresh_on: string | null;
}
/** A small badge beside a menu item; "hot" (coral) means something waits for a person. Screen readers get the words. */
interface Badge { text: string; hot: boolean; words: string }
function badgeFor(to: string, c: NavCounts | null): Badge | null {
  if (!c) return null;
  switch (to) {
    case "/invoices": return { text: String(c.total_invoices), hot: false, words: `${c.total_invoices} invoice${c.total_invoices === 1 ? "" : "s"}, ${c.open_invoices} open` };
    case "/priority": return c.ready_clients ? { text: String(c.ready_clients), hot: true, words: `${c.ready_clients} client${c.ready_clients === 1 ? "" : "s"} ready to chase` } : null;
    case "/approvals": return { text: String(c.drafts_open), hot: c.drafts_open > 0, words: `${c.drafts_open} draft${c.drafts_open === 1 ? "" : "s"} waiting${c.drafts_blocked ? `, ${c.drafts_blocked} need fixing` : ""}` };
    case "/payments": return c.payments_stale ? { text: "Update", hot: true, words: "payment data needs updating" } : null;
    default: return null;
  }
}
const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutGrid, ready: true },
  { to: "/invoices", label: "Invoices", icon: FileText, ready: true },
  { to: "/priority", label: "Priority", icon: ListOrdered, ready: true },
  { to: "/approvals", label: "Approvals", icon: CheckSquare, ready: true },
  { to: "/clients", label: "Clients", icon: Users, ready: true },
  { to: "/replies", label: "Replies", icon: MessageSquare, ready: true },
];
// Team, Audit log and NoChase health live inside Settings (D59).

/** One sidebar link (midnight-blue sidebar, D58). Folded: icon only, the label is the tooltip and the accessible name. */
function Item({ item, badge, folded, end = true }: { item: NavItem; badge: Badge | null; folded: boolean; end?: boolean }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={end}
      title={folded ? item.label : undefined}
      className={({ isActive }) =>
        cn("relative flex items-center gap-2.5 whitespace-nowrap rounded-lg py-2 text-[13px] text-side-muted hover:bg-side2 hover:text-side-ink",
          folded ? "justify-center px-0" : "px-2.5",
          isActive && "bg-side-on font-semibold text-side-gold hover:text-side-gold")
      }
    >
      <Icon size={folded ? 18 : 16} className="shrink-0" />
      <span className={folded ? "sr-only" : undefined}>{item.label}</span>
      {badge ? (
        folded ? (
          <>
            <span aria-hidden className={cn("absolute right-2 top-1.5 h-2 w-2 rounded-full", badge.hot ? "bg-accent" : "bg-side-muted")} />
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
  const { me, signOut } = useAuth();
  const { pathname } = useLocation();
  const [counts, setCounts] = useState<NavCounts | null>(null);
  const [folded, setFolded] = useState(() => navFolded());
  useEffect(() => {
    const on = (e: Event) => setFolded(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(NAV_EVENT, on);
    return () => window.removeEventListener(NAV_EVENT, on);
  }, []);
  // Refreshed when the section changes (e.g. after an import you move to Invoices) and when the tab gets focus,
  // not on every invoice opened; skipped on phones, where the sidebar is hidden (audit V8-05). A failure just hides the numbers.
  const section = pathname.split("/")[1] ?? "";
  useEffect(() => {
    let live = true;
    const wide = () => typeof window.matchMedia !== "function" || window.matchMedia("(min-width: 768px)").matches;
    const load = () => {
      if (!wide()) return;
      api<NavCounts>("/nav-counts").then((c) => { if (live) setCounts(c); }).catch(() => { if (live) setCounts(null); });
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener("nochase:refresh", load); // after a daily run, a reply or a task (Activity.refreshAll)
    return () => { live = false; window.removeEventListener("focus", load); window.removeEventListener("nochase:refresh", load); };
  }, [section]);
  return (
    <div className={cn("grid min-h-full grid-cols-1 gap-2.5 p-2.5", folded ? "md:grid-cols-[68px_minmax(0,1fr)]" : "md:grid-cols-[232px_minmax(0,1fr)]")}>
      {/* Fixed while the page scrolls (D58); scrolls on its own if the window is short. */}
      <aside className={cn("sticky top-2.5 hidden h-[calc(100vh-20px)] flex-col gap-1 overflow-y-auto rounded-[var(--radius-panel)] bg-side py-4 text-side-ink md:flex", folded ? "px-2" : "px-3")} aria-label="Main navigation">
        <div className={cn("mb-5 flex items-center gap-2", folded ? "flex-col" : "justify-between px-1")}>
          <Logo onDark markOnly={folded} />
          <button type="button" onClick={() => setNavFolded(!folded)} aria-expanded={!folded}
            aria-label={folded ? "Show the menu with labels" : "Fold the menu to icons"} title={folded ? "Show labels" : "Fold to icons"}
            className="grid h-8 w-8 place-items-center rounded-lg text-side-muted hover:bg-side2 hover:text-side-ink">
            {folded ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        <nav className="flex flex-col gap-0.5">{NAV.map((n) => <Item key={n.to} item={n} folded={folded} badge={badgeFor(n.to, counts)} />)}</nav>
        {/* Imports: their own section after the menu, one kind per page (viewers can't import). */}
        {me?.membership?.role !== "viewer" ? (
          <section aria-labelledby="nav-import" className={cn("mt-4 rounded-xl border border-side-line py-2", folded ? "px-0" : "-mx-1 px-1")}>
            <h2 id="nav-import" className={cn("pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-side-gold", folded ? "sr-only" : "px-2")}>Import</h2>
            <nav className="flex flex-col gap-0.5" aria-label="Import">
              {IMPORTS.map((n) => <Item key={n.to} item={n} folded={folded} badge={badgeFor(n.to, counts)} />)}
            </nav>
          </section>
        ) : null}
        <div className="mt-auto flex flex-col gap-0.5 pt-4">
          {!folded ? (
            <div className="mb-2.5 rounded-xl bg-side2 p-3 text-[11px] text-side-muted">
              <b className="mb-0.5 block text-xs text-side-ink">Demo mode</b>
              Test inboxes and sandbox phones only. Synthetic data.
            </div>
          ) : null}
          <Item item={{ to: "/settings", label: "Settings", icon: Settings, ready: true }} folded={folded} badge={null} end={false} />
          <button onClick={signOut} title={folded ? "Log out" : undefined}
            className={cn("flex items-center gap-2.5 rounded-lg py-2 text-left text-[13px] text-side-muted hover:bg-side2 hover:text-side-ink", folded ? "justify-center" : "px-2.5")}>
            <LogOut size={folded ? 18 : 16} /> <span className={folded ? "sr-only" : undefined}>Log out</span>
          </button>
        </div>
      </aside>
      {/* Capped at 1600 px so fields and cards stay readable on very wide screens (audit P4). */}
      <div className="flex w-full min-w-0 max-w-[1600px] flex-col justify-self-center gap-2.5">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-panel)] bg-panel px-4 py-3.5 md:flex-nowrap md:px-5">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[17px] font-semibold">{greeting(me?.business?.time_zone)}</h1>
            <p className="truncate text-xs text-muted">
              {[me?.business?.name, me?.membership?.role ? ROLE_LABEL[me.membership.role] : null, today(me?.business?.time_zone)].filter(Boolean).join(" · ")}
            </p>
          </div>
          {/* Phones: the menu gets its own full-width row under the title, with 36 px tall buttons. */}
          {/* Wraps onto a second row on narrow phones so every item (incl. Log out) stays visible. */}
          <nav className="flex w-full flex-wrap gap-2 md:hidden" aria-label="Mobile navigation">
            <NavLink to="/" end className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Dashboard</NavLink>
            <NavLink to="/invoices" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Invoices</NavLink>
            {me?.membership?.role !== "viewer" ? <NavLink to="/import" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Import invoices</NavLink> : null}
            {me?.membership?.role !== "viewer" ? <NavLink to="/payments" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Import payments</NavLink> : null}
            <NavLink to="/clients" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Clients</NavLink>
            <NavLink to="/replies" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Replies</NavLink>
            <NavLink to="/settings" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Settings</NavLink>
            <button onClick={signOut} className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-xs">Log out</button>
          </nav>
          <ThemeSwitch />
          <div className="hidden h-[34px] w-[34px] place-items-center rounded-full bg-ink font-bold text-panel md:grid" aria-hidden title={me?.user.email ?? undefined}>
            {(me?.user.email ?? "N").slice(0, 1).toUpperCase()}
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
