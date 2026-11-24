import { NavLink, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import { Moon, Sun, CheckSquare, ListOrdered, ClipboardList, CreditCard, FileText, LayoutGrid, LogOut, MessageSquare, Settings, Upload, Users } from "lucide-react";
import type { ComponentType } from "react";
import { useAuth } from "../auth/AuthProvider";
import { cn } from "../lib/cn";
import { applyTheme, storedTheme, type Theme } from "../lib/theme";
import { Logo } from "./Logo";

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

interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number }>; ready: boolean }
const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutGrid, ready: true },
  { to: "/invoices", label: "Invoices", icon: FileText, ready: true },
  { to: "/priority", label: "Priority", icon: ListOrdered, ready: true },
  { to: "/approvals", label: "Approvals", icon: CheckSquare, ready: true },
  { to: "/payments", label: "Payments", icon: CreditCard, ready: true },
  { to: "/clients", label: "Clients", icon: Users, ready: false },
  { to: "/replies", label: "Replies", icon: MessageSquare, ready: false },
  { to: "/import", label: "Import CSV", icon: Upload, ready: true },
  { to: "/audit", label: "Audit log", icon: ClipboardList, ready: false },
];

function Item({ item }: { item: NavItem }) {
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
        cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] text-muted hover:text-ink", isActive && "bg-card2 text-ink")
      }
    >
      <Icon size={16} /> {item.label}
    </NavLink>
  );
}

export function AppShell() {
  const { me, signOut } = useAuth();
  return (
    <div className="grid min-h-full gap-2.5 p-2.5 md:grid-cols-[230px_1fr]">
      <aside className="hidden flex-col gap-1 rounded-[var(--radius-panel)] bg-panel px-4 py-5 md:flex" aria-label="Main navigation">
        <div className="mb-6 px-1"><Logo /></div>
        <nav className="flex flex-col gap-0.5">{NAV.map((n) => <Item key={n.to} item={n} />)}</nav>
        <div className="mt-auto flex flex-col gap-0.5">
          <div className="mb-2.5 rounded-xl bg-card p-3 text-[11px] text-muted">
            <b className="mb-0.5 block text-xs text-ink">Demo mode</b>
            Test inboxes and sandbox phones only. Synthetic data.
          </div>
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
            <h1 className="truncate text-[17px] font-semibold">{me?.business?.name ?? "NoChase"}</h1>
            <p className="truncate text-xs text-muted">
              {me?.membership?.role ? `Signed in as ${me.user.email ?? "user"} · ${me.membership.role}` : ""}
            </p>
          </div>
          {/* Phones: the menu gets its own full-width row under the title, with 36 px tall buttons. */}
          {/* Wraps onto a second row on narrow phones so every item (incl. Log out) stays visible. */}
          <nav className="flex w-full flex-wrap gap-2 md:hidden" aria-label="Mobile navigation">
            <NavLink to="/" end className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Dashboard</NavLink>
            <NavLink to="/invoices" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Invoices</NavLink>
            {me?.membership?.role !== "viewer" ? <NavLink to="/import" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Import</NavLink> : null}
            <NavLink to="/settings" className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-center text-xs">Settings</NavLink>
            <button onClick={signOut} className="min-w-[30%] flex-1 whitespace-nowrap rounded-lg bg-card2 px-3 py-2 text-xs">Log out</button>
          </nav>
          <ThemeSwitch />
          <div className="hidden h-[34px] w-[34px] place-items-center rounded-full bg-c1 font-bold text-accent2 md:grid" aria-hidden>
            {(me?.user.email ?? "N").slice(0, 1).toUpperCase()}
          </div>
        </header>
        <Outlet />
      </div>
    </div>
  );
}
