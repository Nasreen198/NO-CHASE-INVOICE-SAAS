import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { Button, EmptyState, ErrorNote, Panel, PanelTitle, SkeletonRows } from "../components/ui";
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
      {!rows && !error ? <SkeletonRows rows={5} label="Loading the priority list…" /> : null}
      {rows && !rows.length ? <EmptyState icon={<CheckCircle2 size={18} />} title="Nothing is ready to chase right now" action={<Link to="/invoices" className="text-[12.5px] font-semibold text-accent2 underline">See all invoices</Link>} /> : null}
      <ol className="flex flex-col gap-2.5">
        {rows?.map((c) => (
          <li key={c.customer_id} className="rounded-xl border border-edge bg-raised p-3 transition-colors hover:border-accent/50">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-1 gap-3">
              <span aria-hidden className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-card2 text-[11.5px] font-bold">{c.rank}</span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold"><span className="sr-only">Number {c.rank}: </span><Link to={`/clients/${c.customer_id}`} className="hover:text-accent2">{c.customer_name}</Link></p>
                <p className="mt-0.5 text-[12.5px] text-muted">{c.reason}</p>
                <p className="mt-1.5 flex flex-wrap gap-1.5 text-[11.5px]">
                  {c.invoices.map((i) => (
                    <Link key={i.id} to={`/invoices/${i.id}`} className="num rounded-md bg-card2 px-2 py-0.5 transition-colors hover:text-accent2">
                      {i.number} · {formatMoney(i.balance_minor, i.currency, i.exponent)}
                    </Link>
                  ))}
                </p>
              </div>
              </div>
              {c.draft_id ? (
                <Link to={`/approvals/${c.draft_id}`} className="inline-flex items-center rounded-xl border border-edge px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-card">Open draft</Link>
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
