import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { Activity, Moon, Sun, CheckSquare, UserCog, ListOrdered, ClipboardList, CreditCard, FileText, LayoutGrid, LogOut, MessageSquare, Settings, Upload, Users } from "lucide-react";
import type { ComponentType } from "react";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { applyTheme, storedTheme, type Theme } from "../lib/theme";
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
  { to: "/audit", label: "Audit log", icon: ClipboardList, ready: true },
];

function Item({ item, badge }: { item: NavItem; badge: Badge | null }) {
  const Icon = item.icon;
  if (!item.ready) {
    return (
      <span className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-dim" aria-disabled="true">
        <Icon size={16} /> {item.label}
        <span className="ml-auto rounded bg-card px-1.5 text-[10px] text-dim">Soon</span>
      </span>
    );
  }
  return (
    <NavLink
      to={item.to}
      end
      className={({ isActive }) =>
        cn("flex items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-[13px] text-muted hover:text-ink", isActive && "bg-card2 text-ink")
      }
    >
      <Icon size={16} className="shrink-0" /> {item.label}
      {badge ? (
        <>
          <span aria-hidden className={cn("ml-auto rounded-full px-[7px] text-[11px] tabular-nums", badge.hot ? "bg-c1 font-bold text-on-rank" : "bg-card2 text-muted")}>{badge.text}</span>
          <span className="sr-only">({badge.words})</span>
        </>
      ) : null}
    </NavLink>
  );
}

export function AppShell() {
  const { me, signOut } = useAuth();
  const { pathname } = useLocation();
  const [counts, setCounts] = useState<NavCounts | null>(null);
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
    <div className="grid min-h-full grid-cols-1 gap-2.5 p-2.5 md:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="hidden flex-col gap-1 rounded-[var(--radius-panel)] bg-panel px-4 py-5 md:flex" aria-label="Main navigation">
        <div className="mb-6 px-1"><Logo /></div>
        <nav className="flex flex-col gap-0.5">{NAV.map((n) => <Item key={n.to} item={n} badge={badgeFor(n.to, counts)} />)}</nav>
        {/* Imports: their own highlighted section after the menu, one kind per page (viewers can't import). */}
        {me?.membership?.role !== "viewer" ? (
          <section aria-labelledby="nav-import" className="-mx-2 mt-4 rounded-xl bg-need px-1 py-2 shadow-[inset_0_0_0_1px_var(--color-need-line)]">
            <h2 id="nav-import" className="px-2 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent2">Import</h2>
            <nav className="flex flex-col gap-0.5" aria-label="Import">
              {IMPORTS.map((n) => <Item key={n.to} item={n} badge={badgeFor(n.to, counts)} />)}
            </nav>
          </section>
        ) : null}
        <div className="mt-auto flex flex-col gap-0.5">
          <div className="mb-2.5 rounded-xl bg-card p-3 text-[11px] text-muted">
            <b className="mb-0.5 block text-xs text-ink">Demo mode</b>
            Test inboxes and sandbox phones only. Synthetic data.
          </div>
          {me?.user.is_staff ? (
            <NavLink to="/ops" className={({ isActive }) => cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted hover:text-ink", isActive && "bg-card2 text-ink")}>
              <Activity size={16} /> NoChase health
            </NavLink>
          ) : null}
          <NavLink to="/team" className={({ isActive }) => cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted hover:text-ink", isActive && "bg-card2 text-ink")}>
            <UserCog size={16} /> Team
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) => cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted hover:text-ink", isActive && "bg-card2 text-ink")}
          >
            <Settings size={16} /> Settings
          </NavLink>
          <button onClick={signOut} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-muted hover:text-ink">
            <LogOut size={16} /> Log out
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
            <NavLink to="/audit" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Audit log</NavLink>
            <NavLink to="/team" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Team</NavLink>
            {me?.user.is_staff ? <NavLink to="/ops" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">NoChase health</NavLink> : null}
            <NavLink to="/settings" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Settings</NavLink>
            <button onClick={signOut} className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-xs">Log out</button>
          </nav>
          <ThemeSwitch />
          <div className="hidden h-[34px] w-[34px] place-items-center rounded-full bg-c1 font-bold text-on-rank md:grid" aria-hidden title={me?.user.email ?? undefined}>
            {(me?.user.email ?? "N").slice(0, 1).toUpperCase()}
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
