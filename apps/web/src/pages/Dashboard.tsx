import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Ban, CalendarClock, CheckCircle2, CircleDollarSign, Clock3, FileCheck2,
  FilePlus2, Hand, Lightbulb, MailCheck, PauseCircle, PlayCircle, RotateCcw, Scale, ShieldAlert, Undo2, Wallet,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingNote, Panel, PanelTitle, Skeleton, SkeletonChart, SkeletonRows } from "../components/ui";
import { DailyCheckLine, TaskList, useRefresh } from "../components/Activity";
import { Donut, Spark, Wave, type WavePoint } from "../components/charts";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type Activity, type Draft, type PriorityClientRow } from "../lib/api";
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
const GROUPS: Array<[StatusGroup, string, string]> = [
  ["overdue", "Overdue", "var(--color-c5)"],
  ["not_due", "Not due yet", "var(--color-blue)"],
  ["on_hold", "On hold", "var(--color-c3)"],
  ["paid", "Paid", "var(--color-ok)"],
  ["draft_void", "Draft / void", "var(--color-grey)"],
];
interface StatusItem { id: string; invoice_number: string; customer_name: string; currency: string; exponent: number; amount_minor: string; status: string; days_late: number }
type RangeKey = "7d" | "30d" | "90d" | "180d" | "month";
interface Period { key: RangeKey; from: string; to: string; days: number; previous_from: string; previous_to: string }
interface Received { currency: string; exponent: number; total_minor: string; previous_total_minor?: string; days: Array<{ date: string; amount_minor: string }> }
export interface Overview {
  today: string;
  home_currency: string;
  status_counts: Record<StatusGroup, number>;
  status_items: Record<StatusGroup, StatusItem[]>;
  avg_days_late: number | null;
  overdue_invoices: number;
  /** D77: the chosen period (older servers leave it out: the page then works it out from today) */
  period?: Period;
  received_from: string;
  received: Received[];
  received_converted?: (ConvBase & { previous_total_minor?: string; days: Array<{ date: string; amount_minor: string }> }) | Unavailable;
  /** dashboard v2: money expected in the next 4 weeks (home currency, display only) */
  coming_in?: { currency: string; exponent: number; approximate: boolean; promised_this_week_minor: string; promised_clients: number;
    weeks: Array<{ from: string; promised_minor: string; due_minor: string }>; not_converted: string[] };
}
/** D77: what happened in the chosen period (GET /dashboard/recent). */
interface Recent {
  today: string; period: Period;
  counts: { payments: number; reminders_sent: number; replies: number; invoices_added: number };
  paid_after_reminder: { reminded: number; paid: number };
  payments: Array<{ id: string; kind: string; amount_minor: string; currency: string; exponent: number; paid_on: string; invoice_id: string; invoice_number: string; customer_name: string }>;
  events: Array<{ id: string; at: string; on: string; action: string; invoice_id: string | null; invoice_number: string | null; customer_name: string | null }>;
}

const RANGES: Array<[RangeKey, string, string]> = [["7d", "7 days", "last 7 days"], ["30d", "30 days", "last 30 days"], ["90d", "90 days", "last 90 days"], ["180d", "6 months", "last 6 months"], ["month", "This month", "this month"]];
const RANGE_KEY = "nochase-dash-range";
const savedRange = (): RangeKey => {
  try { const v = localStorage.getItem(RANGE_KEY); return RANGES.some(([k]) => k === v) ? (v as RangeKey) : "30d"; } catch { return "30d"; }
};

const BUCKETS: Array<[BucketKey, string]> = [["not_due", "Not due"], ["d1_30", "1–30 days late"], ["d31_60", "31–60 days late"], ["d61_90", "61–90 days late"], ["d90_plus", "90+ days late"]];
const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const sumMinor = (xs: string[]) => xs.reduce((s, x) => s + BigInt(x), 0n);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** The period worked out on the page, for a server that doesn't send one (same rule as the API). */
function periodFor(key: RangeKey, today: string): Period {
  const from = key === "month" ? `${today.slice(0, 8)}01` : addDays(today, -(Number.parseInt(key, 10) - 1));
  const days = daysBetween(from, today) + 1;
  const previous_to = addDays(from, -1);
  return { key, from, to: today, days, previous_from: addDays(previous_to, -(days - 1)), previous_to };
}
/** Rank colour: gold to red, deeper = later. Always shown with the days late as text. */
const lateColor = (days: number) => (days >= 90 ? "var(--color-c5)" : days >= 60 ? "var(--color-c4)" : days >= 30 ? "var(--color-c3)" : days >= 15 ? "var(--color-c2)" : "var(--color-c1)");
/** Number colour on a rank dot: the deeper dots (30+ days) are light in dark mode, so they take dark text. */
// 90+ (the red dot) takes its own token: white in light theme (6.5:1), black in dark (audit V8-W1).
const lateText = (days: number) => (days >= 90 ? "var(--color-on-c5)" : days >= 30 ? "#000000" : "var(--color-on-rank)");
const err = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/**
 * Dashboard, redesign D77 (2026-12-04), keeping the D75/D76 order: the five key figures, owed by age, To do today and
 * Who to remind next, cash in, then where the invoices stand, approvals waiting, insights and recent activity, and the
 * daily check line. The date range (7 / 30 / 90 days, this month) changes collected, cash in, insights and activity;
 * money owed is always as of today. M8 (CHG-20): totals are converted into the home currency (approximate, daily rates)
 * with each currency's own amount under them; without usable rates it falls back to one currency at a time.
 */
export function Dashboard() {
  const { me } = useAuth();
  const home = me?.business?.home_currency ?? "USD";
  const [range, setRangeState] = useState<RangeKey>(savedRange);
  const setRange = (k: RangeKey) => { setRangeState(k); try { localStorage.setItem(RANGE_KEY, k); } catch { /* private mode */ } };
  const [data, setData] = useState<Outstanding | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [recent, setRecent] = useState<Recent | null>(null);
  const [needs, setNeeds] = useState<NeedsYou | null>(null);
  const [priority, setPriority] = useState<PriorityClientRow[] | null>(null);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [reminding, setReminding] = useState<string | null>(null);
  const [remindError, setRemindError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // which range the figures on screen belong to (while a new range loads, the old figures stay, dimmed)
  const [shownRange, setShownRange] = useState<RangeKey | null>(null);
  const navigate = useNavigate();
  // "Remind": NoChase drafts the email for this client, then you review and approve it (nothing is sent here)
  async function remind(customerId: string) {
    setReminding(customerId); setRemindError(null);
    try { const x = await api<{ id: string }>("/reminders/generate", { method: "POST", body: { customer_id: customerId } }); navigate(`/approvals/${x.id}`); }
    catch (e) { setRemindError(e instanceof ApiError ? e.message : "Could not prepare the reminder."); setReminding(null); }
  }
  // D44: one currency switch for the key figures and the money chart (each currency on its own; never converted).
  const [figCur, setFigCur] = useState<string | null>(null);
  const [group, setGroup] = useState<StatusGroup | null>(null);
  const [allNeeds, setAllNeeds] = useState(false);

  const fail = useCallback((k: string) => (e: unknown) => setErrors((x) => ({ ...x, [k]: err(e, "Could not load this") })), []);
  const clear = (k: string) => setErrors((x) => { if (!(k in x)) return x; const { [k]: _gone, ...rest } = x; return rest; });
  // The range-bound figures: only the newest request may update the page, so a slow answer can't overwrite a newer one.
  const ticket = useRef(0);
  const loadRange = useCallback((k: RangeKey) => {
    const t = ++ticket.current;
    clear("overview"); clear("recent");
    api<Overview>(`/dashboard/overview?range=${k}`).then((o) => { if (t === ticket.current) { setOverview(o); setShownRange(k); } })
      .catch((e) => { if (t === ticket.current) fail("overview")(e); });
    api<Recent>(`/dashboard/recent?range=${k}`).then((r) => { if (t === ticket.current) setRecent(r && Array.isArray(r.payments) && Array.isArray(r.events) ? r : null); })
      .catch((e) => { if (t === ticket.current) fail("recent")(e); });
  }, [fail]);
  const loadToday = useCallback(() => {
    for (const k of ["outstanding", "needs", "priority", "activity", "drafts"]) clear(k);
    api<Outstanding>("/dashboard/outstanding").then(setData).catch(fail("outstanding"));
    // A failure must never read as "nothing to do" (audit V3-04).
    api<NeedsYou>("/needs-you-today").then(setNeeds).catch(fail("needs"));
    api<{ clients: PriorityClientRow[] }>("/priority").then((r) => setPriority(r.clients)).catch(fail("priority"));
    api<Activity>("/dashboard/activity").then((x) => setActivity(x?.paid_after_reminder ? x : null)).catch(fail("activity"));
    api<{ open: Draft[] }>("/reminders").then((r) => setDrafts(Array.isArray(r?.open) ? r.open : [])).catch(fail("drafts"));
  }, [fail]);
  useEffect(loadToday, [loadToday]);
  useEffect(() => loadRange(range), [loadRange, range]);
  // After "Run it now" or a closed task, everything reloads.
  const loadAll = useCallback(() => { loadToday(); loadRange(range); }, [loadToday, loadRange, range]);
  useRefresh(loadAll);
  const switching = shownRange !== null && shownRange !== range;

  const today = overview?.today ?? data?.today ?? recent?.today ?? null;
  const period: Period | null = overview?.period ?? (today ? periodFor(shownRange ?? range, today) : null);
  const rangeWords = RANGES.find(([k]) => k === (period?.key ?? range))![2];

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

  // money received: a full day-by-day series for the chosen period, in one currency
  const recRow: Received | null = recConv ? { currency: home, exponent: recConv.exponent, total_minor: recConv.total_minor, previous_total_minor: recConv.previous_total_minor, days: recConv.days }
    : overview?.received.find((r) => r.currency === cur) ?? null;
  const series = useMemo(() => {
    if (!period) return [];
    const map = new Map(recRow?.days.map((d) => [d.date, d.amount_minor]) ?? []);
    let run = 0n;
    return Array.from({ length: period.days }, (_, k) => {
      const date = addDays(period.from, k);
      const raw = map.get(date);
      const amt = BigInt(raw ?? "0");
      run += amt;
      return { date, amt, run, had: raw !== undefined };
    });
  }, [period, recRow]);
  const exp = recRow?.exponent ?? homeRow?.exponent ?? (ISO_CURRENCIES[cur] ?? 2);
  const fmt = (v: bigint, c = cur, e = exp) => formatMoney(v.toString(), c, e);
  const receivedTotal = series.at(-1)?.run ?? 0n;
  // the period before, of the same length (older servers don't send it: then no comparison is shown)
  const previousTotal = recRow?.previous_total_minor !== undefined ? BigInt(recRow.previous_total_minor) : overview?.period ? 0n : null;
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
  // running totals for the "Collected" sparkline
  const spark = series.filter((_, i) => i % Math.max(1, Math.floor(series.length / 12)) === 0 || i === series.length - 1).map((s) => Number(s.run));

  const overdueMinor = conv ? sumMinor(BUCKETS.filter(([k]) => k !== "not_due").map(([k]) => conv.buckets[k]))
    : homeRow ? sumMinor(BUCKETS.filter(([k]) => k !== "not_due").map(([k]) => homeRow.buckets[k].total_minor)) : 0n;
  const homeTotal = conv ? BigInt(conv.total_minor) : homeRow ? BigInt(homeRow.total_minor) : 0n;
  const overdueShare = homeTotal > 0n ? Number((overdueMinor * 1000n) / homeTotal) / 1000 : 0;
  const figExp = conv?.exponent ?? homeRow?.exponent ?? exp;
  // "≈" only when other currencies were converted into the home currency
  const approx = conv && (data?.currencies ?? []).some((c) => c.currency !== home) ? "≈ " : "";
  const recApprox = recConv && (overview?.received ?? []).some((r) => r.currency !== home) ? "≈ " : "";
  const ownTotals = (data?.currencies ?? []).map((c) => ({ currency: c.currency, text: formatMoney(c.total_minor, c.currency, c.exponent), converted: !conv?.not_converted.includes(c.currency) }));
  const owedText = `${approx}${formatMoney(homeTotal.toString(), cur, figExp)}`;

  // ---- Dashboard v2 (Nasreen, 2026-12-01): every part leads to something to do ----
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
  // paid after a reminder: for the chosen period (D77); the 30-day figure only until it arrives
  const par = recent?.paid_after_reminder ?? null;
  const expectedMax = ci ? ci.weeks.reduce((m, w) => { const t = BigInt(w.promised_minor) + BigInt(w.due_minor); return t > m ? t : m; }, 0n) : 0n;
  const expectedTotal = ci ? ci.weeks.reduce((s, w) => s + BigInt(w.promised_minor) + BigInt(w.due_minor), 0n) : 0n;
  const expectedPromised = ci ? ci.weeks.reduce((s, w) => s + BigInt(w.promised_minor), 0n) : 0n;
  const ciMoney = (v: string | bigint) => `${ci?.approximate ? "≈ " : ""}${formatMoney(v.toString(), ci?.currency ?? home, ci?.exponent ?? 2)}`;
  const change = previousTotal !== null && previousTotal > 0n ? Number(((receivedTotal - previousTotal) * 1000n) / previousTotal) / 10 : null;
  const waiting = drafts?.filter((d) => d.status === "draft" || d.status === "blocked") ?? null;

  return (
    <div className="flex flex-col gap-2.5">
      {/* the period for the figures that cover time; money owed is always as of today */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
        <p className="text-[12px] text-muted">
          {period ? <>Showing <b className="font-semibold text-ink">{rangeWords}</b> <span className="num">({short(period.from)} – {short(period.to)})</span>. Money owed is as of today.</> : <span className="inline-block w-64"><Skeleton className="h-3" /></span>}
        </p>
        <RangeSwitch value={range} onChange={setRange} label="Date range" />
      </div>
      {/* one currency at a time only when exchange rates are missing (M8 fallback) */}
      {!conv && figList.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 px-1">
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

      {/* Dashboard v3 (Nasreen, 2026-12-01): the five numbers first, in one row of equal boxes; each opens its page (D77) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.25fr)_repeat(4,minmax(0,1fr))]">
        {/* money owed: one compact midnight tile among the numbers (Nasreen, 2026-12-01) */}
        <Link to="/invoices?status=open" aria-labelledby="owed-title owed-value owed-note"
          className="group col-span-2 flex min-h-[118px] flex-col rounded-[var(--radius-panel)] bg-side px-4 py-3.5 text-side-ink ring-1 ring-side-line transition-[box-shadow,transform] duration-150 hover:ring-side-gold/60 sm:col-span-1">
          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 id="owed-title" className="flex items-center gap-2 text-[12.5px] font-medium text-side-muted"><span aria-hidden className="grid h-6 w-6 place-items-center rounded-lg bg-side-on text-side-gold"><Wallet size={13} /></span>Money owed{conv ? "" : ` (${cur})`}</h2>
            <span className="whitespace-nowrap rounded-full bg-side-on px-2 py-0.5 text-[10.5px] font-semibold text-side-gold">As of today</span>
          </span>
          {data ? (
            <p id="owed-value" className={cn("num mt-1 font-semibold tracking-tight text-side-gold [overflow-wrap:anywhere]", fitSize(owedText))}>{owedText}</p>
          ) : errors.outstanding ? <p id="owed-value" className="mt-1 text-[20px] font-semibold text-side-gold">–</p> : <span id="owed-value" className="mt-2 block"><Skeleton className="h-6 w-32 opacity-40" /><LoadingNote /></span>}
          <p id="owed-note" className="mt-auto pt-1 text-[11px] text-side-muted">
            {!data ? errors.outstanding ?? "" : !hasInvoices ? "No invoices yet" : `${homeTotal > 0n ? `${Math.round(overdueShare * 100)}% overdue · ` : ""}${plural(openInvoices, "open invoice")}`}
          </p>
        </Link>
        <Kpi to="/invoices?status=settled" icon={<CircleDollarSign size={13} />} title={`Collected, ${rangeWords}`} tone="ok" loading={!overview && !errors.overview} dim={switching}
          value={overview ? `${recApprox}${fmt(receivedTotal)}` : "–"}
          delta={overview && previousTotal !== null ? <Delta change={change} previous={previousTotal} fmtPrev={fmt(previousTotal)} days={period?.days ?? 0} /> : null}
          note={overview ? (hasReversal ? "after bounced payments" : `in ${cur}`) : errors.overview ?? ""}
          spark={overview && receivedTotal > 0n ? spark : undefined} />
        <Kpi to="/replies" icon={<Hand size={13} />} title="Promised this week" loading={!overview && !errors.overview}
          value={ci ? ciMoney(ci.promised_this_week_minor) : "–"}
          note={ci ? (ci.promised_clients ? `${plural(ci.promised_clients, "client")} promised to pay` : "No promises due this week") : errors.overview ?? ""} />
        <Kpi to="/approvals" icon={<MailCheck size={13} />} title="Paid after a reminder" loading={!par && !errors.recent} dim={switching}
          value={par ? (par.reminded ? `${Math.round((par.paid / par.reminded) * 100)}%` : "–") : "–"}
          note={par ? (par.reminded ? `${par.paid} of ${plural(par.reminded, "invoice")} reminded, ${rangeWords}` : `No reminders sent, ${rangeWords}`) : errors.recent ?? ""} />
        <Kpi to="/priority" icon={<Clock3 size={13} />} title="Average days late" loading={!overview && !errors.overview}
          value={overview?.avg_days_late != null ? String(overview.avg_days_late) : "–"}
          note={overview ? (overview.overdue_invoices ? `across ${plural(overview.overdue_invoices, "overdue invoice")}, today` : "Nothing is overdue") : errors.overview ?? ""} />
      </div>

      {/* owed by age: one slim bar (the four age groups), per-currency amounts only when there are several */}
      {homeTotal > 0n ? (
        <Panel className="px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
            <h2 className="text-[13px] font-semibold">Owed by age <span className="font-normal text-dim">· as of today</span></h2>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted" aria-label="Money owed by how late it is">
              {tiles.map((t) => (
                <li key={t.label} className="flex items-center gap-1.5"><span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: t.color }} />{t.label} <b className="num font-semibold text-ink">{approx}{formatMoney(t.minor.toString(), cur, figExp)}</b></li>
              ))}
            </ul>
          </div>
          <div className="mt-2 flex h-2.5 gap-px overflow-hidden rounded-full bg-track" aria-hidden>
            {tiles.map((t) => <div key={t.label} title={`${t.label}: ${approx}${formatMoney(t.minor.toString(), cur, figExp)}`} style={{ width: `${Number((t.minor * 1000n) / homeTotal) / 10}%`, background: t.color }} />)}
          </div>
          {conv && ownTotals.length > 1 ? (
            <div className="mt-2.5 text-[11px] text-dim">
              <ul className="flex flex-wrap gap-1.5" aria-label="Outstanding in each currency">
                {ownTotals.map((t) => <li key={t.currency} className="num rounded-md bg-card px-2 py-0.5 text-ink">{t.text}{t.converted ? "" : " (not converted)"}</li>)}
              </ul>
              <p className="mt-1.5">
                ≈ Converted into {home} at the rates of {long(conv.rates_as_of)}, for an overview only.
                {(() => { const left = [...new Set([...conv.not_converted, ...(recConv?.not_converted ?? [])])].sort(); return left.length ? ` Not converted (no rate), so not in the totals: ${left.join(", ")}.` : ""; })()}{" "}
                {/^https:\/\//.test(conv.source_url) ? <a href={conv.source_url} target="_blank" rel="noreferrer" className="underline">Rates by Exchange Rate API</a> : "Rates by Exchange Rate API"}
              </p>
            </div>
          ) : null}
        </Panel>
      ) : !data && !errors.outstanding ? <Panel className="px-4 py-3"><Skeleton className="h-3 w-40" /><Skeleton className="mt-3 h-2.5 w-full rounded-full" /></Panel> : null}

      {/* what to do: each list keeps its own height */}
      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {/* To do today (D76): jobs only a person can do; reminders are in "Who to remind next" */}
        <section aria-labelledby="needs-title" className="flex flex-col rounded-[var(--radius-panel)] bg-need p-4 shadow-[inset_0_0_0_1.5px_var(--color-need-line)]">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="needs-title" className="flex items-center gap-2 text-[14px] font-semibold"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />To do today</h2>
            {needs ? <span className="num rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-bold text-on-accent">{todo.length}</span> : null}
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">Jobs only you can do: check a payment, record a reply, make a call, decide on a missed promise.</p>
          {errors.needs ? <div className="mt-2"><ErrorState message={`Couldn't load this list: ${errors.needs}`} onRetry={loadToday} /></div>
            : !needs ? <div className="mt-2"><SkeletonRows rows={3} label="Loading what needs you today…" /></div>
            : todo.length === 0 ? (
              <p className="mt-2 flex items-center gap-2 rounded-lg bg-panel/60 px-3 py-2.5 text-[12.5px] text-muted"><CheckCircle2 size={16} className="shrink-0 text-ok" aria-hidden />{hasInvoices ? "Nothing unusual today." : "No invoices yet."}</p>
            ) : (
              <ul id="needs-list" className="mt-2 text-[12.5px]">
                {(allNeeds ? todo : todo.slice(0, 5)).map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-need-line py-2 first:border-t-0">
                    <span className="min-w-[150px] flex-1"><span className="block truncate font-semibold">{i.customer_name}</span><span className="block truncate text-[11.5px] text-muted">{i.invoice_number} · {i.status.label}</span></span>
                    <Link to={`/invoices/${i.id}`} className="inline-flex max-w-full items-center gap-1 rounded-lg border border-need-line bg-panel px-2.5 py-1.5 text-left text-[11.5px] font-semibold transition-colors hover:bg-card">{i.next_step}<ArrowRight size={12} aria-hidden className="shrink-0" /></Link>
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
          {errors.priority ? <ErrorState message={`Couldn't load the list: ${errors.priority}`} onRetry={loadToday} /> : null}
          {remindError ? <p role="alert" className="text-[12px] font-semibold text-accent2">{remindError}</p> : null}
          {!priority && !errors.priority ? <SkeletonRows rows={4} label="Loading who to remind next…" /> : null}
          {priority && !priority.length ? <EmptyState icon={<CheckCircle2 size={18} />} title="Nobody needs a reminder right now">Clients appear here when an invoice is overdue and ready to chase.</EmptyState> : null}
          <ol className="flex flex-col">
            {priority?.slice(0, 5).map((c) => {
              const late = Math.max(0, ...c.invoices.map((i) => i.days_late));
              const totals = [...new Set(c.invoices.map((i) => i.currency))].map((cu) => {
                const inv = c.invoices.filter((i) => i.currency === cu);
                return formatMoney(sumMinor(inv.map((i) => i.balance_minor)).toString(), cu, inv[0]!.exponent);
              });
              return (
                <li key={c.customer_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5 first:border-t-0">
                  <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={{ background: lateColor(late), color: lateText(late) }}>{c.rank}</span>
                  <Link to={`/clients/${c.customer_id}`} className="min-w-[120px] flex-1 rounded-md hover:text-accent2">
                    <span className="block truncate text-[12.5px] font-semibold">{c.customer_name}</span>
                    <span className="block truncate text-[11.5px] text-muted"><span className="num font-semibold text-due">{totals.join(" + ")}</span> · {late} day{late === 1 ? "" : "s"} late</span>
                  </Link>
                  {c.draft_id ? (
                    <Link to={`/approvals/${c.draft_id}`} className="rounded-lg border border-edge px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors hover:bg-card">Review reminder</Link>
                  ) : canRemind ? (
                    <button type="button" disabled={reminding !== null} onClick={() => void remind(c.customer_id)}
                      className="rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold text-panel transition-opacity hover:opacity-90 disabled:opacity-60">{reminding === c.customer_id ? "Drafting…" : "Remind"}</button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>

      {/* cash in: collected in the chosen period, and expected in the next 4 weeks */}
      <div className="grid items-start gap-2.5 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Panel className={cn("transition-opacity", switching && "opacity-60")}>
          <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
            <div>
              <PanelTitle>Cash in</PanelTitle>
              <p className="-mt-2 text-[11.5px] text-muted">
                {overview ? <>Collected, {rangeWords}: <b className="num font-semibold text-ok">{recApprox}{fmt(receivedTotal)}</b>{hasReversal ? " (after bounced payments)" : ""}</> : "Collected in the chosen period, and what's expected next."}
              </p>
            </div>
            {/* the same period as the page (one setting): changing it here changes every figure that covers time */}
            <RangeSwitch value={range} onChange={setRange} label="Cash in period" compact />
          </div>
          {errors.overview ? <ErrorState message={`Couldn't load payments: ${errors.overview}`} onRetry={() => loadRange(range)} /> : null}
          {!overview && !errors.overview ? <><LoadingNote>Loading payments…</LoadingNote><SkeletonChart height={190} /></> : null}
          {overview ? (
            series.some((s) => s.had) ? (
              <>
                <Wave points={points} label={`${cur} collected, ${rangeWords}: ${fmt(receivedTotal)} in total`} />
                <details className="mt-1 text-[12px] text-muted">
                  <summary className="cursor-pointer select-none text-[11px] underline">Payment days as a list</summary>
                  <div className="overflow-x-auto">
                    <table className="num mt-1 w-full max-w-md text-left">
                      <caption className="sr-only">{cur} payments by day, {rangeWords}</caption>
                      <thead><tr className="text-[11px] text-dim"><th scope="col" className="py-1 font-medium">Date</th><th scope="col" className="py-1 text-right font-medium">That day</th><th scope="col" className="py-1 text-right font-medium">Total so far</th></tr></thead>
                      <tbody>
                        {series.filter((s) => s.had).map((s) => (
                          <tr key={s.date} className="border-t border-line text-ink"><td className="py-1">{long(s.date)}</td><td className="py-1 text-right">{fmt(s.amt)}</td><td className="py-1 text-right">{fmt(s.run)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            ) : <div className="grid h-[190px] place-items-center"><EmptyState icon={<CircleDollarSign size={18} />} title={`No payments, ${rangeWords}`}>Payments you record or import show up here day by day.</EmptyState></div>
          ) : null}
        </Panel>
        <Panel>
          <PanelTitle aside={ci ? <span className="num">{ciMoney(expectedTotal)}</span> : undefined}>Expected, next 4 weeks</PanelTitle>
          <p className="-mt-2 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
            <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-accent" />promised</span>
            <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-grey" />falling due</span>
          </p>
          {errors.overview ? <ErrorState message={`Couldn't load this: ${errors.overview}`} onRetry={() => loadRange(range)} />
            : !ci ? <><LoadingNote /><SkeletonChart height={120} /></> : (
              <ul className="grid grid-cols-4 gap-2" aria-label="Money expected in the next four weeks">
                {ci.weeks.map((w, k) => {
                  const pr = BigInt(w.promised_minor), du = BigInt(w.due_minor), tot = pr + du;
                  const h = (v: bigint) => (expectedMax > 0n ? Math.max(v > 0n ? 3 : 0, Number((v * 84n) / expectedMax)) : 0);
                  const tip = tot > 0n ? `${ciMoney(tot)}: ${ciMoney(pr)} promised, ${ciMoney(du)} falling due` : "Nothing expected";
                  return (
                    <li key={w.from} className="group relative flex min-w-0 flex-col items-center gap-1" title={tip}>
                      <div className="flex h-[88px] w-full max-w-[52px] flex-col justify-end gap-0.5 rounded-md bg-track/50 p-0.5" aria-hidden>
                        <div className="w-full rounded-sm bg-accent transition-[height] duration-300" style={{ height: h(pr) }} />
                        <div className="w-full rounded-sm bg-grey transition-[height] duration-300" style={{ height: h(du) }} />
                      </div>
                      <span className="num w-full truncate text-center text-[11px] font-semibold">{tot > 0n ? ciMoney(tot) : "–"}</span>
                      <span className="text-[10.5px] text-dim">{k === 0 ? "This week" : `From ${short(w.from)}`}</span>
                      <span className="sr-only">{tip}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          {ci?.not_converted.length ? <p className="mt-2 text-[11px] text-dim">Not included (no exchange rate): {ci.not_converted.join(", ")}.</p> : null}
        </Panel>
      </div>

      {/* where the invoices stand, approvals waiting, insights and recent activity (D77) */}
      <div className="grid items-start gap-2.5 md:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Panel>
          <PanelTitle aside={<Link to="/invoices" className="text-accent2 underline">All invoices</Link>}>Invoice status</PanelTitle>
          {errors.overview ? <ErrorState message={`Couldn't load this: ${errors.overview}`} onRetry={() => loadRange(range)} />
            : !overview ? <div className="flex items-center gap-5"><LoadingNote /><Skeleton className="h-[148px] w-[148px] shrink-0 rounded-full" /><div className="flex flex-1 flex-col gap-2">{GROUPS.map(([g]) => <Skeleton key={g} className="h-3.5" />)}</div></div>
            : (
              <>
                <Donut label="Invoices by status, today" unit="invoices" selected={group} onSelect={(g) => setGroup(group === g ? null : (g as StatusGroup))}
                  slices={GROUPS.map(([key, label, color]) => ({ key, label, color, value: overview.status_counts[key] ?? 0 }))} />
                {group ? <StatusList group={group} items={overview.status_items[group] ?? []} count={overview.status_counts[group] ?? 0} /> : (
                  <p className="mt-2 text-[11px] text-dim">Choose a status to see its invoices. Counts are as of today.</p>
                )}
              </>
            )}
        </Panel>
        <Panel>
          <PanelTitle aside={<Link to="/approvals" className="text-accent2 underline">Approvals</Link>}>Approvals waiting</PanelTitle>
          {errors.drafts ? <ErrorState message={`Couldn't load drafts: ${errors.drafts}`} onRetry={loadToday} />
            : !waiting ? <SkeletonRows rows={3} label="Loading drafts…" />
            : waiting.length === 0 ? <EmptyState icon={<MailCheck size={18} />} title="Nothing waiting for approval">Reminder drafts appear here; nothing is sent until someone approves it.</EmptyState>
            : (
              <>
                <p className="-mt-1 mb-1 text-[11.5px] text-muted">
                  <b className="num text-ink">{waiting.filter((d) => d.status === "draft").length}</b> ready to approve
                  {waiting.some((d) => d.status === "blocked") ? <> · <b className="num text-accent2">{waiting.filter((d) => d.status === "blocked").length}</b> need fixing</> : null}
                </p>
                <ul className="flex flex-col">
                  {waiting.slice(0, 4).map((d) => (
                    <li key={d.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                      <span aria-hidden className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", d.status === "blocked" ? "bg-accent/15 text-accent2" : "bg-card2 text-ink")}>
                        {d.status === "blocked" ? <ShieldAlert size={14} /> : <MailCheck size={14} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-semibold">{d.customer_name}</span>
                        <span className="block truncate text-[11.5px] text-muted">{d.status === "blocked" ? `Needs fixing: ${d.block_reason ?? "a check failed"}` : d.template_label}</span>
                      </span>
                      <Link to={`/approvals/${d.id}`} className="shrink-0 rounded-lg border border-edge px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors hover:bg-card">
                        {d.status === "blocked" ? "Fix" : "Review"}<span className="sr-only"> the reminder to {d.customer_name}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {waiting.length > 4 ? <Link to="/approvals" className="mt-1 inline-block text-[12px] font-semibold text-accent2 underline">{waiting.length - 4} more</Link> : null}
              </>
            )}
        </Panel>
        <Insights
          loading={!overview || !data}
          lines={[
            overview && period && previousTotal !== null ? (
              receivedTotal === 0n && previousTotal === 0n ? { icon: <CircleDollarSign size={15} />, text: <>No money came in during the {rangeWords} or the {period.days} days before.</> }
              : change === null ? { icon: <ArrowUpRight size={15} />, text: <>Collected <b className="num">{recApprox}{fmt(receivedTotal)}</b>, {rangeWords}; nothing came in during the {period.days} days before.</> }
              : { icon: change >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />, text: <>Collected <b className="num">{recApprox}{fmt(receivedTotal)}</b>, {rangeWords}: <b>{Math.abs(Math.round(change))}% {change >= 0 ? "more" : "less"}</b> than the {period.days} days before.</> }
            ) : null,
            data && homeTotal > 0n ? { icon: <AlertTriangle size={15} />, text: <><b>{Math.round(overdueShare * 100)}%</b> of what's owed is overdue today (<b className="num">{approx}{formatMoney(overdueMinor.toString(), cur, figExp)}</b>).</> } : null,
            data && tiles[3]!.minor > 0n ? { icon: <Clock3 size={15} />, text: <><b className="num">{approx}{formatMoney(tiles[3]!.minor.toString(), cur, figExp)}</b> is more than 60 days late: the hardest money to collect.</> } : null,
            ci && expectedTotal > 0n ? { icon: <CalendarClock size={15} />, text: <><b className="num">{ciMoney(expectedTotal)}</b> is expected in the next 4 weeks{expectedPromised > 0n ? <>, <b className="num">{ciMoney(expectedPromised)}</b> of it promised</> : null}.</> } : null,
            par && par.reminded ? { icon: <MailCheck size={15} />, text: <><b>{par.paid} of {par.reminded}</b> invoices reminded, {rangeWords}, are paid now.</> } : null,
            recent && (recent.counts.payments || recent.counts.replies || recent.counts.invoices_added) ? { icon: <Scale size={15} />, text: <>{rangeWords[0]!.toUpperCase() + rangeWords.slice(1)}: {plural(recent.counts.payments, "payment")} received, {plural(recent.counts.invoices_added, "invoice")} added, {plural(recent.counts.replies, "client reply", "client replies")} recorded.</> } : null,
          ]}
        />
      </div>

      <RecentActivity recent={recent} error={errors.recent} today={today} rangeWords={rangeWords} dim={switching} onRetry={() => loadRange(range)} />

      <DailyCheckLine activity={activity} />
    </div>
  );
}

/** Amounts are never cut off: long ones get a smaller size (Nasreen, 2026-12-01). */
const fitSize = (v: string) => (v.length > 16 ? "text-[13.5px] xl:text-[15px] leading-tight" : v.length > 12 ? "text-[15px] xl:text-[18px] leading-tight"
  : v.length > 9 ? "text-[17px] xl:text-[20px] leading-tight" : "text-[20px] xl:text-[22px] leading-tight");

/** One key figure (dashboard v2), as a link to its page (D77). Keeps its height while loading. */
function Kpi({ to, icon, title, value, note, tone, loading, dim, delta, spark }: { to: string; icon: ReactNode; title: string; value: string; note: string; tone?: "ok"; loading?: boolean; dim?: boolean; delta?: ReactNode; spark?: number[] }) {
  return (
    <Link to={to} className={cn("group flex min-h-[118px] flex-col rounded-[var(--radius-panel)] border border-edge bg-panel px-4 py-3.5 transition-[border-color,box-shadow,opacity] duration-150 hover:border-accent/60 hover:shadow-[0_8px_20px_-16px_rgba(10,16,32,0.6)]", dim && "opacity-60")}>
      <span className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 flex-col items-start gap-1.5 text-[12.5px] font-medium text-muted sm:flex-row sm:items-center sm:gap-2"><span aria-hidden className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-lg", tone === "ok" ? "bg-ok/12 text-ok" : "bg-card2 text-accent2")}>{icon}</span>{title}</span>
        <ArrowUpRight size={14} aria-hidden className="mt-0.5 shrink-0 text-dim opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      {loading ? (
        <span className="mt-2 flex flex-col gap-2"><LoadingNote>{`Loading ${title.toLowerCase()}…`}</LoadingNote><Skeleton className="h-6 w-28" /><Skeleton className="h-2.5 w-20" /></span>
      ) : (
        <>
          <span className={cn("num mt-1 font-semibold tracking-tight [overflow-wrap:anywhere]", fitSize(value), tone === "ok" && "text-ok")}>{value}</span>
          {delta}
          <span className="mt-auto flex items-end justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-muted">{note}</span>
            {spark ? <Spark values={spark} color="var(--color-teal)" small /> : null}
          </span>
        </>
      )}
    </Link>
  );
}

/** The period buttons (on the page and in Cash in): one setting, so both always agree. */
function RangeSwitch({ value, onChange, label, compact }: { value: RangeKey; onChange: (k: RangeKey) => void; label: string; compact?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cn("grid shrink-0 grid-cols-5 rounded-xl border border-edge p-0.5 max-sm:w-full sm:flex", compact ? "bg-card text-[11.5px]" : "bg-panel text-[12px]")}>
      {RANGES.map(([k, words]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={cn("min-h-8 rounded-[10px] px-1 py-1 leading-tight transition-colors", compact ? "sm:px-2" : "sm:px-3", value === k ? "bg-ink font-semibold text-panel" : "text-muted hover:bg-card2 hover:text-ink")}>{words}</button>
      ))}
    </div>
  );
}

/** Up or down against the period before (both real figures; nothing when the period before had nothing). */
function Delta({ change, previous, fmtPrev, days }: { change: number | null; previous: bigint; fmtPrev: string; days: number }) {
  if (change === null) return <span className="mt-0.5 text-[11px] text-dim">{previous === 0n ? `nothing in the ${days} days before` : ""}</span>;
  const up = change >= 0;
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
      <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-px font-semibold", up ? "bg-ok/12 text-ok" : "bg-due/10 text-due")}>
        {up ? <ArrowUpRight size={11} aria-hidden /> : <ArrowDownRight size={11} aria-hidden />}{up ? "up" : "down"} {Math.abs(Math.round(change))}%
      </span>
      <span className="text-dim">vs {fmtPrev} before</span>
    </span>
  );
}

/** The invoices in one status group (the donut's details), with a link to the full list. */
function StatusList({ group, items, count }: { group: StatusGroup; items: StatusItem[]; count: number }) {
  const label = GROUPS.find(([g]) => g === group)![1];
  const statusParam = group === "paid" ? "settled" : group === "draft_void" ? "" : "open";
  return (
    <div className="mt-3 border-t border-line pt-2">
      <h3 className="mb-1 text-[12px] font-semibold">{label} <span className="font-normal text-dim">({count})</span></h3>
      {items.length === 0 ? <p className="text-[12px] text-muted">No invoices here.</p> : (
        <ul className="text-[12px]">
          {items.slice(0, 5).map((i) => (
            <li key={i.id} className="flex items-center gap-2 border-t border-line py-1.5 first:border-t-0">
              <Link to={`/invoices/${i.id}`} className="min-w-0 flex-1 truncate hover:text-accent2"><b className="font-semibold">{i.customer_name}</b> <span className="text-muted">{i.invoice_number}</span></Link>
              {i.days_late > 0 && group !== "paid" ? <span className="shrink-0 text-[11px] text-dim">{i.days_late}d late</span> : null}
              <span className="num shrink-0 font-semibold">{formatMoney(i.amount_minor, i.currency, i.exponent)}</span>
            </li>
          ))}
        </ul>
      )}
      {count > 5 ? <Link to={statusParam ? `/invoices?status=${statusParam}` : "/invoices"} className="mt-1 inline-block text-[12px] font-semibold text-accent2 underline">See all {count}</Link> : null}
    </div>
  );
}

/** Short observations worked out from the figures on this page; nothing estimated or invented. */
function Insights({ lines, loading }: { lines: Array<{ icon: ReactNode; text: ReactNode } | null>; loading: boolean }) {
  const shown = lines.filter((l): l is { icon: ReactNode; text: ReactNode } => l !== null);
  return (
    <Panel className="md:col-span-2 xl:col-span-1">
      <PanelTitle aside={<span className="inline-flex items-center gap-1"><Lightbulb size={12} aria-hidden />From your figures</span>}>Insights</PanelTitle>
      {loading && !shown.length ? <SkeletonRows rows={3} label="Working out insights…" />
        : !shown.length ? <EmptyState icon={<Lightbulb size={18} />} title="Nothing to point out yet">Insights appear once there are invoices and payments to compare.</EmptyState>
        : (
          <ul className="flex flex-col gap-2 text-[12.5px] leading-snug">
            {shown.map((l, k) => (
              <li key={k} className="flex gap-2.5 rounded-lg bg-card px-3 py-2">
                <span aria-hidden className="mt-px shrink-0 text-accent2">{l.icon}</span><span className="min-w-0">{l.text}</span>
              </li>
            ))}
          </ul>
        )}
    </Panel>
  );
}

const PAYMENT_WORDS: Record<string, [string, ReactNode]> = {
  payment: ["Payment received", <CircleDollarSign size={14} />],
  reversal: ["Payment bounced", <RotateCcw size={14} />],
  credit_note: ["Credit note", <FileCheck2 size={14} />],
  credit_reversal: ["Credit note undone", <Undo2 size={14} />],
};
const EVENT_WORDS: Record<string, [string, ReactNode]> = {
  invoice_created: ["Invoice created", <FilePlus2 size={14} />],
  invoice_issued: ["Invoice issued", <FileCheck2 size={14} />],
  invoice_voided: ["Invoice voided", <Ban size={14} />],
  hold_added: ["Put on hold", <PauseCircle size={14} />],
  hold_released: ["Hold released", <PlayCircle size={14} />],
  promise_recorded: ["Promise to pay recorded", <Hand size={14} />],
  promise_kept: ["Promise kept", <CheckCircle2 size={14} />],
  promise_broken: ["Promise broken", <AlertTriangle size={14} />],
  dispute_opened: ["Dispute opened", <AlertTriangle size={14} />],
  dispute_resolved: ["Dispute resolved", <Scale size={14} />],
  reminder_approved: ["Reminder approved", <MailCheck size={14} />],
  send_blocked: ["Reminder stopped by a check", <ShieldAlert size={14} />],
};

/** Latest payments and invoice events in the chosen period (D77), newest first. */
function RecentActivity({ recent, error, today, rangeWords, dim, onRetry }: { recent: Recent | null; error?: string; today: string | null; rangeWords: string; dim: boolean; onRetry: () => void }) {
  const day = (d: string) => (today && d === today ? "Today" : today && d === addDays(today, -1) ? "Yesterday" : short(d));
  const feed = recent ? [
    ...recent.payments.map((p) => ({ key: `p${p.id}`, on: p.paid_on, sort: `${p.paid_on}`, words: PAYMENT_WORDS[p.kind] ?? [p.kind, <CircleDollarSign size={14} />],
      who: p.customer_name, inv: p.invoice_number, invId: p.invoice_id, amount: formatMoney(p.amount_minor, p.currency, p.exponent), neg: p.kind === "reversal" || p.kind === "credit_reversal", money: true })),
    ...recent.events.map((e) => ({ key: `e${e.id}`, on: e.on, sort: `${e.on}${e.at}`, words: EVENT_WORDS[e.action] ?? [e.action.replaceAll("_", " "), <FileCheck2 size={14} />],
      who: e.customer_name, inv: e.invoice_number, invId: e.invoice_id, amount: null as string | null, neg: false, money: false })),
  ].sort((a, b) => b.sort.localeCompare(a.sort)).slice(0, 10) : null;
  return (
    <Panel className={cn("transition-opacity", dim && "opacity-60")}>
      <PanelTitle aside={<Link to="/settings/audit" className="text-accent2 underline">Audit log</Link>}>Recent activity</PanelTitle>
      {error ? <ErrorState message={`Couldn't load recent activity: ${error}`} onRetry={onRetry} />
        : !feed ? <SkeletonRows rows={4} label="Loading recent activity…" />
        : feed.length === 0 ? <EmptyState icon={<Clock3 size={18} />} title={`Nothing happened, ${rangeWords}`}>Payments, holds, promises and approvals show up here as they happen.</EmptyState>
        : (
          <ul className="grid gap-x-6 md:grid-cols-2">
            {feed.map((f) => (
              <li key={f.key} className="flex items-center gap-3 border-t border-line py-2.5 md:[&:nth-child(-n+2)]:border-t-0 max-md:first:border-t-0">
                <span aria-hidden className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", f.money ? (f.neg ? "bg-due/10 text-due" : "bg-ok/12 text-ok") : "bg-card2 text-muted")}>{f.words[1]}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold">{f.words[0]}</span>
                  <span className="block truncate text-[11.5px] text-dim">
                    {f.who ? <span className="text-muted">{f.who} · </span> : null}{day(f.on)}{f.inv ? <> · {f.invId ? <Link to={`/invoices/${f.invId}`} className="underline decoration-line underline-offset-2 hover:text-accent2">{f.inv}</Link> : f.inv}</> : null}
                  </span>
                </span>
                {f.amount ? <span className={cn("num shrink-0 text-[12.5px] font-semibold", f.neg ? "text-due" : "text-ok")}>{f.neg ? "−" : "+"}{f.amount}</span> : null}
              </li>
            ))}
          </ul>
        )}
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
