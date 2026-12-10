/**
 * Milestone 10 (D67): the business mailbox, read through Composio. READ ONLY (reminders stay on Resend).
 * - MailboxCard: connect / status / disconnect in Settings > Integrations (Admin connects; others see the status).
 * - ClientEmails: a client's recent emails, fetched live (nothing is kept in NoChase).
 * - NewClientEmails: new emails from clients under Replies, to record as a reply or dismiss.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, ErrorNote, Panel, PanelTitle, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime, type ReplyAction } from "../lib/api";
import { ReplyForm, ReplyNotice, type ReplyInvoice } from "./ReplyForm";
import { refreshAll, useRefresh } from "./Activity";

interface Connection { provider: string; mailbox_email: string | null; status: "pending" | "connected" | "failed" | "disconnected"; connected_at: string | null; last_event_at: string | null }
interface MailItem { id: string; threadId: string | null; from: string; to: string; subject: string; date: string | null; preview: string }
/** Any date the mailbox or the database gives (ISO, RFC 2822, Postgres); blank only when it can't be read (V10-W9). */
const when = (d: string | null) => {
  if (!d) return "";
  let t = new Date(d);
  if (Number.isNaN(t.getTime())) t = pgTime(d);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
/** "Open in Gmail" for one message (the person signs in with the business mailbox). */
const gmailLink = (mailbox: string | null, threadId: string | null) =>
  threadId ? `https://mail.google.com/mail/${mailbox ? `?authuser=${encodeURIComponent(mailbox)}` : ""}#all/${encodeURIComponent(threadId)}` : null;
/** The sign-in address must be Composio's own (V10-W13). */
type Kind = "gmail" | "outlook";
const KIND_NAME: Record<Kind, string> = { gmail: "Gmail", outlook: "Outlook" };
const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };

/** Which mailbox is connected ("gmail" | "outlook" | null), read once per page load; MailboxCard refreshes it. */
let kindCache: Promise<string | null> | null = null;
export function useMailboxKind(): string | null {
  const [k, setK] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    kindCache ??= api<{ connection: Connection | null }>("/mail/connection")
      .then((r) => (r.connection?.status === "connected" ? r.connection.provider : null)).catch(() => null);
    void kindCache.then((v) => { if (live) setK(v); });
    return () => { live = false; };
  }, []);
  return k;
}

export function MailboxCard() {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [params, setParams] = useSearchParams();
  const [info, setInfo] = useState<{ available: boolean; providers?: Kind[]; connection: Connection | null } | null>(null);
  const [kind, setKind] = useState<Kind>("gmail");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "opening" | "checking" | "disconnecting">("");
  const [confirmOff, setConfirmOff] = useState(false);
  const [alerts, setAlerts] = useState<string | null>(null);
  // approved reminders sent back for review when the mailbox changed (gap report A1)
  const [paused, setPaused] = useState<{ count: number; why: string } | null>(null);
  const started = useRef(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const offRef = useRef<HTMLButtonElement>(null);
  const load = useCallback(() => api<{ available: boolean; providers?: Kind[]; connection: Connection | null }>("/mail/connection").then((i) => {
    setInfo(i);
    kindCache = Promise.resolve(i.connection?.status === "connected" ? i.connection.provider : null);
    const c = i.connection;
    // a waiting or failed sign-in keeps its own mailbox type; otherwise the first one offered
    if (c && (c.status === "pending" || c.status === "failed") && (c.provider === "gmail" || c.provider === "outlook")) setKind(c.provider);
    else if (i.providers?.length) setKind((cur) => (i.providers!.includes(cur) ? cur : i.providers![0]!));
  }).catch((e) => setError(errText(e, "Could not load the mailbox status."))), []);

  async function check() {
    setBusy("checking"); setError(null);
    try {
      const r = await api<{ new_mail_alerts: string; paused_reminders?: number }>("/mail/connection/confirm", { method: "POST" });
      setAlerts(r.new_mail_alerts);
      if (r.paused_reminders) setPaused({ count: r.paused_reminders, why: "the connected mailbox changed" });
      await load();
    }
    catch (e) { setError(errText(e, "Could not check the mailbox.")); } finally { setBusy(""); }
  }

  useEffect(() => {
    if (started.current) return; // once, also under React's development double-run (V10-W5)
    started.current = true;
    const back = params.get("mail") === "back";
    // the sign-in service adds its own fields to the return address; none are needed, for any role
    const tidy = () => {
      const next = new URLSearchParams(params);
      for (const k of ["mail", "status", "connected_account_id"]) next.delete(k);
      setParams(next, { replace: true });
    };
    if (back && isAdmin) {
      setBusy("checking");
      api<{ new_mail_alerts: string; paused_reminders?: number }>("/mail/connection/confirm", { method: "POST" }).then((r) => {
        setAlerts(r.new_mail_alerts);
        if (r.paused_reminders) setPaused({ count: r.paused_reminders, why: "the connected mailbox changed" });
      })
        .catch((e) => setError(errText(e, "Could not confirm the mailbox.")))
        .finally(() => { setBusy(""); tidy(); void load(); });
    } else {
      if (back || params.has("connected_account_id")) tidy();
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (confirmOff) yesRef.current?.focus(); }, [confirmOff]);

  async function connect() {
    setBusy("opening"); setError(null);
    try {
      const r = await api<{ redirect_url: string }>("/mail/connect", { method: "POST", body: { provider: kind } });
      if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
      window.location.assign(r.redirect_url);
    } catch (e) { setError(errText(e, "Could not start the connection.")); setBusy(""); }
  }
  async function disconnect() {
    setBusy("disconnecting"); setError(null); setConfirmOff(false); setAlerts(null);
    setPaused(null);
    try {
      const r = await api<{ paused_reminders?: number }>("/mail/connection", { method: "DELETE" });
      if (r.paused_reminders) setPaused({ count: r.paused_reminders, why: "the mailbox was disconnected" });
      await load();
    } catch (e) { setError(errText(e, "Could not disconnect.")); } finally { setBusy(""); }
  }

  const c = info?.connection;
  const connected = c?.status === "connected";
  return (
    <li className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <p className="text-[13px] font-semibold">Business mailbox: {connected && c ? (KIND_NAME as Record<string, string>)[c.provider] ?? c.provider : (info?.providers?.length ? info.providers : (["gmail"] as Kind[])).map((k) => KIND_NAME[k]).join(" or ")}</p>
          <p className="text-[12px] text-muted">See each client's emails inside NoChase and get new client replies listed to confirm. Read only: reminders are still sent by NoChase. Admins and the Accounts team see the emails; Viewers don't.</p>
        </div>
        {!info ? <Pill>Checking…</Pill> : !info.available ? <Pill>Not set up yet</Pill>
          : connected ? <Pill tone="ok">Connected</Pill> : c?.status === "pending" ? <Pill tone="warn">Waiting for sign-in</Pill>
          : c?.status === "failed" ? <Pill tone="warn">Needs reconnecting</Pill> : <Pill>Not connected</Pill>}
      </div>
      {connected ? <p className="text-[12.5px]">Connected mailbox: <b className="break-all">{c?.mailbox_email ?? "address not shown"}</b>{c?.last_event_at ? <span className="text-muted"> · last new email {when(c.last_event_at)}</span> : null}</p> : null}
      {info?.available && isAdmin ? (
        <div className="flex flex-wrap items-center gap-2">
          {!connected && (info.providers?.length ?? 0) > 1 ? (
            <fieldset className="flex flex-wrap items-center gap-3 text-[12.5px]">
              <legend className="sr-only">Mailbox type</legend>
              {info.providers!.map((k) => (
                <label key={k} className="flex min-h-11 items-center gap-1.5"><input type="radio" name="mail-kind" checked={kind === k} onChange={() => setKind(k)} disabled={busy !== ""} /> {KIND_NAME[k]}</label>
              ))}
            </fieldset>
          ) : null}
          {!connected ? <Button disabled={busy !== ""} onClick={() => void connect()}>{busy === "opening" ? "Opening…" : busy === "checking" ? "Checking…" : `${c?.status === "failed" ? "Reconnect" : "Connect"} ${KIND_NAME[kind]}`}</Button> : null}
          {connected ? <Button variant="ghost" disabled={busy !== ""} onClick={() => void check()}>{busy === "checking" ? "Checking…" : "Check the connection"}</Button> : null}
          {connected && !confirmOff ? <Button ref={offRef} variant="ghost" disabled={busy !== ""} onClick={() => setConfirmOff(true)}>Disconnect</Button> : null}
          {confirmOff ? (
            <span role="group" aria-label="Confirm disconnecting the mailbox" className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
              Disconnect the mailbox? New client emails won't be listed until you connect it again.
              <Button ref={yesRef} variant="accent" className="px-3 py-1.5 text-xs" onClick={() => void disconnect()}>Yes</Button>
              <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => { setConfirmOff(false); setTimeout(() => offRef.current?.focus(), 0); }}>No</Button>
            </span>
          ) : null}
        </div>
      ) : info?.available && !isAdmin ? <p className="text-[12px] text-dim">Only an Admin can connect or disconnect the mailbox.</p> : null}
      {info?.available && !connected && isAdmin ? <p className="text-[11px] text-dim">{kind === "outlook" ? "Microsoft's" : "Google's"} sign-in screen shows "Composio", the service NoChase uses to read the mailbox. Use the business mailbox your reminders reply to.</p> : null}
      {paused ? (
        <p role="status" className="text-[12px] font-semibold text-accent2">
          {paused.count === 1 ? "1 approved reminder was" : `${paused.count} approved reminders were`} paused because {paused.why}.{" "}
          <Link to="/approvals" className="underline">Check {paused.count === 1 ? "it" : "them"} in Approvals</Link> and approve again; nothing is sent until you do.
        </p>
      ) : null}
      {alerts ? <p role="status" className={alerts === "on" ? "text-[12px] text-ok" : "text-[12px] font-semibold text-accent2"}>New-email alerts: {alerts === "on" ? "on (new client emails appear under Replies within about 2 minutes)" : alerts}</p> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </li>
  );
}

/** Client emails are for Admins and the Accounts team only (D68 #5): Viewers don't see this section. */
export function ClientEmails({ customerId }: { customerId: string }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  if (role !== "admin" && role !== "member") return null;
  return <ClientEmailsList customerId={customerId} />;
}

function ClientEmailsList({ customerId }: { customerId: string }) {
  const [data, setData] = useState<{ state: string; mailbox_email?: string | null; provider?: string; emails: MailItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setError(null);
    api<{ state: string; mailbox_email?: string | null; provider?: string; emails: MailItem[] }>(`/clients/${encodeURIComponent(customerId)}/emails`).then(setData).catch((e) => setError(errText(e, "Could not load emails.")));
  }, [customerId]);
  useEffect(() => { load(); }, [load]);
  return (
    <Panel>
      <PanelTitle aside={data?.state === "ok" ? "last 90 days, live from the mailbox" : undefined}>Emails</PanelTitle>
      {error ? <div className="flex flex-col gap-2"><ErrorNote>{error}</ErrorNote><Button variant="ghost" className="self-start px-3 py-1.5 text-xs" onClick={load}>Try again</Button></div> : null}
      {!data && !error ? <p role="status" className="text-[12.5px] text-muted">Loading emails…</p> : null}
      {data?.state === "off" ? <p className="text-[12.5px] text-muted">Email isn't set up for NoChase yet.</p> : null}
      {data?.state === "not_connected" ? <p className="text-[12.5px] text-muted">No mailbox connected. An Admin can connect Gmail or Outlook in Settings &gt; Integrations to see this client's emails here.</p> : null}
      {data?.state === "no_contact_email" ? <p className="text-[12.5px] text-muted">This client has no email address to look for.</p> : null}
      {data?.state === "ok" && !data.emails.length ? <p className="text-[12.5px] text-muted">No emails with this client in the last 90 days.</p> : null}
      {data?.state === "ok" && data.emails.length ? (
        <ul className="flex flex-col">
          {data.emails.map((m) => {
            const link = data.provider === "outlook" ? null : gmailLink(data.mailbox_email ?? null, m.threadId); // Outlook: read here (no stable web link)
            return (
              <li key={m.id} className="border-t border-line py-2.5 first:border-t-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="min-w-0 break-words text-[13px] font-semibold">{m.subject || "(no subject)"}</p>
                  <span className="text-[11px] text-dim">{when(m.date)}</span>
                </div>
                <p className="break-all text-[11.5px] text-muted">From {m.from}</p>
                {m.preview ? <p className="mt-1 break-words text-[12.5px]">{m.preview}</p> : null}
                {link ? <a href={link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block py-1 text-[12px] text-accent2 underline">Open in Gmail<span className="sr-only"> (opens in a new tab)</span></a> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </Panel>
  );
}

interface NewEmail { id: string; customer_id: string; customer_name: string; from_email: string; received_at: string; thread_id: string | null }
type Client = { id: string; name: string; invoices: ReplyInvoice[] };
/** New client emails: Admins and the Accounts team only (D68 #5). */
export function NewClientEmails(props: { clients: Client[] | null; justSaved?: { customerId: string; responseId: string } | null }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  if (role !== "admin" && role !== "member") return null;
  return <NewClientEmailsList {...props} />;
}

function NewClientEmailsList({ clients: clientsProp, justSaved }: { clients: Client[] | null; justSaved?: { customerId: string; responseId: string } | null }) {
  const canWrite = true; // only Admins and the Accounts team get here
  const [list, setList] = useState<NewEmail[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [ownClients, setOwnClients] = useState<Client[] | null>(null);
  const [clientsError, setClientsError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState<Record<string, MailItem | null | "error">>({});
  const [recording, setRecording] = useState<string | null>(null);
  /** replies saved for an email whose link failed: the id, so a retry links instead of saving a second reply (V10-W2) */
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<ReplyAction[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const clients = clientsProp ?? ownClients;

  const load = useCallback(() => {
    setListError(null);
    return api<{ emails: NewEmail[] }>("/mail/new").then((r) => setList(Array.isArray(r.emails) ? r.emails : []))
      .catch((e) => { setList((l) => l ?? []); setListError(errText(e, "Could not load new client emails.")); });
  }, []);
  useEffect(() => { void load(); }, [load]);
  useRefresh(() => { void load(); });
  // The reply form needs the client's invoices: load the client list here when the page hasn't (V10-W1).
  useEffect(() => {
    if (!list?.length || clientsProp || ownClients) return;
    api<{ clients: Client[] }>("/clients").then((r) => setOwnClients(r.clients)).catch((e) => setClientsError(errText(e, "Could not load the client list.")));
  }, [list, clientsProp, ownClients]);

  async function fetchText(e: NewEmail) {
    if (text[e.id] !== undefined) return;
    try { const r = await api<{ email: MailItem | null }>(`/mail/messages/${e.id}`); setText((t) => ({ ...t, [e.id]: r.email })); }
    catch { setText((t) => ({ ...t, [e.id]: "error" })); }
  }
  function toggle(e: NewEmail) { const now = open === e.id ? null : e.id; setOpen(now); if (now) void fetchText(e); }
  function startRecording(e: NewEmail) { setOpen(e.id); setRecording(e.id); void fetchText(e); }

  async function handled(id: string, outcome: "recorded" | "dismissed", responseId?: string) {
    setError(null);
    try {
      await api(`/mail/messages/${id}/handled`, { method: "POST", body: { outcome, ...(responseId ? { response_id: responseId } : {}) } });
    } catch (e) {
      // already handled elsewhere: that's the outcome we wanted
      if (!(e instanceof ApiError && e.code === "already_handled")) {
        if (responseId) setSaved((s) => ({ ...s, [id]: responseId }));
        setError(responseId ? `The reply was saved, but linking it to the email failed: ${errText(e, "try again")}` : errText(e, "Could not update this email."));
        return;
      }
    }
    setSaved((s) => { const n = { ...s }; delete n[id]; return n; });
    await load();
    refreshAll();
    headingRef.current?.focus(); // the item is gone: keep focus in the section (V10-W7)
  }

  if (listError && !list?.length) {
    return <section aria-label="New emails from clients" className="flex flex-wrap items-center gap-3"><ErrorNote>{listError}</ErrorNote><Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => void load()}>Try again</Button></section>;
  }
  if (!list || !list.length) return null;
  return (
    <section aria-labelledby="new-mail" className="rounded-[var(--radius-panel)] bg-need p-4 shadow-[inset_0_0_0_1px_var(--color-need-line)]">
      <h2 id="new-mail" ref={headingRef} tabIndex={-1} className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink"><span aria-hidden className="h-3.5 w-1 shrink-0 rounded-full bg-accent" />New emails from clients ({list.length})</h2>
      <ReplyNotice actions={notice} />
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <ul className="flex flex-col">
        {list.map((e) => {
          const t = text[e.id];
          const client = clients?.find((c) => c.id === e.customer_id);
          const savedId = saved[e.id];
          return (
            <li key={e.id} className="border-t border-need-line py-2.5 first:border-t-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-words text-[13px]"><b>{e.customer_name}</b> <span className="break-all text-muted">{e.from_email}</span></p>
                <span className="text-[11px] text-dim">{when(e.received_at)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-2">
                <Button variant="ghost" className="px-3 py-1.5 text-xs" aria-expanded={open === e.id} onClick={() => toggle(e)}>{open === e.id ? "Hide the email" : "Read the email"}</Button>
                {canWrite && savedId ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => void handled(e.id, "recorded", savedId)}>Link the saved reply again</Button> : null}
                {canWrite && !savedId ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => startRecording(e)}>Record a reply</Button> : null}
                {canWrite && !savedId && justSaved?.customerId === e.customer_id ? (
                  <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => void handled(e.id, "recorded", justSaved.responseId)}>Link to the reply you just saved</Button>
                ) : null}
                {canWrite && !savedId ? <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => void handled(e.id, "dismissed")}>Dismiss</Button> : null}
              </div>
              {open === e.id ? (
                <div className="mt-2 rounded-lg bg-panel p-3 text-[12.5px]">
                  {t === undefined ? <p role="status" className="text-muted">Loading the email…</p>
                    : t === "error" || t === null ? <p className="text-muted">The email couldn't be read from the mailbox. It may have been deleted, or the mailbox needs reconnecting.</p>
                    : <><p className="break-words font-semibold">{t.subject || "(no subject)"}</p><p className="mt-1 whitespace-pre-line break-words">{t.preview}</p></>}
                </div>
              ) : null}
              {recording === e.id ? (
                <div className="mt-2">
                  {!client ? (
                    clientsError ? <ErrorNote>{clientsError}</ErrorNote>
                      : !clients ? <p role="status" className="text-[12.5px] text-muted">Loading the client…</p>
                      : <p className="text-[12.5px] text-muted">This client isn't in your client list any more.</p>
                  ) : t === undefined ? <p role="status" className="text-[12.5px] text-muted">Loading the email…</p> : (
                    <ReplyForm idPrefix={`rfm-${e.id.slice(0, 8)}`} customerId={client.id} customerName={client.name} invoices={client.invoices}
                      initialText={t && t !== "error" ? `${t.subject}\n${t.preview}` : ""}
                      onCancel={() => setRecording(null)}
                      onDone={(r) => { setRecording(null); setNotice(r.actions); void handled(e.id, "recorded", r.id); }} />
                  )}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
