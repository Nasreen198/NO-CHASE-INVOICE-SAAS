import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { Button, ErrorNote, Field, Panel, PanelTitle, Pill } from "../components/ui";
import { ReplyForm, ReplyOutcome } from "../components/ReplyForm";
import { useAuth } from "../auth/AuthProvider";
import { api, gmailSearchUrl, REPLY_LABEL, type ClientReply, type InvoiceListItem, type ReplyAction } from "../lib/api";

const selectClass = "w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2";
const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

interface Client { id: string; name: string; email: string | null; invoices: Array<{ id: string; number: string }> }

/**
 * FR-17 / D12 / D43: client replies. Replies arrive in the business's own mailbox (Reply-To); a person reads them there
 * ("Open in Gmail") and records here what the client said. NoChase then takes the next step (hold, promise, dispute,
 * opt-out, or a task for a person) and stops chasing where it should.
 */
export function Replies() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [replies, setReplies] = useState<ClientReply[] | null>(null);
  const [clients, setClients] = useState<Client[] | null>(null);
  const [clientId, setClientId] = useState("");
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<ReplyAction[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ responses: ClientReply[] }>("/responses?limit=100").then((r) => setReplies(r.responses)).catch((e) => setError(e instanceof Error ? e.message : "Could not load replies"));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (!recording || clients) return;
    // Clients with open invoices, from the invoice list (open = still owed).
    api<{ items: InvoiceListItem[] }>("/invoices?status=open&limit=500").then(({ items }) => {
      const m = new Map<string, Client>();
      for (const i of items) {
        if (!i.customer_id) continue;
        const c = m.get(i.customer_id) ?? { id: i.customer_id, name: i.customer_name, email: i.contact_email, invoices: [] };
        c.invoices.push({ id: i.id, number: i.invoice_number });
        m.set(i.customer_id, c);
      }
      setClients([...m.values()].sort((a, b) => a.name.localeCompare(b.name)));
    }).catch((e) => setError(e instanceof Error ? e.message : "Could not load clients"));
  }, [recording, clients]);
  const client = useMemo(() => clients?.find((c) => c.id === clientId) ?? null, [clients, clientId]);

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle>Client replies</PanelTitle>
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <p className="max-w-3xl text-[12.5px] text-muted">
            Clients reply to your own mailbox (the reply-to address in Settings). Read the reply there, then record here what they said: NoChase
            takes the next step and won't chase where it shouldn't. NoChase never reads your mailbox.
          </p>
          {canWrite && !recording ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => { setRecording(true); setNotice(null); }}>Record a reply</Button> : null}
        </div>
        {notice ? <p role="status" className="mb-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok"><ReplyOutcome actions={notice} /></p> : null}
        {error ? <div className="mb-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {recording ? (
          <div className="mb-3 grid gap-3">
            <div className="max-w-sm">
              <Field label="Which client replied?" htmlFor="rp-client">
                <select id="rp-client" className={selectClass} value={clientId} onChange={(e) => setClientId(e.target.value)} disabled={!clients}>
                  <option value="">{clients ? "Pick a client…" : "Loading clients…"}</option>
                  {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              {clients && !clients.length ? <p className="mt-1 text-[12px] text-muted">No client has an open invoice.</p> : null}
            </div>
            {client ? (
              <ReplyForm key={client.id} customerId={client.id} customerName={client.name} invoices={client.invoices}
                onCancel={() => { setRecording(false); setClientId(""); }}
                onDone={(r) => { setNotice(r.actions); setRecording(false); setClientId(""); load(); }} />
            ) : (
              <div><Button variant="ghost" onClick={() => setRecording(false)}>Cancel</Button></div>
            )}
          </div>
        ) : null}

        {!replies && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
        {replies && !replies.length ? <p className="text-[12.5px] text-muted">No replies recorded yet.</p> : null}
        {replies?.length ? (
          <ul className="divide-y divide-line text-[13px]">
            {replies.map((r) => {
              const gmail = gmailSearchUrl(r.contact_email, r.invoice_numbers);
              return (
                <li key={r.id} className="grid gap-1 py-2.5 sm:grid-cols-[1fr_auto] sm:items-start">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2">
                      <b>{r.customer_name}</b>
                      <Pill tone={r.category === "dispute" || r.category === "opt_out" ? "warn" : r.category === "promise" || r.category === "payment_claimed" ? "ok" : "neutral"}>{REPLY_LABEL[r.category] ?? r.category}</Pill>
                      <span className="text-[12px] text-dim">{day(r.received_on)}</span>
                    </p>
                    {r.invoice_numbers.length ? <p className="text-[12px] text-muted">{r.invoice_numbers.join(", ")}</p> : null}
                    {r.note ? <p className="mt-0.5 text-[12.5px]">{r.note}</p> : null}
                    {r.actions.length ? (
                      <p className="mt-0.5 text-[12px] text-muted">
                        {r.actions.map((a, k) => <span key={k} className={a.ok ? "" : "font-semibold text-accent2"}>{k ? " · " : ""}{a.ok ? a.action : `Not done: ${a.message ?? a.action}`}</span>)}
                      </p>
                    ) : null}
                  </div>
                  {gmail ? (
                    <a href={gmail} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-accent2 underline">
                      Open in Gmail <ExternalLink size={12} aria-hidden /><span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        <p className="mt-3 text-[11px] text-dim">"Open in Gmail" searches your own Gmail for emails to or from the client (or mentioning the invoices). It works when the business mailbox is a Gmail account signed in on this browser. You can also open a client's invoice from the <Link to="/invoices" className="underline">Invoices</Link> page.</p>
      </Panel>
    </div>
  );
}
