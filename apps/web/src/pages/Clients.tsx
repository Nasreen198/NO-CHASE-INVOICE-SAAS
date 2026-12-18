import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Mail, MessageSquare, Users } from "lucide-react";
import { Button, EmptyState, ErrorNote, Field, Input, Panel, PanelTitle, Pill, SkeletonRows, PageSkeleton } from "../components/ui";
import { ReplyForm, ReplyNotice } from "../components/ReplyForm";
import { ClientEmails } from "../components/Mailbox";
import { WhatsAppContact } from "../components/WhatsApp";
import { refreshAll } from "../components/Activity";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime, REPLY_LABEL, type Evaluated, type ReplyAction, type ReplyCategory } from "../lib/api";
import { formatMoney } from "../lib/money";
import { reminderStatusLabel } from "../lib/reminder-status";
import { StatusPill } from "./Invoices";

interface Owed { currency: string; exponent: number; balance_minor: string; invoices: number }
interface ClientRow {
  id: string; name: string; email: string | null; opted_out: boolean; owed: Owed[]; open_invoices: number; max_days_late: number;
  last_reminder_at: string | null; last_reply_on: string | null; open_tasks: number; open_reminder: string | null;
}
/** A moment (timestamp) shown as a date in the business's time zone (audit W4). */
function useWhen() {
  const { me } = useAuth();
  const tz = me?.business?.time_zone;
  return (at: string | null) => {
    if (!at) return "–";
    const o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" };
    try { return pgTime(at).toLocaleDateString(undefined, { ...o, timeZone: tz }); } catch { return pgTime(at).toLocaleDateString(undefined, o); }
  };
}
/** A date-only field (due date, reply received on) shown as it is. */
const day = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–");
const owedText = (o: Owed[]) => (o.length ? o.map((x) => formatMoney(x.balance_minor, x.currency, x.exponent)).join(" · ") : "Nothing owed");
const REMINDER_STATE: Record<string, string> = { draft: "Draft waiting", blocked: "Draft needs fixing", approved: "Approved", queued: "Waiting to send", failed: "Sending failed" };
const PAGE = 100;

/** D51: every client, most overdue first. Amounts per currency (never added together). */
export function Clients() {
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const when = useWhen();
  useEffect(() => {
    let live = true; // a slower, older answer must not replace a newer page (audit W14)
    setError(null); setRows(null);
    const p = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
    if (applied) p.set("q", applied);
    api<{ clients: ClientRow[]; total: number }>(`/clients/overview?${p}`)
      .then((r) => { if (live) { setRows(r.clients); setTotal(r.total); } })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : "Could not load clients"); });
    return () => { live = false; };
  }, [applied, offset]);
  const search = (e: FormEvent) => { e.preventDefault(); setOffset(0); setApplied(q.trim()); };

  return (
    <Panel>
      <PanelTitle aside={rows ? `${total} client${total === 1 ? "" : "s"}` : undefined}>Clients</PanelTitle>
      <form onSubmit={search} className="mb-3 flex max-w-md gap-2" role="search">
        <label htmlFor="cl-q" className="sr-only">Search clients by name</label>
        <Input id="cl-q" placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit">Search</Button>
      </form>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!rows && !error ? <SkeletonRows rows={6} label="Loading clients…" /> : null}
      {rows && !rows.length ? <EmptyState icon={<Users size={18} />} title={applied ? "No client matches this search" : "No clients yet"}>{applied ? "Try another name." : "Import invoices to add them."}</EmptyState> : null}
      {rows?.length ? (
        <ul className="divide-y divide-line text-[13px]">
          {rows.map((c) => (
            <li key={c.id}>
              <Link to={`/clients/${c.id}`} className="grid gap-1 rounded-lg px-1 py-3 transition-colors hover:bg-card/70 sm:grid-cols-[1.4fr_1.4fr_1fr] sm:items-center sm:gap-3 sm:px-2">
                <span className="min-w-0">
                  <b className="block truncate">{c.name}</b>
                  <span className="block truncate text-[12px] text-muted">{c.email ?? "No billing email"}</span>
                </span>
                <span className="min-w-0">
                  <span className="num block font-semibold">{owedText(c.owed)}</span>
                  <span className="block text-[12px] text-muted">
                    {c.open_invoices ? `${c.open_invoices} open invoice${c.open_invoices === 1 ? "" : "s"}` : "No open invoices"}
                    {c.max_days_late ? ` · up to ${c.max_days_late} days late` : ""}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                  {c.opted_out ? <Pill tone="warn">Opted out</Pill> : null}
                  {c.open_tasks ? <Pill tone="accent">Task waiting</Pill> : null}
                  {c.open_reminder ? <Pill>{REMINDER_STATE[c.open_reminder] ?? c.open_reminder}</Pill> : null}
                  <span className="text-[11.5px] text-dim">
                    {c.last_reminder_at ? `Reminded ${when(c.last_reminder_at)}` : "Not reminded yet"}{c.last_reply_on ? ` · replied ${day(c.last_reply_on)}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {rows && (offset > 0 || offset + PAGE < total) ? (
        <div className="mt-3 flex gap-2">
          <Button variant="ghost" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
          <Button variant="ghost" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
        </div>
      ) : null}
    </Panel>
  );
}

interface ClientInvoice extends Evaluated {
  id: string; invoice_number: string; currency: string; currency_exponent: number; total_minor: string; balance_minor: string;
  issue_date: string | null; due_date: string | null; po_number: string | null; lifecycle: string;
}
/** M9 (D63 #4): the client's address, printed on invoices made in NoChase. Admins and Accounts team edit it. */
function ClientAddress({ id, address, canWrite }: { id: string; address: string | null; canWrite: boolean }) {
  const [value, setValue] = useState(address ?? "");
  const [saved, setSaved] = useState(address);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!editing) {
    return (
      <p className="mt-3 text-[12.5px] text-muted">
        <span className="text-dim">Address:</span> {saved ? <span className="whitespace-pre-line text-ink">{saved}</span> : "not set"}
        {canWrite ? <button type="button" className="ml-2 text-accent2 underline" onClick={() => { setValue(saved ?? ""); setEditing(true); setErr(null); }}>{saved ? "Change" : "Add"}</button> : null}
      </p>
    );
  }
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { const r = await api<{ address: string | null }>(`/clients/${id}/address`, { method: "PATCH", body: { address: value || null } }); setSaved(r.address); setEditing(false); }
      catch (x) { setErr(x instanceof ApiError ? x.message : "Could not save the address."); } finally { setBusy(false); }
    }}>
      <div className="min-w-[220px] flex-1"><Field label="Client address" htmlFor="client-address"><Input id="client-address" maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} /></Field></div>
      <Button type="submit" className="px-3 py-1.5 text-xs" disabled={busy}>{busy ? "Saving\u2026" : "Save"}</Button>
      <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setEditing(false)}>Cancel</Button>
      {err ? <p role="alert" className="w-full text-[12px] text-accent2">{err}</p> : null}
    </form>
  );
}

interface ClientDetailData {
  client: { id: string; name: string; address?: string | null };
  today: string;
  contacts: Array<{ id: string; name: string | null; email: string | null; phone_e164: string | null; is_billing: boolean; opted_out: boolean; opted_out_at: string | null; opted_out_reason: string | null;
    preferred_channel?: string; whatsapp_opt_in_at?: string | null; whatsapp_opt_in_source?: string | null; whatsapp_opt_in_wording?: string | null; whatsapp_opted_out_at?: string | null; whatsapp_opted_out_source?: string | null; whatsapp_opt_out_simulated?: boolean }>;
  owed: Array<Owed & { max_days_late: number }>;
  invoices: ClientInvoice[];
  reminders: Array<{ id: string; status: string; channel: string; subject: string; recipient: string; created_at: string; sent_at: string | null; block_reason: string | null; invoice_numbers: string[]; last_result: string | null; delivery_status?: "sent" | "delivered" | "read" | "failed" | null }>;
  replies: Array<{ id: string; category: ReplyCategory; received_on: string; note: string | null; actions: ReplyAction[]; invoice_numbers: string[] }>;
  tasks: Array<{ id: string; kind: string; note: string | null; due_date: string | null; created_at: string; done_at: string | null }>;
  promises?: Array<{ id: string; promised_date: string; status: "open" | "kept" | "broken" | "cancelled"; amount_minor: string | null; created_at: string;
    invoice_id: string; invoice_number: string; currency: string; currency_exponent: number }>;
}
const PROMISE_STATE: Record<string, string> = { open: "open", kept: "kept", broken: "broken", cancelled: "cancelled" };
const TASK: Record<string, string> = { needs_person: "Call or email them yourself", answer_reply: "Answer the client", overpaid_review: "Check an overpayment" };

/**
 * Phase B: the client at a glance, from the same answer as the rest of the page. Money is per currency (never added
 * across currencies); "paid or credited" is invoiced minus what is still owed on issued invoices.
 */
function ClientSummary({ d, when }: { d: ClientDetailData; when: (at: string | null) => string }) {
  const issued = d.invoices.filter((i) => i.lifecycle === "open" || i.lifecycle === "settled");
  const per = new Map<string, { exp: number; total: bigint; balance: bigint }>();
  for (const i of issued) {
    const x = per.get(i.currency) ?? { exp: i.currency_exponent, total: 0n, balance: 0n };
    x.total += BigInt(i.total_minor); x.balance += BigInt(i.balance_minor); per.set(i.currency, x);
  }
  const money = (pick: (x: { total: bigint; balance: bigint }) => bigint) => [...per].map(([c, x]) => formatMoney(pick(x).toString(), c, x.exp)).join(" + ") || "–";
  const open = issued.filter((i) => i.lifecycle === "open");
  const oldest = Math.max(0, ...open.map((i) => i.days_late));
  const lastSent = d.reminders.find((r) => r.status === "sent" && r.sent_at);
  // the latest promise recorded on one of the client's invoices (gap report A4)
  const promise = d.promises?.[0];
  const tiles: Array<[string, string, string]> = [
    ["Open invoices", String(open.length), open.length ? (oldest ? `oldest ${oldest} days late` : "none overdue") : "nothing open"],
    ["Invoiced", money((x) => x.total), `${issued.length} issued invoice${issued.length === 1 ? "" : "s"}`],
    ["Paid or credited", money((x) => x.total - x.balance), "invoiced minus still owed"],
    ["Last reminder", lastSent ? when(lastSent.sent_at) : "None sent", `${d.reminders.length} reminder${d.reminders.length === 1 ? "" : "s"} in all`],
    ["Latest promise", promise ? day(promise.promised_date) : "None",
      promise ? `${promise.invoice_number}${promise.amount_minor ? ` · ${formatMoney(promise.amount_minor, promise.currency, promise.currency_exponent)}` : ""} · ${PROMISE_STATE[promise.status] ?? promise.status}` : "no promise recorded"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" aria-label={`${d.client.name} at a glance`}>
      {tiles.map(([t, v, note]) => (
        <div key={t} className="flex min-w-0 flex-col rounded-[var(--radius-panel)] border border-edge bg-panel px-4 py-3.5">
          <dt className="text-[11px] font-semibold uppercase tracking-wider text-dim">{t}</dt>
          <dd className="num mt-1.5 text-[18px] font-semibold tracking-tight text-ink [overflow-wrap:anywhere]">{v}</dd>
          <dd className="mt-1 truncate text-[11.5px] text-muted" title={note}>{note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** D51: one client with everything about them. */
export function ClientDetail() {
  // ids go into API paths encoded, so a crafted address can't reach another route (security review S-21)
  const id = encodeURIComponent(useParams().id ?? "");
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const nav = useNavigate();
  const [d, setD] = useState<ClientDetailData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const [replied, setReplied] = useState<ReplyAction[] | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const when = useWhen();
  const load = useCallback(() => {
    // A failed reload keeps the page on screen with a note (audit W15); only a first load failure replaces it.
    api<ClientDetailData>(`/clients/${id}`).then((x) => { setD(x); setError(null); })
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load this client"));
  }, [id]);
  useEffect(() => { setD(null); setReplying(false); setReplied(null); setNotice(null); load(); }, [id, load]);

  async function prepareReminder() {
    setDrafting(true); setNotice(null);
    try {
      const x = await api<{ id: string }>("/reminders/generate", { method: "POST", body: { customer_id: id } });
      nav(`/approvals/${x.id}`);
    } catch (e) { setNotice(e instanceof ApiError ? e.message : "Could not prepare a reminder."); } finally { setDrafting(false); }
  }

  if (error && !d) return <Panel><ErrorNote>{error}</ErrorNote><p className="mt-3 text-[12.5px]"><Link to="/clients" className="text-accent2 underline">Back to clients</Link></p></Panel>;
  if (!d) return <PageSkeleton label="Loading client…" />;
  const billing = d.contacts.find((c) => c.is_billing) ?? null;
  const open = d.invoices.filter((i) => i.lifecycle === "open");

  return (
    <div className="flex flex-col gap-4">
      <Panel className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link to="/clients" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition-colors hover:text-ink">
            <ArrowLeft size={14} aria-hidden /> Clients
          </Link>
          {billing?.opted_out ? <Pill tone="warn">Opted out of reminders</Pill> : null}
        </div>

        <div className="flex flex-col justify-between gap-4 border-b border-line pb-5 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <h2 className="break-words text-[24px] font-semibold tracking-tight text-ink sm:text-[28px]">{d.client.name}</h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 break-all text-[13px] text-muted">
              <span className="inline-flex items-center gap-1.5"><Mail size={13} aria-hidden className="text-dim" /> {billing?.email ?? "No billing email"}</span>
              {billing?.phone_e164 ? <span className="text-dim">· {billing.phone_e164}</span> : null}
            </p>
          </div>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-dim">Owed now</span>
            <span className="text-[26px] font-semibold leading-none tracking-tight tabular-nums text-ink sm:text-[30px]">{owedText(d.owed)}</span>
            <span className="text-[11.5px] text-muted">each currency on its own</span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canWrite && !replying ? (
            <Button variant="accent" className="px-3.5 py-2 text-xs" onClick={() => { setReplying(true); setReplied(null); }}>
              <MessageSquare size={13} aria-hidden /> Record a client reply
            </Button>
          ) : null}
          {canWrite && open.length ? (
            <Button variant="ghost" className="px-3.5 py-2 text-xs" disabled={drafting} onClick={() => void prepareReminder()}>
              {drafting ? "Preparing…" : "Prepare a reminder"}
            </Button>
          ) : null}
          <Link to={`/settings/activity?customer=${d.client.id}`} className="inline-flex min-h-8 items-center px-2 text-[12.5px] font-medium text-accent2 underline">
            Activity log for this client
          </Link>
        </div>
        <ClientAddress id={d.client.id} address={d.client.address ?? null} canWrite={canWrite} />
        {notice ? <p role="alert" className="mt-3 text-[12.5px] font-semibold text-accent2">{notice}</p> : null}
        {error ? <p role="alert" className="mt-3 text-[12.5px] font-semibold text-accent2">Couldn't refresh this page: {error}</p> : null}
        <ReplyNotice actions={replied} />
      </Panel>

      <ClientSummary d={d} when={when} />

      {replying ? (
        <ReplyForm customerId={d.client.id} customerName={d.client.name} invoices={open.map((i) => ({ id: i.id, number: i.invoice_number }))}
          onCancel={() => setReplying(false)} onDone={(r) => { setReplying(false); setReplied(r.actions); load(); refreshAll(); }} />
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel className="p-5">
            <PanelTitle aside={`${d.invoices.length} in total`}>Invoices</PanelTitle>
            {d.invoices.length ? (
              <>
                <div className="hidden overflow-x-auto sm:block" tabIndex={0} role="region" aria-label={`Invoices for ${d.client.name}`}>
                  <table className="w-full min-w-[520px] text-left text-[13px] tabular-nums">
                    <caption className="sr-only">Invoices for {d.client.name}</caption>
                    <thead>
                      <tr className="border-b border-line text-[11px] uppercase tracking-wider text-dim">
                        <th scope="col" className="py-2 font-semibold">Invoice</th>
                        <th scope="col" className="py-2 font-semibold">Due</th>
                        <th scope="col" className="py-2 text-right font-semibold">Total</th>
                        <th scope="col" className="py-2 text-right font-semibold">Balance</th>
                        <th scope="col" className="py-2 text-right font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {d.invoices.map((i) => (
                        <tr key={i.id} className="transition-colors hover:bg-raised/70">
                          <td className="py-2.5 pr-3">
                            <Link to={`/invoices/${i.id}`} className="font-semibold text-ink underline decoration-edge underline-offset-2 hover:text-accent2">
                              {i.invoice_number}
                            </Link>
                          </td>
                          <td className="py-2.5 pr-3 text-muted">{day(i.due_date)}</td>
                          <td className="py-2.5 pr-3 text-right text-muted">{formatMoney(i.total_minor, i.currency, i.currency_exponent)}</td>
                          <td className="py-2.5 pr-3 text-right font-semibold text-ink">{formatMoney(i.balance_minor, i.currency, i.currency_exponent)}</td>
                          <td className="py-2.5 text-right"><StatusPill i={i} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="divide-y divide-line text-[13px] sm:hidden">
                  {d.invoices.map((i) => (
                    <li key={i.id}>
                      <Link to={`/invoices/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-raised/60">
                        <span className="min-w-0">
                          <b className="block text-ink">{i.invoice_number}</b>
                          <span className="text-[12px] text-muted">due {day(i.due_date)}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="font-semibold tabular-nums">{formatMoney(i.balance_minor, i.currency, i.currency_exponent)}</span>
                          <StatusPill i={i} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            ) : <p className="text-[12.5px] text-muted">No invoices.</p>}
          </Panel>

          {/* M10 (D67): the client's emails, live from the business mailbox */}
          <ClientEmails customerId={d.client.id} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel className="p-5">
            <PanelTitle aside={`${d.contacts.length} contact${d.contacts.length === 1 ? "" : "s"}`}>Contacts</PanelTitle>
            <ul className="flex flex-col gap-3 text-[13px]">
              {d.contacts.map((c) => (
                <li key={c.id} className="rounded-xl border border-edge bg-raised p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink">{c.name ?? "–"}</p>
                    {c.is_billing ? <Pill tone="accent">Billing contact</Pill> : null}
                  </div>
                  <p className="mt-1 break-all text-[12px] text-muted">{c.email ?? "No email"}{c.phone_e164 ? ` · ${c.phone_e164}` : ""}</p>
                  {c.opted_out ? <p className="mt-2"><Pill tone="warn">Opted out of reminders</Pill></p> : null}
                  <WhatsAppContact c={c} canWrite={canWrite} onChanged={load} />
                </li>
              ))}
              {!d.contacts.length ? <li className="text-muted">No contacts.</li> : null}
            </ul>
          </Panel>

          <Panel className="p-5">
            <PanelTitle>Tasks</PanelTitle>
            {d.tasks.length ? (
              <ul className="divide-y divide-line text-[12.5px]">
                {d.tasks.map((t) => (
                  <li key={t.id} className="py-2.5 first:pt-0 last:pb-0">
                    <span className="flex flex-wrap items-center gap-2">{t.done_at ? <Pill tone="ok">Done</Pill> : <Pill tone="accent">Waiting</Pill>}<b>{TASK[t.kind] ?? "Follow up"}</b></span>
                    {t.note ? <span className="mt-1 block whitespace-pre-line text-muted">{t.note}</span> : null}
                    <span className="mt-0.5 block text-[11.5px] text-dim">{t.done_at ? `Closed ${when(t.done_at)}` : `Since ${when(t.created_at)}`}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-[12.5px] text-muted">No tasks.</p>}
            {d.tasks.some((t) => !t.done_at) ? <p className="mt-3 border-t border-line pt-2.5 text-[11.5px] text-dim">Close tasks from "To do" on the dashboard.</p> : null}
          </Panel>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel className="p-5">
          <PanelTitle aside={`${d.reminders.length} total`}>Reminders</PanelTitle>
          {d.reminders.length ? (
            <ul className="divide-y divide-line text-[12.5px]">
              {d.reminders.map((r) => (
                <li key={r.id} className="py-2.5 first:pt-0 last:pb-0">
                  <Link to={`/approvals/${r.id}`} className="block rounded-lg p-1 -m-1 transition-colors hover:bg-raised/70">
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill tone={r.status === "sent" && (r.channel !== "whatsapp" || r.delivery_status === "delivered" || r.delivery_status === "read") ? "ok" : r.status === "blocked" || r.status === "failed" ? "warn" : "neutral"}>
                        {reminderStatusLabel(r.status, r.channel, r.delivery_status ?? null)}
                      </Pill>
                      <span className="text-dim">{when(r.sent_at ?? r.created_at)} · {r.channel === "whatsapp" ? "WhatsApp" : "Email"}</span>
                    </span>
                    <span className="mt-1 block text-muted">{r.invoice_numbers.join(", ")}</span>
                    {r.block_reason && r.status !== "sent" ? <span className="mt-0.5 block text-accent2">{r.block_reason}</span> : null}
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-[12.5px] text-muted">No reminders yet.</p>}
        </Panel>

        <Panel className="p-5">
          <PanelTitle aside={`${d.replies.length} total`}>Replies</PanelTitle>
          {d.replies.length ? (
            <ul className="divide-y divide-line text-[12.5px]">
              {d.replies.map((r) => (
                <li key={r.id} className="py-2.5 first:pt-0 last:pb-0">
                  <span className="flex flex-wrap items-center gap-2"><Pill tone={r.category === "dispute" || r.category === "opt_out" ? "warn" : "neutral"}>{REPLY_LABEL[r.category] ?? r.category}</Pill><span className="text-dim">{day(r.received_on)}</span></span>
                  {r.note ? <span className="mt-1 block text-ink">{r.note}</span> : null}
                  {r.invoice_numbers.length ? <span className="mt-0.5 block text-muted">{r.invoice_numbers.join(", ")}</span> : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-[12.5px] text-muted">No replies recorded.</p>}
        </Panel>
      </div>
    </div>
  );
}
