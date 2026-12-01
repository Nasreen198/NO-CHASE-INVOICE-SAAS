import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { Panel, PanelTitle } from "../components/ui";
import { DailyCheckLine, TaskList, useRefresh } from "../components/Activity";
import { Wave, type WavePoint } from "../components/charts";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type Activity, type PriorityClientRow } from "../lib/api";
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
  items: Array<{ id: string; invoice_number: string; customer_name: string; next_step: string; status: { label: string }; chase?: { allowed: boolean } }>;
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
  /** dashboard v2: money expected in the next 4 weeks (home currency, display only) */
  coming_in?: { currency: string; exponent: number; approximate: boolean; promised_this_week_minor: string; promised_clients: number;
    weeks: Array<{ from: string; promised_minor: string; due_minor: string }>; not_converted: string[] };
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
  const [activity, setActivity] = useState<Activity | null>(null);
  const [reminding, setReminding] = useState<string | null>(null);
  const [remindError, setRemindError] = useState<string | null>(null);
  const navigate = useNavigate();
  // "Remind": NoChase drafts the email for this client, then you review and approve it (nothing is sent here)
  async function remind(customerId: string) {
    setReminding(customerId); setRemindError(null);
    try { const x = await api<{ id: string }>("/reminders/generate", { method: "POST", body: { customer_id: customerId } }); navigate(`/approvals/${x.id}`); }
    catch (e) { setRemindError(e instanceof ApiError ? e.message : "Could not prepare the reminder."); setReminding(null); }
  }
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
    api<Activity>("/dashboard/activity").then((x) => setActivity(x?.paid_after_reminder ? x : null)).catch(fail("activity"));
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
  // "≈" only when other currencies were converted into the home currency
  const approx = conv && (data?.currencies ?? []).some((c) => c.currency !== home) ? "≈ " : "";
  const recApprox = recConv && (overview?.received ?? []).some((r) => r.currency !== home) ? "≈ " : "";
  const ownTotals = (data?.currencies ?? []).map((c) => ({ currency: c.currency, text: formatMoney(c.total_minor, c.currency, c.exponent), converted: !conv?.not_converted.includes(c.currency) }));
  const sc = overview?.status_counts;

  // ---- Dashboard v2 (Nasreen, 2026-12-01): 7 parts instead of 12; every part leads to something to do ----
  const ageMinor = (k: BucketKey): bigint => (conv ? BigInt(conv.buckets[k]) : homeRow ? BigInt(homeRow.buckets[k].total_minor) : 0n);
  const tiles: Array<{ label: string; minor: bigint; color: string }> = [
    { label: "Not due", minor: ageMinor("not_due"), color: "var(--color-grey)" },
    { label: "1–30 days late", minor: ageMinor("d1_30"), color: "var(--color-c3)" },
    { label: "31–60 days late", minor: ageMinor("d31_60"), color: "var(--color-c4)" },
    { label: "60+ days late", minor: ageMinor("d61_90") + ageMinor("d90_plus"), color: "var(--color-c5)" },
  ];
  const openInvoices = conv ? conv.invoices : homeRow?.invoices ?? 0;
  const ci = overview?.coming_in;
  const canRemind = me?.membership?.role === "admin" || me?.membership?.role === "member";
  // D76 (Nasreen, 2026-12-01): plain "ready to chase" belongs to "Who to remind next"; To do today keeps the rest
  const plainChase = (i: NeedsYou["items"][number]) => Boolean(i.chase?.allowed) && i.next_step.startsWith("Ready to chase");
  const todo = needs ? needs.items.filter((i) => !plainChase(i)) : [];
  const readyClients = needs ? new Set(needs.items.filter(plainChase).map((i) => i.customer_name)).size : 0;
  const p = activity?.paid_after_reminder;
  const expectedMax = ci ? ci.weeks.reduce((m, w) => { const t = BigInt(w.promised_minor) + BigInt(w.due_minor); return t > m ? t : m; }, 0n) : 0n;
  const ciMoney = (v: string | bigint) => `${ci?.approximate ? "≈ " : ""}${formatMoney(v.toString(), ci?.currency ?? home, ci?.exponent ?? 2)}`;

  return (
    <div className="flex flex-col gap-2.5">
      {/* one currency at a time only when exchange rates are missing (M8 fallback) */}
      {!conv && figList.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-dim">Show amounts in</span>
          <CurrencyChips list={figList} value={cur} onChange={setFigCur} label="Currency for the key figures and cash in" />
        </div>
      ) : null}
      {/* why the figures aren't converted (M8 fallback) */}
      {convDown && (data?.currencies.length ?? 0) > 1 ? (
        <p className="-mt-1 px-1 text-[11px] text-dim">
          {convDown.reason === "stale_rates" ? `Exchange rates are out of date (last ${convDown.rates_as_of}), so`
            : convDown.reason === "home_not_listed" ? `The rates source has no rate for ${home}, so`
            : "Exchange rates aren't loaded yet, so"} totals are shown one currency at a time.
        </p>
      ) : null}

      {/* Dashboard v3 (Nasreen, 2026-12-01): the five numbers first, in one row of equal boxes */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.25fr)_repeat(4,minmax(0,1fr))]">
        {/* money owed: one compact midnight tile among the numbers (Nasreen, 2026-12-01) */}
        <section aria-labelledby="owed-title" className="col-span-2 rounded-[var(--radius-panel)] bg-side px-4 py-3.5 text-side-ink ring-1 ring-side-line sm:col-span-1">
          <h2 id="owed-title" className="text-[12.5px] font-medium text-side-muted">Money owed{conv ? "" : ` (${cur})`}</h2>
          <p className={cn("mt-1 font-semibold tracking-tight text-side-gold [overflow-wrap:anywhere]", fitSize(data ? `${approx}${formatMoney(homeTotal.toString(), cur, figExp)}` : ""))}>
            {data ? `${approx}${formatMoney(homeTotal.toString(), cur, figExp)}` : "–"}
          </p>
          <p className="mt-0.5 text-[11px] text-side-muted">
            {!data ? errors.outstanding ?? "Loading…" : !hasInvoices ? "No invoices yet" : `${homeTotal > 0n ? `${Math.round(overdueShare * 100)}% overdue · ` : ""}${openInvoices} open invoice${openInvoices === 1 ? "" : "s"}`}
          </p>
        </section>
        <Figure title={`Collected, ${days} days`} value={overview ? `${recApprox}${fmt(receivedTotal)}` : "–"} tone="ok"
          note={overview ? (hasReversal ? "after bounced payments" : `in ${recConv ? home : recCurrency}`) : errors.overview ?? "Loading…"} />
        <Figure title="Promised this week" value={ci ? ciMoney(ci.promised_this_week_minor) : "–"}
          note={ci ? (ci.promised_clients ? `${ci.promised_clients} client${ci.promised_clients === 1 ? "" : "s"} promised to pay` : "No promises due this week") : errors.overview ?? "Loading…"} />
        <Figure title="Paid after a reminder" value={p ? (p.reminded ? `${Math.round((p.paid / p.reminded) * 100)}%` : "–") : "–"}
          note={p ? (p.reminded ? `${p.paid} of ${p.reminded} reminded invoices, last 30 days` : "No reminders in the last 30 days") : errors.activity ?? "Loading…"} />
        <Figure title="Average days late" value={overview?.avg_days_late != null ? String(overview.avg_days_late) : "–"}
          note={overview ? (overview.overdue_invoices ? `across ${overview.overdue_invoices} overdue invoice${overview.overdue_invoices === 1 ? "" : "s"}` : "Nothing is overdue") : errors.overview ?? "Loading…"} />
      </div>

      {/* owed by age: one slim bar (the four age groups), per-currency amounts only when there are several */}
      {homeTotal > 0n ? (
        <Panel className="px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
            <h2 className="text-[13px] font-semibold">Owed by age</h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted" aria-label="Money owed by how late it is">
              {tiles.map((t) => (
                <li key={t.label} className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.color }} />{t.label} <b className="font-semibold text-ink tabular-nums">{approx}{formatMoney(t.minor.toString(), cur, figExp)}</b></li>
              ))}
            </ul>
          </div>
          <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-track" aria-hidden>
            {tiles.map((t) => <div key={t.label} style={{ width: `${Number((t.minor * 1000n) / homeTotal) / 10}%`, background: t.color }} />)}
          </div>
          {conv && ownTotals.length > 1 ? (
            <div className="mt-2.5 text-[11px] text-dim">
              <ul className="flex flex-wrap gap-1.5" aria-label="Outstanding in each currency">
                {ownTotals.map((t) => <li key={t.currency} className="rounded-md bg-card px-2 py-0.5 tabular-nums text-ink">{t.text}{t.converted ? "" : " (not converted)"}</li>)}
              </ul>
              <p className="mt-1.5">
                ≈ Converted into {home} at the rates of {long(conv.rates_as_of)}, for an overview only.
                {(() => { const left = [...new Set([...conv.not_converted, ...(recConv?.not_converted ?? [])])].sort(); return left.length ? ` Not converted (no rate), so not in the totals: ${left.join(", ")}.` : ""; })()}{" "}
                <a href={conv.source_url} target="_blank" rel="noreferrer" className="underline">Rates by Exchange Rate API</a>
              </p>
            </div>
          ) : null}
        </Panel>
      ) : null}

      {/* what to do: each list keeps its own height */}
      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* To do today (D76): jobs only a person can do; reminders are in "Who to remind next" */}
        <section aria-labelledby="needs-title" className="flex flex-col rounded-[var(--radius-panel)] bg-need p-4 shadow-[inset_0_0_0_1.5px_var(--color-need-line)]">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="needs-title" className="flex items-center gap-2 text-[14px] font-semibold"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />To do today</h2>
            {needs ? <span className="rounded-full bg-need px-2 py-0.5 text-[11.5px] font-semibold text-accent2">{todo.length}</span> : null}
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">Jobs only you can do: check a payment, record a reply, make a call, decide on a missed promise.</p>
          {errors.needs ? <p role="alert" className="mt-2 text-[12px] font-semibold text-accent2">Couldn't load this list: {errors.needs}</p>
            : !needs ? <p role="status" className="mt-2 text-[12px] text-muted">Loading…</p>
            : todo.length === 0 ? <p className="mt-2 text-[12.5px] text-muted">{hasInvoices ? "Nothing unusual today." : "No invoices yet."}</p> : (
              <ul id="needs-list" className="mt-2 text-[12.5px]">
                {(allNeeds ? todo : todo.slice(0, 5)).map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-need-line py-2 first:border-t-0">
                    <span className="min-w-[150px] flex-1"><span className="block truncate font-semibold">{i.customer_name}</span><span className="block truncate text-[11.5px] text-muted">{i.invoice_number} · {i.status.label}</span></span>
                    <Link to={`/invoices/${i.id}`} className="max-w-full rounded-lg border border-need-line bg-panel px-2.5 py-1.5 text-left text-[11.5px] font-semibold hover:bg-card">{i.next_step}</Link>
                  </li>
                ))}
              </ul>
            )}
          {todo.length > 5 ? (
            <button type="button" aria-expanded={allNeeds} aria-controls="needs-list" onClick={() => setAllNeeds(!allNeeds)} className="mt-1 self-start text-[12px] font-semibold text-accent2 underline">
              {allNeeds ? "Show fewer" : `${todo.length - 5} more`}
            </button>
          ) : null}
          {readyClients ? (
            <p className="mt-2 rounded-lg bg-panel px-3 py-2 text-[12px] text-muted">
              <b className="text-ink">{readyClients} client{readyClients === 1 ? " is" : "s are"} ready for a reminder</b>: see <a href="#remind-title" className="text-accent2 underline">Who to remind next</a>.
            </p>
          ) : null}
          {/* tasks for a person: escalations and client questions (FR-19, FR-17) */}
          <TaskList />
        </section>
        {/* Who to remind next (D76): clients in order; NoChase drafts the email, you approve it */}
        <Panel>
          <PanelTitle id="remind-title" aside={<Link to="/priority" className="text-accent2 underline">See all</Link>}>Who to remind next</PanelTitle>
          <p className="-mt-1 mb-1 text-[11.5px] text-muted">Biggest and oldest first. Remind drafts the email; you approve it before it's sent.</p>
          {errors.priority ? <p role="alert" className="text-[12px] text-accent2">Couldn't load the list: {errors.priority}</p> : null}
          {remindError ? <p role="alert" className="text-[12px] font-semibold text-accent2">{remindError}</p> : null}
          {!priority && !errors.priority ? <p role="status" className="text-[12px] text-muted">Loading…</p> : null}
          {priority && !priority.length ? <p className="text-[12.5px] text-muted">Nobody needs a reminder right now.</p> : null}
          <ol className="flex flex-col">
            {priority?.slice(0, 5).map((c) => {
              const late = Math.max(0, ...c.invoices.map((i) => i.days_late));
              const totals = [...new Set(c.invoices.map((i) => i.currency))].map((cu) => {
                const inv = c.invoices.filter((i) => i.currency === cu);
                return formatMoney(sumMinor(inv.map((i) => i.balance_minor)).toString(), cu, inv[0]!.exponent);
              });
              return (
                <li key={c.customer_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5 first:border-t-0">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={{ background: lateColor(late), color: lateText(late) }}>{c.rank}</span>
                  <Link to={`/clients/${c.customer_id}`} className="min-w-[120px] flex-1">
                    <span className="block truncate text-[12.5px] font-semibold">{c.customer_name}</span>
                    <span className="block truncate text-[11.5px] text-muted"><span className="font-semibold text-due">{totals.join(" + ")}</span> · {late} day{late === 1 ? "" : "s"} late</span>
                  </Link>
                  {c.draft_id ? (
                    <Link to={`/approvals/${c.draft_id}`} className="rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold text-panel">Review reminder</Link>
                  ) : canRemind ? (
                    <button type="button" disabled={reminding !== null} onClick={() => void remind(c.customer_id)}
                      className="rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold text-panel disabled:opacity-60">{reminding === c.customer_id ? "Drafting…" : "Remind"}</button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>

      {/* cash in: collected (past) and expected (next 4 weeks) */}
      <Panel>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <PanelTitle>Cash in</PanelTitle>
          <div role="group" aria-label="Period" className="flex rounded-lg bg-card p-0.5 text-[12px]">
            {[30, 90].map((n) => (
              <button key={n} type="button" aria-pressed={days === n} onClick={() => setDays(n)}
                className={cn("rounded-md px-2.5 py-1", days === n ? "bg-panel font-semibold text-ink shadow-sm" : "text-muted")}>{n} days</button>
            ))}
          </div>
        </div>
        {errors.overview ? <p role="alert" className="text-[12px] text-accent2">Couldn't load payments: {errors.overview}</p> : null}
        {!overview && !errors.overview ? <p role="status" className="text-[12px] text-muted">Loading…</p> : null}
        {overview ? (
          series.some((s) => s.had) ? (
            <>
              <Wave points={points} label={`${recCurrency} collected over the last ${days} days: ${fmt(receivedTotal)} in total`} />
              <details className="mt-1 text-[12px] text-muted">
                <summary className="cursor-pointer select-none text-[11px] underline">Payment days as a list</summary>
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
          ) : <p className="grid h-24 place-items-center rounded-xl border border-dashed border-line text-center text-[12.5px] text-muted">No payments in the last {days} days.</p>
        ) : null}
        {ci ? (
          <div className="mt-3 border-t border-line pt-3">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
              <b className="font-semibold text-ink">Expected, next 4 weeks</b>
              <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-accent" />promised</span>
              <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-grey" />falling due</span>
            </p>
            <ul className="mt-2 grid grid-cols-4 gap-2" aria-label="Money expected in the next four weeks">
              {ci.weeks.map((w, k) => {
                const pr = BigInt(w.promised_minor), du = BigInt(w.due_minor), tot = pr + du;
                const h = (v: bigint) => (expectedMax > 0n ? Math.max(v > 0n ? 3 : 0, Number((v * 60n) / expectedMax)) : 0);
                return (
                  <li key={w.from} className="flex min-w-0 flex-col items-center gap-1">
                    <div className="flex h-[64px] w-full max-w-[56px] flex-col justify-end gap-0.5" aria-hidden>
                      <div className="w-full rounded-sm bg-accent" style={{ height: h(pr) }} />
                      <div className="w-full rounded-sm bg-grey" style={{ height: h(du) }} />
                    </div>
                    <span className="w-full truncate text-center text-[11px] font-semibold tabular-nums" title={ciMoney(tot)}>{tot > 0n ? ciMoney(tot) : "–"}</span>
                    <span className="text-[10.5px] text-dim">{k === 0 ? "This week" : `From ${short(w.from)}`}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </Panel>


      <DailyCheckLine activity={activity} />
    </div>
  );
}

/** Amounts are never cut off: long ones get a smaller size (Nasreen, 2026-12-01). */
const fitSize = (v: string) => (v.length > 16 ? "text-[13.5px] xl:text-[15px] leading-tight" : v.length > 12 ? "text-[15px] xl:text-[18px] leading-tight"
  : v.length > 9 ? "text-[17px] xl:text-[20px] leading-tight" : "text-[20px] xl:text-[22px] leading-tight");

/** One supporting figure (dashboard v2). */
function Figure({ title, value, note, tone }: { title: string; value: string; note: string; tone?: "ok" }) {
  return (
    <Panel className="px-4 py-3.5">
      <p className="text-[12.5px] font-medium text-muted">{title}</p>
      <p className={cn("mt-1 font-semibold tracking-tight [overflow-wrap:anywhere]", fitSize(value), tone === "ok" && "text-ok")}>{value}</p>
      <p className="mt-0.5 text-[11px] text-muted">{note}</p>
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
