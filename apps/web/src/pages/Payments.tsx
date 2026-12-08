/**
 * Payments list (2026-12-08; Phase 2 B2, GET /payments). Read-only: every payment, credit note and reversal, newest
 * first, with where it came from (typed in, CSV import, accounting sync). Totals are per currency, never added across
 * currencies. `?from=&to=` (paid on) can come from the dashboard's Cash in card. Importing is a separate page.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CreditCard } from "lucide-react";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill, SkeletonRows, useMedia } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";

type Kind = "payment" | "credit_note" | "reversal" | "credit_reversal";
interface PaymentRow {
  id: string; kind: Kind; source: "manual" | "csv" | "sync"; amount_minor: string; currency: string; currency_exponent: number;
  paid_on: string; reference: string | null; invoice_id: string; invoice_number: string; customer_id: string; customer_name: string;
}
interface Totals { currency: string; currency_exponent: number; count: number; received_minor: string; credited_minor: string }
interface Answer { items: PaymentRow[]; total: number; limit: number; offset: number; totals: Totals[] }

const LIMIT = 50;
const KINDS: Record<Kind, { label: string; tone: "ok" | "neutral" | "accent" | "warn"; minus: boolean }> = {
  payment: { label: "Payment", tone: "ok", minus: false },
  credit_note: { label: "Credit note", tone: "neutral", minus: false },
  reversal: { label: "Bounced (taken back)", tone: "accent", minus: true },
  credit_reversal: { label: "Credit note undone", tone: "warn", minus: true },
};
const SOURCES: Record<PaymentRow["source"], string> = { manual: "Recorded in NoChase", csv: "CSV import", sync: "Accounting sync" };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function Payments() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const wide = useMedia("(min-width: 1024px)");
  const [params, setParams] = useSearchParams();
  const from = ISO.test(params.get("from") ?? "") ? params.get("from")! : "";
  const to = ISO.test(params.get("to") ?? "") ? params.get("to")! : "";
  const kind = (Object.keys(KINDS) as Kind[]).includes(params.get("kind") as Kind) ? params.get("kind")! : "";
  const set = (k: string, v: string) => { setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true }); setOffset(0); };
  const [q, setQ] = useState("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  // only the newest answer is shown, so a slow one can't overwrite a newer one
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setLoading(true); setError(null);
    const s = new URLSearchParams({ limit: String(LIMIT), offset: String(offset) });
    if (from) s.set("from", from);
    if (to) s.set("to", to);
    if (kind) s.set("kind", kind);
    if (q.trim()) s.set("q", q.trim());
    try {
      const r = await api<Answer>(`/payments?${s}`);
      if (ticket === latest.current) setData(r);
    } catch (e) {
      if (ticket === latest.current) setError(e instanceof Error ? e.message : "Could not load payments");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [from, to, kind, q, offset]);
  useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);

  const filtered = Boolean(from || to || kind || q.trim());
  const money = (p: PaymentRow) => `${KINDS[p.kind].minus ? "−" : ""}${formatMoney(p.amount_minor, p.currency, p.currency_exponent)}`;
  const last = data ? Math.min(data.offset + data.items.length, data.total) : 0;

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1"><PanelTitle aside={data ? `${data.total} in all` : undefined}>Payments</PanelTitle></div>
        {canWrite ? <Link to="/payments/import" className="mb-3 rounded-lg bg-ink px-3 py-1.5 text-[12px] font-semibold text-panel hover:opacity-90">Import payments</Link> : null}
      </div>
      <p className="-mt-1 mb-3 text-[12.5px] text-muted">Money received, credit notes and bounced payments on your invoices, newest first. Each amount is in its invoice's own currency; totals are per currency and never added across currencies.</p>
      <div className="mb-3 flex flex-wrap items-end gap-2.5">
        <div className="min-w-[200px] flex-1">
          <Field label="Search" htmlFor="pay-q"><Input id="pay-q" type="search" value={q} onChange={(e) => { setQ(e.target.value); setOffset(0); }} placeholder="Invoice number or client" /></Field>
        </div>
        <div className="w-[150px]">
          <Field label="Paid from" htmlFor="pay-from"><Input id="pay-from" type="date" value={from} max={to || undefined} onChange={(e) => set("from", e.target.value)} /></Field>
        </div>
        <div className="w-[150px]">
          <Field label="Paid to" htmlFor="pay-to"><Input id="pay-to" type="date" value={to} min={from || undefined} onChange={(e) => set("to", e.target.value)} /></Field>
        </div>
        <div className="w-48">
          <Field label="Kind" htmlFor="pay-kind">
            <select id="pay-kind" className={fieldClass} value={kind} onChange={(e) => set("kind", e.target.value)}>
              <option value="">All kinds</option>
              {(Object.keys(KINDS) as Kind[]).map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}
            </select>
          </Field>
        </div>
        {filtered ? <Button variant="ghost" onClick={() => { setQ(""); setOffset(0); setParams(new URLSearchParams(), { replace: true }); }}>Clear filters</Button> : null}
      </div>

      {data && data.totals.length ? (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label={filtered ? "Totals for these filters, per currency" : "Totals per currency"}>
          {data.totals.map((t) => (
            <li key={t.currency} className="rounded-lg bg-card px-3 py-2 text-[12px]">
              <span className="font-semibold">{t.currency}</span> <span className="text-dim">· {t.count} {t.count === 1 ? "entry" : "entries"}</span>
              <span className="mt-0.5 block"><span className="text-muted">Received </span><b className="num font-semibold text-ok">{formatMoney(t.received_minor, t.currency, t.currency_exponent)}</b>
                {t.credited_minor !== "0" ? <><span className="text-muted"> · Credited </span><b className="num font-semibold">{formatMoney(t.credited_minor, t.currency, t.currency_exponent)}</b></> : null}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {loading && !data && !error ? <SkeletonRows rows={6} label="Loading payments…" /> : null}
      {data && data.items.length === 0 ? (
        filtered ? <EmptyState icon={<CreditCard size={18} />} title="No payments match">Try other dates, words or kinds.</EmptyState>
          : <EmptyState icon={<CreditCard size={18} />} title="No payments yet" action={canWrite ? <Link to="/payments/import" className="mt-1 text-[12.5px] font-semibold text-accent2 underline">Import payments from a CSV</Link> : undefined}>
              Payments appear here when you record one on an invoice, import a CSV, or sync your accounting tool.
            </EmptyState>
      ) : null}

      {data && data.items.length > 0 && wide ? (
        <div className={cn("overflow-x-auto", loading && "opacity-70")}>
          <table className="num w-full min-w-[820px] border-collapse text-left text-[12.5px]">
            <caption className="sr-only">Payments, newest first, each in its invoice's currency</caption>
            <thead className="text-[11px] text-dim">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Paid on</th>
                <th scope="col" className="py-2 pr-3 font-medium">Client</th>
                <th scope="col" className="py-2 pr-3 font-medium">Invoice</th>
                <th scope="col" className="py-2 pr-3 font-medium">Kind</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Amount</th>
                <th scope="col" className="py-2 pr-3 font-medium">From</th>
                <th scope="col" className="py-2 font-medium">Reference</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => (
                <tr key={p.id} className="border-t border-line transition-colors hover:bg-card/60">
                  <td className="whitespace-nowrap py-2.5 pr-3">{day(p.paid_on)}</td>
                  <td className="max-w-[220px] truncate py-2.5 pr-3"><Link to={`/clients/${p.customer_id}`} className="hover:text-accent2" title={p.customer_name}>{p.customer_name}</Link></td>
                  <td className="py-2.5 pr-3"><Link to={`/invoices/${p.invoice_id}`} className="underline decoration-line underline-offset-2 hover:text-accent2">{p.invoice_number}</Link></td>
                  <td className="py-2.5 pr-3"><Pill tone={KINDS[p.kind].tone}>{KINDS[p.kind].label}</Pill></td>
                  <td className={cn("py-2.5 pr-3 text-right font-semibold tabular-nums", KINDS[p.kind].minus && "text-due")}>{money(p)}</td>
                  <td className="py-2.5 pr-3 text-muted">{SOURCES[p.source] ?? p.source}</td>
                  <td className="max-w-[180px] truncate py-2.5 text-muted" title={p.reference ?? undefined}>{p.reference ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {data && data.items.length > 0 && !wide ? (
        <ul className={cn("grid gap-2 md:grid-cols-2", loading && "opacity-70")} aria-label="Payments">
          {data.items.map((p) => (
            <li key={p.id} className="flex flex-col gap-1.5 rounded-xl border border-edge bg-raised p-3 text-[12.5px]">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <Link to={`/invoices/${p.invoice_id}`} className="font-semibold underline decoration-line underline-offset-2 hover:text-accent2">{p.invoice_number}</Link>
                  <span className="block truncate text-muted">{p.customer_name}</span>
                </span>
                <span className={cn("num shrink-0 text-right text-[14px] font-semibold", KINDS[p.kind].minus && "text-due")}>{money(p)}<span className="block text-[11px] font-normal text-dim">{day(p.paid_on)}</span></span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Pill tone={KINDS[p.kind].tone}>{KINDS[p.kind].label}</Pill><span className="text-[11.5px] text-muted">{SOURCES[p.source] ?? p.source}{p.reference ? ` · ${p.reference}` : ""}</span></div>
            </li>
          ))}
        </ul>
      ) : null}

      {data && data.total > LIMIT ? (
        <nav className="mt-3 flex flex-wrap items-center gap-3 text-[12px]" aria-label="Pages of payments">
          <Button variant="ghost" disabled={loading || offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))}>Newer</Button>
          <span className="num text-muted">{data.offset + 1}–{last} of {data.total}</span>
          <Button variant="ghost" disabled={loading || last >= data.total} onClick={() => setOffset(offset + LIMIT)}>Older</Button>
        </nav>
      ) : null}
    </Panel>
  );
}
