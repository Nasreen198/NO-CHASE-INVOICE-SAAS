import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, ErrorNote, Input, Panel } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, pgTime, ApiError, type Activity, type DailySummary, type Task } from "../lib/api";

const when = (at: string) => pgTime(at).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The daily job's result in one line (it prepares drafts only; it never sends). */
export function summaryLine(s: Partial<DailySummary>): string {
  const parts = [
    `${plural(s.drafted ?? 0, "draft")} prepared`,
    s.escalated ? `${plural(s.escalated, "client")} handed to a person` : null,
    s.skipped_open ? `${s.skipped_open} already had a reminder waiting` : null,
    s.failed ? `${s.failed} failed` : null,
    s.payments_stale ? "payment data is out of date, so nothing was ready to chase" : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** FR-21 / D39: what happened this week, plus the daily job (FR-19) with "Run now" for Admins. */
export function ActivityRow() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [a, setA] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ran, setRan] = useState<string | null>(null);
  const load = useCallback(() => {
    // An unexpected answer shows as "couldn't load", never as a broken page.
    api<Activity>("/dashboard/activity").then((x) => (x?.week && x.paid_after_reminder ? setA(x) : setError("Unexpected answer from the server"))).catch((e) => setError(e instanceof Error ? e.message : "Could not load"));
  }, []);
  useEffect(load, [load]);

  async function runNow() {
    setBusy(true); setError(null); setRan(null);
    try {
      const s = await api<DailySummary>("/jobs/daily/run", { method: "POST", body: {} });
      setRan(summaryLine(s));
      load();
      window.dispatchEvent(new Event("nochase:refresh"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not run the daily job");
    } finally {
      setBusy(false);
    }
  }

  const note = (v: string) => (a ? v : error ?? "Loading…");
  const p = a?.paid_after_reminder;
  return (
    <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      <Card title="Reminders this week" value={a ? String(a.week.sent) : "–"}
        note={note(a ? (a.week.blocked ? `sent · ${a.week.blocked} stopped by a check` : "sent in the last 7 days") : "")} />
      <Card title="Paid after a reminder" value={p ? (p.reminded ? `${p.paid} of ${p.reminded}` : "–") : "–"}
        note={note(p?.reminded ? "invoices reminded in the last 30 days, now paid" : "No reminders sent in the last 30 days")} />
      <Card title="Client replies" value={a ? String(a.week.replies) : "–"}
        note={note(a ? (a.open_tasks ? `this week · ${plural(a.open_tasks, "task")} waiting for a person` : "recorded this week") : "")}
        link={<Link to="/replies" className="text-accent2 underline">Replies</Link>} />
      <Panel className="px-4 py-3.5">
        <p className="text-[11px] text-dim">Daily job</p>
        <p className="mt-1 text-[12.5px] text-ink">{a?.last_daily_run ? <>Last run {when(a.last_daily_run.started_at)}{a.last_daily_run.trigger === "manual" ? " (by a person)" : ""}</> : a ? "Hasn't run yet" : "–"}</p>
        {a?.last_daily_run ? <p className="mt-0.5 text-[11px] text-muted">{summaryLine(a.last_daily_run.summary)}</p> : <p className="mt-0.5 text-[11px] text-muted">Runs every morning. Prepares drafts; never sends.</p>}
        {isAdmin ? <Button variant="ghost" className="mt-2 px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => void runNow()}>{busy ? "Running…" : "Run it now"}</Button> : null}
        {ran ? <p role="status" className="mt-1.5 text-[11px] text-ok">Done: {ran}.</p> : null}
        {error && a ? <p role="alert" className="mt-1.5 text-[11px] font-semibold text-accent2">{error}</p> : null}
      </Panel>
    </div>
  );
}

function Card({ title, value, note, link }: { title: string; value: string; note: string; link?: React.ReactNode }) {
  return (
    <Panel className="px-4 py-3.5">
      <p className="flex justify-between text-[11px] text-dim"><span>{title}</span>{link ? <span>{link}</span> : null}</p>
      <p className="mt-1 text-[22px] font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[11px] text-muted">{note}</p>
    </Panel>
  );
}

const TASK_LABEL: Record<string, string> = { needs_person: "Call or email them yourself", answer_reply: "Answer the client" };

/** Tasks for a person (escalations after 3 unanswered reminders, client questions). Closing one needs a short note. */
export function TaskList() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const load = useCallback(() => {
    api<{ tasks: Task[] }>("/tasks").then((r) => setTasks(Array.isArray(r?.tasks) ? r.tasks : [])).catch((e) => setError(e instanceof Error ? e.message : "Could not load tasks"));
  }, []);
  useEffect(() => {
    load();
    window.addEventListener("nochase:refresh", load);
    return () => window.removeEventListener("nochase:refresh", load);
  }, [load]);

  async function done(e: FormEvent, id: string) {
    e.preventDefault();
    setError(null);
    try {
      await api(`/tasks/${id}/done`, { method: "POST", body: { note } });
      setClosing(null); setNote(""); load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save");
    }
  }

  if (error && !tasks) return <p role="alert" className="mt-2 text-[12px] font-semibold text-accent2">Couldn't load tasks: {error}</p>;
  if (!tasks?.length) return null;
  return (
    <div className="mt-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-accent2">For a person ({tasks.length})</p>
      <ul className="text-[12px]">
        {tasks.map((t) => (
          <li key={t.id} className="border-t border-need-line py-2">
            <div className="flex justify-between gap-3">
              <span className="min-w-0"><b>{t.customer_name ?? t.invoice_number ?? "Task"}</b> <span className="text-muted">{t.note?.split("\n")[0]}</span></span>
              {canWrite && closing !== t.id ? <button type="button" className="shrink-0 font-semibold text-accent2 underline" onClick={() => { setClosing(t.id); setNote(""); }}>Done</button> : null}
            </div>
            <span className="text-[11px] font-semibold text-accent2">{TASK_LABEL[t.kind] ?? "Follow up"}</span>
            {closing === t.id ? (
              <form onSubmit={(e) => void done(e, t.id)} className="mt-1.5 flex flex-wrap gap-2">
                <label className="sr-only" htmlFor={`tn-${t.id}`}>What did you do?</label>
                <Input id={`tn-${t.id}`} className="min-w-0 flex-1 py-1.5" placeholder="What did you do? e.g. Called, paying Friday" required minLength={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
                <Button type="submit" variant="accent" className="px-2.5 py-1.5 text-xs">Save</Button>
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
