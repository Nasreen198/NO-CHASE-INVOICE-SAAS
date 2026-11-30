/**
 * D72 (Nasreen, 2026-11-30): the business's services. New invoice lines pick from this list, or "Other" to type
 * anything else. Admins add and remove; everyone else sees the list.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";

interface Service { id: string; name: string }

export function ServicesSettings() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [list, setList] = useState<Service[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const load = useCallback(() => api<{ services: Service[] }>("/services").then((r) => setList(r.services)).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load the services.")), []);
  useEffect(() => { void load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await api<Service>("/services", { method: "POST", body: { name } });
      setName(""); await load(); setStatus(`Added "${r.name}".`); inputRef.current?.focus();
    } catch (err) { setError(err instanceof ApiError ? err.message : "Could not add the service."); } finally { setBusy(false); }
  }
  async function remove(s: Service) {
    setError(null); setBusy(true);
    try { await api(`/services/${s.id}`, { method: "DELETE" }); await load(); setStatus(`Removed "${s.name}". Invoices that already use it keep their text.`); inputRef.current?.focus(); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Could not remove the service."); } finally { setBusy(false); }
  }

  return (
    <Panel>
      <PanelTitle>Services</PanelTitle>
      <p className="mb-3 max-w-2xl text-[12.5px] text-muted">The work your business invoices for. On a new invoice, each line picks one of these, or "Other" to type something else.</p>
      {isAdmin ? (
        <form onSubmit={add} className="mb-3 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-56 sm:max-w-[340px]"><Field label="New service" htmlFor="svc-name"><Input ref={inputRef} id="svc-name" required maxLength={200} placeholder="e.g. Website design" value={name} onChange={(e) => setName(e.target.value)} /></Field></div>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? "Saving…" : "Add"}</Button>
        </form>
      ) : <p className="mb-3 text-[12px] text-dim">Only an Admin can change this list.</p>}
      <p role="status" className="mb-2 text-[12px] text-ok">{status}</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {list === null ? <p className="text-[12.5px] text-muted">Loading…</p> : list.length === 0 ? (
        <p className="text-[12.5px] text-muted">No services yet.{isAdmin ? " Add the first one above." : ""}</p>
      ) : (
        <ul className="flex flex-col">
          {list.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
              <span className="min-w-0 break-words text-[13px]">{s.name}</span>
              {isAdmin ? (
                <button type="button" aria-label={`Remove ${s.name}`} disabled={busy} onClick={() => void remove(s)}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-card2 hover:text-ink disabled:opacity-40"><Trash2 size={15} /></button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
