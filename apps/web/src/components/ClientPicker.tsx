/**
 * New invoice (2026-12-09): a searchable list of the business's clients (GET /clients), typed by name or email.
 * A combobox: arrow keys move, Enter picks, Esc closes. Picking only sets the client; nothing is saved here.
 */
import { useId, useMemo, useRef, useState, type InputHTMLAttributes } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { fieldClass } from "./ui";
import { cn } from "../lib/cn";

export interface PickClient { id: string; name: string; email: string | null }

const MAX = 50;

export function ClientPicker({ id, clients, value, onChange, invalid, describedBy, extra }: {
  id: string; clients: PickClient[] | null; value: string; onChange: (id: string) => void;
  invalid?: boolean; describedBy?: string; extra?: InputHTMLAttributes<HTMLInputElement> & Record<string, unknown>;
}) {
  const chosen = clients?.find((c) => c.id === value) ?? null;
  const [text, setText] = useState<string | null>(null); // null: show the chosen client's name
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const box = useRef<HTMLInputElement>(null);
  const query = (text ?? "").trim().toLowerCase();
  const matches = useMemo(() => {
    const all = clients ?? [];
    const hit = query ? all.filter((c) => c.name.toLowerCase().includes(query) || (c.email ?? "").toLowerCase().includes(query)) : all;
    return hit.slice(0, MAX);
  }, [clients, query]);
  const total = query ? (clients ?? []).filter((c) => c.name.toLowerCase().includes(query) || (c.email ?? "").toLowerCase().includes(query)).length : clients?.length ?? 0;

  function pick(c: PickClient) {
    onChange(c.id); setText(null); setOpen(false);
  }
  const shown = text ?? chosen?.name ?? "";
  const activeId = open && matches[active] ? `${listId}-o${active}` : undefined;

  return (
    <div className="relative">
      <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-dim" />
      <input
        ref={box} id={id} type="text" role="combobox" autoComplete="off" required
        aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={activeId}
        aria-invalid={invalid || undefined} aria-describedby={describedBy}
        placeholder={clients === null ? "Loading clients…" : "Search by name or email"}
        className={cn(fieldClass, "pl-9 pr-9")}
        value={shown}
        onFocus={() => { setOpen(true); setActive(0); }}
        onBlur={() => { setOpen(false); setText(null); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); if (value && e.target.value !== chosen?.name) onChange(""); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, Math.max(0, matches.length - 1))); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (e.key === "Enter" && open && matches[active]) { e.preventDefault(); pick(matches[active]!); }
          else if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); setText(null); }
        }}
        {...extra}
      />
      <ChevronDown size={15} aria-hidden className={cn("pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted transition-transform", open && "rotate-180")} />
      <ul id={listId} role="listbox" aria-label="Clients" hidden={!open}
        className="nc-pop absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-edge bg-panel p-1 shadow-[0_18px_40px_-20px_rgba(10,16,32,0.55)]">
        {matches.length === 0 ? (
          <li role="presentation" className="px-3 py-2 text-[12.5px] text-muted">{clients === null ? "Loading clients…" : "No client matches. Pick New client to add one."}</li>
        ) : matches.map((c, i) => (
          <li key={c.id} id={`${listId}-o${i}`} role="option" aria-selected={c.id === value}
            onMouseDown={(e) => { e.preventDefault(); pick(c); }} onMouseEnter={() => setActive(i)}
            className={cn("flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-[13px]", i === active && "bg-card")}>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span>{c.email ? <span className="block truncate text-[11.5px] text-muted">{c.email}</span> : null}</span>
            {c.id === value ? <Check size={15} aria-hidden className="shrink-0 text-ok" /> : null}
          </li>
        ))}
        {total > matches.length ? <li role="presentation" className="px-3 py-1.5 text-[11px] text-dim">Showing {matches.length} of {total}. Type more to narrow it down.</li> : null}
      </ul>
    </div>
  );
}
