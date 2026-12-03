import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CheckCircle2, PauseCircle } from "lucide-react";
import { Button, EmptyState, ErrorNote, Panel, PanelTitle, SkeletonRows } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime, type Draft, type InvoiceRow, type PriorityClientRow } from "../lib/api";
import { formatMoney } from "../lib/money";
import { StatusPill } from "./Invoices";

/** What `/clients/overview` says happened before (Phase B: shown next to each client; read-only). */
interface History { last_reminder_at: string | null; last_reply_on: string | null; open_tasks: number; open_reminder: string | null }

/**
 * FR-11 as an action centre (UI redesign Phase B): who, which invoices, how much, why they are here, what happened
 * before, and what to do next. Below, overdue invoices that can't be chased yet, with the reason (holds, gaps, missing
 * details). Everything comes from existing read endpoints; the only action is preparing a draft, which still needs approval.
 */
export function Priority() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const tz = me?.business?.time_zone;
  const nav = useNavigate();
  const [rows, setRows] = useState<PriorityClientRow[] | null>(null);
  const [history, setHistory] = useState<Map<string, History> | null>(null);
  const [held, setHeld] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [heldError, setHeldError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<{ clients: PriorityClientRow[] }>("/priority").then((r) => setRows(r.clients)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the list"));
    // what happened before, per client (one read of the clients list)
    api<{ clients: Array<History & { id: string }> }>("/clients/overview?limit=500")
      .then((r) => setHistory(new Map(r.clients.map((c) => [c.id, c])))).catch(() => setHistory(new Map()));
    // overdue invoices that aren't ready to chase: on hold, or a rule says wait
    api<{ items: InvoiceRow[] }>("/invoices?status=open&limit=500")
      .then((r) => setHeld(r.items.filter((i) => i.position === "overdue" && (i.active_holds.length > 0 || !i.chase.allowed))))
      .catch((e) => setHeldError(e instanceof Error ? e.message : "Could not load invoices"));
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
  const day = (at: string | null) => {
    if (!at) return null;
    const o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
    try { return pgTime(at).toLocaleDateString(undefined, { ...o, timeZone: tz }); } catch { return pgTime(at).toLocaleDateString(undefined, o); }
  };

  return (
    <>
      <Panel>
        <PanelTitle aside="why each one is where it is">Priority</PanelTitle>
        <p className="mb-3 text-[12.5px] text-muted">Clients with invoices ready to chase, most urgent first: a broken promise, then the most days late, then the larger amount (only compared within one currency), then fewer reminders sent. Preparing a reminder makes a draft; nothing is sent until it's approved.</p>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!rows && !error ? <SkeletonRows rows={5} label="Loading the priority list…" /> : null}
        {rows && !rows.length ? <EmptyState icon={<CheckCircle2 size={18} />} title="Nothing is ready to chase right now" action={<Link to="/invoices" className="text-[12.5px] font-semibold text-accent2 underline">See all invoices</Link>} /> : null}
        <ol className="flex flex-col gap-2.5">
          {rows?.map((c) => {
            // money per currency (never added across currencies)
            const owed = new Map<string, { minor: bigint; exp: number }>();
            for (const i of c.invoices) { const o = owed.get(i.currency) ?? { minor: 0n, exp: i.exponent }; o.minor += BigInt(i.balance_minor); owed.set(i.currency, o); }
            const h = history?.get(c.customer_id);
            const before = h ? [
              h.last_reminder_at ? `Last reminder ${day(h.last_reminder_at)}` : "No reminder sent yet",
              h.last_reply_on ? `last reply ${day(h.last_reply_on)}` : "no reply recorded",
              h.open_tasks ? `${h.open_tasks} open task${h.open_tasks === 1 ? "" : "s"}` : null,
            ].filter(Boolean).join(" · ") : null;
            const next = c.draft_id ? "A reminder draft is waiting: review and approve it." : canWrite ? "Prepare a reminder, then approve it." : "An Admin or the Accounts team prepares the reminder.";
            return (
              <li key={c.customer_id} className="rounded-xl border border-edge bg-raised p-3.5 transition-colors hover:border-accent/50">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <span aria-hidden className="num grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-[11.5px] font-bold text-on-accent">{c.rank}</span>
                    <div className="min-w-0">
                      <h2 className="text-[14px] font-semibold"><span className="sr-only">Number {c.rank}: </span><Link to={`/clients/${c.customer_id}`} className="hover:text-accent2">{c.customer_name}</Link></h2>
                      <p className="num text-[13px] font-semibold text-accent2">{[...owed].map(([cur, o]) => formatMoney(o.minor.toString(), cur, o.exp)).join(" + ")} <span className="font-normal text-muted">to chase</span></p>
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
                <dl className="mt-3 grid gap-x-4 gap-y-2 text-[12.5px] md:grid-cols-3">
                  <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-dim">Why</dt><dd className="mt-0.5 text-muted">{c.reason}</dd></div>
                  <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-dim">Before</dt><dd className="mt-0.5 text-muted">{history === null ? "Loading…" : before ?? "–"}</dd></div>
                  <div><dt className="text-[11px] font-semibold uppercase tracking-wide text-dim">Next</dt><dd className="mt-0.5">{next}</dd></div>
                </dl>
                <p className="mt-2.5 flex flex-wrap gap-1.5 text-[11.5px]" aria-label={`Invoices for ${c.customer_name}`}>
                  {c.invoices.map((i) => (
                    <Link key={i.id} to={`/invoices/${i.id}`} className="num rounded-md bg-card2 px-2 py-0.5 transition-colors hover:text-accent2">
                      {i.number} · {formatMoney(i.balance_minor, i.currency, i.exponent)} · {i.days_late} days late
                    </Link>
                  ))}
                </p>
              </li>
            );
          })}
        </ol>
      </Panel>

      <Panel>
        <PanelTitle aside={held ? `${held.length}` : undefined}>Overdue, not ready to chase</PanelTitle>
        <p className="mb-3 text-[12.5px] text-muted">On hold, waiting on a promise or a reply, or too soon after the last reminder. Each one says why; open it to change that.</p>
        {heldError ? <ErrorNote>{heldError}</ErrorNote> : null}
        {!held && !heldError ? <SkeletonRows rows={3} label="Loading invoices on hold…" /> : null}
        {held && !held.length ? <EmptyState icon={<PauseCircle size={18} />} title="Nothing overdue is on hold">Every overdue invoice is ready to chase, or already in the list above.</EmptyState> : null}
        {held?.length ? (
          <ul className="grid gap-2 md:grid-cols-2">
            {held.map((i) => (
              <li key={i.id} className="flex flex-col gap-1.5 rounded-xl border border-edge bg-raised p-3 text-[12.5px]">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0"><Link to={`/invoices/${i.id}`} className="font-semibold underline decoration-line underline-offset-2 hover:text-accent2">{i.invoice_number}</Link><span className="block truncate text-muted">{i.customer_name}</span></span>
                  <span className="num shrink-0 text-right font-semibold">{formatMoney(i.balance_minor, i.currency, i.currency_exponent)}<span className="block text-[11px] font-normal text-dim">{i.days_late} days late</span></span>
                </div>
                <div><StatusPill i={i} /></div>
                <p className="text-[12px] text-muted"><b className="font-semibold text-ink">Why not now:</b> {i.active_holds.length ? i.active_holds.map((x) => x.label).join(", ") : i.chase.reason}</p>
                <p className="text-[12px] text-muted"><b className="font-semibold text-ink">Next:</b> {i.next_step}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
    </>
  );
}
