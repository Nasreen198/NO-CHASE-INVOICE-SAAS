import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, SkeletonRows } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, download, pgTime, type AuditEvent, type TeamMember } from "../lib/api";

const PAGE = 100;
const selectClass = fieldClass;
/** Plain words for the recorded actions; the filter offers exactly these. */
const ACTION: Record<string, string> = {
  contact_phone_changed: "Contact phone number changed", invoice_created: "Draft invoice made", invoice_draft_updated: "Draft invoice changed", invoice_draft_discarded: "Draft invoice discarded", invoice_issued: "Invoice issued", invoice_voided: "Invoice voided",
  created: "Created", updated: "Changed", imported: "Imported", updated_by_import: "Changed by an import",
  payments_confirmed_up_to_date: "Payments confirmed up to date", overpayment_reviewed: "Overpayment reviewed",
  hold_added: "Put on hold", hold_released: "Hold released", promise_recorded: "Promise recorded", promise_replaced: "Promise replaced",
  promise_kept: "Promise kept", promise_broken: "Promise broken", reminder_paused: "Reminder paused for review", dispute_opened: "Dispute opened", dispute_resolved: "Dispute resolved", opted_out: "Contact opted out",
  billing_contact_changed: "Billing contact changed", draft_created: "Reminder draft prepared", draft_edited: "Draft edited", draft_discarded: "Draft discarded",
  draft_cancelled: "Draft replaced", reminder_approved: "Reminder approved", send_waiting: "Waiting to send", send_blocked: "Sending stopped by a check",
  reminder_sent: "Reminder sent (email or WhatsApp)", send_failed: "Sending failed", send_unknown: "Sending result unclear", reply_recorded: "Client reply recorded",
  task_done: "Task done", escalated_to_person: "Handed to a person", daily_job_ran: "Daily check ran", member_added: "Team member added",
  member_role_changed: "Role changed", member_removed: "Team member removed", cross_tenant_access_refused: "Access to another business refused",
  // the accounting tool (M11), so the Xero page can link to its syncs here
  books_synced: "Accounting sync", books_connected: "Accounting connected", books_connect_started: "Accounting sign-in started",
  books_connect_failed: "Accounting connection failed", books_disconnected: "Accounting disconnected",
  synced_in: "Added by an accounting sync", updated_by_sync: "Changed by an accounting sync",
  // WhatsApp (M13): what clients answered, what a person decided, opt-ins and opt-outs
  whatsapp_reply_received: "WhatsApp reply received", whatsapp_reply_proposed: "WhatsApp reply ready for review", whatsapp_reply_approved: "WhatsApp reply approved",
  whatsapp_reply_rejected: "WhatsApp reply rejected", whatsapp_reply_resolved: "WhatsApp reply resolved", whatsapp_follow_up_resumed: "Follow-up resumed after a WhatsApp reply",
  whatsapp_pause_incomplete: "WhatsApp pause could not cover every invoice", whatsapp_service_reply_sent: "Fixed reply sent on WhatsApp", whatsapp_service_reply_failed: "Fixed reply on WhatsApp failed",
  whatsapp_opt_in_recorded: "WhatsApp opt-in recorded", whatsapp_opted_out: "WhatsApp switched off for a contact", whatsapp_unreachable: "Contact is not on WhatsApp",
  remind_by_changed: "Reminder channel changed", whatsapp_delivery_failed: "WhatsApp could not deliver a reminder",
  // pushing approved payments to Xero (M12, D79)
  push_prepared: "Push to Xero prepared", push_approved: "Push to Xero approved", push_sent: "Payment recorded in Xero", push_blocked: "Push to Xero blocked",
  push_failed: "Push to Xero failed", push_cancelled: "Push to Xero cancelled", push_retried: "Push to Xero retried", push_marked_in_xero: "Marked as already in Xero",
  push_connect_started: "Push sign-in started", push_connected: "Push access set up", push_connect_failed: "Push access failed",
  push_disconnected: "Push access removed", push_settings_changed: "Push settings changed",
  // creating invoices made in NoChase in Xero (M14, D82)
  invoice_push_prepared: "Invoice prepared for Xero", invoice_push_approved: "Invoice approved for Xero", invoice_push_sent: "Invoice created in Xero", invoice_push_blocked: "Invoice not sent to Xero",
  invoice_push_failed: "Sending the invoice to Xero failed", invoice_push_unknown: "Sending to Xero unclear, checking", invoice_push_cancelled: "Sending the invoice cancelled", invoice_push_retried: "Sending the invoice retried",
  invoice_push_marked_in_xero: "Linked to the invoice in Xero", invoice_push_settings_changed: "Invoice sending settings changed",
};
const ENTITY: Record<string, string> = {
  invoice: "Invoice", customer: "Client", contact: "Contact", reminder: "Reminder", hold: "Hold", promise: "Promise", dispute: "Dispute",
  payment: "Payment", import: "Import", business: "Settings", membership: "Team", task: "Task", job: "Daily check", accounting: "Accounting", whatsapp_reply: "WhatsApp reply", accounting_push: "Push to Xero",
};
const label = (a: string) => ACTION[a] ?? a.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
/** Ids are left out of the details line. */
const HIDDEN = new Set(["invoice_id", "customer_id", "contact_id", "delivery_id", "provider_message_id", "reminder_id", "payment_id", "approved_by"]);
/** A short, readable line for the details (no raw JSON). */
function details(v: unknown): string {
  if (!v || typeof v !== "object") return "";
  return Object.entries(v as Record<string, unknown>)
    .filter(([k, x]) => x !== null && x !== undefined && x !== "" && !HIDDEN.has(k))
    .slice(0, 6)
    .map(([k, x]) => `${k.replaceAll("_", " ")}: ${Array.isArray(x) ? x.join(", ") : typeof x === "object" ? "…" : String(x)}`)
    .join(" · ");
}

interface Filters { action: string; actor: string; from: string; to: string }

/**
 * FR-20: who did what and when. Newest first; nobody can change or delete an entry. Filters: what happened, who, and
 * dates (the business's dates); a client or invoice page can link here with ?customer= or ?entity_id=. Admins export CSV.
 */
export function Audit() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const tz = me?.business?.time_zone;
  const [params] = useSearchParams();
  const customer = params.get("customer") ?? "";
  const entityId = params.get("entity_id") ?? "";
  // ?action= (a known action) opens the log already filtered, e.g. the accounting syncs from the Xero page
  const startAction = ACTION[params.get("action") ?? ""] ? params.get("action")! : "";
  const [f, setF] = useState<Filters>({ action: startAction, actor: "", from: "", to: "" });
  const [applied, setApplied] = useState(f);
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const when = (at: string) => {
    const o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" };
    try { return pgTime(at).toLocaleString(undefined, { ...o, timeZone: tz }); } catch { return pgTime(at).toLocaleString(undefined, o); }
  };
  const qs = useCallback((o: Filters) => {
    const p = new URLSearchParams();
    if (o.action) p.set("action", o.action);
    if (o.actor) p.set("actor", o.actor);
    if (o.from) p.set("from", o.from);
    if (o.to) p.set("to", o.to);
    if (customer) p.set("customer", customer);
    if (entityId) p.set("entity_id", entityId);
    return p.toString();
  }, [customer, entityId]);
  const load = useCallback(() => {
    setError(null); setLoading(true);
    api<{ events: AuditEvent[] }>(`/audit?${qs(applied)}&limit=${PAGE}&offset=${offset}`)
      .then((r) => setEvents(r.events)).catch((e) => setError(e instanceof Error ? e.message : "Could not load the activity log")).finally(() => setLoading(false));
  }, [applied, offset, qs]);
  useEffect(load, [load]);
  useEffect(() => { api<{ members: TeamMember[] }>("/team").then((r) => setTeam(r.members)).catch(() => setTeam([])); }, []);
  const apply = (e: FormEvent) => { e.preventDefault(); setOffset(0); setApplied(f); };
  const filtered = !!(applied.action || applied.actor || applied.from || applied.to || customer || entityId);

  return (
    <Panel>
      <PanelTitle aside="Entries can't be changed or deleted">Activity log</PanelTitle>
      {customer || entityId ? <p className="mb-2 text-[12px] text-muted">Showing one {customer ? "client" : "record"} only. <Link to="/settings/activity" className="text-accent2 underline">Show everything</Link></p> : null}
      <form onSubmit={apply} className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.2fr_1fr_1fr_auto_auto] lg:items-end">
        <Field label="What happened" htmlFor="au-a">
          <select id="au-a" className={selectClass} value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
            <option value="">Anything</option>
            {Object.entries(ACTION).sort((a, b) => a[1].localeCompare(b[1])).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Who" htmlFor="au-w">
          <select id="au-w" className={selectClass} value={f.actor} onChange={(e) => setF({ ...f, actor: e.target.value })}>
            <option value="">Anyone</option>
            {team.map((m) => <option key={m.user_id} value={m.user_id}>{m.email}</option>)}
          </select>
        </Field>
        <Field label="From" htmlFor="au-f"><Input id="au-f" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label="To" htmlFor="au-t"><Input id="au-t" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        <Button type="submit">Filter</Button>
        {isAdmin ? (
          <Button type="button" variant="ghost" onClick={() => download(`/audit/export.csv?${qs(applied)}`, "nochase-audit-log.csv").catch((e) => setError(e instanceof ApiError ? e.message : "Download failed"))}>
            Download CSV
          </Button>
        ) : null}
      </form>
      <p className="mb-2 text-[11px] text-dim">Dates and times are in the business's time zone{tz ? ` (${tz.replaceAll("_", " ")})` : ""}.</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!events && !error ? <SkeletonRows rows={6} label="Loading the activity log…" /> : null}
      {events && !events.length ? <EmptyState title={offset > 0 ? "No older entries" : filtered ? "Nothing recorded for this filter" : "Nothing recorded yet"} /> : null}
      {/* Phones: one card per entry (a table there squeezed "Who" to a letter per line; Nasreen, 2026-11-30) */}
      {events?.length ? (
        <ul className="flex flex-col md:hidden" aria-label="Activity log, newest first">
          {events.map((e) => (
            <li key={e.id} className="flex flex-col gap-0.5 border-t border-line py-2.5 text-[12.5px] first:border-t-0">
              <span className="flex flex-wrap items-baseline justify-between gap-x-3"><b className="font-semibold">{label(e.action)}</b><span className="text-[11px] tabular-nums text-muted">{when(e.at)}</span></span>
              <span className="text-[11.5px] text-dim">{ENTITY[e.entity] ?? e.entity} · <span className="text-muted">by</span> <span className="break-words text-ink">{e.actor_label}</span></span>
              <span className="break-words text-muted">{[e.reason, details(e.after)].filter(Boolean).join(" · ") || "–"}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {events?.length ? (
        <div className="hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label="Activity log table (scrolls sideways on small screens)">
          <table className="w-full min-w-[640px] text-left text-[12.5px]">
            <caption className="sr-only">Activity log, newest first</caption>
            <thead>
              <tr className="text-[11px] text-dim"><th scope="col" className="py-1.5 font-medium">When</th><th scope="col" className="py-1.5 font-medium">Who</th><th scope="col" className="py-1.5 font-medium">What</th><th scope="col" className="py-1.5 font-medium">Details</th></tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id} className="border-t border-line align-top transition-colors hover:bg-card/60">
                  <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-muted">{when(e.at)}</td>
                  <td className="min-w-[170px] max-w-[260px] break-words py-2 pr-3">{e.actor_label}</td>
                  <td className="py-2 pr-3"><b className="font-semibold">{label(e.action)}</b><span className="block text-[11px] text-dim">{ENTITY[e.entity] ?? e.entity}</span></td>
                  <td className="py-2 text-muted">{[e.reason, details(e.after)].filter(Boolean).join(" · ") || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {events && (offset > 0 || events.length === PAGE) ? (
        <div className="mt-3 flex items-center gap-2">
          <Button variant="ghost" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Newer</Button>
          <Button variant="ghost" disabled={events.length < PAGE || loading} onClick={() => setOffset(offset + PAGE)}>Older</Button>
          {loading ? <span role="status" className="text-[12px] text-muted">Loading…</span> : null}
        </div>
      ) : null}
    </Panel>
  );
}
