/**
 * Milestone 12 (D79, Nasreen 2026-12-10; Razeen to confirm): push approved payments to Xero, on the Xero page.
 * Only payments a person recorded in NoChase (by hand or CSV) on invoices that came from Xero. A person prepares the
 * push (Admin or Accounts team), an Admin approves each one after NoChase checks Xero, and then NoChase sends it.
 * Nothing is pushed automatically. Endpoints: /accounting/push (list, prepare), /push/candidates, /push/:id/approve,
 * /cancel, /retry, /mark-in-xero, /push/connect (+ /confirm), /push/settings, /xero/accounts.
 * When the server switch is off (the default) the panel says so and offers nothing.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpFromLine, CircleCheck, CreditCard, Lock, Send } from "lucide-react";
import { Button, EmptyState, ErrorNote, Panel, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";
import { refreshAll } from "./Activity";
import { cn } from "../lib/cn";
import { when } from "./Accounting";

export interface PushInfo { available: boolean; enabled: boolean; status: "none" | "pending" | "connected" | "failed"; account_name: string | null; account_currency: string | null }
type Status = "waiting_approval" | "approved" | "sending" | "sent" | "failed" | "blocked" | "unknown" | "cancelled";
export interface PushItem {
  id: string; status: Status; marker: string; invoice_number: string | null; customer_name: string | null; amount: string; currency: string; paid_on: string;
  reference: string | null; xero_seen: { amount_due: string } | null; prepared_by: string; approved_by: string | null; sends: number;
  next_attempt_at: string | null; xero_payment_id: string | null; possible_match_in_xero: string | null; last_error: string | null;
}
interface Candidate { payment_id: string; invoice_number: string; customer_name: string; amount: string; currency: string; paid_on: string; reference: string | null; source: string; balance: string }
interface Account { id: string; name: string; code: string | null; currency: string | null }

const STATUS: Record<Status, { label: string; tone: "ok" | "warn" | "neutral" | "accent" }> = {
  waiting_approval: { label: "Waiting for approval", tone: "warn" },
  approved: { label: "Approved, sending soon", tone: "neutral" },
  sending: { label: "Sending", tone: "neutral" },
  unknown: { label: "Checking Xero", tone: "warn" },
  sent: { label: "In Xero", tone: "ok" },
  failed: { label: "Failed", tone: "accent" },
  blocked: { label: "Blocked", tone: "accent" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };

export function XeroPushPanel({ push, connected, onChanged }: { push: PushInfo | undefined; connected: boolean; onChanged: () => void }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const isAdmin = role === "admin";
  const canPrepare = role === "admin" || role === "member";
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<PushItem[] | null>(null);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PushItem | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const ready = Boolean(push?.available && connected);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [l, c] = await Promise.all([api<{ items: PushItem[] }>("/accounting/push"), api<{ candidates: Candidate[] }>("/accounting/push/candidates")]);
      setItems(l.items ?? []); setCands(c.candidates ?? []);
      setPicked((p) => p.filter((id) => (c.candidates ?? []).some((x) => x.payment_id === id)));
    } catch (e) { setError(errText(e, "Could not load the pushes.")); }
  }, [ready]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (confirm) yesRef.current?.focus(); }, [confirm]);
  // back from the push sign-in (?push=back)
  const started = useRef(false);
  useEffect(() => {
    if (started.current || params.get("push") !== "back") return;
    started.current = true;
    const next = new URLSearchParams(params); next.delete("push"); setParams(next, { replace: true });
    if (isAdmin) void act("checking", () => api<{ message: string }>("/accounting/push/connect/confirm", { method: "POST" }), (r) => r.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act<T>(what: string, fn: () => Promise<T>, done: (r: T) => string) {
    setBusy(what); setError(null); setNotice(null);
    try { const r = await fn(); setNotice(done(r)); onChanged(); await load(); refreshAll(); setTimeout(() => statusRef.current?.focus(), 0); }
    catch (e) { setError(errText(e, "That didn't work. Try again.")); await load(); }
    finally { setBusy(""); }
  }
  async function setUp() {
    setBusy("opening"); setError(null);
    try {
      const r = await api<{ redirect_url: string }>("/accounting/push/connect", { method: "POST" });
      if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
      window.location.assign(r.redirect_url);
    } catch (e) { setError(errText(e, "Could not start the push sign-in.")); setBusy(""); }
  }
  async function loadAccounts() {
    setBusy("accounts"); setError(null);
    try { setAccounts((await api<{ accounts: Account[] }>("/accounting/xero/accounts")).accounts); } catch (e) { setError(errText(e, "Could not list the bank accounts.")); } finally { setBusy(""); }
  }

  const head = (
    <h2 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn("grid h-7 w-7 place-items-center rounded-lg", push?.enabled ? "bg-accent/15 text-accent2" : "bg-card2 text-muted")}><ArrowUpFromLine size={15} /></span>
        Push to Xero
      </span>
      <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-muted">NoChase → Xero</span>
    </h2>
  );

  if (!push?.available) {
    return (
      <Panel className="border-dashed">
        {head}
        <p className="mb-3 text-[12.5px] text-muted">Not switched on for NoChase: nothing is pushed. NoChase only reads your books.</p>
        <ul className="flex flex-col gap-2">
          <Off title="Approved invoice changes" text="Change it in Xero; the next sync brings it in." />
          <Off title="Recorded payments" text="Record it in Xero too; it won't count twice." />
        </ul>
      </Panel>
    );
  }
  if (!connected) {
    return <Panel>{head}<p className="text-[12.5px] text-muted">Connect Xero first. Then an Admin can set up pushing approved payments.</p></Panel>;
  }

  const waiting = (items ?? []).filter((i) => i.status === "waiting_approval");
  const open = (items ?? []).filter((i) => i.status !== "waiting_approval");
  return (
    <Panel>
      {head}
      <p className="mb-3 text-[12.5px] text-muted">
        Payments you recorded in NoChase, sent to Xero only after an Admin approves each one. Xero stays the record: NoChase checks the invoice there first and never overpays.
      </p>

      {/* set-up */}
      <dl className="mb-3 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-3">
        <Fact label="Push access">{push.status === "connected" ? "Set up" : push.status === "pending" ? "Waiting for sign-in" : push.status === "failed" ? "Needs reconnecting" : "Not set up"}</Fact>
        <Fact label="Bank account in Xero">{push.account_name ?? "Not chosen"}{push.account_currency ? ` (${push.account_currency})` : ""}</Fact>
        <Fact label="Pushing">{push.enabled ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>}</Fact>
      </dl>
      {isAdmin ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {push.status !== "connected" ? (
            <>
              <Button variant="accent" disabled={busy !== ""} onClick={() => void setUp()}>{busy === "opening" ? "Opening…" : push.status === "failed" ? "Reconnect push" : "Set up push"}</Button>
              {push.status !== "none" ? <Button variant="ghost" disabled={busy !== ""} onClick={() => void act("checking", () => api<{ message: string }>("/accounting/push/connect/confirm", { method: "POST" }), (r) => r.message)}>{busy === "checking" ? "Checking…" : "I've signed in: check again"}</Button> : null}
            </>
          ) : (
            <>
              {accounts ? (
                <label className="flex items-center gap-2 text-[12.5px]">
                  <span>Bank account</span>
                  <select className="rounded-lg border border-line bg-panel px-2 py-1.5" defaultValue="" disabled={busy !== ""}
                    onChange={(e) => { const id = e.target.value; if (id) void act("saving", () => api("/accounting/push/settings", { method: "PUT", body: { account_id: id } }), () => "Bank account saved."); }}>
                    <option value="" disabled>Choose…</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.code ? ` (${a.code})` : ""}{a.currency ? ` · ${a.currency}` : ""}</option>)}
                  </select>
                </label>
              ) : <Button variant="ghost" disabled={busy !== ""} onClick={() => void loadAccounts()}>{busy === "accounts" ? "Loading…" : push.account_name ? "Change bank account" : "Choose bank account"}</Button>}
              <Button variant={push.enabled ? "ghost" : "accent"} disabled={busy !== "" || (!push.enabled && !push.account_name)}
                onClick={() => void act("saving", () => api("/accounting/push/settings", { method: "PUT", body: { enabled: !push.enabled } }), () => (push.enabled ? "Pushing is off. Approved payments wait." : "Pushing is on."))}>
                {push.enabled ? "Switch pushing off" : "Switch pushing on"}
              </Button>
            </>
          )}
        </div>
      ) : null}

      {/* ready to push */}
      {push.status === "connected" ? (
        <section aria-labelledby="push-ready" className="mt-1">
          <h3 id="push-ready" className="mb-1.5 text-[13px] font-semibold text-ink">Payments that can be pushed</h3>
          {cands.length ? (
            <>
              <ul className="flex max-h-64 flex-col divide-y divide-line overflow-auto rounded-xl border border-edge">
                {cands.map((c) => (
                  <li key={c.payment_id} className="flex items-center gap-3 px-3 py-2 text-[12.5px]">
                    {canPrepare ? (
                      <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" aria-label={`Push ${c.amount} ${c.currency} on ${c.invoice_number}`}
                        checked={picked.includes(c.payment_id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.payment_id].slice(0, 20) : p.filter((x) => x !== c.payment_id)))} />
                    ) : null}
                    <span className="min-w-0 flex-1 break-words"><b>{c.invoice_number}</b> · {c.customer_name}<span className="block text-muted">Paid {c.paid_on}{c.reference ? ` · ${c.reference}` : ""} · recorded {c.source === "csv" ? "by CSV" : "by hand"}</span></span>
                    <span className="num shrink-0 font-semibold">{c.amount} {c.currency}</span>
                  </li>
                ))}
              </ul>
              {canPrepare ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button variant="accent" disabled={busy !== "" || !picked.length}
                    onClick={() => void act("preparing", () => api<{ created: number }>("/accounting/push", { method: "POST", body: { payment_ids: picked } }),
                      (r) => { setPicked([]); return `${r.created === 1 ? "1 push" : `${r.created} pushes`} prepared. An Admin approves each one.`; })}>
                    <Send size={14} className="mr-1.5 inline" aria-hidden />{busy === "preparing" ? "Checking Xero…" : `Prepare for approval${picked.length ? ` (${picked.length})` : ""}`}
                  </Button>
                  <span className="text-[11.5px] text-dim">Up to 20 at a time. Nothing is sent until an Admin approves.</span>
                </div>
              ) : null}
            </>
          ) : <p className="text-[12.5px] text-muted">None right now. Payments recorded by hand or CSV on invoices from Xero appear here.</p>}
        </section>
      ) : null}

      {/* waiting for approval */}
      {waiting.length ? (
        <section aria-labelledby="push-waiting" className="mt-4">
          <h3 id="push-waiting" className="mb-1.5 text-[13px] font-semibold text-ink">Waiting for approval ({waiting.length})</h3>
          <ul className="flex flex-col gap-2">{waiting.map((i) => <Row key={i.id} i={i} actions={rowActions(i)} />)}</ul>
        </section>
      ) : null}

      {confirm ? (
        <div role="group" aria-label={`Confirm pushing ${confirm.amount} ${confirm.currency} to Xero`} onKeyDown={(e) => { if (e.key === "Escape") setConfirm(null); }}
          className="mt-3 flex flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-[12.5px]">
          <p className="text-ink">
            Push <b>{confirm.amount} {confirm.currency}</b> to invoice <b>{confirm.invoice_number}</b> in Xero, paid {confirm.paid_on}, into <b>{push.account_name ?? "the chosen bank account"}</b>?
            NoChase checks the invoice in Xero first. It carries the reference <b>{confirm.marker}</b>.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={yesRef} variant="accent" disabled={busy !== ""}
              onClick={() => { const id = confirm.id; setConfirm(null); void act("approving", () => api(`/accounting/push/${id}/approve`, { method: "POST" }), () => "Approved. NoChase sends it to Xero in a moment."); }}>
              {busy === "approving" ? "Checking Xero…" : "Yes, approve"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirm(null)}>No</Button>
          </div>
        </div>
      ) : null}

      {/* the rest */}
      <section aria-labelledby="push-list" className="mt-4">
        <h3 id="push-list" className="mb-1.5 text-[13px] font-semibold text-ink">Pushes</h3>
        {items === null ? <p className="text-[12.5px] text-muted">Loading…</p> : open.length ? (
          <ul className="flex flex-col gap-2" aria-label="Pushes, newest first">{open.map((i) => <Row key={i.id} i={i} actions={rowActions(i)} />)}</ul>
        ) : <EmptyState icon={<CircleCheck size={18} />} title="No pushes yet">Approved pushes and what Xero answered appear here.</EmptyState>}
      </section>

      <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 text-[12.5px] text-ok">{notice ?? ""}</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </Panel>
  );

  function rowActions(i: PushItem): ReactNode {
    const mine = i.prepared_by === me?.user.id;
    const b: ReactNode[] = [];
    if (isAdmin && i.status === "waiting_approval") b.push(<Button key="a" variant="accent" className="px-3 py-1.5 text-xs" disabled={busy !== "" || !push?.enabled} onClick={() => setConfirm(i)}>Approve</Button>);
    if (isAdmin && (i.status === "failed" || i.status === "blocked")) b.push(<Button key="r" variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy !== ""} onClick={() => void act("retrying", () => api(`/accounting/push/${i.id}/retry`, { method: "POST" }), () => "Checked Xero again. It waits for approval.")}>Retry</Button>);
    if (isAdmin && i.status === "blocked" && i.possible_match_in_xero) b.push(<Button key="m" variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy !== ""} onClick={() => void act("marking", () => api(`/accounting/push/${i.id}/mark-in-xero`, { method: "POST" }), () => "Linked to the payment already in Xero. Nothing was sent.")}>Mark as already in Xero</Button>);
    if ((isAdmin || mine) && i.sends === 0 && ["waiting_approval", "approved", "blocked", "failed"].includes(i.status)) b.push(<Button key="c" variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy !== ""} onClick={() => void act("cancelling", () => api(`/accounting/push/${i.id}/cancel`, { method: "POST" }), () => "Cancelled. Nothing was sent.")}>Cancel</Button>);
    return b.length ? <span className="flex flex-wrap gap-1.5">{b}</span> : null;
  }
}

function Row({ i, actions }: { i: PushItem; actions: ReactNode }) {
  const s = STATUS[i.status];
  return (
    <li className="grid gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2"><CreditCard size={14} aria-hidden className="text-dim" /><b>{i.invoice_number ?? "Invoice"}</b><span className="text-muted">{i.customer_name}</span><Pill tone={s.tone}>{s.label}</Pill></span>
        <span className="mt-0.5 block text-muted"><span className="num font-semibold text-ink">{i.amount} {i.currency}</span> · paid {i.paid_on} · {i.marker}</span>
        {i.last_error ? <span className={cn("mt-0.5 block break-words", i.status === "failed" || i.status === "blocked" ? "text-due" : "text-muted")}>{i.last_error}</span> : null}
        {i.status === "unknown" || i.status === "approved" ? i.next_attempt_at ? <span className="block text-dim">Next try {when(i.next_attempt_at)}</span> : null : null}
        {i.status === "unknown" ? <span className="block text-dim">Xero didn't answer clearly. NoChase checks Xero before sending again, so it can't be paid twice; it can't be cancelled.</span> : null}
      </span>
      {actions}
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">{label}</dt>
      <dd className="mt-0.5 break-words text-ink">{children}</dd>
    </div>
  );
}

function Off({ title, text }: { title: string; text: string }) {
  return (
    <li className="flex gap-3 rounded-xl border border-dashed border-line p-3">
      <span aria-hidden className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-card text-dim"><Lock size={15} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[13px] font-semibold text-muted">{title}</h3><Pill>Not available</Pill></div>
        <p className="mt-0.5 text-[12px] text-muted">{text}</p>
      </div>
    </li>
  );
}

interface ImportedInvoice { id: string; invoice_number: string; customer_name: string; currency: string; total: string; balance: string; due_date: string; status: string }
interface ImportedContact { id: string; name: string; billing_email: string | null; invoices: number }
/** Read only: what came in from the accounting tool (no push needed). Two tabs: invoices and contacts. */
export function ImportedPanel({ name }: { name: string }) {
  const [tab, setTab] = useState<"invoices" | "contacts">("invoices");
  const [inv, setInv] = useState<ImportedInvoice[] | null>(null);
  const [con, setCon] = useState<ImportedContact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (tab === "invoices" && inv === null) api<{ invoices: ImportedInvoice[] }>("/accounting/imported/invoices").then((r) => setInv(r.invoices ?? [])).catch((e) => setError(errText(e, "Could not load them.")));
    if (tab === "contacts" && con === null) api<{ contacts: ImportedContact[] }>("/accounting/imported/contacts").then((r) => setCon(r.contacts ?? [])).catch((e) => setError(errText(e, "Could not load them.")));
  }, [tab, inv, con]);
  const tabs = [["invoices", "Invoices"], ["contacts", "Contacts"]] as const;
  return (
    <Panel>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold tracking-tight text-ink">From {name}</h2>
        <div role="tablist" aria-label={`What came in from ${name}`} className="flex gap-1 rounded-lg bg-card p-1">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" id={`imp-${k}`} aria-selected={tab === k} aria-controls="imp-panel" tabIndex={tab === k ? 0 : -1}
              onKeyDown={(e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const n = k === "invoices" ? "contacts" : "invoices"; setTab(n); setTimeout(() => document.getElementById(`imp-${n}`)?.focus(), 0); } }}
              onClick={() => setTab(k)} className={cn("min-h-8 rounded-md px-3 text-[12.5px] font-medium", tab === k ? "bg-panel text-ink shadow-sm" : "text-muted hover:text-ink")}>{label}</button>
          ))}
        </div>
      </div>
      <div role="tabpanel" id="imp-panel" aria-labelledby={`imp-${tab}`} className="max-h-80 overflow-auto">
        {error ? <ErrorNote>{error}</ErrorNote> : tab === "invoices" ? (
          inv === null ? <p className="text-[12.5px] text-muted">Loading…</p> : inv.length ? (
            <table className="w-full text-left text-[12.5px]">
              <thead className="text-[11px] uppercase tracking-[0.06em] text-dim"><tr><th className="py-1.5 font-medium">Invoice</th><th className="font-medium">Client</th><th className="font-medium">Due</th><th className="text-right font-medium">Total</th><th className="text-right font-medium">Owing</th></tr></thead>
              <tbody className="divide-y divide-line">
                {inv.map((i) => (
                  <tr key={i.id}><td className="py-1.5 font-semibold">{i.invoice_number}{i.status === "void" ? <span className="ml-1.5 font-normal text-dim">void</span> : null}</td><td className="break-words">{i.customer_name}</td><td>{i.due_date}</td>
                    <td className="num text-right">{i.total} {i.currency}</td><td className="num text-right">{i.balance}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-[12.5px] text-muted">Nothing has come in yet.</p>
        ) : con === null ? <p className="text-[12.5px] text-muted">Loading…</p> : con.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {con.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 py-1.5 text-[12.5px]"><span className="min-w-0 break-words"><b>{c.name}</b>{c.billing_email ? <span className="text-muted"> · {c.billing_email}</span> : null}</span><span className="text-muted">{c.invoices === 1 ? "1 invoice" : `${c.invoices} invoices`}</span></li>)}
          </ul>
        ) : <p className="text-[12.5px] text-muted">Nothing has come in yet.</p>}
      </div>
      <p className="mt-2 text-[11.5px] text-dim">Read only: change these in {name}; the next sync brings it in.</p>
    </Panel>
  );
}
