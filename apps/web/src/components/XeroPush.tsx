/**
 * Milestone 12 (D79, Nasreen 2026-12-10; Razeen to confirm): push approved payments to Xero, on the Xero page.
 * Only payments a person recorded in NoChase (by hand or CSV) on invoices that came from Xero. A person prepares the
 * push (Admin or Accounts team), an Admin approves each one after NoChase checks Xero, and then NoChase sends it.
 * Nothing is pushed automatically. Endpoints: /accounting/push (list, prepare), /push/candidates, /push/:id/approve,
 * /cancel, /retry, /mark-in-xero, /push/connect (+ /confirm), DELETE /push/connection, /push/settings, /xero/accounts.
 * When the server switch is off (the default) the panel says so and offers nothing.
 * Audit V12 (2026-12-10): focus after actions, refresh while pushes are under way, the approval facts side by side,
 * no table at 375 px, the account chosen then saved, removing push access, the calls to Xero per push.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpFromLine, CircleCheck, CreditCard, Lock, Send } from "lucide-react";
import { Button, EmptyState, ErrorNote, ErrorState, Panel, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";
import { refreshAll } from "./Activity";
import { cn } from "../lib/cn";
import { when } from "./Accounting";

export interface PushInfo { available: boolean; enabled: boolean; status: "none" | "pending" | "connected" | "failed"; account_name: string | null; account_currency: string | null; invoices_enabled?: boolean }
type Status = "waiting_approval" | "approved" | "sending" | "sent" | "failed" | "blocked" | "unknown" | "cancelled";
interface Call { at: string; step: "check" | "lookup" | "send"; http_status: number | null; outcome: string; detail: string | null }
export interface PushItem {
  id: string; status: Status; marker: string; invoice_number: string | null; customer_name: string | null; amount: string; currency: string; paid_on: string;
  reference: string | null; xero_seen: { amount_due: string } | null; prepared_by: string; approved_by: string | null; sends: number;
  next_attempt_at: string | null; xero_payment_id: string | null; possible_match_in_xero: string | null; last_error: string | null; calls?: Call[];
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
const STEP: Record<Call["step"], string> = { check: "Read the invoice", lookup: "Looked for the payment", send: "Sent the payment" };
export const OUTCOME: Record<string, string> = { ok: "OK", refused: "Refused", rate_limited: "Asked to slow down", auth: "Connection refused", no_answer: "No clear answer", conflict: "Conflict", duplicate_found: "Already there", not_found: "Not found" };
const LIMIT = 20;
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
export const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };
const pushes = (n: number) => (n === 1 ? "1 push" : `${n} pushes`);
/** Pushing can actually happen: the server switch, the business switch and a working push access (V12-W P3-1). */
export const pushLive = (p: PushInfo | undefined) => Boolean(p?.available && p.enabled && p.status === "connected");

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
  const [account, setAccount] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<PushItem | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const approveRefs = useRef(new Map<string, HTMLButtonElement>());
  const ready = Boolean(push?.available && connected);
  const live = pushLive(push);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [l, c] = await Promise.all([api<{ items: PushItem[] }>("/accounting/push"), api<{ candidates: Candidate[] }>("/accounting/push/candidates")]);
      setItems(l.items ?? []); setCands(c.candidates ?? []); setLoadError(null);
      setPicked((p) => p.filter((id) => (c.candidates ?? []).some((x) => x.payment_id === id)));
    } catch (e) { setLoadError(errText(e, "Could not load the pushes.")); }
  }, [ready]);
  useEffect(() => { void load(); }, [load]);
  // the job sends in the background: while a push is under way, look again every 20 seconds (V12-W P2-2)
  const underWay = (items ?? []).some((i) => i.status === "approved" || i.status === "sending" || i.status === "unknown");
  useEffect(() => {
    if (!underWay) return;
    const t = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(t);
  }, [underWay, load]);
  useEffect(() => {
    const fn = () => void load();
    window.addEventListener("nochase:refresh", fn);
    return () => window.removeEventListener("nochase:refresh", fn);
  }, [load]);
  useEffect(() => { if (confirm) yesRef.current?.focus(); }, [confirm]);
  // back from the push sign-in (?push=back): Composio's ids leave the address bar too (V12-W P3-3)
  const started = useRef(false);
  useEffect(() => {
    if (started.current || params.get("push") !== "back") return;
    started.current = true;
    const next = new URLSearchParams(params);
    for (const k of ["push", "status", "connected_account_id"]) next.delete(k);
    setParams(next, { replace: true });
    if (isAdmin) void act("checking", () => api<{ message: string }>("/accounting/push/connect/confirm", { method: "POST" }), (r) => r.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function act<T>(what: string, fn: () => Promise<T>, done: (r: T) => string) {
    setBusy(what); setError(null); setNotice(null);
    try { const r = await fn(); setNotice(done(r)); onChanged(); await load(); refreshAll(); setTimeout(() => statusRef.current?.focus(), 0); }
    catch (e) { setError(errText(e, "That didn't work. Try again.")); await load(); setTimeout(() => errorRef.current?.focus(), 0); } // focus never drops to the page (V12-W P2-1)
    finally { setBusy(""); }
  }
  function closeConfirm() {
    const id = confirm?.id;
    setConfirm(null);
    setTimeout(() => { if (id) approveRefs.current.get(id)?.focus(); }, 0);
  }
  async function setUp() {
    setBusy("opening"); setError(null);
    try {
      const r = await api<{ redirect_url: string }>("/accounting/push/connect", { method: "POST" });
      if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
      window.location.assign(r.redirect_url);
    } catch (e) { setError(errText(e, "Could not start the push sign-in.")); setBusy(""); setTimeout(() => errorRef.current?.focus(), 0); }
  }
  async function loadAccounts() {
    setBusy("accounts"); setError(null);
    try { setAccounts((await api<{ accounts: Account[] }>("/accounting/xero/accounts")).accounts ?? []); }
    catch (e) { setError(errText(e, "Could not list the bank accounts.")); setTimeout(() => errorRef.current?.focus(), 0); }
    finally { setBusy(""); }
  }

  const head = (
    <h2 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn("grid h-7 w-7 place-items-center rounded-lg", live ? "bg-accent/15 text-accent2" : "bg-card2 text-muted")}><ArrowUpFromLine size={15} /></span>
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
  // a status that says what is true now (V12-W P3-2)
  const label = (i: PushItem) => (i.status === "approved" && !live ? "Approved, waiting: pushing is off or needs reconnecting" : STATUS[i.status].label);
  const approveHint = !push.enabled ? "Pushing is switched off: an Admin switches it on to approve." : push.status !== "connected" ? "Push access needs setting up or reconnecting before approving." : null;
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
        <Fact label="Pushing">{live ? <Pill tone="ok">On</Pill> : push.enabled ? <Pill tone="warn">On, but waiting: push access</Pill> : <Pill>Off</Pill>}</Fact>
      </dl>
      {isAdmin ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {push.status !== "connected" ? (
            <>
              <Button variant="accent" disabled={busy !== ""} onClick={() => void setUp()}>{busy === "opening" ? "Opening…" : push.status === "failed" ? "Reconnect push" : "Set up push"}</Button>
              {push.status !== "none" ? <Button variant="ghost" disabled={busy !== ""} onClick={() => void act("checking", () => api<{ message: string }>("/accounting/push/connect/confirm", { method: "POST" }), (r) => r.message)}>{busy === "checking" ? "Checking…" : "I've signed in: check again"}</Button> : null}
            </>
          ) : accounts ? (
            <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
              <label className="flex min-w-0 max-w-full items-center gap-2 text-[12.5px]">
                <span className="shrink-0">Bank account</span>
                <select className="min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 py-1.5" value={account} onChange={(e) => setAccount(e.target.value)}>
                  <option value="">Choose…</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.code ? ` (${a.code})` : ""}{a.currency ? ` · ${a.currency}` : ""}</option>)}
                </select>
              </label>
              <Button variant="accent" disabled={busy !== "" || !account}
                onClick={() => void act("saving", () => api("/accounting/push/settings", { method: "PUT", body: { account_id: account } }), () => { setAccounts(null); setAccount(""); return "Bank account saved."; })}>
                {busy === "saving" ? "Saving…" : "Save account"}
              </Button>
              <Button variant="ghost" disabled={busy !== ""} onClick={() => { setAccounts(null); setAccount(""); }}>Keep the current one</Button>
            </span>
          ) : <Button variant="ghost" disabled={busy !== ""} onClick={() => void loadAccounts()}>{busy === "accounts" ? "Loading…" : push.account_name ? "Change bank account" : "Choose bank account"}</Button>}
          {push.enabled || (push.status === "connected" && !accounts) ? (
            <Button variant={push.enabled ? "ghost" : "accent"} disabled={busy !== "" || (!push.enabled && !push.account_name)}
              onClick={() => void act("saving", () => api("/accounting/push/settings", { method: "PUT", body: { enabled: !push.enabled } }), () => (push.enabled ? "Pushing is off. Approved payments wait." : "Pushing is on."))}>
              {push.enabled ? "Switch pushing off" : "Switch pushing on"}
            </Button>
          ) : null}
          {push.status !== "none" && !confirmOff ? <Button variant="ghost" disabled={busy !== ""} onClick={() => setConfirmOff(true)}>Remove push access</Button> : null}
          {confirmOff ? (
            <span role="group" aria-label="Confirm removing push access" onKeyDown={(e) => { if (e.key === "Escape") setConfirmOff(false); }} className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
              Remove NoChase's write access to Xero? Pushing switches off; reading your books carries on.
              <Button autoFocus variant="accent" className="px-3 py-1.5 text-xs" onClick={() => { setConfirmOff(false); void act("removing", () => api<{ revoke_failed: boolean }>("/accounting/push/connection", { method: "DELETE" }), (r) => (r.revoke_failed ? "Removed here. Composio couldn't be reached to remove the access; remove it there too." : "Push access removed.")); }}>Yes, remove</Button>
              <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setConfirmOff(false)}>No</Button>
            </span>
          ) : null}
        </div>
      ) : null}

      {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : null}

      {/* ready to push */}
      {push.status === "connected" ? (
        <section aria-labelledby="push-ready" className="mt-1">
          <h3 id="push-ready" className="mb-1.5 text-[13px] font-semibold text-ink">Payments that can be pushed</h3>
          {cands.length ? (
            <>
              <ul tabIndex={0} aria-label="Payments that can be pushed" className="flex max-h-64 flex-col divide-y divide-line overflow-auto rounded-xl border border-edge">
                {cands.map((c) => {
                  const on = picked.includes(c.payment_id);
                  return (
                    <li key={c.payment_id} className="flex items-center gap-3 px-3 py-2 text-[12.5px]">
                      {canPrepare ? (
                        <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--color-accent)]" aria-label={`Push ${c.amount} ${c.currency} on ${c.invoice_number}`}
                          checked={on} disabled={!on && picked.length >= LIMIT} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.payment_id] : p.filter((x) => x !== c.payment_id)))} />
                      ) : null}
                      <span className="min-w-0 flex-1 break-words"><b>{c.invoice_number}</b> · {c.customer_name}<span className="block text-muted">Paid {c.paid_on}{c.reference ? ` · ${c.reference}` : ""} · recorded {c.source === "csv" ? "by CSV" : "by hand"}</span></span>
                      <span className="num shrink-0 font-semibold">{c.amount} {c.currency}</span>
                    </li>
                  );
                })}
              </ul>
              {canPrepare ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button variant="accent" disabled={busy !== "" || !picked.length}
                    onClick={() => void act("preparing", () => api<{ created: number }>("/accounting/push", { method: "POST", body: { payment_ids: picked } }),
                      (r) => { setPicked([]); return r.created ? `${pushes(r.created)} prepared. An Admin approves each one.` : "Already waiting for approval: nothing new was prepared."; })}>
                    <Send size={14} className="mr-1.5 inline" aria-hidden />{busy === "preparing" ? "Checking Xero…" : `Prepare for approval${picked.length ? ` (${picked.length})` : ""}`}
                  </Button>
                  <span className="text-[11.5px] text-dim">{picked.length >= LIMIT ? `${LIMIT} chosen: the most at a time.` : `Up to ${LIMIT} at a time.`} Nothing is sent until an Admin approves.</span>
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
          {isAdmin && approveHint ? <p className="mb-1.5 text-[12px] text-dim">{approveHint}</p> : null}
          <ul className="flex flex-col gap-2">{waiting.map((i) => <Row key={i.id} i={i} label={label(i)} actions={rowActions(i)} meId={me?.user.id} />)}</ul>
        </section>
      ) : null}

      {confirm ? (
        <div role="group" aria-label={`Confirm recording ${confirm.amount} ${confirm.currency} in Xero`} onKeyDown={(e) => { if (e.key === "Escape") closeConfirm(); }}
          className="mt-3 flex flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-[12.5px]">
          <p className="font-semibold text-ink">Record this payment in Xero?</p>
          {/* the facts side by side (plan section 6, V12-W P2-4) */}
          <div className="grid gap-2 sm:grid-cols-2">
            <dl className="rounded-lg border border-edge bg-panel p-2.5">
              <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">In NoChase</dt>
              <dd className="mt-1 text-ink"><b className="num">{confirm.amount} {confirm.currency}</b> on {confirm.invoice_number}</dd>
              <dd className="text-muted">Paid {confirm.paid_on}{confirm.reference ? ` · ${confirm.reference}` : ""}</dd>
              <dd className="text-muted">Prepared by {confirm.prepared_by === me?.user.id ? "you" : "a teammate"}</dd>
            </dl>
            <dl className="rounded-lg border border-edge bg-panel p-2.5">
              <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">In Xero</dt>
              <dd className="mt-1 text-ink">Owing when prepared: <b className="num">{confirm.xero_seen ? `${confirm.xero_seen.amount_due} ${confirm.currency}` : "not read"}</b></dd>
              <dd className="text-muted">Into {push.account_name ?? "the chosen bank account"}, reference {confirm.marker}</dd>
              <dd className="text-muted">NoChase reads the invoice again now; if it changed, nothing is approved.</dd>
            </dl>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button ref={yesRef} variant="accent" disabled={busy !== ""}
              onClick={() => { const c = confirm; setConfirm(null); void act("approving", () => api(`/accounting/push/${c.id}/approve`, { method: "POST" }), () => "Approved. NoChase sends it to Xero in a moment; this list updates by itself."); }}>
              {busy === "approving" ? "Checking Xero…" : `Record ${confirm.amount} ${confirm.currency} in Xero`}
            </Button>
            <Button variant="ghost" onClick={closeConfirm}>No</Button>
          </div>
        </div>
      ) : null}

      {/* the rest */}
      <section aria-labelledby="push-list" className="mt-4">
        <h3 id="push-list" className="mb-1.5 text-[13px] font-semibold text-ink">Pushes</h3>
        {items === null ? (loadError ? null : <p className="text-[12.5px] text-muted">Loading…</p>) : open.length ? (
          <ul className="flex flex-col gap-2" aria-label="Pushes, newest first">{open.map((i) => <Row key={i.id} i={i} label={label(i)} actions={rowActions(i)} meId={me?.user.id} />)}</ul>
        ) : <EmptyState icon={<CircleCheck size={18} />} title="No pushes yet">Approved pushes and what Xero answered appear here.</EmptyState>}
        <p className="mt-2 text-[11.5px] text-dim">Each step is also in the <Link to="/settings/activity?action=push_sent" className="text-accent2 underline">Activity log for pushes</Link>.</p>
      </section>

      <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 text-[12.5px] text-ok">{notice ?? ""}</p>
      {error ? <div ref={errorRef} tabIndex={-1}><ErrorNote>{error}</ErrorNote></div> : null}
    </Panel>
  );

  function rowActions(i: PushItem): ReactNode {
    const mine = i.prepared_by === me?.user.id;
    const what = `${i.amount} ${i.currency} on ${i.invoice_number ?? "the invoice"}`;
    const b: ReactNode[] = [];
    if (isAdmin && i.status === "waiting_approval") {
      b.push(<Button key="a" ref={(el) => { if (el) approveRefs.current.set(i.id, el); else approveRefs.current.delete(i.id); }} variant="accent" className="px-3 py-1.5 text-xs" aria-label={`Approve ${what}`}
        disabled={busy !== "" || !live} onClick={() => setConfirm(i)}>Approve</Button>);
    }
    if (isAdmin && (i.status === "failed" || i.status === "blocked")) b.push(<Button key="r" variant="ghost" className="px-3 py-1.5 text-xs" aria-label={`Retry ${what}`} disabled={busy !== ""} onClick={() => void act("retrying", () => api(`/accounting/push/${i.id}/retry`, { method: "POST" }), () => "Checked Xero again. It waits for approval.")}>Retry</Button>);
    if (isAdmin && i.status === "blocked" && i.possible_match_in_xero) b.push(<Button key="m" variant="ghost" className="px-3 py-1.5 text-xs" aria-label={`Mark ${what} as already in Xero`} disabled={busy !== ""} onClick={() => void act("marking", () => api(`/accounting/push/${i.id}/mark-in-xero`, { method: "POST" }), () => "Linked to the payment already in Xero. Nothing was sent.")}>Mark as already in Xero</Button>);
    if ((isAdmin || mine) && i.sends === 0 && ["waiting_approval", "approved", "blocked", "failed"].includes(i.status)) b.push(<Button key="c" variant="ghost" className="px-3 py-1.5 text-xs" aria-label={`Cancel the push of ${what}`} disabled={busy !== ""} onClick={() => void act("cancelling", () => api(`/accounting/push/${i.id}/cancel`, { method: "POST" }), () => "Cancelled. Nothing was sent.")}>Cancel</Button>);
    return b.length ? <span className="flex flex-wrap gap-1.5">{b}</span> : null;
  }
}

function Row({ i, label, actions, meId }: { i: PushItem; label: string; actions: ReactNode; meId: string | undefined }) {
  const s = STATUS[i.status];
  return (
    <li className="grid gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2"><CreditCard size={14} aria-hidden className="text-dim" /><b className="break-words">{i.invoice_number ?? "Invoice"}</b><span className="min-w-0 break-words text-muted">{i.customer_name}</span><Pill tone={s.tone}>{label}</Pill></span>
        <span className="mt-0.5 block break-words text-muted"><span className="num font-semibold text-ink">{i.amount} {i.currency}</span> · paid {i.paid_on} · {i.marker}{i.prepared_by === meId ? " · prepared by you" : ""}</span>
        {i.status === "waiting_approval" && i.xero_seen ? <span className="block text-muted">Xero owing when prepared: <span className="num">{i.xero_seen.amount_due} {i.currency}</span></span> : null}
        {i.last_error ? <span className={cn("mt-0.5 block break-words", i.status === "failed" || i.status === "blocked" ? "text-due" : "text-muted")}>{i.last_error}</span> : null}
        {(i.status === "unknown" || i.status === "approved") && i.next_attempt_at ? <span className="block text-dim">Next try {when(i.next_attempt_at)}</span> : null}
        {i.status === "unknown" ? <span className="block text-dim">Xero didn't answer clearly. NoChase checks Xero before sending again, so it can't be paid twice; it can't be cancelled.</span> : null}
        {i.calls?.length ? (
          <details className="mt-1">
            <summary className="cursor-pointer text-[11.5px] text-accent2">Calls to Xero ({i.calls.length})</summary>
            <ul className="mt-1 flex flex-col gap-0.5 text-[11.5px] text-muted">
              {i.calls.map((c, k) => <li key={k} className="break-words">{when(c.at)} · {STEP[c.step]} · {OUTCOME[c.outcome] ?? c.outcome}{c.http_status ? ` (${c.http_status})` : ""}{c.detail ? `: ${c.detail}` : ""}</li>)}
            </ul>
          </details>
        ) : null}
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
const LIFECYCLE: Record<string, string> = { draft: "Draft", open: "Open", settled: "Paid", void: "Void" };
/** Read only: what came in from the accounting tool (no push needed). Two tabs: invoices and contacts; each refreshes after a sync. */
export function ImportedPanel({ name }: { name: string }) {
  const [tab, setTab] = useState<"invoices" | "contacts">("invoices");
  const [inv, setInv] = useState<ImportedInvoice[] | null>(null);
  const [con, setCon] = useState<ImportedContact[] | null>(null);
  const [err, setErr] = useState<{ invoices?: string; contacts?: string }>({});
  const inFlight = useRef<Set<string>>(new Set());
  const fetchTab = useCallback((k: "invoices" | "contacts") => {
    if (inFlight.current.has(k)) return;
    inFlight.current.add(k);
    setErr((e) => ({ ...e, [k]: undefined }));
    const done = () => { inFlight.current.delete(k); };
    if (k === "invoices") api<{ invoices: ImportedInvoice[] }>("/accounting/imported/invoices").then((r) => setInv(r.invoices ?? [])).catch((e) => setErr((x) => ({ ...x, invoices: errText(e, "Could not load the invoices.") }))).finally(done);
    else api<{ contacts: ImportedContact[] }>("/accounting/imported/contacts").then((r) => setCon(r.contacts ?? [])).catch((e) => setErr((x) => ({ ...x, contacts: errText(e, "Could not load the contacts.") }))).finally(done);
  }, []);
  useEffect(() => {
    if (tab === "invoices" && inv === null && !err.invoices) fetchTab("invoices");
    if (tab === "contacts" && con === null && !err.contacts) fetchTab("contacts");
  }, [tab, inv, con, err, fetchTab]);
  // after Sync now (refreshAll), what came in is read again (V12-W P2-2)
  useEffect(() => {
    const fn = () => { setInv(null); setCon(null); };
    window.addEventListener("nochase:refresh", fn);
    return () => window.removeEventListener("nochase:refresh", fn);
  }, []);
  const tabs = [["invoices", "Invoices"], ["contacts", "Contacts"]] as const;
  const empty = <p className="text-[12.5px] text-muted">Nothing has come in yet.</p>;
  const loading = <p className="text-[12.5px] text-muted">Loading…</p>;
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
      <div role="tabpanel" id="imp-panel" aria-labelledby={`imp-${tab}`} tabIndex={0} className="max-h-80 overflow-auto">
        {tab === "invoices" ? (
          err.invoices ? <ErrorState message={err.invoices} onRetry={() => fetchTab("invoices")} /> : inv === null ? loading : inv.length ? (
            <ul className="flex flex-col divide-y divide-line">
              {inv.map((i) => (
                <li key={i.id} className="grid gap-x-3 gap-y-0.5 py-2 text-[12.5px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <span className="min-w-0 break-words">
                    <Link to={`/invoices/${i.id}`} className="font-semibold text-ink underline decoration-line underline-offset-2 hover:text-accent2">{i.invoice_number}</Link>
                    <span className="text-muted"> · {i.customer_name}</span>
                    <span className="block text-muted">Due {i.due_date} · {LIFECYCLE[i.status] ?? i.status}</span>
                  </span>
                  <span className="num flex flex-wrap gap-x-3 text-muted sm:justify-end"><span>Total <b className="text-ink">{i.total} {i.currency}</b></span><span>Owing <b className="text-ink">{i.balance}</b></span></span>
                </li>
              ))}
            </ul>
          ) : empty
        ) : err.contacts ? <ErrorState message={err.contacts} onRetry={() => fetchTab("contacts")} /> : con === null ? loading : con.length ? (
          <ul className="flex flex-col divide-y divide-line">
            {con.map((c) => <li key={c.id} className="flex flex-wrap justify-between gap-2 py-1.5 text-[12.5px]"><span className="min-w-0 break-words"><b>{c.name}</b>{c.billing_email ? <span className="text-muted"> · {c.billing_email}</span> : null}</span><span className="text-muted">{c.invoices === 1 ? "1 invoice" : `${c.invoices} invoices`}</span></li>)}
          </ul>
        ) : empty}
      </div>
      <p className="mt-2 text-[11.5px] text-dim">Read only: change these in {name}; the next sync brings it in.</p>
    </Panel>
  );
}
