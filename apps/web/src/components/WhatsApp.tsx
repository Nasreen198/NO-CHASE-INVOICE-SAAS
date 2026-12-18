import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill, SkeletonRows } from "./ui";
import { refreshAll, useRefresh } from "./Activity";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";
import { DIAL_CODES, splitPhone, toE164 } from "../lib/dialCodes";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";

/**
 * M13: WhatsApp. What a client taps or writes on WhatsApp arrives here as a PROPOSAL. Nothing in this file changes an invoice by
 * itself: a person approves a promise or a time request, resolves a query or a payment report, and explicitly resumes follow-up.
 */
const day = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

// ------------------------------------------------------------------------------------------------ the channel on a draft
export function ChannelPill({ channel }: { channel?: "email" | "whatsapp" }) {
  return channel === "whatsapp" ? <Pill tone="accent">WhatsApp</Pill> : <Pill>Email</Pill>;
}

/** What the client sees under a WhatsApp reminder (the options are part of the message, not of the wording a person edits). */
export function WhatsAppOptionsPreview() {
  return (
    <div className="rounded-xl bg-card p-3 text-[12.5px]">
      <p className="mb-1 font-semibold">What the client can answer</p>
      <p className="text-muted">The message carries these options. Nothing the client chooses changes an invoice by itself: you review every answer.</p>
      <ol className="mt-2 list-decimal pl-5">
        <li>I will pay</li>
        <li>Need more time</li>
        <li>I have a query</li>
        <li>More options: Already paid · Stop WhatsApp messages</li>
      </ol>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ replies waiting for a person
export interface WaItem {
  id: string;
  kind: "promise" | "more_time" | "query" | "payment_report" | "other";
  status: "pending" | "approved" | "rejected" | "resolved" | "dismissed";
  proposed_date: string | null;
  date_sure: boolean;
  detail: string | null;
  reference: string | null;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
  resumed_at: string | null;
  customer_id: string;
  customer_name: string;
  invoices: Array<{ id: string; number: string; currency: string; balance_minor: string; exponent: number; due_date: string | null }>;
  pause_active: boolean;
  check_date: string | null;
}

const KIND: Record<WaItem["kind"], string> = {
  promise: "Promise to pay (proposed)", more_time: "More time asked (proposed)", query: "Query",
  payment_report: "Payment reported: verification required", other: "Message to check",
};

function useAction(item: WaItem, after: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(path: string, body: Record<string, unknown>) {
    setBusy(true); setError(null);
    try {
      await api(`/whatsapp/items/${item.id}/${path}`, { method: "POST", body });
      after();
    } catch (e) { setError(e instanceof ApiError ? e.message : "That didn't work. Try again."); } finally { setBusy(false); }
  }
  return { busy, error, run };
}

function ItemCard({ item, canWrite, onDone }: { item: WaItem; canWrite: boolean; onDone: () => void }) {
  const [date, setDate] = useState(item.proposed_date ?? "");
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [choices, setChoices] = useState<Array<{ id: string; number: string }> | "failed" | null>(null);
  const { busy, error, run } = useAction(item, () => { onDone(); refreshAll(); });
  const pending = item.status === "pending";
  const needsInvoices = pending && (item.kind === "promise" || item.kind === "more_time") && !item.invoices.length;
  useEffect(() => {
    if (!needsInvoices) return;
    api<{ invoices: Array<{ id: string; invoice_number: string; lifecycle: string }> }>(`/clients/${encodeURIComponent(item.customer_id)}`)
      .then((c) => setChoices(c.invoices.filter((i) => i.lifecycle === "open").map((i) => ({ id: i.id, number: i.invoice_number }))))
      .catch(() => setChoices("failed"));
  }, [needsInvoices, item.customer_id]);
  const who = item.customer_name;
  const first = item.invoices[0];

  return (
    <li className="grid gap-2 py-3 text-[13px]" aria-label={`${KIND[item.kind]} from ${who}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/clients/${item.customer_id}`} className="font-semibold hover:text-accent2">{who}</Link>
        <Pill tone={item.kind === "query" || item.kind === "payment_report" ? "warn" : "accent"}>{KIND[item.kind]}</Pill>
        <Pill tone={pending ? "warn" : item.status === "approved" || item.status === "resolved" ? "ok" : "neutral"}>
          {pending ? "Needs you" : item.status === "approved" ? "Approved" : item.status === "rejected" ? "Rejected" : item.status === "resolved" ? "Resolved" : "Closed"}
        </Pill>
        <span className="text-[12px] text-dim">{day(item.created_at)}</span>
      </div>
      {item.invoices.length ? (
        <p className="text-[12px] text-muted">
          {item.invoices.map((i) => `${i.number} (${formatMoney(i.balance_minor, i.currency, i.exponent)} owed${i.due_date ? `, due ${day(i.due_date)}` : ""})`).join(" · ")}
        </p>
      ) : <p className="text-[12px] text-muted">NoChase could not tell which invoice this is about{needsInvoices ? ". Choose it below; nothing is guessed" : "; nothing is guessed"}.</p>}
      {item.detail ? <blockquote className="rounded-lg bg-card px-3 py-2 text-[12.5px]">“{item.detail}”</blockquote> : null}
      {item.reference ? <p className="text-[12px] text-muted">Reference: {item.reference}</p> : null}

      {/* what the client proposed, for a person to check */}
      {(item.kind === "promise" || item.kind === "more_time") && item.proposed_date && pending ? (
        <p className="text-[12.5px]">{item.kind === "promise" ? "They say they will pay by" : "They ask for time until"} <b>{day(item.proposed_date)}</b>.
          {item.date_sure ? " Worked out from their words: please check it." : ""}</p>
      ) : null}
      {item.kind === "payment_report" && pending ? (
        <p className="text-[12.5px]">Reminders are paused. The invoice is <b>not</b> marked paid: record the payment (or let it sync from your accounting tool) once you have seen it.
          {item.proposed_date ? ` They say they paid on ${day(item.proposed_date)}.` : ""}{item.check_date ? ` Check date: ${day(item.check_date)}.` : ""}</p>
      ) : null}
      {item.kind === "query" && pending ? <p className="text-[12.5px]">Reminders are paused until you resolve this and resume follow-up.</p> : null}

      {!pending ? (
        <p className="text-[12px] text-muted">
          {item.status === "approved" ? `Approved${item.proposed_date ? ` for ${day(item.proposed_date)}` : ""}.` : item.status === "rejected" ? "Rejected." : "Handled."}
          {item.decision_note ? ` Note: ${item.decision_note}` : ""}{item.resumed_at ? ` Follow-up resumed ${day(item.resumed_at)}.` : ""}
        </p>
      ) : null}
      {!pending && item.pause_active && canWrite ? (
        <div className="flex flex-wrap items-end gap-2">
          <p className="text-[12.5px]">Reminders are still paused.</p>
          <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void run("resume", { note: "Resumed" })}>Resume follow-up</Button>
        </div>
      ) : null}

      {pending && canWrite ? (
        <div className="grid gap-2">
          {needsInvoices ? (
            <fieldset className="grid gap-1">
              <legend className="text-[12px] font-semibold">Which invoice(s) is this about?</legend>
              {choices === null ? <span className="text-[12px] text-muted">Loading invoices…</span> : choices === "failed" ? <span className="text-[12px] text-accent2">Couldn't load this client's invoices. Refresh the page to try again.</span> : choices.length === 0 ? <span className="text-[12px] text-muted">This client has no open invoices.</span> : choices.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-[12.5px]">
                  <input type="checkbox" className="h-4 w-4 accent-accent" checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />
                  {c.number}
                </label>
              ))}
            </fieldset>
          ) : null}
          {item.kind === "promise" || item.kind === "more_time" ? (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[160px]"><Field label={item.kind === "promise" ? "Promised date" : "Paused until"} htmlFor={`wa-d-${item.id}`} hint={item.proposed_date ? undefined : "No date could be read. Enter one."}>
                <Input id={`wa-d-${item.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field></div>
              <div className="min-w-[200px] flex-1"><Field label="Note (optional)" htmlFor={`wa-n-${item.id}`}>
                <Input id={`wa-n-${item.id}`} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field></div>
            </div>
          ) : (
            <div className="max-w-xl"><Field label={item.kind === "payment_report" ? "What you found (required)" : item.kind === "query" ? "What you did (required)" : "Note (optional)"} htmlFor={`wa-n-${item.id}`}>
              <Input id={`wa-n-${item.id}`} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field></div>
          )}
          <div className="flex flex-wrap gap-2">
            {item.kind === "promise" || item.kind === "more_time" ? (
              <>
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy || !date || (needsInvoices && !picked.length)}
                  onClick={() => void run("approve", { date, ...(note ? { note } : {}), ...(needsInvoices ? { invoice_ids: picked } : {}) })}>
                  {item.kind === "promise" ? "Approve the promise" : "Accept: pause reminders"}
                </Button>
                <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void run("reject", note ? { note } : {})}>Reject</Button>
              </>
            ) : item.kind === "query" ? (
              <>
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy || note.trim().length < 3} onClick={() => void run("resolve", { note, resume: true })}>Resolve and resume follow-up</Button>
                <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy || note.trim().length < 3} onClick={() => void run("resolve", { note, resume: false })}>Resolve, keep reminders paused</Button>
              </>
            ) : item.kind === "payment_report" ? (
              <>
                {first ? <Link to={`/invoices/${first.id}`} className="inline-flex items-center rounded-lg border border-edge px-3 py-1.5 text-xs font-medium hover:border-muted">Open the invoice to record the payment</Link> : null}
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy || note.trim().length < 3} onClick={() => void run("resolve", { note, resume: false })}>Payment recorded: done</Button>
                <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy || note.trim().length < 3} onClick={() => void run("resolve", { note, resume: true })}>I can't verify it: resume follow-up</Button>
              </>
            ) : (
              <>
                {first && item.detail?.includes("PDF is unavailable") ? (
                  <Link to={`/invoices/${first.id}`} className="inline-flex items-center rounded-lg border border-edge px-3 py-1.5 text-xs font-medium hover:border-muted">
                    Attach original PDF on {first.number}
                  </Link>
                ) : null}
                <Button variant="accent" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void run("resolve", note ? { note } : {})}>Mark as handled</Button>
              </>
            )}
          </div>
        </div>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </li>
  );
}

/** Replies page: what clients answered on WhatsApp. Renders nothing for a business with no WhatsApp activity. */
export function WhatsAppReplies({ showEmpty = false }: { showEmpty?: boolean } = {}) {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [items, setItems] = useState<WaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ items: WaItem[] }>("/whatsapp/items").then((r) => { setItems(r.items); setError(null); }).catch((e) => setError(e instanceof Error ? e.message : "Could not load WhatsApp replies"));
  }, []);
  useRefresh(() => { void load(); });
  useEffect(load, [load]);
  if (!items && !error) return <Panel><PanelTitle>WhatsApp replies</PanelTitle><SkeletonRows rows={2} label="Loading WhatsApp replies…" /></Panel>;
  if (error && !items) return <Panel><PanelTitle>WhatsApp replies</PanelTitle><ErrorNote>{error}</ErrorNote></Panel>;
  if (!items?.length) {
    return showEmpty ? <Panel><PanelTitle>WhatsApp replies</PanelTitle><p className="text-[12.5px] text-muted">Nothing yet. What the client answers appears here, for you to decide.</p></Panel> : null;
  }
  const waiting = items.filter((i) => i.status === "pending" || (i.pause_active && i.status === "resolved"));
  const rest = items.filter((i) => !waiting.includes(i));
  return (
    <Panel>
      <PanelTitle aside={waiting.length ? <Pill tone="warn">{waiting.length} need{waiting.length === 1 ? "s" : ""} you</Pill> : undefined}>WhatsApp replies</PanelTitle>
      <p className="mb-2 max-w-3xl text-[12.5px] text-muted">
        <b className="font-semibold text-ink">A client's answer is only a proposal.</b> A promise or a time request takes effect when you approve it; a query or a payment
        report pauses reminders until you resolve it. A message never marks an invoice paid.
      </p>
      {waiting.length ? <ul className="divide-y divide-line" aria-label="WhatsApp replies waiting for you">{waiting.map((i) => <ItemCard key={i.id} item={i} canWrite={canWrite} onDone={load} />)}</ul>
        : <p className="text-[12.5px] text-muted">Nothing is waiting for you.</p>}
      {rest.length ? (
        <details className="mt-3">
          <summary className="cursor-pointer text-[12.5px] font-semibold">Decided in the last 14 days ({rest.length})</summary>
          <ul className="divide-y divide-line" aria-label="Recently decided WhatsApp replies">{rest.map((i) => <ItemCard key={i.id} item={i} canWrite={false} onDone={load} />)}</ul>
        </details>
      ) : null}
    </Panel>
  );
}

// ------------------------------------------------------------------------------------------------ the contact's WhatsApp
export interface WaContact {
  id: string; phone_e164: string | null; is_billing: boolean; preferred_channel?: string;
  whatsapp_opt_in_at?: string | null; whatsapp_opt_in_source?: string | null; whatsapp_opt_in_wording?: string | null;
  whatsapp_opted_out_at?: string | null; whatsapp_opted_out_source?: string | null;
  /** the STOP was pressed on the simulator's phone, not sent by the client */
  whatsapp_opt_out_simulated?: boolean;
}
const SOURCES: Array<[string, string]> = [["form", "A form or sign-up"], ["email", "An email"], ["verbal_noted", "Said on a call (noted)"], ["other", "Something else"]];

export function WhatsAppContact({ c, canWrite, onChanged }: { c: WaContact; canWrite: boolean; onChanged: () => void }) {
  const [form, setForm] = useState(false);
  const { me } = useAuth();
  const home = me?.business?.home_currency;
  const [phone, setPhone] = useState<{ iso: string; number: string } | null>(null); // the number being typed; null = the form is closed
  const e164 = phone ? toE164(phone.iso, phone.number) : null;
  const [source, setSource] = useState("form");
  const [wording, setWording] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(body: Record<string, unknown>) {
    setBusy(true); setError(null);
    try { await api(`/contacts/${encodeURIComponent(c.id)}/whatsapp`, { method: "PATCH", body }); setForm(false); setPhone(null); setWording(""); onChanged(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "That didn't work. Try again."); } finally { setBusy(false); }
  }
  const submit = (e: FormEvent) => { e.preventDefault(); void send({ action: "opt_in", source, wording }); };
  const out = !!c.whatsapp_opted_out_at;
  const optedIn = !!c.whatsapp_opt_in_at;
  const via = c.preferred_channel === "whatsapp" ? "whatsapp" : "email";
  const status: ReactNode = out
    ? <><Pill tone="warn">WhatsApp off</Pill> <span className="text-[12px] text-muted">{c.whatsapp_opt_out_simulated ? "STOP was pressed in the simulator" : c.whatsapp_opted_out_source === "customer_stop" ? "The client sent STOP" : "Withdrawn by your team"} on {day(c.whatsapp_opted_out_at ?? null)}. {c.whatsapp_opt_out_simulated ? "Record an opt-in to use WhatsApp again." : "Email is separate and is not affected."}</span></>
    : optedIn
      ? <><Pill tone="ok">Agreed to WhatsApp</Pill> <span className="text-[12px] text-muted">{day(c.whatsapp_opt_in_at ?? null)}{c.whatsapp_opt_in_source ? ` · ${SOURCES.find(([k]) => k === c.whatsapp_opt_in_source)?.[1] ?? c.whatsapp_opt_in_source}` : ""}</span></>
      : <><Pill>No WhatsApp opt-in recorded</Pill> <span className="text-[12px] text-muted">WhatsApp reminders need the client's agreement first.</span></>;
  return (
    <div className="mt-2 grid gap-1.5 border-t border-line pt-2" aria-label="WhatsApp">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold"><MessageCircle size={13} aria-hidden /> WhatsApp</p>
      <p className="flex flex-wrap items-center gap-2">{status}</p>
      {optedIn && !out && c.whatsapp_opt_in_wording ? <p className="text-[12px] text-muted">They agreed to: “{c.whatsapp_opt_in_wording}”</p> : null}
      {!c.phone_e164 ? <p className="text-[12px] text-muted">No phone number on this contact. WhatsApp needs one.</p> : null}
      {canWrite ? (
        phone !== null ? (
          <form onSubmit={(e) => { e.preventDefault(); if (e164) void send({ action: "set_phone", phone: e164 }); }} className="grid max-w-md gap-2 rounded-lg bg-card p-2.5">
            <Field label="Phone number" htmlFor={`ph-${c.id}`} hint={out && !c.whatsapp_opt_out_simulated ? "WhatsApp stays off for this contact, because it was switched off for them; reminders go by email." : optedIn ? "The client agreed for the old number, so a new number needs their agreement again." : "Choose the country, then type the rest of the number."}>
              <div className="flex gap-2">
                <select aria-label="Country code" className={`${fieldClass.replace("w-full ", "")} w-[112px] shrink-0 sm:w-[150px]`} value={phone.iso} onChange={(e) => setPhone({ ...phone, iso: e.target.value })}>
                  {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
                </select>
                <Input id={`ph-${c.id}`} className="min-w-0 flex-1" type="tel" inputMode="tel" maxLength={30} placeholder="98765 43210" value={phone.number}
                  // a number pasted with its own code picks the country itself
                  onChange={(e) => { const v = e.target.value; const full = v.trim().startsWith("+") ? toE164(phone.iso, v.trim()) : null; setPhone(full ? splitPhone(full, home) : { ...phone, number: v }); }} />
              </div>
            </Field>
            {e164 ? <p className="text-[12px] text-muted">Will be saved as {e164}</p>
              : phone.number.replace(/\D/g, "").length > 10 ? <p role="status" className="text-[12px] text-warn">This number is too long. Leave out the country code, or start with + and the code.</p> : null}
            <div className="flex gap-2">
              <Button type="submit" variant="accent" className="px-3 py-1.5 text-xs" disabled={busy || !e164}>Save number</Button>
              <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => { setPhone(null); setError(null); }}>Cancel</Button>
            </div>
          </form>
        ) : <div><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setPhone(splitPhone(c.phone_e164, home))}>{c.phone_e164 ? "Change phone number" : "Add phone number"}</Button></div>
      ) : null}
      {optedIn && !out && canWrite ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px]" id={`rb-${c.id}`}>Reminders go by</span>
          <div role="group" aria-labelledby={`rb-${c.id}`} className="inline-flex gap-1.5">
            {(["email", "whatsapp"] as const).map((ch) => (
              <button key={ch} type="button" aria-pressed={via === ch} disabled={busy || via === ch}
                onClick={() => void send({ action: "remind_by", channel: ch })}
                className={cn("min-h-8 rounded-full border px-3 text-[12px]", via === ch ? "border-ink bg-ink font-semibold text-panel" : "border-edge text-muted hover:border-muted hover:text-ink")}>
                {ch === "email" ? "Email" : "WhatsApp"}
              </button>
            ))}
          </div>
          {!c.is_billing ? <span className="text-[11.5px] text-dim">Reminders use the billing contact.</span> : null}
          <Button variant="ghost" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => void send({ action: "withdraw" })}>Withdraw WhatsApp</Button>
        </div>
      ) : null}
      {((!optedIn && !out) || c.whatsapp_opt_out_simulated) && canWrite && c.phone_e164 ? (
        form ? (
          <form onSubmit={submit} className="grid max-w-md gap-2 rounded-lg bg-card p-2.5">
            <Field label="Where did they agree?" htmlFor={`oi-s-${c.id}`}>
              <select id={`oi-s-${c.id}`} className={fieldClass} value={source} onChange={(e) => setSource(e.target.value)}>
                {SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Field>
            <Field label="What they agreed to (the wording they saw or said)" htmlFor={`oi-w-${c.id}`} hint="This is kept as your record of their consent.">
              <Input id={`oi-w-${c.id}`} maxLength={500} value={wording} onChange={(e) => setWording(e.target.value)} placeholder="e.g. I agree to payment reminders on WhatsApp" />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="accent" className="px-3 py-1.5 text-xs" disabled={busy || wording.trim().length < 3}>Record opt-in</Button>
              <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setForm(false)}>Cancel</Button>
            </div>
          </form>
        ) : <div><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setForm(true)}>Record WhatsApp opt-in</Button></div>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ Settings: the integration tile
interface WaStatus {
  provider: "meta" | "kapso" | "fake" | null; display_number: string | null; allowlist_count: number; webhook_ready: boolean; template_set: boolean;
  daily_limit: number; sending_enabled: boolean; auto_replies?: boolean; simulation?: boolean; sent_today: number; platform_sent_today?: number;
  last_error: { code: number; title: string | null; at: string | null } | null; last_ok_at: string | null;
}

/** Shown wherever a person could mistake a simulated message for a real one. Nothing is shown when the mode is off. */
export function SimulationNotice() {
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { api<WaStatus>("/whatsapp/status").then((s) => setOn(s?.simulation === true)).catch(() => setFailed(true)); }, []);
  if (failed) return <p role="status" className="text-[12px] text-muted">Couldn't check whether WhatsApp simulation is on.</p>;
  if (!on) return null;
  return (
    <p role="status" className="rounded-xl bg-warn/10 px-3 py-2 text-[12.5px] text-warn">
      <b className="font-semibold">WhatsApp simulation is on.</b> WhatsApp messages appear on an on-screen phone and are not sent.{" "}
      <Link className="underline" to="/whatsapp-simulator">Open the simulator</Link>
    </p>
  );
}

export function WhatsAppTile() {
  const [s, setS] = useState<WaStatus | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => { api<WaStatus>("/whatsapp/status").then(setS).catch(() => setError(true)); }, []);
  // Meta's errors matter only once WhatsApp is connected: a tile for something not set up raises no alert
  const broken = !!s?.provider && !!s.last_error && (!s.last_ok_at || (s.last_error.at ?? "") > s.last_ok_at);
  const state = !s ? <Pill>{error ? "Unavailable" : "Checking…"}</Pill>
    : s.simulation ? <Pill tone="warn">Simulation</Pill>
    : !s.provider ? <Pill>Not set up</Pill>
    : broken ? <Pill tone="warn">Needs attention</Pill>
    : !s.webhook_ready ? <Pill tone="warn">Set-up not finished</Pill>
    : <Pill tone="ok">{s.provider === "fake" ? "Ready (test mode)" : s.provider === "kapso" ? "Ready (Kapso test number)" : "Ready (test number)"}</Pill>;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-xl">
        <p className="text-[13px] font-semibold">WhatsApp</p>
        <p className="text-[12px] text-muted">
          {!s ? "Reminders and replies on WhatsApp, for clients who agreed to it."
            : s.simulation ? <>Simulation mode is on: messages appear on an on-screen phone and nothing is sent to WhatsApp. <Link className="text-accent2 underline" to="/whatsapp-simulator">Open the simulator</Link></>
            : !s.provider ? "Reminders and replies on WhatsApp, for clients who agreed to it. Not connected yet: reminders go by email."
            : "Reminders and replies on WhatsApp, for clients who agreed to it. Email stays the default and the fallback."}
        </p>
        {s?.provider && !s.simulation ? (
          <ul className="mt-1.5 list-disc pl-4 text-[12px] text-muted">
            {s.display_number ? <li>Sending number: {s.display_number}</li> : null}
            <li>Test phones allowed: {s.allowlist_count}{s.allowlist_count ? "" : " (none: nothing can be sent)"}</li>
            <li>Replies from clients: {s.webhook_ready ? "set up" : "not set up yet (the webhook needs its secrets)"}</li>
            <li>Approved template for first messages: {s.provider === "kapso" ? "not possible on the test number (the tester must join it and write first)" : s.template_set ? "set" : "not set (only clients who wrote in the last 24 hours can be reached)"}</li>
            <li>Automatic replies to a client's tap: {s.auto_replies !== true ? "off (a tap becomes a note for you; the STOP confirmation still goes)" : "on"}</li>
            <li>Sending switch: {s.sending_enabled ? "on" : "off (nothing is sent)"}. Sent today by your company: {s.sent_today} (email and WhatsApp together). The limit of {s.daily_limit} a day is shared by all companies{s.platform_sent_today !== undefined ? `; ${s.platform_sent_today} used today (NoChase staff only)` : ""}.</li>
          </ul>
        ) : null}
        {broken && !s?.simulation && s?.last_error ? (
          <p role="alert" className="mt-1.5 rounded-lg bg-warn/10 px-2.5 py-1.5 text-[12px] text-warn">
            Your last WhatsApp message failed{s.last_error.code ? ` (error ${s.last_error.code})` : ""}{s.last_error.title ? `: ${s.last_error.title}` : ""}. New messages may not be delivered.
            {s.last_error.code === 131031 ? " This is a restriction on the WhatsApp Business account at Meta; check Business Support Home in Meta." : ""}
          </p>
        ) : null}
      </div>
      {state}
    </li>
  );
}
