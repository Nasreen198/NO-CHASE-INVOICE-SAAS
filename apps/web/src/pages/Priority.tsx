import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, ErrorNote, Panel, PanelTitle } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type Draft, type PriorityClientRow } from "../lib/api";
import { formatMoney } from "../lib/money";

/** FR-11: clients with invoices ready to chase, ranked, each with the reason it is where it is. */
export function Priority() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const nav = useNavigate();
  const [rows, setRows] = useState<PriorityClientRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<{ clients: PriorityClientRow[] }>("/priority").then((r) => setRows(r.clients)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the list"));
  }, []);

  async function prepare(customerId: string) {
    setBusy(customerId); setError(null);
    try {
      const d = await api<Draft>("/reminders/generate", { method: "POST", body: { customer_id: customerId } });
      nav(`/approvals/${d.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not prepare the reminder.");
    } finally { setBusy(null); }
  }

  return (
    <Panel>
      <PanelTitle aside="why each one is where it is">Priority</PanelTitle>
      <p className="mb-3 text-[12.5px] text-muted">Clients with invoices ready to chase, most urgent first: a broken promise, then the most days late, then the larger amount (only compared within one currency), then fewer reminders sent.</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!rows && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
      {rows && !rows.length ? <p className="rounded-xl border border-dashed border-line p-6 text-center text-[12.5px] text-muted">Nothing is ready to chase right now. <Link to="/invoices" className="text-accent2 underline">See all invoices</Link></p> : null}
      <ol className="flex flex-col gap-2.5">
        {rows?.map((c) => (
          <li key={c.customer_id} className="rounded-xl bg-card p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold"><span className="mr-2 text-dim">#{c.rank}</span>{c.customer_name}</p>
                <p className="mt-0.5 text-[12.5px] text-muted">{c.reason}</p>
                <p className="mt-1.5 flex flex-wrap gap-1.5 text-[11.5px]">
                  {c.invoices.map((i) => (
                    <Link key={i.id} to={`/invoices/${i.id}`} className="rounded-md bg-card2 px-2 py-0.5 hover:text-accent2">
                      {i.number} · {formatMoney(i.balance_minor, i.currency, i.exponent)}
                    </Link>
                  ))}
                </p>
              </div>
              {c.draft_id ? (
                <Link to={`/approvals/${c.draft_id}`} className="inline-flex items-center rounded-lg bg-card2 px-3 py-1.5 text-xs font-semibold hover:bg-line">Open draft</Link>
              ) : canWrite ? (
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy === c.customer_id} onClick={() => void prepare(c.customer_id)}>
                  {busy === c.customer_id ? "Preparing…" : "Prepare reminder"}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
