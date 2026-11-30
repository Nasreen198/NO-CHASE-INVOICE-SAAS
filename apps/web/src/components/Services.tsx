/**
 * The business's services (D72, D74). New invoice items pick from this list, from the common services, or "Other".
 * Admins add (from the common list or typed) and remove; everyone else sees the list. Shown inside Business profile.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { Button, ErrorNote, Field, Input } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";
import { SERVICE_GROUPS } from "../lib/serviceCatalog";

interface Service { id: string; name: string }
const OTHER = "__other__";
const selectClass = "w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2 disabled:opacity-60";

export function ServicesSettings(_props: { embedded?: boolean } = {}) {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [list, setList] = useState<Service[] | null>(null);
  const [pick, setPick] = useState("");
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const pickRef = useRef<HTMLSelectElement>(null);
  const load = useCallback(() => api<{ services: Service[] }>("/services").then((r) => setList(r.services)).catch((e) => setError(e instanceof ApiError ? e.message : "Could not load the services.")), []);
  useEffect(() => { void load(); }, [load]);
  const have = new Set((list ?? []).map((s) => s.name.toLowerCase()));
  const name = pick === OTHER ? typed.trim() : pick;

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name) return;
    setError(null); setBusy(true);
    try {
      const r = await api<Service>("/services", { method: "POST", body: { name } });
      setPick(""); setTyped(""); await load(); setStatus(`Added "${r.name}".`); pickRef.current?.focus();
    } catch (err) { setError(err instanceof ApiError ? err.message : "Could not add the service."); } finally { setBusy(false); }
  }
  async function remove(s: Service) {
    setError(null); setBusy(true);
    try { await api(`/services/${s.id}`, { method: "DELETE" }); await load(); setStatus(`Removed "${s.name}". Invoices that already use it keep their text.`); pickRef.current?.focus(); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Could not remove the service."); } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="svc-title">
      <h3 id="svc-title" className="text-[13.5px] font-semibold">Services you sell</h3>
      <p className="mb-3 mt-0.5 max-w-2xl text-[12.5px] text-muted">These come first when you pick a service on a new invoice. The common services and "Other" are always there too.</p>
      {isAdmin ? (
        <form onSubmit={(e) => void add(e)} className="mb-3 flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-56 sm:max-w-[340px]">
            <Field label="Add a service" htmlFor="svc-pick">
              <select ref={pickRef} id="svc-pick" className={selectClass} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a service</option>
                {SERVICE_GROUPS.map((g) => (
                  <optgroup key={g.group} label={g.group}>
                    {g.items.filter((x) => !have.has(x.toLowerCase())).map((x) => <option key={x} value={x}>{x}</option>)}
                  </optgroup>
                ))}
                <option value={OTHER}>Other (type it)</option>
              </select>
            </Field>
          </div>
          {pick === OTHER ? (
            <div className="min-w-0 flex-1 basis-56 sm:max-w-[300px]">
              <Field label="Service name" htmlFor="svc-name"><Input id="svc-name" required maxLength={200} placeholder="e.g. Drone survey" value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
            </div>
          ) : null}
          <Button type="submit" disabled={busy || !name}>{busy ? "Saving…" : "Add"}</Button>
        </form>
      ) : <p className="mb-3 text-[12px] text-dim">Only an Admin can change this list.</p>}
      <p role="status" className="mb-2 text-[12px] text-ok">{status}</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {list === null ? <p className="text-[12.5px] text-muted">Loading…</p> : list.length === 0 ? (
        <p className="text-[12.5px] text-muted">None added yet.{isAdmin ? " Pick from the list above." : ""}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label="Your services">
          {list.map((s) => (
            <li key={s.id} className="flex items-center gap-1 rounded-full bg-card2 py-1 pl-3 pr-1 text-[12.5px]">
              <span className="break-words">{s.name}</span>
              {isAdmin ? (
                <button type="button" aria-label={`Remove ${s.name}`} disabled={busy} onClick={() => void remove(s)}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-card hover:text-ink disabled:opacity-40"><Trash2 size={13} /></button>
              ) : <span className="w-2" />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
