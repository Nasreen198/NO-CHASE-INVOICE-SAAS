import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, Ban, CheckCircle2, ChevronDown, CircleDollarSign, Clock3, FileCheck2,
  FilePlus2, Hand, Inbox, ListChecks, MailCheck, MessageSquare, PauseCircle, PlayCircle, RotateCcw, Scale, ShieldAlert, Undo2, Wallet,
} from "lucide-react";
import { EmptyState, ErrorState, LoadingNote, Panel, PanelTitle, Skeleton, SkeletonChart, SkeletonRows } from "../components/ui";
import { DailyCheckLine, TaskList, useRefresh } from "../components/Activity";
import { Spark, Wave, type WavePoint } from "../components/charts";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, draftStep, needsLink, REPLY_LABEL, type Activity, type ClientReply, type Draft, type PriorityClientRow } from "../lib/api";
import { formatMoney } from "../lib/money";
import type { WaItem } from "../components/WhatsApp";
import { ISO_CURRENCIES } from "../lib/currencies";
import { cn } from "../lib/cn";

interface Bucket { total_minor: string; invoices: number }
type BucketKey = "not_due" | "d1_30" | "d31_60" | "d61_90" | "d90_plus";
/** The four groups of Owed by age, as the Invoices page filters them (?age=); 60+ = 61–90 and 90+ together. */
export type AgeKey = "not_due" | "d1_30" | "d31_60" | "d60_plus";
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
/** 2026-12-09: the four queues of the follow-up workspace */
type WorkTile = "approvals" | "promises" | "replies" | "todo";
interface NewEmail { id: string; customer_id: string; customer_name: string; from_email: string; received_at: string }
type StatusGroup = "overdue" | "not_due" | "on_hold" | "paid" | "draft_void";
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
    weeks: Array<{ from: string; promised_minor: string; due_minor: string; items?: SoonItem[] }>; not_converted: string[] };
}
/** 2026-12-08: what makes up a week of "Expected" (a promise by its date, or an invoice by its due date), in its own currency. */
interface SoonItem { kind: "promise" | "due"; on: string; invoice_id: string; invoice_number: string; customer_name: string; currency: string; exponent: number; amount_minor: string; counted: boolean }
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
 * Dashboard, follow-up redesign (2026-12-09): the money (outstanding, collected, promised); the follow-up workspace
 * (approvals, promises, replies, to do); priority follow-ups; receivables health beside follow-up performance; recent
 * activity; the daily check line. The date range changes collected, the performance figures, cash in and activity;
 * money owed is always as of today. M8 (CHG-20): totals are converted into the home currency (approximate, daily rates)
 * with each currency's own amount under them; without usable rates it falls back to one currency at a time.
 */
export function Dashboard() {
  const { me } = useAuth();
  const home = me?.business?.home_currency ?? "USD";
  const canRemind = me?.membership?.role === "admin" || me?.membership?.role === "member";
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
  const [allNeeds, setAllNeeds] = useState(false);
  const [week, setWeek] = useState<number | null>(null);
  // the follow-up workspace (2026-12-09): which queue is open, new client emails, recorded replies, open tasks
  const [tile, setTile] = useState<WorkTile | null>(null);
  const [mail, setMail] = useState<NewEmail[] | null>(null);
  const [wa, setWa] = useState<WaItem[] | null>(null); // M13: WhatsApp replies waiting for a person
  const [responses, setResponses] = useState<ClientReply[] | null>(null);
  const [tasks, setTasks] = useState<number | null>(null);
  const [prFilter, setPrFilter] = useState<"all" | "draft" | "nodraft">("all");
  const [showExpected, setShowExpected] = useState(false);
  const wideTable = useWide("(min-width: 1024px)");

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
    for (const k of ["outstanding", "needs", "priority", "activity", "drafts", "responses", "wa"]) clear(k);
    api<Outstanding>("/dashboard/outstanding").then(setData).catch(fail("outstanding"));
    // A failure must never read as "nothing to do" (audit V3-04).
    api<NeedsYou>("/needs-you-today").then(setNeeds).catch(fail("needs"));
    api<{ clients: PriorityClientRow[] }>("/priority").then((r) => setPriority(r.clients)).catch(fail("priority"));
    api<Activity>("/dashboard/activity").then((x) => setActivity(x?.paid_after_reminder ? x : null)).catch(fail("activity"));
    api<{ open: Draft[] }>("/reminders").then((r) => setDrafts(Array.isArray(r?.open) ? r.open : [])).catch(fail("drafts"));
    // the workspace's Replies and To do: the same lists the bell, Replies page and task list read
    api<{ responses: ClientReply[] }>("/responses?limit=5").then((r) => setResponses(Array.isArray(r?.responses) ? r.responses : [])).catch(fail("responses"));
    api<{ tasks: unknown[] }>("/tasks").then((r) => setTasks(Array.isArray(r?.tasks) ? r.tasks.length : 0)).catch(() => setTasks(null));
    // new client emails: Admins and Members only, and only with a mailbox connected (an error just means none to show)
    if (canRemind) api<{ emails: NewEmail[] }>("/mail/new").then((r) => setMail(Array.isArray(r?.emails) ? r.emails : [])).catch(() => setMail([]));
    api<{ items: WaItem[] }>("/whatsapp/items").then((r) => setWa(Array.isArray(r?.items) ? r.items.filter((i) => i.status === "pending" || i.pause_active) : [])).catch(fail("wa"));
  }, [fail, canRemind]);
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
  // invoice counts come from the currencies that are in the total (converted ones, or the one currency shown)
  const countCurs = data ? (conv ? data.currencies.filter((c) => !conv.not_converted.includes(c.currency)) : data.currencies.filter((c) => c.currency === cur)) : [];
  const ageCount = (keys: BucketKey[]) => countCurs.reduce((n, c) => n + keys.reduce((m, k) => m + c.buckets[k].invoices, 0), 0);
  // 2026-12-08: the four groups of Owed by age; each opens the Invoices page filtered the same way (?age=)
  const tiles: Array<{ key: AgeKey; label: string; meaning: string; minor: bigint; count: number; color: string }> = [
    { key: "not_due", label: "Not due yet", meaning: "Due today or later", minor: ageMinor("not_due"), count: ageCount(["not_due"]), color: "var(--color-grey)" },
    { key: "d1_30", label: "1–30 days overdue", meaning: "The due date passed 1 to 30 days ago", minor: ageMinor("d1_30"), count: ageCount(["d1_30"]), color: "var(--color-c3)" },
    { key: "d31_60", label: "31–60 days overdue", meaning: "The due date passed 31 to 60 days ago", minor: ageMinor("d31_60"), count: ageCount(["d31_60"]), color: "var(--color-c4)" },
    { key: "d60_plus", label: "60+ days overdue", meaning: "The due date passed 61 days ago or more: the hardest to collect", minor: ageMinor("d61_90") + ageMinor("d90_plus"), count: ageCount(["d61_90", "d90_plus"]), color: "var(--color-c5)" },
  ];
  const share = (v: bigint) => { if (homeTotal <= 0n || v <= 0n) return "0%"; const x = Number((v * 1000n) / homeTotal) / 10; return x < 1 ? "under 1%" : `${Math.round(x)}%`; };
  const others = (data?.currencies ?? []).some((c) => c.currency !== home);
  const openInvoices = conv ? conv.invoices : homeRow?.invoices ?? 0;
  const ci = overview?.coming_in;
  // D76 (Nasreen, 2026-12-01): plain "ready to chase" belongs to "Who to remind next"; To do today keeps the rest
  const plainChase = (i: NeedsYou["items"][number]) => Boolean(i.chase?.allowed) && i.next_step.startsWith("Ready to chase");
  const todo = needs ? needs.items.filter((i) => !plainChase(i)) : [];
  const expectedMax = ci ? ci.weeks.reduce((m, w) => { const t = BigInt(w.promised_minor) + BigInt(w.due_minor); return t > m ? t : m; }, 0n) : 0n;
  const expectedTotal = ci ? ci.weeks.reduce((s, w) => s + BigInt(w.promised_minor) + BigInt(w.due_minor), 0n) : 0n;
  const ciMoney = (v: string | bigint) => `${ci?.approximate ? "≈ " : ""}${formatMoney(v.toString(), ci?.currency ?? home, ci?.exponent ?? 2)}`;
  const change = previousTotal !== null && previousTotal > 0n ? Number(((receivedTotal - previousTotal) * 1000n) / previousTotal) / 10 : null;
  const waiting = drafts ?? null; // every open reminder: an approved one still needs a person to press Send

  // ---- Follow-up workspace (2026-12-09): what waits for a person, in one place ----
  const isPromise = (i: NeedsYou["items"][number]) => /promis/i.test(`${i.next_step} ${i.status.label}`);
  const promiseTodo = todo.filter(isPromise);
  // an overpayment is also a task (with its amount and a Done button), so it is listed once
  const otherTodo = todo.filter((i) => !isPromise(i) && !(tasks !== null && i.next_step.startsWith("Review the overpayment")));
  const promisedWeek = (ci?.weeks[0]?.items ?? []).filter((i) => i.kind === "promise");
  const blockedCount = waiting?.filter((d) => d.status === "blocked").length ?? 0;
  const tiles2: Array<{ key: WorkTile; label: string; count: number | null; sub: string; icon: ReactNode }> = [
    { key: "approvals", label: "Approvals", count: waiting ? waiting.length : null, sub: blockedCount ? `${blockedCount} need fixing` : "to approve or send", icon: <MailCheck size={17} /> },
    { key: "promises", label: "Promises", count: needs ? promiseTodo.length : null, sub: ci ? `${promisedWeek.length} due this week` : "to follow up", icon: <Hand size={17} /> },
    { key: "replies", label: "Replies", count: canRemind ? (mail && (wa || errors.wa) ? mail.length + (wa?.length ?? 0) : null) : (responses ? responses.length : null), sub: canRemind ? (errors.wa ? "WhatsApp replies couldn't load" : wa?.length ? "emails and WhatsApp replies" : "new client emails") : "latest recorded", icon: <MessageSquare size={17} /> },
    { key: "todo", label: "To do", count: needs && tasks !== null ? otherTodo.length + tasks : needs ? otherTodo.length : null, sub: "checks, calls, tasks", icon: <ListChecks size={17} /> },
  ];
  // the tile you picked, else the first one with something in it
  const shownTile: WorkTile = tile ?? tiles2.find((t) => (t.count ?? 0) > 0)?.key ?? "approvals";
  const prRows = priority ?? [];
  const prShown = prRows.filter((c) => (prFilter === "draft" ? Boolean(c.draft_id) : prFilter === "nodraft" ? !c.draft_id : true));
  const longDay = (d: string) => (today && d === today ? "today" : short(d));

  return (
    <div className="flex flex-col gap-4">
      {/* the period, beside the greeting on laptops; money owed is always as of today */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1">
        <p className="num text-[12px] text-muted">
          {period ? <><b className="font-semibold text-ink">{short(period.from)} – {short(period.to)}</b> · money owed as of today</> : <span className="inline-block w-48"><Skeleton className="h-3" /></span>}
        </p>
        <RangeSwitch value={range} onChange={setRange} label="Date range" />
      </div>
      {!conv && figList.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 px-1">
          <span className="text-[11px] text-dim">Show amounts in</span>
          <CurrencyChips list={figList} value={cur} onChange={setFigCur} label="Currency for the key figures and cash in" />
        </div>
      ) : null}
      {convDown && (data?.currencies.length ?? 0) > 1 ? (
        <p className="-mt-2 px-1 text-[11px] text-dim">
          {convDown.reason === "stale_rates" ? `Exchange rates are out of date (last ${convDown.rates_as_of}), so`
            : convDown.reason === "home_not_listed" ? `The rates source has no rate for ${home}, so`
            : "Exchange rates aren't loaded yet, so"} totals are shown one currency at a time.
        </p>
      ) : null}

      {/* 1. the money: outstanding, collected, promised */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Link to="/invoices?status=open" aria-labelledby="owed-title owed-value owed-note"
          className="group flex min-h-[128px] flex-col rounded-[var(--radius-panel)] bg-side p-4 text-side-ink shadow-[0_14px_30px_-22px_rgba(10,16,32,0.9)] ring-1 ring-side-line transition-[box-shadow,transform] duration-150 hover:-translate-y-0.5 hover:ring-side-gold/60 sm:col-span-2 lg:col-span-1">
          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <h2 id="owed-title" className="flex items-center gap-2.5 text-[13.5px] font-semibold leading-tight text-side-ink"><span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-side-on text-side-gold"><Wallet size={16} /></span>Outstanding ({cur})</h2>
            <span className="whitespace-nowrap rounded-full bg-side-on px-2 py-0.5 text-[10.5px] font-semibold text-side-gold">Today</span>
          </span>
          {data ? (
            <p id="owed-value" className={cn("num mt-2 font-bold tracking-tight text-side-gold [overflow-wrap:anywhere]", fitSize(owedText))}>{owedText}</p>
          ) : errors.outstanding ? <p id="owed-value" className="mt-2 text-[20px] font-semibold text-side-gold">–</p> : <span id="owed-value" className="mt-2 block"><Skeleton className="h-6 w-32 opacity-40" /><LoadingNote /></span>}
          <p id="owed-note" className="mt-auto pt-1 text-[11.5px] text-side-muted">
            {!data ? errors.outstanding ?? "" : !hasInvoices ? "No invoices yet" : `${homeTotal > 0n ? `${Math.round(overdueShare * 100)}% overdue · ` : ""}${plural(openInvoices, "open invoice")}${approx ? ", converted" : ""}`}
          </p>
        </Link>
        <Kpi to="#cash-in-title" icon={<CircleDollarSign size={16} />} title="Collected" tone="ok" loading={!overview && !errors.overview} dim={switching}
          value={overview ? `${recApprox}${fmt(receivedTotal)}` : "–"}
          delta={overview && previousTotal !== null ? <Delta change={change} previous={previousTotal} fmtPrev={fmt(previousTotal)} days={period?.days ?? 0} /> : null}
          note={overview ? (hasReversal ? `${rangeWords}, after bounced payments` : rangeWords) : errors.overview ?? ""}
          spark={overview && receivedTotal > 0n ? spark : undefined} />
        {/* Promised: this week, and what's expected in the next four (opens below) */}
        <div className="flex min-h-[128px] flex-col rounded-[var(--radius-panel)] border border-edge bg-panel p-4">
          <span className="flex items-center justify-between gap-2">
            <Link to="/invoices?view=promised" className="flex min-w-0 items-center gap-2.5 rounded-md text-[13.5px] font-semibold leading-tight hover:text-accent2">
              <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-need text-accent2"><Hand size={16} /></span>Promised this week
            </Link>
          </span>
          {ci ? <span className={cn("num mt-2 font-bold tracking-tight [overflow-wrap:anywhere]", fitSize(ciMoney(ci.promised_this_week_minor)))}>{ciMoney(ci.promised_this_week_minor)}</span>
            : errors.overview ? <span className="mt-2 text-[20px] font-semibold">–</span> : <span className="mt-2 flex flex-col gap-2"><LoadingNote /><Skeleton className="h-6 w-28" /></span>}
          <span className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-1">
            <span className="text-[11.5px] text-muted">{ci ? (ci.promised_clients ? `${plural(ci.promised_clients, "client")}, next 7 days` : "None in the next 7 days") : errors.overview ?? ""}</span>
            {ci ? (
              <button type="button" aria-expanded={showExpected} aria-controls="expected-panel" onClick={() => setShowExpected(!showExpected)}
                className="inline-flex items-center gap-1 rounded-lg border border-edge px-2.5 py-1 text-[11.5px] font-semibold transition-colors hover:bg-card">
                Next 4 weeks <ChevronDown size={13} aria-hidden className={cn("transition-transform", showExpected && "rotate-180")} />
              </button>
            ) : null}
          </span>
        </div>
      </div>
      {showExpected && ci ? (
        <div id="expected-panel">
          <Panel>
            <PanelTitle aside={<span className="num">{ciMoney(expectedTotal)}</span>}>Expected, next 4 weeks</PanelTitle>
            <p className="-mt-2 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
              <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-accent" />promised</span>
              <span className="flex items-center gap-1"><span aria-hidden className="h-2 w-2 rounded-full bg-grey" />falling due</span>
            </p>
            <div className="grid gap-4 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
              <ul className="grid grid-cols-4 gap-2" aria-label="Money expected in the next four weeks">
                {ci.weeks.map((w, k) => {
                  const pr = BigInt(w.promised_minor), du = BigInt(w.due_minor), tot = pr + du;
                  const h = (v: bigint) => (expectedMax > 0n ? Math.max(v > 0n ? 3 : 0, Number((v * 84n) / expectedMax)) : 0);
                  const words = k === 0 ? "This week" : `From ${short(w.from)}`;
                  const tip = tot > 0n ? `${ciMoney(tot)}: ${ciMoney(pr)} promised, ${ciMoney(du)} falling due` : "Nothing expected";
                  return (
                    <li key={w.from} className="min-w-0">
                      <button type="button" aria-pressed={week === k} aria-controls="expected-items" title={tip} onClick={() => setWeek(week === k ? null : k)}
                        className={cn("flex w-full min-w-0 flex-col items-center gap-1 rounded-xl p-1 transition-colors hover:bg-card", week === k && "bg-card ring-1 ring-accent/60")}>
                        <span className="flex h-[88px] w-full max-w-[52px] flex-col justify-end gap-0.5 rounded-lg bg-track/50 p-0.5" aria-hidden>
                          <span className="block w-full rounded-md bg-accent transition-[height] duration-300" style={{ height: h(pr) }} />
                          <span className="block w-full rounded-md bg-grey transition-[height] duration-300" style={{ height: h(du) }} />
                        </span>
                        <span className="num w-full truncate text-center text-[11px] font-semibold">{tot > 0n ? ciMoney(tot) : "–"}</span>
                        <span className="text-[10.5px] text-dim">{words}</span>
                        <span className="sr-only">{words}: {tip}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div id="expected-items" className="text-[12px]">
                {week === null ? <p className="text-[11.5px] text-dim">Pick a week to see what's in it.</p> : (() => {
                  const w = ci.weeks[week]!;
                  const list = w.items ?? [];
                  return (
                    <>
                      <h3 className="mb-1 text-[12px] font-semibold">{week === 0 ? "This week" : `Week from ${short(w.from)}`} <span className="font-normal text-dim">({plural(list.length, "item")})</span></h3>
                      {list.length === 0 ? <p className="text-muted">Nothing that week.</p> : (
                        <ul>
                          {list.map((i) => (
                            <li key={`${i.kind}${i.invoice_id}${i.on}`} className="flex items-center gap-2 border-t border-line py-1.5 first:border-t-0">
                              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", i.kind === "promise" ? "bg-accent" : "bg-grey")} />
                              <Link to={`/invoices/${i.invoice_id}`} className="min-w-0 flex-1 truncate hover:text-accent2">
                                <b className="font-semibold">{i.customer_name}</b> <span className="text-muted">{i.invoice_number} · {i.kind === "promise" ? "promised for" : "due"} {short(i.on)}</span>
                              </Link>
                              <span className="num shrink-0 font-semibold">{formatMoney(i.amount_minor, i.currency, i.exponent)}{i.counted ? "" : <span className="font-normal text-dim"> (no rate: not in the total)</span>}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
            {ci.not_converted.length ? <p className="mt-2 text-[11px] text-dim">Not included (no exchange rate): {ci.not_converted.join(", ")}.</p> : null}
          </Panel>
        </div>
      ) : null}

      {/* 2. the follow-up workspace: the strongest block on the page */}
      <section aria-labelledby="work-title" className="rounded-[calc(var(--radius-panel)+4px)] bg-need p-3 shadow-[inset_0_0_0_1.5px_var(--color-need-line)] sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3">
          <h2 id="work-title" className="flex items-center gap-2.5 text-[18px] font-bold tracking-tight">
            <span aria-hidden className="grid h-9 w-9 place-items-center rounded-xl bg-accent text-on-accent"><Inbox size={17} /></span>Follow-up workspace
          </h2>
          {priority && priority.length ? (
            <a href="#priority-title" className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-[12.5px] font-semibold text-panel transition-opacity hover:opacity-90">
              {plural(priority.length, "priority follow-up")}<ArrowRight size={13} aria-hidden />
            </a>
          ) : null}
        </div>
        <div role="group" aria-label="Follow-up queues" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {tiles2.map((t) => {
            const on = shownTile === t.key;
            return (
              <button key={t.key} type="button" aria-pressed={on} aria-controls="work-list" onClick={() => setTile(t.key)}
                className={cn("flex min-h-[96px] flex-col items-start gap-1 rounded-[var(--radius-panel)] p-3.5 text-left transition-[background-color,box-shadow,transform] duration-150 hover:-translate-y-0.5",
                  on ? "bg-side text-side-ink shadow-[0_12px_26px_-18px_rgba(10,16,32,0.9)] ring-2 ring-accent" : "bg-panel text-ink shadow-[0_1px_0_var(--color-edge)] hover:shadow-[0_10px_22px_-18px_rgba(10,16,32,0.6)]")}>
                <span className="flex w-full items-center justify-between gap-2">
                  <span className={cn("flex items-center gap-2 text-[13px] font-semibold", on ? "text-side-ink" : "text-ink")}>
                    <span aria-hidden className={cn("grid h-8 w-8 place-items-center rounded-lg", on ? "bg-side-on text-side-gold" : "bg-need text-accent2")}>{t.icon}</span>{t.label}
                  </span>
                </span>
                {t.count === null ? <Skeleton className="mt-1 h-6 w-10" /> : <span className={cn("num text-[26px] font-bold leading-none", on ? "text-side-gold" : "text-ink")}>{t.count}</span>}
                <span className={cn("text-[11.5px]", on ? "text-side-muted" : "text-muted")}>{t.sub}</span>
              </button>
            );
          })}
        </div>
        <div id="work-list" className="mt-3 rounded-[var(--radius-panel)] bg-panel p-3.5 sm:p-4" aria-live="polite">
          {shownTile === "approvals" ? (
            errors.drafts ? <ErrorState message={`Couldn't load drafts: ${errors.drafts}`} onRetry={loadToday} />
              : !waiting ? <SkeletonRows rows={3} label="Loading drafts…" />
              : waiting.length === 0 ? <WorkEmpty text="No reminders waiting." />
              : (
                <>
                  <ul className="flex flex-col">
                    {waiting.slice(0, 6).map((d) => (
                      <li key={d.id} className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0">
                        <span aria-hidden className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", d.status === "blocked" ? "bg-accent/15 text-accent2" : "bg-card2 text-ink")}>
                          {d.status === "blocked" ? <ShieldAlert size={14} /> : <MailCheck size={14} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold">{d.customer_name}</span>
                          <span className="block truncate text-[11.5px] text-muted">{d.status === "draft" ? d.template_label : draftStep(d)}</span>
                        </span>
                        <Link to={`/approvals/${d.id}`} aria-label={`${d.status === "blocked" ? "Fix" : d.status === "draft" ? "Review" : "Open"} the reminder to ${d.customer_name}`} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-opacity hover:opacity-90", d.status === "blocked" ? "border border-edge hover:bg-card" : "bg-ink text-panel")}>
                          {d.status === "blocked" ? "Fix" : d.status === "draft" ? "Review" : "Open"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <WorkMore to="/approvals" text={waiting.length > 6 ? `All ${waiting.length} reminders` : "Open Approvals"} />
                </>
              )
          ) : shownTile === "promises" ? (
            errors.needs ? <ErrorState message={`Couldn't load this list: ${errors.needs}`} onRetry={loadToday} />
              : !needs ? <SkeletonRows rows={3} label="Loading promises…" />
              : promiseTodo.length === 0 && promisedWeek.length === 0 ? <WorkEmpty text="No promises need you." />
              : (
                <>
                  {promiseTodo.length ? (
                    <ul className="flex flex-col">
                      {promiseTodo.map((i) => <WorkItem key={i.id} who={i.customer_name} what={`${i.invoice_number} · ${i.status.label}`} to={`/invoices/${i.id}`} action={i.next_step} strong />)}
                    </ul>
                  ) : null}
                  {promisedWeek.length ? (
                    <>
                      <h3 className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-dim">Promised this week</h3>
                      <ul className="flex flex-col">
                        {promisedWeek.map((i) => <WorkItem key={`${i.invoice_id}${i.on}`} who={i.customer_name} what={`${i.invoice_number} · promised for ${short(i.on)}`} to={`/invoices/${i.invoice_id}`} amount={formatMoney(i.amount_minor, i.currency, i.exponent)} action="Open" />)}
                      </ul>
                    </>
                  ) : null}
                  <WorkMore to="/invoices?view=promised" text="Promised invoices" />
                </>
              )
          ) : shownTile === "replies" ? (
            <>
              {errors.wa ? <div className="mt-2"><ErrorState message={`Couldn't load WhatsApp replies: ${errors.wa}`} onRetry={loadToday} /></div> : null}
              {canRemind && wa?.length ? (
                <>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wide text-dim">WhatsApp replies for you to review</h3>
                  <ul className="mb-2 flex flex-col">
                    {wa.slice(0, 5).map((x) => <WorkItem key={x.id} who={x.customer_name}
                      what={x.kind === "promise" ? `Says they will pay${x.proposed_date ? ` by ${longDay(x.proposed_date)}` : ""}: approve or reject`
                        : x.kind === "more_time" ? `Asks for time${x.proposed_date ? ` until ${longDay(x.proposed_date)}` : ""}: accept or reject`
                        : x.kind === "query" ? "Has a query: reminders are paused until you resolve it"
                        : x.kind === "payment_report" ? `Says they paid: verify it${x.check_date ? ` (check date ${longDay(x.check_date)})` : ""}` : "Sent a message: check it"}
                      to="/replies" action="Review" strong />)}
                  </ul>
                </>
              ) : null}
              {canRemind ? (
                mail === null ? <SkeletonRows rows={2} label="Loading new client emails…" />
                  : mail.length === 0 ? <WorkEmpty text="No new client emails." />
                  : (
                    <ul className="flex flex-col">
                      {mail.slice(0, 5).map((m) => <WorkItem key={m.id} who={m.customer_name} what={`${m.from_email} · ${longDay(m.received_at.slice(0, 10))}`} to={`/clients/${m.customer_id}`} action="Read and record" strong />)}
                    </ul>
                  )
              ) : null}
              {errors.responses ? <div className="mt-2"><ErrorState message={`Couldn't load replies: ${errors.responses}`} onRetry={loadToday} /></div>
                : responses && responses.length ? (
                  <>
                    <h3 className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-dim">Recently recorded</h3>
                    <ul className="flex flex-col">
                      {responses.slice(0, 4).map((r) => <WorkItem key={r.id} who={r.customer_name} what={`${REPLY_LABEL[r.category] ?? r.category} · ${longDay(r.received_on)}`} to={`/clients/${r.customer_id}`} action="Open" />)}
                    </ul>
                  </>
                ) : null}
              <WorkMore to="/replies" text="All replies" />
            </>
          ) : (
            errors.needs ? <ErrorState message={`Couldn't load this list: ${errors.needs}`} onRetry={loadToday} />
              : !needs ? <SkeletonRows rows={3} label="Loading what needs you today…" />
              : (
                <>
                  {otherTodo.length === 0 && !tasks ? <WorkEmpty text={hasInvoices ? "You're all caught up." : "No invoices yet."} /> : null}
                  {otherTodo.length ? (
                    <ul id="needs-list" className="flex flex-col">
                      {(allNeeds ? otherTodo : otherTodo.slice(0, 6)).map((i) => <WorkItem key={i.id} who={i.customer_name} what={`${i.invoice_number} · ${i.status.label}`} to={needsLink(i, canRemind)} action={i.next_step} strong />)}
                    </ul>
                  ) : null}
                  {otherTodo.length > 6 ? (
                    <button type="button" aria-expanded={allNeeds} aria-controls="needs-list" onClick={() => setAllNeeds(!allNeeds)} className="mt-1 text-[12px] font-semibold text-accent2 underline">
                      {allNeeds ? "Show fewer" : `${otherTodo.length - 6} more`}
                    </button>
                  ) : null}
                  {/* tasks for a person: escalations and client questions (FR-19, FR-17) */}
                  <TaskList />
                </>
              )
          )}
        </div>
      </section>

      {/* 3. priority follow-ups: who to remind, in order, with why */}
      <Panel>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="priority-title" className="scroll-mt-24 text-[16px] font-bold tracking-tight">Priority follow-ups</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Show" className="flex gap-1 rounded-xl bg-card p-1">
              {([["all", "All", prRows.length], ["nodraft", "No reminder yet", prRows.filter((c) => !c.draft_id).length], ["draft", "Reminder waiting", prRows.filter((c) => c.draft_id).length]] as const).map(([k, words, n]) => (
                <button key={k} type="button" aria-pressed={prFilter === k} onClick={() => setPrFilter(k)}
                  className={cn("rounded-lg px-2.5 py-1 text-[12px] transition-colors", prFilter === k ? "bg-panel font-semibold text-ink shadow-sm" : "text-muted hover:text-ink")}>
                  {words} <span className="num text-dim">{n}</span>
                </button>
              ))}
            </div>
            <Link to="/priority" className="text-[12px] font-semibold text-accent2 underline">Priority Queue</Link>
          </div>
        </div>
        {errors.priority ? <ErrorState message={`Couldn't load the list: ${errors.priority}`} onRetry={loadToday} /> : null}
        {remindError ? <p role="alert" className="mb-2 text-[12px] font-semibold text-accent2">{remindError}</p> : null}
        {!priority && !errors.priority ? <SkeletonRows rows={4} label="Loading who to remind next…" /> : null}
        {priority && !prShown.length ? <EmptyState icon={<CheckCircle2 size={18} />} title={priority.length ? "Nothing in this view" : "Nobody needs a reminder right now"} /> : null}
        {prShown.length ? (
          wideTable ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[12.5px]">
                <thead><tr className="text-[11px] text-dim">
                  <th scope="col" className="py-2 pr-2 font-medium">#</th><th scope="col" className="py-2 pr-3 font-medium">Client</th><th scope="col" className="py-2 pr-3 text-right font-medium">Balance</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Late</th><th scope="col" className="py-2 pr-3 font-medium">Why now</th><th scope="col" className="py-2 text-right font-medium">Next step</th>
                </tr></thead>
                <tbody>
                  {prShown.slice(0, 10).map((c) => {
                    const p = prFacts(c);
                    return (
                      <tr key={c.customer_id} className="border-t border-line transition-colors hover:bg-raised">
                        <td className="py-2.5 pr-2"><span className="num grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold" style={{ background: lateColor(p.late), color: lateText(p.late) }}>{c.rank}</span></td>
                        <td className="py-2.5 pr-3"><Link to={`/clients/${c.customer_id}`} className="font-semibold hover:text-accent2">{c.customer_name}</Link><span className="block text-[11px] text-muted">{c.invoices.map((i) => i.number).join(", ")}</span></td>
                        <td className="num whitespace-nowrap py-2.5 pr-3 text-right font-semibold text-due">{p.totals}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-muted">{plural(p.late, "day")}</td>
                        <td className="py-2.5 pr-3 text-[12px] text-muted">{p.why}</td>
                        <td className="py-2.5 text-right"><PrAction c={c} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <ul className="flex flex-col">
              {prShown.slice(0, 10).map((c) => {
                const p = prFacts(c);
                return (
                  <li key={c.customer_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5 first:border-t-0">
                    <span className="num grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold" style={{ background: lateColor(p.late), color: lateText(p.late) }}>{c.rank}</span>
                    <Link to={`/clients/${c.customer_id}`} className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold">{c.customer_name}</span><span className="block truncate text-[11.5px] text-muted">{plural(p.late, "day")} late · {p.why}</span></Link>
                    <span className="num text-[13px] font-semibold text-due">{p.totals}</span>
                    <PrAction c={c} />
                  </li>
                );
              })}
            </ul>
          )
        ) : null}
        {prShown.length > 10 ? <Link to="/priority" className="mt-2 inline-block text-[12px] font-semibold text-accent2 underline">{prShown.length - 10} more in the Priority Queue</Link> : null}
      </Panel>

      {/* 4. receivables health, beside follow-up performance */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        {data && hasInvoices ? (
          <Panel>
            <div className="flex items-start justify-between gap-3">
              <h2 id="age-title" className="text-[16px] font-bold tracking-tight">Receivables health</h2>
              <p className="text-right">
                <b className="num block text-[19px] font-bold leading-tight">{owedText}</b>
                <span className="block text-[11px] text-dim">Total outstanding, {conv && others ? `in ${home} (converted)` : cur}</span>
              </p>
            </div>
            {homeTotal > 0n ? (
              <div className="mt-3 flex h-3.5 gap-px overflow-hidden rounded-full bg-track">
                {tiles.filter((t) => t.minor > 0n).map((t) => (
                  <Link key={t.key} to={`/invoices?age=${t.key}`} tabIndex={-1} aria-hidden title={`${t.label}: ${approx}${formatMoney(t.minor.toString(), cur, figExp)}, ${plural(t.count, "invoice")}`}
                    className="transition-opacity hover:opacity-75" style={{ width: `${Number((t.minor * 1000n) / homeTotal) / 10}%`, background: t.color }} />
                ))}
              </div>
            ) : null}
            <ul className="mt-3 flex flex-col gap-1" aria-labelledby="age-title">
              {tiles.map((t) => {
                const money = `${approx}${formatMoney(t.minor.toString(), cur, figExp)}`;
                return (
                  <li key={t.key}>
                    <Link to={`/invoices?age=${t.key}`} aria-describedby={`age-tip-${t.key}`}
                      className="group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-card">
                      <span className="flex items-center gap-2 text-[12.5px] font-semibold"><span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: t.color }} />{t.label}</span>
                      <span className="num text-right text-[13px] font-semibold">{money}</span>
                      <span className="col-span-2 pl-[18px] text-[11px] text-muted">{plural(t.count, "invoice")} · {share(t.minor)} of the total</span>
                      <span id={`age-tip-${t.key}`} role="tooltip"
                        className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 hidden w-60 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-[11.5px] leading-snug text-panel shadow-lg group-hover:block group-focus-visible:block">
                        {t.meaning}. Opens these invoices.
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {conv && others ? (
              <div className="mt-2 text-[11px] text-dim">
                <p>
                  ≈ Invoices in other currencies are converted at Exchange Rate API rates of {long(conv.rates_as_of)}.
                  {(() => { const left = [...new Set([...conv.not_converted, ...(recConv?.not_converted ?? [])])].sort(); return left.length ? ` Not converted (no rate), so not in these totals: ${left.join(", ")}.` : ""; })()}{" "}
                  {/^https:\/\//.test(conv.source_url) ? <a href={conv.source_url} target="_blank" rel="noreferrer" className="underline">About the rates</a> : null}
                </p>
                <ul className="mt-1.5 flex flex-wrap gap-1.5" aria-label="Outstanding in each currency">
                  {ownTotals.map((t) => <li key={t.currency} className="num rounded-md bg-card px-2 py-0.5 text-ink">{t.text}{t.converted ? "" : " (not converted)"}</li>)}
                </ul>
              </div>
            ) : !conv && (data?.currencies.length ?? 0) > 1 ? (
              <p className="mt-2 text-[11px] text-dim">{cur} only. Pick another currency above to see its figures.</p>
            ) : null}
          </Panel>
        ) : data && !hasInvoices ? <Panel><h2 className="text-[16px] font-bold tracking-tight">Receivables health</h2><EmptyState title="No invoices yet" /></Panel>
          : errors.outstanding ? <Panel><ErrorState message={`Couldn't load what's owed: ${errors.outstanding}`} onRetry={loadToday} /></Panel>
          : <Panel><Skeleton className="h-3 w-40" /><Skeleton className="mt-3 h-3 w-full rounded-full" /><div className="mt-3 flex flex-col gap-2">{[0, 1, 2, 3].map((k) => <Skeleton key={k} className="h-9 rounded-xl" />)}</div></Panel>}

        <Panel className={cn("transition-opacity", switching && "opacity-60")}>
          <h2 className="mb-3 text-[16px] font-bold tracking-tight">Follow-up performance <span className="text-[12px] font-normal text-dim">· {rangeWords}</span></h2>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat to="/approvals" title="Reminders accepted" value={recent ? String(recent.counts.reminders_sent) : null} note={rangeWords} error={errors.recent} />
            <Stat to="/replies" title="Client replies" value={recent ? String(recent.counts.replies) : null} note={rangeWords} error={errors.recent} />
            <Stat to={period ? `/payments?from=${period.from}&to=${period.to}` : "/payments"} title="Payments" value={recent ? String(recent.counts.payments) : null} note={rangeWords} error={errors.recent} />
            <Stat to="/invoices?view=overdue" title="Average days late" value={overview ? (overview.avg_days_late != null && overview.overdue_invoices ? plural(overview.avg_days_late, "day") : "–") : null}
              note={overview ? (overview.overdue_invoices ? plural(overview.overdue_invoices, "overdue invoice") : "Nothing overdue") : ""} error={errors.overview} />
          </div>
          <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="cash-in-title" className="scroll-mt-24 text-[13.5px] font-semibold">Cash in {overview ? <b className="num ml-1 text-[14px] font-bold text-ok">{recApprox}{fmt(receivedTotal)}</b> : null}{hasReversal ? <span className="text-[11.5px] font-normal text-muted"> after bounced payments</span> : null}</h3>
            {period ? <Link to={`/payments?from=${period.from}&to=${period.to}`} className="text-[12px] font-semibold text-accent2 underline">See payments</Link> : null}
          </div>
          {errors.overview ? <ErrorState message={`Couldn't load payments: ${errors.overview}`} onRetry={() => loadRange(range)} /> : null}
          {!overview && !errors.overview ? <><LoadingNote>Loading payments…</LoadingNote><SkeletonChart height={170} /></> : null}
          {overview ? (
            series.some((s) => s.had) ? (
              <>
                <Wave points={points} label={`${cur} collected, ${rangeWords}: ${fmt(receivedTotal)} in total`} />
                <details className="mt-1 text-[12px] text-muted">
                  <summary className="cursor-pointer select-none text-[11px] underline">As a list</summary>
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
            ) : <div className="grid h-[170px] place-items-center"><EmptyState icon={<CircleDollarSign size={18} />} title={`No payments, ${rangeWords}`} /></div>
          ) : null}
        </Panel>
      </div>

      {/* 5. recent activity */}
      <RecentActivity recent={recent} error={errors.recent} today={today} rangeWords={rangeWords} dim={switching} onRetry={() => loadRange(range)} />

      <DailyCheckLine activity={activity} />
    </div>
  );

  /** The reason and amounts for one priority row (from GET /priority; nothing worked out here but the totals). */
  function prFacts(c: PriorityClientRow) {
    const late = Math.max(0, ...c.invoices.map((i) => i.days_late));
    const totals = [...new Set(c.invoices.map((i) => i.currency))].map((cu) => {
      const inv = c.invoices.filter((i) => i.currency === cu);
      return formatMoney(sumMinor(inv.map((i) => i.balance_minor)).toString(), cu, inv[0]!.exponent);
    }).join(" + ");
    // the API's reason, without the amount and days it repeats (those have their own columns)
    const why = c.reason.split(" · ").filter((p) => !/ late|across \d+ invoice|^\S*\d[\d,.]*\S*$/.test(p)).join(" · ") || "Overdue";
    return { late, totals, why };
  }

  /** Remind (NoChase drafts the email; a person approves it) or Review the draft that's already waiting. */
  function PrAction({ c }: { c: PriorityClientRow }) {
    if (c.draft_id) return <Link to={`/approvals/${c.draft_id}`} aria-label={`Open the reminder for ${c.customer_name}`} className="inline-block min-w-[84px] rounded-lg border border-edge px-3 py-1.5 text-center text-[12px] font-semibold transition-colors hover:bg-card">Review</Link>;
    if (!canRemind) return null;
    return (
      <button type="button" disabled={reminding !== null} onClick={() => void remind(c.customer_id)} aria-label={reminding === c.customer_id ? `Drafting the reminder to ${c.customer_name}` : `Remind ${c.customer_name}`}
        className="min-w-[84px] rounded-lg bg-ink px-3 py-1.5 text-[12px] font-semibold text-panel transition-opacity hover:opacity-90 disabled:opacity-60">
        {reminding === c.customer_id ? "Drafting…" : "Remind"}
      </button>
    );
  }
}

/** One line in the workspace: who, what, and the one thing to do (opens the place to do it). */
function WorkItem({ who, what, to, action, amount, strong }: { who: string; what: string; to: string; action: string; amount?: string; strong?: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line py-2.5 first:border-t-0">
      <span className="min-w-[150px] flex-1"><span className="block truncate text-[13px] font-semibold">{who}</span><span className="block truncate text-[11.5px] text-muted">{what}</span></span>
      {amount ? <span className="num text-[12.5px] font-semibold">{amount}</span> : null}
      <Link to={to} className={cn("inline-flex max-w-full items-center gap-1 rounded-lg px-3 py-1.5 text-left text-[12px] font-semibold transition-colors", strong ? "border border-need-line bg-need hover:brightness-95" : "border border-edge hover:bg-card")}>
        {action}<ArrowRight size={12} aria-hidden className="shrink-0" />
      </Link>
    </li>
  );
}
function WorkEmpty({ text }: { text: string }) {
  return <p className="flex items-center gap-2.5 py-2 text-[13.5px] font-semibold"><CheckCircle2 size={19} className="shrink-0 text-ok" aria-hidden />{text}</p>;
}
function WorkMore({ to, text }: { to: string; text: string }) {
  return <Link to={to} className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-accent2 underline">{text}<ArrowRight size={12} aria-hidden /></Link>;
}
/** A small performance figure that opens its page. */
function Stat({ to, title, value, note, error }: { to: string; title: string; value: string | null; note: string; error?: string }) {
  return (
    <Link to={to} className="group flex flex-col rounded-xl border border-edge bg-raised px-3 py-2.5 transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-accent/60">
      <span className="text-[12px] font-semibold text-muted group-hover:text-ink">{title}</span>
      {value === null ? (error ? <span className="mt-1 text-[18px] font-bold">–</span> : <Skeleton className="mt-1.5 h-5 w-12" />) : <span className="num mt-0.5 text-[20px] font-bold leading-tight">{value}</span>}
      <span className="mt-0.5 text-[11px] text-dim">{error ?? note}</span>
    </Link>
  );
}

/** True while the media query matches (the priority list is a table on wider screens, a list on phones). */
function useWide(query: string) {
  const get = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : true;
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const fn = () => setOn(mq.matches);
    fn(); mq.addEventListener?.("change", fn);
    return () => mq.removeEventListener?.("change", fn);
  }, [query]);
  return on;
}

/** Amounts are never cut off: long ones get a smaller size (Nasreen, 2026-12-01). */
const fitSize = (v: string) => (v.length > 16 ? "text-[15px] xl:text-[17px] leading-tight" : v.length > 12 ? "text-[17px] xl:text-[20px] leading-tight"
  : v.length > 9 ? "text-[20px] xl:text-[23px] leading-tight" : "text-[24px] xl:text-[28px] leading-tight");

/** One key figure (dashboard v2), as a link to its page (D77). Keeps its height while loading. */
function Kpi({ to, icon, title, value, note, tone, loading, dim, delta, spark }: { to: string; icon: ReactNode; title: string; value: string; note: string; tone?: "ok"; loading?: boolean; dim?: boolean; delta?: ReactNode; spark?: number[] }) {
  // "#id": a card further down this page (scrolled to and focused); anything else is a page
  const jump = to.startsWith("#") ? (e: { preventDefault: () => void }) => {
    const el = document.getElementById(to.slice(1));
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  } : undefined;
  return (
    <Link to={to} onClick={jump} className={cn("group flex min-h-[132px] flex-col rounded-[var(--radius-panel)] border border-edge bg-panel p-4 transition-[border-color,box-shadow,opacity,transform] duration-150 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-[0_12px_24px_-18px_rgba(10,16,32,0.6)]", dim && "opacity-60")}>
      <span className="flex items-start justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2.5 text-[13.5px] font-semibold leading-tight text-ink"><span aria-hidden className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", tone === "ok" ? "bg-ok/12 text-ok" : "bg-need text-accent2")}>{icon}</span>{title}</span>
        <ArrowUpRight size={14} aria-hidden className="mt-0.5 shrink-0 text-dim opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      </span>
      {loading ? (
        <span className="mt-2 flex flex-col gap-2"><LoadingNote>{`Loading ${title.toLowerCase()}…`}</LoadingNote><Skeleton className="h-6 w-28" /><Skeleton className="h-2.5 w-20" /></span>
      ) : (
        <>
          <span className={cn("num mt-2 font-bold tracking-tight [overflow-wrap:anywhere]", fitSize(value), tone === "ok" && "text-ok")}>{value}</span>
          {delta}
          <span className="mt-auto flex items-end justify-between gap-2 pt-0.5">
            <span className="text-[11.5px] leading-snug text-muted">{note}</span>
            {spark ? <Spark values={spark} color="var(--color-teal)" small /> : null}
          </span>
        </>
      )}
    </Link>
  );
}

/** The period buttons: one setting for every figure that covers time. */
function RangeSwitch({ value, onChange, label }: { value: RangeKey; onChange: (k: RangeKey) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="grid shrink-0 grid-cols-5 gap-0.5 rounded-xl border border-edge bg-panel p-1 text-[12px] max-sm:w-full sm:flex">
      {RANGES.map(([k, words]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)}
          className={cn("min-h-8 rounded-[10px] px-1 py-1 leading-tight transition-colors sm:px-3", value === k ? "bg-ink font-semibold text-panel" : "text-muted hover:bg-card2 hover:text-ink")}>{words}</button>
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
      <PanelTitle aside={<Link to="/settings/activity" className="text-accent2 underline">Activity log</Link>}>Recent activity</PanelTitle>
      {error ? <ErrorState message={`Couldn't load recent activity: ${error}`} onRetry={onRetry} />
        : !feed ? <SkeletonRows rows={4} label="Loading recent activity…" />
        : feed.length === 0 ? <EmptyState icon={<Clock3 size={18} />} title={`Nothing happened, ${rangeWords}`} />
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
