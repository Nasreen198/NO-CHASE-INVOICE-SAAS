import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorNote, Panel, PanelTitle, Pill } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { formatMoney } from "../lib/money";

interface Bucket { total_minor: string; invoices: number }
interface CurrencyOutstanding {
  currency: string;
  exponent: number;
  total_minor: string;
  invoices: number;
  buckets: Record<BucketKey, Bucket>;
}
interface PriorityTop { clients: Array<{ customer_id: string; customer_name: string; reason: string; rank: number }> }
interface NeedsYou {
  today: string;
  payments_fresh_on: string | null;
  count: number;
  items: Array<{ id: string; invoice_number: string; customer_name: string; next_step: string; status: { label: string } }>;
}
export interface Outstanding { today: string; home_currency: string; invoice_count: number; currencies: CurrencyOutstanding[] }
type BucketKey = "not_due" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";

const BUCKETS: Array<[BucketKey, string]> = [
  ["not_due", "Not due"], ["d1_30", "1–30 days late"], ["d31_60", "31–60"], ["d61_90", "61–90"], ["d90_plus", "90+"],
];

/** Bars for one currency's balance by age. Each bar is labelled with its amount, so nothing relies on colour. */
function AgeBars({ c }: { c: CurrencyOutstanding }) {
  const max = BUCKETS.reduce((m, [k]) => (BigInt(c.buckets[k].total_minor) > m ? BigInt(c.buckets[k].total_minor) : m), 0n);
  return (
    <ul className="mt-5 flex flex-col gap-2" aria-label={`${c.currency} balance by age`}>
      {BUCKETS.map(([k, label]) => {
        const b = c.buckets[k];
        // Bar widths only need rough proportions; amounts are always shown exactly as text.
        const pct = max > 0n ? Number((BigInt(b.total_minor) * 1000n) / max) / 10 : 0;
        return (
          <li key={k} className="grid grid-cols-[92px_1fr_auto] items-center gap-3 text-[12px]">
            <span className="text-muted">{label}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-card2">
              <span className={k === "not_due" ? "block h-full rounded-full bg-ok" : "block h-full rounded-full bg-accent"} style={{ width: `${pct}%` }} />
            </span>
            <span className="tabular-nums">
              {formatMoney(b.total_minor, c.currency, c.exponent)}
              <span className="ml-1.5 text-dim">({b.invoices})</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Dashboard (W3 / approved mockup). "Outstanding by age" uses real data since 2026-11-23 (brought forward from M6).
 * The other cards fill in with their milestones: rules engine (M3), priority list (M4), sending (M5-M6).
 */
export function Dashboard() {
  const { me } = useAuth();
  const home = me?.business?.home_currency ?? "USD";
  const [data, setData] = useState<Outstanding | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needs, setNeeds] = useState<NeedsYou | null>(null);
  const [needsError, setNeedsError] = useState<string | null>(null);
  const [priority, setPriority] = useState<PriorityTop | null>(null);
  const [priorityError, setPriorityError] = useState<string | null>(null);

  useEffect(() => {
    api<Outstanding>("/dashboard/outstanding").then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load the figures"));
    api<PriorityTop>("/priority").then(setPriority).catch((e) => setPriorityError(e instanceof Error ? e.message : "Could not load the list"));
    // A failure must never read as "nothing to do" (audit V3-04).
    api<NeedsYou>("/needs-you-today").then(setNeeds).catch((e) => setNeedsError(e instanceof Error ? e.message : "Could not load the list"));
  }, []);

  const homeRow = data?.currencies.find((c) => c.currency === home);
  const others = data?.currencies.filter((c) => c.currency !== home) ?? [];
  const hasInvoices = (data?.invoice_count ?? 0) > 0;

  return (
    <div className="grid gap-2.5 lg:grid-cols-[1fr_1fr_2fr]">
      <Panel className="bg-accent">
        <PanelTitle aside={<Link to="/invoices" className="text-on-accent" aria-label="See all invoices">›</Link>}><span className="text-on-accent">Needs you today</span></PanelTitle>
        <p className="text-[34px] font-semibold leading-none tracking-tight text-white">{needs ? needs.count : "–"}</p>
        {needs && needs.count > 0 ? (
          <ul className="mt-3 flex flex-col gap-1.5 text-[11.5px] text-on-accent">
            {needs.items.slice(0, 3).map((i) => (
              <li key={i.id}><Link to={`/invoices/${i.id}`} className="font-semibold underline">{i.invoice_number}</Link> · {i.next_step}</li>
            ))}
            {needs.count > 3 ? <li>and {needs.count - 3} more</li> : null}
          </ul>
        ) : needsError ? (
          <p role="alert" className="mt-2 text-[11px] font-semibold text-on-accent">Couldn't load this list: {needsError}</p>
        ) : !needs ? (
          <p role="status" className="mt-2 text-[11px] text-on-accent">Loading…</p>
        ) : (
          <p className="mt-2 text-[11px] text-on-accent">{hasInvoices ? "Nothing needs you today." : "Import invoices to get started."}</p>
        )}
      </Panel>
      <Panel>
        <PanelTitle aside="30 days">Paid after reminder</PanelTitle>
        <p className="text-[34px] font-semibold leading-none tracking-tight">–</p>
        <p className="mt-2 text-[11px] text-dim">Shown once reminders have been sent.</p>
      </Panel>
      <Panel>
        <PanelTitle aside="Email">Reminders this week</PanelTitle>
        <div className="flex gap-2.5">
          {["Sent", "Blocked by re-check", "Replies"].map((label) => (
            <div key={label} className="flex-1 rounded-[10px] bg-card px-3 py-2.5">
              <small className="mb-1 block text-[10px] text-dim">{label}</small>
              <b className="text-xl font-semibold">0</b>
            </div>
          ))}
        </div>
      </Panel>
      <Panel className="lg:col-span-2">
        <PanelTitle aside={`${home} (home currency) · balance after part-payments`}>Outstanding by age</PanelTitle>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!data && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
        {data ? (
          <>
            <p className="text-[34px] font-semibold leading-none tracking-tight">
              {formatMoney(homeRow?.total_minor ?? "0", home, homeRow?.exponent ?? 2)}
            </p>
            <p className="mt-1.5 text-[11px] text-dim">
              {homeRow ? `${homeRow.invoices} open invoice(s) in ${home} · as of ${data.today}` : `No open invoices in ${home} · as of ${data.today}`}
            </p>
            {homeRow ? <AgeBars c={homeRow} /> : null}
            {others.length ? (
              <div className="mt-5 border-t border-line pt-3">
                <p className="mb-2 text-[11px] text-dim">Also outstanding in other currencies (each in its own currency, never converted):</p>
                <ul className="flex flex-wrap gap-2">
                  {others.map((c) => (
                    <li key={c.currency} className="rounded-lg bg-card px-2.5 py-1.5 text-[12px] tabular-nums">
                      {formatMoney(c.total_minor, c.currency, c.exponent)} <span className="text-dim">({c.invoices})</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {!hasInvoices ? (
              <div className="mt-6 grid h-32 place-items-center rounded-xl border border-dashed border-line text-center text-[12.5px] text-muted">
                <div>
                  <p className="font-medium text-ink">No invoices yet</p>
                  <p className="mt-1"><Link to="/import" className="text-accent2 underline">Import a CSV</Link> to see what's owed.</p>
                </div>
              </div>
            ) : (
              <p className="mt-4 text-[12px]"><Link to="/invoices" className="text-accent2 underline">See all invoices</Link></p>
            )}
          </>
        ) : null}
      </Panel>
      <Panel className="lg:row-span-2">
        <PanelTitle aside={<Link to="/priority" className="text-accent2 underline">see all</Link>}>Priority list</PanelTitle>
        <ol className="flex flex-col gap-2.5 text-[12.5px]">
          {priority?.clients.slice(0, 5).map((c) => (
            <li key={c.customer_id} className="rounded-xl bg-card px-3 py-2">
              <p className="font-semibold"><span className="mr-1.5 text-dim">#{c.rank}</span>{c.customer_name}</p>
              <p className="text-[11.5px] text-muted">{c.reason}</p>
            </li>
          ))}
          {priority && !priority.clients.length ? <li className="text-muted">Nothing is ready to chase right now.</li> : null}
          {priorityError ? <li role="alert" className="text-accent2">Couldn't load the priority list: {priorityError}</li> : null}
          {!priority && !priorityError ? <li role="status" className="text-muted">Loading…</li> : null}
        </ol>
        <p className="mt-3 flex gap-1.5 text-[11px] text-dim"><Pill tone="accent">Overdue</Pill><Pill tone="warn">On hold</Pill><Pill tone="ok">Paid</Pill></p>
      </Panel>
    </div>
  );
}
