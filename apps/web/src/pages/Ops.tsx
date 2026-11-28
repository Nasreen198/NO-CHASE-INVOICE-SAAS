import { useEffect, useState } from "react";
import { ErrorNote, Panel, PanelTitle, Pill } from "../components/ui";
import { api, pgTime, type OpsRow } from "../lib/api";

interface FxStatus { last_day: string | null; last_fetched_at: string | null; currencies: number; failures_7d: number; last_failure_at: string | null }

const when = (at: string | null) => (at ? pgTime(at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never");

/**
 * D37 option A: NoChase staff health screen. Counts and dates per business only: no client names, invoice numbers,
 * amounts or emails. Shown only to people on the staff list (kept by the database owner).
 */
export function Ops() {
  const [rows, setRows] = useState<OpsRow[] | null>(null);
  const [fx, setFx] = useState<FxStatus | null>(null);
  const [at, setAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ businesses: OpsRow[]; generated_at: string; fx?: FxStatus | null }>("/ops/health").then((r) => { setRows(r.businesses); setAt(r.generated_at); setFx(r.fx ?? null); })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  const cols: Array<[string, (r: OpsRow) => React.ReactNode]> = [
    ["People", (r) => r.members],
    ["Invoices (open)", (r) => `${r.invoices} (${r.open_invoices})`],
    ["Open drafts", (r) => r.open_drafts],
    ["Sent 7d", (r) => r.sent_7d],
    ["Stopped by checks 7d", (r) => r.blocked_7d],
    ["Failed / unclear 7d", (r) => (r.failed_or_unknown_7d ? <Pill tone="warn">{r.failed_or_unknown_7d}</Pill> : 0)],
    ["Imports started but not saved 7d", (r) => r.failed_imports_7d],
    ["Payments up to date", (r) => r.payments_fresh_on ?? "never"],
    ["Sending", (r) => (r.sending_enabled ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>)],
    ["Last daily check", (r) => <>{when(r.last_daily_run)}{r.last_daily_ok === false ? <> <Pill tone="warn">had failures</Pill></> : null}</>],
    ["Job failures 7d", (r) => (r.job_failures_7d ? <Pill tone="warn">{r.job_failures_7d}</Pill> : 0)],
  ];
  return (
    <Panel>
      <PanelTitle aside={at ? `as of ${when(at)}` : undefined}>NoChase health (staff only)</PanelTitle>
      <p className="mb-3 text-[12px] text-muted">Counts only. No client names, invoice numbers, amounts or emails are shown here. To look inside a business, its Admin must allow support access.</p>
      {/* M8 (audit V8-A1): the daily exchange-rates job belongs to no business, so it gets its own line. */}
      {fx ? (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
          <b>Exchange rates:</b>
          {fx.last_day ? <>latest {fx.last_day} ({fx.currencies} currencies), fetched {when(fx.last_fetched_at)}</> : "none loaded yet"}
          {fx.failures_7d ? <Pill tone="warn">{fx.failures_7d} failed run{fx.failures_7d === 1 ? "" : "s"} in 7 days</Pill> : <Pill tone="ok">no failures in 7 days</Pill>}
        </p>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!rows && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
      {rows && !rows.length ? <p className="text-[12.5px] text-muted">No businesses yet.</p> : null}
      {rows?.length ? (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Health table (scrolls sideways)">
          <table className="w-full min-w-[900px] text-left text-[12.5px] tabular-nums">
            <caption className="sr-only">Health per business</caption>
            <thead><tr className="text-[11px] text-dim"><th scope="col" className="py-1.5 pr-3 font-medium">Business</th>{cols.map(([h]) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.business_id} className="border-t border-line"><th scope="row" className="py-2 pr-3 text-left font-semibold">{r.business_name}</th>{cols.map(([h, c]) => <td key={h} className="py-2 pr-3">{c(r)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : null}
    </Panel>
  );
}
