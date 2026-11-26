import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, pgTime, ApiError, download, type AuditEvent } from "../lib/api";

const PAGE = 100;
/** Plain words for the recorded actions (unknown ones are shown as they are, with underscores as spaces). */
const ACTION: Record<string, string> = {
  created: "Created", updated: "Changed", imported: "Imported", updated_by_import: "Changed by an import",
  payments_confirmed_up_to_date: "Payments confirmed up to date", overpayment_reviewed: "Overpayment reviewed",
  hold_added: "Put on hold", hold_released: "Hold released", promise_recorded: "Promise recorded", promise_replaced: "Promise replaced",
  promise_kept: "Promise kept", dispute_opened: "Dispute opened", dispute_resolved: "Dispute resolved", opted_out: "Contact opted out",
  billing_contact_changed: "Billing contact changed", draft_edited: "Draft edited", draft_discarded: "Draft discarded", draft_cancelled: "Draft replaced",
  reminder_approved: "Reminder approved", send_waiting: "Waiting to send", send_blocked: "Sending stopped by a check", reminder_sent: "Email sent",
  send_failed: "Sending failed", send_unknown: "Sending result unclear", reply_recorded: "Client reply recorded", task_done: "Task done",
  escalated_to_person: "Handed to a person", daily_job_ran: "Daily job ran", member_added: "Team member added", member_role_changed: "Role changed",
  member_removed: "Team member removed", cross_tenant_access_refused: "Access to another business refused",
};
const label = (a: string) => ACTION[a] ?? a.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
const when = (at: string) => pgTime(at).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
/** A short, readable line for the "after" details (no raw JSON on screen). */
function details(v: unknown): string {
  if (!v || typeof v !== "object") return "";
  return Object.entries(v as Record<string, unknown>)
    .filter(([, x]) => x !== null && x !== undefined && x !== "")
    .slice(0, 6)
    .map(([k, x]) => `${k.replaceAll("_", " ")}: ${Array.isArray(x) ? x.join(", ") : typeof x === "object" ? "…" : String(x)}`)
    .join(" · ");
}

/** FR-20: who did what and when. Newest first; nobody can change or delete an entry. Admins can export it as CSV. */
export function Audit() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [f, setF] = useState({ action: "", from: "", to: "" });
  const [applied, setApplied] = useState(f);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const qs = (o: typeof f, extra = "") => {
    const p = new URLSearchParams();
    if (o.action) p.set("action", o.action.trim().replaceAll(" ", "_"));
    if (o.from) p.set("from", o.from);
    if (o.to) p.set("to", o.to);
    return `${p.toString()}${extra}`;
  };
  const load = useCallback(() => {
    setError(null);
    api<{ events: AuditEvent[] }>(`/audit?${qs(applied, `&limit=${PAGE}&offset=${offset}`)}`).then((r) => setEvents(r.events)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the audit log"));
  }, [applied, offset]);
  useEffect(load, [load]);
  const apply = (e: FormEvent) => { e.preventDefault(); setOffset(0); setApplied(f); };

  return (
    <Panel>
      <PanelTitle aside="Entries can't be changed or deleted">Audit log</PanelTitle>
      <form onSubmit={apply} className="mb-3 grid gap-3 sm:grid-cols-[1.4fr_1fr_1fr_auto_auto] sm:items-end">
        <Field label="What happened (contains)" htmlFor="au-a"><Input id="au-a" placeholder="e.g. sent, reply, hold" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} /></Field>
        <Field label="From" htmlFor="au-f"><Input id="au-f" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" htmlFor="au-t"><Input id="au-t" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Button type="submit">Filter</Button>
        {isAdmin ? (
          <Button type="button" variant="ghost" onClick={() => download(`/audit/export.csv?${qs(applied)}`, "nochase-audit-log.csv").catch((e) => setError(e instanceof ApiError ? e.message : "Download failed"))}>
            Download CSV
          </Button>
        ) : null}
      </form>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!events && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
      {events && !events.length ? <p className="text-[12.5px] text-muted">Nothing recorded{applied.action || applied.from || applied.to ? " for this filter" : " yet"}.</p> : null}
      {events?.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[12.5px]">
            <caption className="sr-only">Audit log, newest first</caption>
            <thead>
              <tr className="text-[11px] text-dim"><th scope="col" className="py-1.5 font-medium">When</th><th scope="col" className="py-1.5 font-medium">Who</th><th scope="col" className="py-1.5 font-medium">What</th><th scope="col" className="py-1.5 font-medium">Details</th></tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t border-line align-top">
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-muted">{when(e.at)}</td>
                  <td className="max-w-[180px] truncate py-2 pr-3" title={e.actor_label}>{e.actor_label}</td>
                  <td className="py-2 pr-3"><b className="font-semibold">{label(e.action)}</b><span className="block text-[11px] text-dim">{e.entity}</span></td>
                  <td className="py-2 text-muted">{[e.reason, details(e.after)].filter(Boolean).join(" · ") || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {events && (offset > 0 || events.length === PAGE) ? (
        <div className="mt-3 flex gap-2">
          <Button variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</Button>
          <Button variant="ghost" disabled={events.length < PAGE} onClick={() => setOffset(offset + PAGE)}>Older</Button>
        </div>
      ) : null}
    </Panel>
  );
}
