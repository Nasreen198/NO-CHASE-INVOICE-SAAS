import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Panel, PanelTitle } from "../components/ui";
import { ActivityRow, TaskList, useRefresh } from "../components/Activity";
import { Donut, Rings, ShareRing, Spark, Wave, type WavePoint } from "../components/charts";
import { useAuth } from "../auth/AuthProvider";
import { api, type PriorityClientRow } from "../lib/api";
import { formatMoney } from "../lib/money";
import { ISO_CURRENCIES } from "../lib/currencies";
import { cn } from "../lib/cn";

interface Bucket { total_minor: string; invoices: number }
type BucketKey = "not_due" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";
interface CurrencyOutstanding { currency: string; exponent: number; total_minor: string; invoices: number; buckets: Record<BucketKey, Bucket> }
/** M8 (CHG-20): display-only conversion into the home currency; `available: false` when there are no usable rates. */
type Unavailable = { available: false; reason: "no_rates" | "stale_rates" | "home_not_listed"; rates_as_of: string | null };
interface ConvBase { available: true; home_currency: string; exponent: number; rates_as_of: string; source: string; source_url: string; total_minor: string; not_converted: string[] }
export interface Outstanding {
  today: string; home_currency: string; invoice_count: number; currencies: CurrencyOutstanding[];
  converted?: (ConvBase & { invoices: number; buckets: Record<BucketKey, string> }) | Unavailable;
}
interface NeedsYou {
  today: string;
  payments_fresh_on: string | null;
  count: number;
  items: Array<{ id: string; invoice_number: string; customer_name: string; next_step: string; status: { label: string } }>;
}
type StatusGroup = "overdue" | "not_due" | "on_hold" | "paid" | "draft_void";
const GROUP_LABEL: Record<StatusGroup, string> = { overdue: "Overdue", not_due: "Not due yet", on_hold: "On hold", paid: "Paid", draft_void: "Draft / void" };
interface StatusItem { id: string; invoice_number: string; customer_name: string; currency: string; exponent: number; amount_minor: string; status: string; days_late: number }
export interface Overview {
  today: string;
  home_currency: string;
  status_counts: Record<StatusGroup, number>;
  status_items: Record<StatusGroup, StatusItem[]>;
  avg_days_late: number | null;
  overdue_invoices: number;
  received_from: string;
  received: Array<{ currency: string; exponent: number; total_minor: string; days: Array<{ date: string; amount_minor: string }> }>;
  received_converted?: (ConvBase & { days: Array<{ date: string; amount_minor: string }> }) | Unavailable;
}

const BUCKETS: Array<[BucketKey, string, string]> = [
  ["not_due", "Not due", "var(--color-grey)"],
  ["d1_30", "1–30 days late", "var(--color-c2)"],
  ["d31_60", "31–60 days late", "var(--color-c3)"],
  ["d61_90", "61–90 days late", "var(--color-c4)"],
  ["d90_plus", "90+ days late", "var(--color-c5)"],
];
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const sumMinor = (xs: string[]) => xs.reduce((s, x) => s + BigInt(x), 0n);
/** Rank colour: gold to red, deeper = later. Always shown with the days late as text. */
const lateColor = (days: number) => (days >= 90 ? "var(--color-c5)" : days >= 60 ? "var(--color-c4)" : days >= 30 ? "var(--color-c3)" : days >= 15 ? "var(--color-c2)" : "var(--color-c1)");
/** Number colour on a rank dot: the deeper dots (30+ days) are light in dark mode, so they take dark text. */
// 90+ (the red dot) takes its own token: white in light theme (6.5:1), black in dark (audit V8-W1).
const lateText = (days: number) => (days >= 90 ? "var(--color-on-c5)" : days >= 30 ? "#000000" : "var(--color-on-rank)");
const err = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * Dashboard, design v7 (approved 2026-11-24). Everything a person needs on one page, in plain words:
 * key figures, what needs them today, where the invoices stand, who to chase first, what is owed by age,
 * and money coming in. M8 (CHG-20): totals are shown converted into the home currency (approximate, daily rates), with
 * each currency's own amount under them. Without usable rates it falls back to one currency at a time (the old switch).
 */
export function Dashboard() {
  const { me } = useAuth();
  const home = me?.business?.home_currency ?? "USD";
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Outstanding | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [needs, setNeeds] = useState<NeedsYou | null>(null);
  const [priority, setPriority] = useState<PriorityClientRow[] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [ageCur, setAgeCur] = useState<string | null>(null);
  // D44: one currency switch for the key figures and the money chart (each currency on its own; never converted).
  const [figCur, setFigCur] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [group, setGroup] = useState<StatusGroup | null>(null);
  const [allNeeds, setAllNeeds] = useState(false);

  const loadAll = useCallback(() => {
    const fail = (k: string) => (e: unknown) => setErrors((x) => ({ ...x, [k]: err(e, "Could not load this") }));
    api<Outstanding>("/dashboard/outstanding").then(setData).catch(fail("outstanding"));
    api<Overview>("/dashboard/overview").then(setOverview).catch(fail("overview"));
    // A failure must never read as "nothing to do" (audit V3-04).
    api<NeedsYou>("/needs-you-today").then(setNeeds).catch(fail("needs"));
    api<{ clients: PriorityClientRow[] }>("/priority").then((r) => setPriority(r.clients)).catch(fail("priority"));
  }, []);
  useEffect(loadAll, [loadAll]);
  // After "Run it now" or a closed task, the figures, Needs you today and Priority reload too.
  useRefresh(loadAll);

  // Currencies that have something to show: owed or received. Home currency first, then A–Z.
  const figList = [...new Set([home, ...(data?.currencies.map((c) => c.currency) ?? []), ...(overview?.received.map((r) => r.currency) ?? [])])]
    .filter((c) => c === home || data?.currencies.some((x) => x.currency === c) || overview?.received.some((x) => x.currency === c))
    .sort((a, b) => (a === home ? -1 : b === home ? 1 : a.localeCompare(b)));
  // M8: converted figures when rates are available; otherwise the per-currency switch (D44) as a fallback.
  // Rates exist but no currency could be converted (e.g. the home currency has no rate): use the fallback (V8-W5).
  const conv = data?.converted?.available && (data.currencies.length === 0 || data.converted.not_converted.length < data.currencies.length) ? data.converted : null;
  // Converted receipts only together with converted totals, so the label, amounts and symbol always agree (V8-W6).
  const recConv = conv && overview?.received_converted?.available ? overview.received_converted : null;
  const convDown = data?.converted && !data.converted.available ? data.converted : null;
  const cur = conv ? home : figCur && figList.includes(figCur) ? figCur : home;
  const homeRow = data?.currencies.find((c) => c.currency === cur);
  const hasInvoices = (data?.invoice_count ?? 0) > 0;
  const ageRow = data?.currencies.find((c) => c.currency === (ageCur ?? data.currencies[0]?.currency)) ?? null;

  // money received: a full day-by-day series for the chosen window, in one currency
  const recRow = recConv ? { currency: home, exponent: recConv.exponent, total_minor: recConv.total_minor, days: recConv.days }
    : overview?.received.find((r) => r.currency === cur) ?? null;
  const recCurrency = cur;
  const series = useMemo(() => {
    if (!overview) return [];
    const map = new Map(recRow?.days.map((d) => [d.date, d.amount_minor]) ?? []);
    let run = 0n;
    return Array.from({ length: days }, (_, k) => {
      const date = addDays(overview.today, k - days + 1);
      const raw = map.get(date);
      const amt = BigInt(raw ?? "0");
      run += amt;
      return { date, amt, run, had: raw !== undefined };
    });
  }, [overview, recRow, days]);
  const exp = recRow?.exponent ?? homeRow?.exponent ?? (ISO_CURRENCIES[cur] ?? 2);
  const fmt = (v: bigint, cur = recCurrency, e = exp) => formatMoney(v.toString(), cur, e);
  const receivedTotal = series.at(-1)?.run ?? 0n;
  const hasReversal = series.some((s) => s.amt < 0n);
  const points: WavePoint[] = series.map((s) => ({
    label: short(s.date),
    value: Number(s.amt > 0n ? s.amt : 0n),
    tip: (
      <>
        <b>{long(s.date)}</b><br />
        {s.amt > 0n ? `${fmt(s.amt)} received that day` : s.amt < 0n ? `${fmt(s.amt)} that day (a bounced payment taken back)` : s.had ? "Payments and reversals cancelled out that day" : "Nothing received that day"}<br />
        <span className="opacity-75">Total so far: {fmt(s.run)}</span>
      </>
    ),
  }));
  // weekly running totals for the "Received" sparkline
  const spark = series.filter((_, i) => i % Math.max(1, Math.floor(days / 10)) === 0 || i === series.length - 1).map((s) => Number(s.run));

  const overdueMinor = conv ? sumMinor(BUCKETS.filter(([k]) => k !== "not_due").map(([k]) => conv.buckets[k]))
    : homeRow ? sumMinor(BUCKETS.filter(([k]) => k !== "not_due").map(([k]) => homeRow.buckets[k].total_minor)) : 0n;
  const homeTotal = conv ? BigInt(conv.total_minor) : homeRow ? BigInt(homeRow.total_minor) : 0n;
  const overdueShare = homeTotal > 0n ? Number((overdueMinor * 1000n) / homeTotal) / 1000 : 0;
  const others = (data?.currencies.length ?? 0) - (homeRow ? 1 : 0);
  const figExp = conv?.exponent ?? homeRow?.exponent ?? exp;
  const approx = conv ? "≈ " : "";
  const ownTotals = (data?.currencies ?? []).map((c) => ({ currency: c.currency, text: formatMoney(c.total_minor, c.currency, c.exponent), converted: !conv?.not_converted.includes(c.currency) }));
  const sc = overview?.status_counts;

  return (
    <div className="flex flex-col gap-2.5">
      {/* key figures: converted into the home currency (M8, CHG-20); per-currency switch only when rates are missing */}
      {!conv && figList.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-dim">Show amounts in</span>
          <CurrencyChips list={figList} value={cur} onChange={setFigCur} label="Currency for the key figures and money coming in" />
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-2.5 min-[520px]:grid-cols-2 lg:grid-cols-4">
        <Kpi title={`Outstanding (${conv ? `in ${home}` : cur})`} value={data ? `${approx}${fmt(homeTotal, cur, figExp)}` : "–"} valueClass="text-due"
          note={!data ? errors.outstanding ?? "Loading…" : conv ? `${conv.invoices} invoice${conv.invoices === 1 ? "" : "s"}${ownTotals.length > 1 ? ` in ${ownTotals.length} currencies` : ""}`
            : `${homeRow?.invoices ?? 0} invoice${homeRow?.invoices === 1 ? "" : "s"}${others ? ` · ${others} other currenc${others === 1 ? "y" : "ies"} (switch above)` : ""}`}
          extra={conv && ownTotals.length > 1 ? (
            <ul className="mt-1.5 flex flex-wrap gap-1" aria-label="Outstanding in each currency">
              {ownTotals.map((t) => <li key={t.currency} className={cn("rounded-md px-1.5 py-0.5 text-[11px] tabular-nums", t.converted ? "bg-c1 text-on-rank" : "bg-card2 text-muted")}>{t.text}{t.converted ? "" : " (not converted)"}</li>)}
            </ul>
          ) : null} />
        <Kpi title={`Overdue (${conv ? `in ${home}` : cur})`} value={homeTotal > 0n ? `${Math.round(overdueShare * 100)}%` : "–"} valueClass="text-accent2"
          note={!data ? errors.outstanding ?? "Loading…" : homeTotal > 0n ? `${approx}${fmt(overdueMinor, cur, figExp)} of ${approx}${fmt(homeTotal, cur, figExp)}` : `Nothing owed in ${cur}`}
          side={homeTotal > 0n ? <ShareRing share={overdueShare} /> : null} />
        <Kpi title={`Received (${recConv ? `in ${home}` : recCurrency})`} value={overview ? `${recConv ? "≈ " : ""}${fmt(receivedTotal)}` : "–"} valueClass="text-ok"
          note={overview ? `last ${days} days${hasReversal ? " · after bounced payments" : ""}` : errors.overview ?? "Loading…"}
          side={<Spark values={spark} color="var(--color-teal)" fill="color-mix(in srgb, var(--color-teal) 16%, transparent)" />} />
        <Kpi title="Average days late" value={overview?.avg_days_late != null ? String(overview.avg_days_late) : "–"}
          note={overview ? (overview.overdue_invoices ? `across ${overview.overdue_invoices} overdue invoice${overview.overdue_invoices === 1 ? "" : "s"}` : "Nothing is overdue") : errors.overview ?? "Loading…"} />
      </div>
      {conv ? (
        <p className="-mt-1 px-1 text-[11px] text-dim">
          {"≈"} Converted into {home} at the rates of {long(conv.rates_as_of)}, for an overview only. Every invoice, reminder and payment stays in its own currency.
          {(() => { const left = [...new Set([...conv.not_converted, ...(recConv?.not_converted ?? [])])].sort(); return left.length ? ` Not converted (no rate), so not in the totals: ${left.join(", ")}.` : ""; })()}{" "}
          <a href={conv.source_url} target="_blank" rel="noreferrer" className="underline">Rates by Exchange Rate API</a>
        </p>
      ) : convDown && (data?.currencies.length ?? 0) > 1 ? (
        <p className="-mt-1 px-1 text-[11px] text-dim">
          {convDown.reason === "stale_rates" ? `Exchange rates are out of date (last ${convDown.rates_as_of}), so`
            : convDown.reason === "home_not_listed" ? `The rates source has no rate for ${home}, so`
            : "Exchange rates aren't loaded yet, so"} totals are shown one currency at a time.
        </p>
      ) : null}

      {/* this week, and the daily job (D39 / FR-19) */}
      <ActivityRow />

      <div className="grid gap-2.5 lg:grid-cols-[1fr_1fr_1.15fr]">
        {/* needs you today */}
        <section className="rounded-[var(--radius-panel)] bg-need p-4 shadow-[inset_0_0_0_1px_var(--color-need-line)]">
          <PanelTitle>Needs you today</PanelTitle>
          <p className="text-[40px] font-bold leading-none tracking-tight text-c5">{needs ? needs.count : "–"}</p>
          {needs && needs.count > 0 ? (
            <ul id="needs-list" className={cn("mt-3 text-[12px]", allNeeds && "max-h-[320px] overflow-auto")}>
              {(allNeeds ? needs.items : needs.items.slice(0, 4)).map((i) => (
                <li key={i.id} className="flex justify-between gap-3 border-t border-need-line py-2">
                  <Link to={`/invoices/${i.id}`} className="min-w-0 truncate"><b>{i.invoice_number}</b> {i.customer_name}</Link>
                  <span className="shrink-0 text-right font-semibold text-accent2">{i.next_step}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {needs && needs.count > 0 ? (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-need-line pt-2 text-[12px]">
              {/* Only the invoices that need a person today; the full list is on the Invoices page. */}
              {needs.count > 4 ? (
                <button type="button" aria-expanded={allNeeds} aria-controls="needs-list" onClick={() => setAllNeeds(!allNeeds)} className="font-semibold text-accent2 underline">
                  {allNeeds ? "Show fewer" : `and ${needs.count - 4} more`}
                </button>
              ) : <span />}
              <Link to="/invoices" className="text-muted underline hover:text-ink">Show all invoices</Link>
            </div>
          ) : errors.needs ? (
            <p role="alert" className="mt-2 text-[12px] font-semibold text-accent2">Couldn't load this list: {errors.needs}</p>
          ) : !needs ? (
            <p role="status" className="mt-2 text-[12px] text-muted">Loading…</p>
          ) : (
            <p className="mt-2 text-[12px] text-muted">{hasInvoices ? "No invoice needs you today." : "No invoices yet. Use Import invoices in the menu to get started."}</p>
          )}
          {/* tasks for a person: escalations and client questions (FR-19, FR-17) */}
          <TaskList />
        </section>

        {/* where the invoices stand */}
        <Panel>
          <PanelTitle aside="counts of invoices">Where the invoices stand</PanelTitle>
          {sc ? (
            <Donut label="Invoices by status" selected={group} onSelect={(k) => setGroup(k === group ? null : (k as StatusGroup))} slices={[
              { key: "overdue", label: "Overdue", value: sc.overdue, color: "var(--color-c3)" },
              { key: "not_due", label: "Not due yet", value: sc.not_due, color: "var(--color-grey)" },
              { key: "on_hold", label: "On hold", value: sc.on_hold, color: "var(--color-c5)" },
              { key: "paid", label: "Paid", value: sc.paid, color: "var(--color-teal)" },
              { key: "draft_void", label: "Draft / void", value: sc.draft_void, color: "color-mix(in srgb, var(--color-dim) 40%, transparent)" },
            ]} />
          ) : errors.overview ? <p role="alert" className="text-[12px] text-accent2">Couldn't load this: {errors.overview}</p> : <p role="status" className="text-[12px] text-muted">Loading…</p>}
          {group && overview ? (
            <div className="mt-3 rounded-[10px] bg-card px-3 py-1">
              <p className="flex justify-between py-1.5 text-[11px] text-dim">
                <span aria-live="polite">{GROUP_LABEL[group]}: {overview.status_counts[group]} invoice{overview.status_counts[group] === 1 ? "" : "s"}</span>
                <button type="button" className="underline" onClick={() => setGroup(null)}>Close</button>
              </p>
              <ul className="max-h-[220px] overflow-auto text-[12px]">
                {overview.status_items[group].map((i) => (
                  <li key={i.id} className="flex justify-between gap-3 border-t border-line py-1.5">
                    <Link to={`/invoices/${i.id}`} className="min-w-0 truncate"><b>{i.invoice_number}</b> {i.customer_name}</Link>
                    <span className="shrink-0 text-right tabular-nums">
                      {formatMoney(i.amount_minor, i.currency, i.exponent)}
                      <span className="block text-[11px] text-muted">{i.status}</span>
                    </span>
                  </li>
                ))}
                {!overview.status_items[group].length ? <li className="border-t border-line py-2 text-muted">None.</li> : null}
              </ul>
              {overview.status_counts[group] > overview.status_items[group].length ? (
                <p className="border-t border-line py-1.5 text-[11px] text-muted">Showing {overview.status_items[group].length}. <Link to="/invoices" className="text-accent2 underline">See all invoices</Link></p>
              ) : null}
            </div>
          ) : null}
          <p className="mt-3 text-[11px] text-dim">{group ? "Amounts are what is still owed (paid, draft and void show the invoice total)." : "Click a slice or a row to see who is in it."} Counts, so currencies never mix.</p>
        </Panel>

        {/* priority */}
        <Panel className="lg:row-span-2">
          <PanelTitle aside={<Link to="/priority" className="text-accent2 underline">see all</Link>}>Priority: who to chase first</PanelTitle>
          {errors.priority ? <p role="alert" className="text-[12px] text-accent2">Couldn't load the priority list: {errors.priority}</p> : null}
          {!priority && !errors.priority ? <p role="status" className="text-[12px] text-muted">Loading…</p> : null}
          {priority && !priority.length ? <p className="text-[12px] text-muted">Nothing is ready to chase right now.</p> : null}
          <ol>
            {priority?.slice(0, 9).map((c) => {
              const late = Math.max(0, ...c.invoices.map((i) => i.days_late));
              const totals = [...new Set(c.invoices.map((i) => i.currency))].map((cur) => {
                const inv = c.invoices.filter((i) => i.currency === cur);
                return formatMoney(sumMinor(inv.map((i) => i.balance_minor)).toString(), cur, inv[0]!.exponent);
              });
              const isOpen = open === c.customer_id;
              return (
                <li key={c.customer_id} className="border-t border-line first:border-t-0">
                  <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : c.customer_id)}
                    className="grid w-full grid-cols-[24px_1fr_14px] items-center gap-2.5 py-2.5 text-left">
                    <span className="grid h-[22px] w-[22px] place-items-center rounded-full text-[11px] font-bold" style={{ background: lateColor(late), color: lateText(late) }}>{c.rank}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-semibold">{c.customer_name}</span>
                      <span className="block truncate text-[11.5px] text-muted">{totals.join(" + ")} · {late} day{late === 1 ? "" : "s"} late</span>
                    </span>
                    <ChevronRight size={14} className={cn("text-dim transition-transform", isOpen && "rotate-90")} aria-hidden />
                  </button>
                  {isOpen ? (
                    <div className="pb-3 pl-[34px] text-[12px] text-muted">
                      <p>{c.reason}</p>
                      <ul className="mt-1.5">
                        {c.invoices.map((i) => (
                          <li key={i.id}><Link to={`/invoices/${i.id}`} className="underline">{i.number}</Link>: {formatMoney(i.balance_minor, i.currency, i.exponent)} · {i.days_late} days late</li>
                        ))}
                      </ul>
                      <Link to={c.draft_id ? `/approvals/${c.draft_id}` : "/priority"} className="mt-2 inline-block rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold text-panel">
                        {c.draft_id ? "Review the reminder" : "Prepare a reminder"}
                      </Link>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
          {priority?.length ? <p className="mt-2 text-[11px] text-dim">Number colour = how late (deeper = later). Amounts stay in each client's own currency.</p> : null}
        </Panel>

        {/* outstanding by age */}
        <Panel className="lg:col-span-2">
          <PanelTitle aside="balance after part-payments">Outstanding by age</PanelTitle>
          {errors.outstanding ? <p role="alert" className="text-[12px] text-accent2">Couldn't load the figures: {errors.outstanding}</p> : null}
          {!data && !errors.outstanding ? <p role="status" className="text-[12px] text-muted">Loading…</p> : null}
          {data && !data.currencies.length ? (
            <div className="grid h-32 place-items-center rounded-xl border border-dashed border-line text-center text-[12.5px] text-muted">
              <p>{hasInvoices ? "Nothing is outstanding." : "No invoices yet. Use Import invoices in the menu to see what's owed."}</p>
            </div>
          ) : null}
          {data && conv && data.currencies.length ? (
            <>
              <Rings label={`Outstanding by age in ${home} (approximate)`} center={`≈ ${formatMoney(conv.total_minor, home, conv.exponent)}`}
                rings={BUCKETS.map(([k, label, color]) => {
                  const tot = BigInt(conv.total_minor);
                  const n = data.currencies.filter((c) => !conv.not_converted.includes(c.currency)).reduce((a, c) => a + c.buckets[k].invoices, 0);
                  return {
                    key: k, color, label: `${label} · ${n}`,
                    share: tot > 0n ? Number((BigInt(conv.buckets[k]) * 1000n) / tot) / 1000 : 0,
                    right: `≈ ${formatMoney(conv.buckets[k], home, conv.exponent)}`,
                  };
                })} />
              {data.currencies.length > 1 ? (
                <div className="mt-3">
                  <p className="text-[11px] text-dim">In each currency</p>
                  <ul className="mt-1 flex flex-wrap gap-1.5">
                    {ownTotals.map((t) => <li key={t.currency} className="rounded-md bg-card px-2 py-1 text-[12px] tabular-nums">{t.text}{t.converted ? "" : " (not converted)"}</li>)}
                  </ul>
                </div>
              ) : null}
            </>
          ) : data && ageRow ? (
            <>
              <CurrencyChips list={data.currencies.map((c) => c.currency)} value={ageRow.currency} onChange={setAgeCur} label="Currency for outstanding by age" />
              <div className="mt-3">
                <Rings label={`${ageRow.currency} outstanding by age`} center={formatMoney(ageRow.total_minor, ageRow.currency, ageRow.exponent)}
                  rings={BUCKETS.map(([k, label, color]) => {
                    const b = ageRow.buckets[k];
                    const tot = BigInt(ageRow.total_minor);
                    return {
                      key: k, color, label: `${label} · ${b.invoices}`,
                      share: tot > 0n ? Number((BigInt(b.total_minor) * 1000n) / tot) / 1000 : 0,
                      right: formatMoney(b.total_minor, ageRow.currency, ageRow.exponent),
                    };
                  })} />
              </div>
              <p className="mt-3 text-[11px] text-dim">One currency at a time (exchange rates not available).</p>
            </>
          ) : null}
        </Panel>

        {/* money coming in */}
        <Panel className="lg:col-span-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold text-ink"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />Money coming in ({recConv ? `≈ ${home}` : recCurrency})</h2>
            <label className="flex min-w-0 max-w-full items-center gap-3 rounded-[10px] bg-card px-3 py-1.5 text-xs text-muted">
              <span className="whitespace-nowrap">Show the last <b className="inline-block min-w-[52px] text-ink">{days} days</b></span>
              <input type="range" min={7} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-24 min-w-0 flex-1 accent-[var(--color-accent)] sm:w-44 sm:flex-none" aria-label="Number of days to show (also sets the Received figure)" />
            </label>
          </div>
          {errors.overview ? <p role="alert" className="text-[12px] text-accent2">Couldn't load payments: {errors.overview}</p> : null}
          {!overview && !errors.overview ? <p role="status" className="text-[12px] text-muted">Loading…</p> : null}
          {overview ? (
            <>
              {series.some((s) => s.had) ? (
                <>
                <Wave points={points} label={`${recCurrency} received over the last ${days} days: ${fmt(receivedTotal)} in total`} />
                <details className="mt-2 text-[12px] text-muted">
                  <summary className="cursor-pointer select-none text-[11px] underline">Show the payment days as a list</summary>
                  <table className="mt-1 w-full max-w-md text-left tabular-nums">
                    <caption className="sr-only">{recCurrency} payments by day, last {days} days</caption>
                    <thead><tr className="text-[11px] text-dim"><th scope="col" className="py-1 font-medium">Date</th><th scope="col" className="py-1 text-right font-medium">That day</th><th scope="col" className="py-1 text-right font-medium">Total so far</th></tr></thead>
                    <tbody>
                      {series.filter((s) => s.had).map((s) => (
                        <tr key={s.date} className="border-t border-line text-ink"><td className="py-1">{long(s.date)}</td><td className="py-1 text-right">{fmt(s.amt)}</td><td className="py-1 text-right">{fmt(s.run)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </details>
                </>
              ) : (
                <div className="grid h-32 place-items-center rounded-xl border border-dashed border-line text-center text-[12.5px] text-muted">
                  <p>No payments recorded in the last {days} days.</p>
                </div>
              )}
              <p className="mt-2 text-[11px] text-dim">The wave rises around the days money came in (dots on the bottom line). Move your mouse or finger along it to see the date, that day's payments and the total so far. Credit notes are not counted as money received.</p>
            </>
          ) : null}
        </Panel>
      </div>
    </div>
  );
}

function Kpi({ title, value, note, side, valueClass, extra }: { title: string; value: string; note: string; side?: React.ReactNode; valueClass?: string; extra?: React.ReactNode }) {
  return (
    // Titles line up at the top of every box, whatever is under them (Nasreen, 2026-11-29); the small chart sits bottom-right.
    <Panel className="flex items-start justify-between gap-2.5 px-4 py-3.5">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />{title}</p>
        <p className={cn("mt-1 whitespace-nowrap font-semibold tracking-tight", value.length > 13 ? "text-[17px]" : value.length > 10 ? "text-[19px]" : "text-[22px]", valueClass)} title={value}>{value}</p>
        <p className="mt-0.5 text-[11px] text-muted">{note}</p>
        {extra}
      </div>
      {side ? <div className="shrink-0 self-end">{side}</div> : null}
    </Panel>
  );
}

function CurrencyChips({ list, value, onChange, label }: { list: string[]; value: string; onChange: (c: string) => void; label: string }) {
  if (list.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {list.map((c) => (
        <button key={c} type="button" aria-pressed={c === value} onClick={() => onChange(c)}
          className={cn("min-h-7 rounded-full px-2.5 py-1 text-xs", c === value ? "bg-ink font-semibold text-panel" : "bg-card text-muted hover:text-ink")}>
          {c}
        </button>
      ))}
    </div>
  );
}
