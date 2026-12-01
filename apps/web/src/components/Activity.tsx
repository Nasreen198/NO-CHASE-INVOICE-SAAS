import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { Button, ErrorNote, Input, Panel } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, gmailSearchUrl, pgTime, ApiError, type Activity, type DailySummary, type Task } from "../lib/api";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Tells the dashboard, the sidebar counts and the task list that something changed (after a job run, a reply, a task). */
export const refreshAll = () => window.dispatchEvent(new Event("nochase:refresh"));
/** Listens for refreshAll(). */
export function useRefresh(fn: () => void) {
  useEffect(() => {
    window.addEventListener("nochase:refresh", fn);
    return () => window.removeEventListener("nochase:refresh", fn);
  }, [fn]);
}

/** The daily job's result in one line, in plain words (it prepares drafts only; it never sends). */
export function summaryLine(s: Partial<DailySummary>): string {
  const parts = [
    `${plural(s.drafted ?? 0, "reminder draft")} prepared for approval`,
    s.escalated ? `${plural(s.escalated, "client")} to call or email yourself` : null,
    s.skipped_open ? `${plural(s.skipped_open, "client")} already had a reminder waiting` : null,
    s.failed ? `${s.failed} couldn't be prepared` : null,
    s.payments_stale ? "payments aren't up to date, so nothing was ready to chase" : null,
    s.continuing ? `still working through ${s.ready_clients ?? "the"} clients in the background (about a minute per 10)` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** FR-21 / D39: the last 7 days, plus the daily job (FR-19) with "Run it now" for Admins. */
export function ActivityRow() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const tz = me?.business?.time_zone;
  const when = (at: string) => {
    const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" };
    try { return pgTime(at).toLocaleString(undefined, { ...opts, timeZone: tz }); } catch { return pgTime(at).toLocaleString(undefined, opts); }
  };
  const [a, setA] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ran, setRan] = useState<string | null>(null);
  const load = useCallback(() => {
    // An unexpected answer shows as "couldn't load", never as a broken page.
    api<Activity>("/dashboard/activity").then((x) => (x?.week && x.paid_after_reminder ? setA(x) : setError("Unexpected answer from the server"))).catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  useEffect(load, [load]);
  useRefresh(load);

  async function runNow() {
    setBusy(true); setError(null); setRan(null);
    try {
      const s = await api<DailySummary>("/jobs/daily/run", { method: "POST", body: {} });
      setRan(summaryLine(s));
      refreshAll();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not run the daily job");
    } finally {
      setBusy(false);
    }
  }

  const note = (v: string) => (a ? v : error ?? "Loading…");
  const p = a?.paid_after_reminder;
  const latest = a?.latest_reply ?? null;
  const gmail = latest ? gmailSearchUrl(latest.contact_email, latest.invoice_numbers, me?.business?.reply_to_email) : null;
  return (
    <div className="grid grid-cols-1 gap-2.5 min-[520px]:grid-cols-2 lg:grid-cols-4">
      <Card title="Reminders sent (last 7 days)" value={a ? String(a.week.sent) : "–"}
        note={note(a ? (a.week.blocked ? `${a.week.blocked} more stopped by the final check` : "emails sent after approval") : "")} />
      <Card title="Paid after a reminder" value={p ? (p.reminded ? `${p.paid} of ${p.reminded}` : "–") : "–"}
        note={note(p?.reminded ? "invoices reminded in the last 30 days, now paid" : "No reminders sent in the last 30 days")} />
      <Panel className="px-4 py-3.5">
        <p className="flex justify-between gap-2 text-[13.5px] font-semibold text-ink"><span className="flex items-center gap-1.5"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />Client replies (last 7 days)</span><Link to="/replies" className="text-accent2 underline">Replies</Link></p>
        <p className="mt-1 text-[22px] font-semibold tracking-tight">{a ? String(a.week.replies) : "–"}</p>
        <p className="mt-0.5 text-[11px] text-muted">{note(a ? (a.open_tasks ? `${plural(a.open_tasks, "task")} waiting for a person` : "recorded in NoChase") : "")}</p>
        {/* D39 / D43: open the latest client's emails in Gmail */}
        {gmail && latest ? (
          <a href={gmail} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[11.5px] text-accent2 underline">
            Open {latest.customer_name} in Gmail <ExternalLink size={11} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
      </Panel>
      <Panel className="px-4 py-3.5">
        <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />Daily check</p>
        <p className="mt-1 text-[12.5px] text-ink">{a?.last_daily_run ? <>Last run {when(a.last_daily_run.started_at)}{a.last_daily_run.trigger === "manual" ? " (by a person)" : ""}</> : a ? "Hasn't run yet" : "–"}</p>
        {a?.last_daily_run ? <p className="mt-0.5 text-[11px] text-muted">{summaryLine(a.last_daily_run.summary)}</p> : <p className="mt-0.5 text-[11px] text-muted">Runs every morning. Prepares reminder drafts; never sends.</p>}
        {isAdmin ? <Button variant="ghost" className="mt-2 px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => void runNow()}>{busy ? "Running…" : "Run it now"}</Button> : null}
        <div aria-live="polite">{ran ? <p className="mt-1.5 text-[11px] text-ok">Done: {ran}.</p> : null}</div>
        {error && a ? <p role="alert" className="mt-1.5 text-[11px] font-semibold text-accent2">{error}</p> : null}
      </Panel>
    </div>
  );
}

function Card({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <Panel className="px-4 py-3.5">
      <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />{title}</p>
      <p className="mt-1 text-[22px] font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted">{note}</p>
    </Panel>
  );
}

const TASK_LABEL: Record<string, string> = { needs_person: "Call or email them yourself", answer_reply: "Answer the client" };

/** Tasks for a person (escalations after unanswered reminders, client questions). Closing one needs a short note. */
export function TaskList() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<{ tasks: Task[] }>("/tasks").then((r) => setTasks(Array.isArray(r?.tasks) ? r.tasks : [])).catch((e) => setError(e instanceof Error ? e.message : "Could not load tasks"));
  }, []);
  useEffect(load, [load]);
  useRefresh(load);

  async function done(e: FormEvent, id: string) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await api(`/tasks/${id}/done`, { method: "POST", body: { note } });
      setClosing(null); setNote(""); refreshAll();
    } catch (err) {
      // Already closed (e.g. by a colleague or a second click): just refresh.
      if (err instanceof ApiError && err.status === 404) { setClosing(null); refreshAll(); } else setError(err instanceof ApiError ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  if (error && !tasks) return <p role="alert" className="mt-2 text-[12px] font-semibold text-accent2">Couldn't load tasks: {error}</p>;
  if (!tasks?.length) return null;
  return (
    <div className="mt-3">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-accent2">For a person ({tasks.length})</h3>
      <ul className="text-[12px]">
        {tasks.map((t) => (
          <li key={t.id} className="border-t border-need-line py-2">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0"><b>{t.customer_name ?? t.invoice_number ?? "Task"}</b> <span className="text-muted">{t.note?.split("\n")[0]}</span></span>
              {canWrite && closing !== t.id ? (
                <Button variant="ghost" className="shrink-0 px-2.5 py-1 text-xs" onClick={() => { setClosing(t.id); setNote(""); }} aria-label={`Mark done: ${t.customer_name ?? "task"}`}>Done</Button>
              ) : null}
            </div>
            <span className="text-[11px] font-semibold text-accent2">{TASK_LABEL[t.kind] ?? "Follow up"}</span>
            {closing === t.id ? (
              <form onSubmit={(e) => void done(e, t.id)} className="mt-1.5 flex flex-wrap gap-2">
                <label className="sr-only" htmlFor={`tn-${t.id}`}>What did you do?</label>
                <Input autoFocus id={`tn-${t.id}`} className="min-w-0 flex-1 py-1.5" placeholder="What did you do? e.g. Called, paying Friday" required minLength={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" variant="accent" className="px-2.5 py-1.5 text-xs" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
                <Button type="button" variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => setClosing(null)}>Cancel</Button>
              </form>
            ) : null}
          </li>
        ))}
      </ul>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

/**
 * Dashboard v2 (Nasreen, 2026-12-01): the daily check as one quiet line instead of a box: when it last ran, what it
 * did, and "Run it now" for Admins. It prepares drafts only; it never sends.
 */
export function DailyCheckLine({ activity }: { activity: Activity | null }) {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const tz = me?.business?.time_zone;
  const [busy, setBusy] = useState(false);
  const [ran, setRan] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const when = (at: string) => {
    const opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" };
    try { return pgTime(at).toLocaleString(undefined, { ...opts, timeZone: tz }); } catch { return pgTime(at).toLocaleString(undefined, opts); }
  };
  async function runNow() {
    setBusy(true); setError(null); setRan(null);
    try { const s = await api<DailySummary>("/jobs/daily/run", { method: "POST", body: {} }); setRan(summaryLine(s)); refreshAll(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not run the daily check"); }
    finally { setBusy(false); }
  }
  const last = activity?.last_daily_run;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11.5px] text-muted">
      <span>
        <b className="font-semibold text-ink">Daily check</b>{" "}
        {last ? <>ran {when(last.started_at)}{last.trigger === "manual" ? " (by a person)" : ""}: {summaryLine(last.summary)}</> : activity ? "hasn't run yet. It runs every morning and prepares reminder drafts; it never sends." : "…"}
      </span>
      {isAdmin ? <button type="button" disabled={busy} onClick={() => void runNow()} className="font-semibold text-accent2 underline disabled:opacity-60">{busy ? "Running…" : "Run it now"}</button> : null}
      <span aria-live="polite">{ran ? <span className="text-ok">Done: {ran}.</span> : null}</span>
      {error ? <span role="alert" className="font-semibold text-accent2">{error}</span> : null}
    </div>
  );
}
