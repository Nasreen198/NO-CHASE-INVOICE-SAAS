import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, MessageSquare } from "lucide-react";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Panel, PanelTitle, Pill, SkeletonRows } from "../components/ui";
import { NewClientEmails, useMailboxKind } from "../components/Mailbox";
import { ReplyForm, ReplyNotice } from "../components/ReplyForm";
import { refreshAll, useRefresh } from "../components/Activity";
import { useAuth } from "../auth/AuthProvider";
import { cn } from "../lib/cn";
import { api, gmailSearchUrl, REPLY_LABEL, type ClientReply, type ReplyAction, type ReplyCategory } from "../lib/api";

const selectClass = fieldClass;
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const LIMIT = 100;
/** Pill tone: a warning where chasing stops for a reason to look at; neutral otherwise (nothing here is "done"). */
const TONE: Partial<Record<ReplyCategory, "warn" | "neutral">> = { dispute: "warn", opt_out: "warn" };

/** Phase B: the categories in three plain groups, for the filter chips. */
const GROUPS: Array<[string, ReplyCategory[]]> = [
  ["About paying", ["payment_claimed", "promise", "more_time"]],
  ["Chasing stops", ["dispute", "missing_po", "opt_out"]],
  ["Needs an answer", ["question", "other"]],
];

interface Client { id: string; name: string; email: string | null; invoices: Array<{ id: string; number: string }> }

function GmailLink({ email, numbers, who }: { email: string | null; numbers: string[]; who: string }) {
  const { me } = useAuth();
  const kind = useMailboxKind();
  const url = gmailSearchUrl(email, numbers, me?.business?.reply_to_email);
  if (!url || kind === "outlook") return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-accent2 underline">
      Open in Gmail <ExternalLink size={12} aria-hidden /><span className="sr-only"> ({who}; opens in a new tab)</span>
    </a>
  );
}

/**
 * FR-17 / D12 / D43: client replies. Replies arrive in the business's own mailbox (Reply-To); a person reads them there
 * ("Open in Gmail") and records here what the client said. NoChase then takes the next step (hold, promise, dispute,
 * opt-out, or a task for a person) and stops chasing where it should.
 */
function Chip({ on, onClick, label, n }: { on: boolean; onClick: () => void; label: string; n: number }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick}
      className={cn("inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors", on ? "border-ink bg-ink font-semibold text-panel" : "border-edge text-muted hover:border-muted hover:text-ink")}>
      {label}<span className={cn("num rounded-full px-1.5 text-[10.5px] font-semibold", on ? "bg-panel/20" : "bg-card2")}>{n}</span>
    </button>
  );
}

export function Replies() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [replies, setReplies] = useState<ClientReply[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clients, setClients] = useState<Client[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [clientId, setClientId] = useState("");
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<ReplyAction[] | null>(null);
  // M10: the reply just recorded the general way, so a waiting email from the same client can be linked to it
  const [justSaved, setJustSaved] = useState<{ customerId: string; responseId: string } | null>(null);

  const load = useCallback(() => {
    api<{ responses: ClientReply[] }>(`/responses?limit=${LIMIT}`).then((r) => setReplies(r.responses)).catch((e) => setError(e instanceof Error ? e.message : "Could not load replies"));
  }, []);
  useRefresh(() => { void load(); }); // new emails recorded elsewhere on the page show up here too (V10-W4)
  useEffect(load, [load]);
  const loadClients = useCallback(() => {
    setClientsError(null);
    api<{ clients: Client[] }>("/clients").then((r) => setClients(r.clients)).catch((e) => setClientsError(e instanceof Error ? e.message : "Could not load clients"));
  }, []);
  useEffect(() => { if (recording && !clients) loadClients(); }, [recording, clients, loadClients]);
  const client = useMemo(() => clients?.find((c) => c.id === clientId) ?? null, [clients, clientId]);
  const close = () => { setRecording(false); setClientId(""); };
  const [only, setOnly] = useState<ReplyCategory | "">("");
  const counts = useMemo(() => {
    const m = new Map<ReplyCategory, number>();
    for (const r of replies ?? []) m.set(r.category, (m.get(r.category) ?? 0) + 1);
    return m;
  }, [replies]);
  const shown = only ? replies?.filter((r) => r.category === only) ?? null : replies;

  return (
    <div className="flex flex-col gap-2.5">
      {/* M10 (D67): new emails from clients, from the connected business mailbox */}
      <NewClientEmails clients={clients} justSaved={justSaved} />
      <Panel>
        <PanelTitle>Client replies</PanelTitle>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-3xl text-[12.5px] text-muted">
            Clients reply to your own mailbox (the accounts email in Settings → Your company). Read the reply there, then record here what they said: NoChase
            takes the next step and won't chase where it shouldn't. If an Admin connects the business mailbox (Settings &gt; Integrations),
            new client emails are also listed above, ready to record.
          </p>
          {canWrite && !recording ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => { setRecording(true); setNotice(null); }}>Record a reply</Button> : null}
        </div>
        <ReplyNotice actions={notice} />
        {error ? <div className="mb-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {recording ? (
          <div className="mb-3 mt-2 grid gap-3">
            <div className="flex max-w-xl flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <Field label="Which client replied?" htmlFor="rp-client">
                  <select autoFocus id="rp-client" className={selectClass} value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={!clients}>
                    <option value="">{clients ? "Pick a client…" : clientsError ? "Couldn't load clients" : "Loading clients…"}</option>
                    {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
              </div>
              {/* Read their emails first (D43) */}
              {client ? <div className="pb-2"><GmailLink email={client.email} numbers={client.invoices.map((i) => i.number)} who={client.name} /></div> : null}
            </div>
            {clientsError ? (
              <div className="flex flex-wrap items-center gap-3"><ErrorNote>{clientsError}</ErrorNote><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={loadClients}>Try again</Button></div>
            ) : null}
            {clients && !clients.length ? <p className="text-[12px] text-muted">No clients yet. Import invoices first.</p> : null}
            {client ? (
              <ReplyForm key={client.id} customerId={client.id} customerName={client.name} invoices={client.invoices} onCancel={close}
                onDone={(r) => { setNotice(r.actions); if (r.id) setJustSaved({ customerId: client.id, responseId: r.id }); close(); load(); setClients(null); refreshAll(); }} />
            ) : (
              <div><Button variant="ghost" onClick={close}>Cancel</Button></div>
            )}
          </div>
        ) : null}

        <p className="mb-3 rounded-lg border border-edge bg-card px-3 py-2 text-[12px] text-muted">
          <b className="font-semibold text-ink">A message never marks an invoice paid.</b> "Says they paid" puts the invoice on hold while you check;
          it's paid only when a payment is recorded or imported.
        </p>
        {replies?.length ? (
          <div className="mb-3 flex flex-col gap-2" role="group" aria-label="Show replies of one kind">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip on={only === ""} onClick={() => setOnly("")} label="All" n={replies.length} />
            </div>
            {GROUPS.map(([g, cats]) => cats.some((c) => counts.get(c)) ? (
              <div key={g} className="flex flex-wrap items-center gap-1.5">
                <span className="w-[120px] shrink-0 text-[11px] font-semibold uppercase tracking-wide text-dim">{g}</span>
                {cats.filter((c) => counts.get(c)).map((c) => <Chip key={c} on={only === c} onClick={() => setOnly(only === c ? "" : c)} label={REPLY_LABEL[c]} n={counts.get(c) ?? 0} />)}
              </div>
            ) : null)}
          </div>
        ) : null}
        {!replies && !error ? <SkeletonRows rows={4} label="Loading replies…" /> : null}
        {replies && !replies.length ? <EmptyState icon={<MessageSquare size={18} />} title="No replies recorded yet">When a client answers a reminder, record what they said here.</EmptyState> : null}
        {shown?.length ? (
          <ul className="divide-y divide-line text-[13px]" aria-label={only ? `Replies: ${REPLY_LABEL[only]}` : "Replies"}>
            {shown.map((r) => (
              <li key={r.id} className="grid gap-1 py-2.5 sm:grid-cols-[1fr_auto] sm:items-start">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <b>{r.customer_name}</b>
                    <Pill tone={TONE[r.category] ?? "neutral"}>{REPLY_LABEL[r.category] ?? r.category}</Pill>
                    <span className="text-[12px] text-dim">{day(r.received_on)}</span>
                  </p>
                  {r.invoice_numbers.length ? <p className="text-[12px] text-muted">{r.invoice_numbers.join(", ")}</p> : null}
                  {r.note ? <p className="mt-0.5 text-[12.5px]">{r.note}</p> : null}
                  {r.actions.length ? <p className="mt-0.5 text-[12px] text-muted">{[...new Set(r.actions.filter((a) => a.ok).map((a) => a.action))].join(" · ")}</p> : null}
                </div>
                <GmailLink email={r.contact_email} numbers={r.invoice_numbers} who={r.customer_name} />
              </li>
            ))}
          </ul>
        ) : null}
        {replies && replies.length >= LIMIT ? <p className="mt-2 text-[11.5px] text-muted">Showing the latest {LIMIT} replies. Older ones are in the <Link to="/settings/activity" className="underline">Activity log</Link>.</p> : null}
        <p className="mt-3 text-[11px] text-dim">With a Gmail mailbox, "Open in Gmail" searches the business mailbox (your accounts email) for emails to or from the client, or mentioning the invoices. Sign in to that Gmail account in this browser once. You can also record a reply from an invoice on the <Link to="/invoices" className="underline">Invoices</Link> page.</p>
      </Panel>
    </div>
  );
}
