import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Handshake } from "lucide-react";
import { EmptyState, ErrorNote, Panel, PanelTitle, Pill, SkeletonRows, useMedia } from "../components/ui";
import { api } from "../lib/api";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";

/** GET /promises (Task 8): every promise to pay in the business. Read-only; promises are recorded on an invoice. */
type Status = "open" | "kept" | "broken" | "cancelled";
interface PromiseRow {
  id: string; status: Status; timing: "upcoming" | "in_grace" | "past_grace" | null;
  promised_date: string; grace_until: string; amount_minor: string | null; channel: string | null;
  created_at: string; recorded_on: string; closed_at: string | null; recorded_by_email: string | null;
  invoice_id: string; invoice_number: string; customer_id: string; customer_name: string;
  currency: string; currency_exponent: number; balance_minor: string; lifecycle: string;
}
interface PromisesReply {
  today: string; grace_days: number; counts: Record<Status, number>;
  open_by_currency: Array<{ currency: string; currency_exponent: number; amount_minor: string; promises: number }>;
  promises: PromiseRow[];
}

const FILTERS: Array<{ key: "all" | Status; label: string }> = [
  { key: "all", label: "All" }, { key: "open", label: "Open" }, { key: "broken", label: "Broken" },
  { key: "kept", label: "Kept" }, { key: "cancelled", label: "Replaced or cancelled" },
];

/** What the status means, in words (never colour alone). */
function statusText(p: PromiseRow): { label: string; tone: "neutral" | "accent" | "warn" | "ok"; note: string } {
  switch (p.status) {
    case "kept": return { label: "Kept", tone: "ok", note: "Paid" };
    case "broken": return { label: "Broken", tone: "warn", note: `Not paid by ${p.grace_until} (date plus grace days)` };
    case "cancelled": return { label: "Replaced or cancelled", tone: "neutral", note: "A newer promise or a change on the invoice closed it" };
    default:
      if (p.timing === "upcoming") return { label: "Open", tone: "accent", note: "Not chased until the date plus the grace days" };
      if (p.timing === "in_grace") return { label: "Open: date passed", tone: "warn", note: `Grace days until ${p.grace_until}` };
      return { label: "Open: grace over", tone: "warn", note: "The next daily check saves it as broken" };
  }
}

export function Promises() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("status") ?? "all";
  const filter = (FILTERS.some((f) => f.key === raw) ? raw : "all") as "all" | Status;
  const setFilter = (v: string) => setParams((p) => { const n = new URLSearchParams(p); if (v === "all") n.delete("status"); else n.set("status", v); return n; }, { replace: true });
  const [data, setData] = useState<PromisesReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const wide = useMedia("(min-width: 1024px)");

  useEffect(() => {
    let live = true;
    setLoading(true); setError(null);
    api<PromisesReply>(`/promises${filter === "all" ? "" : `?status=${filter}`}`)
      .then((r) => { if (live) setData(r); })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not load the promises"); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [filter]);

  const amount = (p: PromiseRow) => p.amount_minor
    ? formatMoney(p.amount_minor, p.currency, p.currency_exponent)
    : <>Full balance <span className="text-muted">({formatMoney(p.balance_minor, p.currency, p.currency_exponent)})</span></>;
  const recorded = (p: PromiseRow) => `${p.recorded_on}${p.recorded_by_email ? ` by ${p.recorded_by_email}` : ""}${p.channel ? ` · ${p.channel}` : ""}`;
  const rows = data?.promises ?? null;
  const total = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : 0;

  return (
    <>
      <Panel>
        <PanelTitle aside={data ? `${data.counts.open} open` : undefined}>Promises to pay</PanelTitle>
        <p className="mb-3 text-[12.5px] text-muted">
          Every promise recorded on your invoices. While a promise is open, NoChase doesn't chase that invoice until the date plus
          {data ? ` ${data.grace_days} grace day${data.grace_days === 1 ? "" : "s"}` : " the grace days"}. A payment closes it as kept; the daily check saves it as broken after that.
          To record a promise, open the invoice.
        </p>
        {data?.open_by_currency.length ? (
          <ul className="mb-3 flex flex-wrap gap-2" aria-label="Open promises per currency">
            {data.open_by_currency.map((c) => (
              <li key={c.currency} className="rounded-xl border border-edge bg-raised px-3 py-2 text-[12.5px]">
                <span className="num block text-[14px] font-semibold text-accent2">{formatMoney(c.amount_minor, c.currency, c.currency_exponent)}</span>
                <span className="text-muted">promised in {c.currency} · {c.promises} open promise{c.promises === 1 ? "" : "s"}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div role="group" aria-label="Show promises" className="mb-3 flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}
              className={cn("rounded-full border px-3 py-1 text-[12px] font-semibold transition-colors",
                filter === f.key ? "border-accent bg-accent text-on-accent" : "border-edge text-muted hover:bg-card")}>
              {f.label}{data ? <span className="num ml-1 font-normal">{f.key === "all" ? total : data.counts[f.key]}</span> : null}
            </button>
          ))}
        </div>

        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!rows && !error ? <SkeletonRows rows={4} label="Loading promises…" /> : null}
        {rows && !rows.length ? (
          <EmptyState icon={<Handshake size={18} />} title={filter === "all" ? "No promises recorded yet" : "No promises here"}>
            When a client promises to pay by a date, record it on the invoice (Promise). It appears here.
          </EmptyState>
        ) : null}

        {rows?.length && wide ? (
          <div className={cn("overflow-x-auto", loading && "opacity-70")}>
            <table className="num w-full min-w-[860px] border-collapse text-left text-[12.5px]">
              <caption className="sr-only">Promises to pay, open ones first by date, in each invoice's own currency</caption>
              <thead className="text-[11px] text-dim">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-medium">Client</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Invoice</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Promised</th>
                  <th scope="col" className="py-2 pr-3 font-medium">By</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                  <th scope="col" className="py-2 font-medium">Recorded</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const s = statusText(p);
                  return (
                    <tr key={p.id} className="border-t border-line align-top transition-colors hover:bg-card/60">
                      <td className="max-w-[200px] truncate py-2.5 pr-3" title={p.customer_name}><Link to={`/clients/${p.customer_id}`} className="hover:text-accent2">{p.customer_name}</Link></td>
                      <td className="py-2.5 pr-3 font-medium"><Link to={`/invoices/${p.invoice_id}`} className="underline decoration-line underline-offset-2 hover:text-accent2">{p.invoice_number}</Link></td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{amount(p)}</td>
                      <td className="py-2.5 pr-3">{p.promised_date}</td>
                      <td className="max-w-[260px] py-2.5 pr-3"><Pill tone={s.tone}>{s.label}</Pill><p className="mt-1 text-[11px] leading-snug text-muted">{s.note}</p></td>
                      <td className="py-2.5 text-[11.5px] text-muted">{recorded(p)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {rows?.length && !wide ? (
          <ul className={cn("flex flex-col gap-2", loading && "opacity-70")}>
            {rows.map((p) => {
              const s = statusText(p);
              return (
                <li key={p.id} className="rounded-xl border border-edge bg-raised p-3 text-[12.5px]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0">
                      <Link to={`/invoices/${p.invoice_id}`} className="font-semibold underline decoration-line underline-offset-2 hover:text-accent2">{p.invoice_number}</Link>
                      <Link to={`/clients/${p.customer_id}`} className="block truncate text-muted hover:text-accent2">{p.customer_name}</Link>
                    </span>
                    <span className="num shrink-0 text-right font-semibold">{amount(p)}<span className="block text-[11px] font-normal text-dim">by {p.promised_date}</span></span>
                  </div>
                  <div className="mt-1.5"><Pill tone={s.tone}>{s.label}</Pill></div>
                  <p className="mt-1 text-[11.5px] text-muted">{s.note}</p>
                  <p className="mt-1 text-[11px] text-dim">Recorded {recorded(p)}</p>
                </li>
              );
            })}
          </ul>
        ) : null}
        {rows && rows.length >= 500 ? <p className="mt-2 text-[12px] text-dim">Showing the first 500. Pick a filter to narrow the list.</p> : null}
      </Panel>
    </>
  );
}
