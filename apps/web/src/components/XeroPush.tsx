/**
 * "Push to Xero" on the Xero page: one section for everything NoChase writes to Xero (2026-12-16, Nasreen's brief).
 *   - Access: the one Xero sign-in both use (set up, sign in again, remove);
 *   - Invoices (M14, D82): InvoicesPush in XeroInvoicePush.tsx;
 *   - Payments (M12, D79): PaymentsPush here. Only payments a person recorded in NoChase on invoices that are in Xero;
 *   - Push history: every push of both kinds, newest first, with Xero's answers. Read only.
 * The two stay separate workflows: own switch, own settings, own checks, own routes and tables. An Admin approves each
 * push after NoChase checks Xero; nothing is pushed automatically. Endpoints: /accounting/push (list, prepare),
 * /push/candidates, /push/:id/approve, /cancel, /retry, /mark-in-xero, /push/connect (+ /confirm), DELETE
 * /push/connection, /push/settings, /xero/accounts; the invoice ones are listed in XeroInvoicePush.tsx.
 * When the server switch is off (the default) the section says so and offers nothing.
 * Audit V12 (2026-12-10): focus after actions, refresh while pushes are under way, the approval facts side by side,
 * no table at 375 px, the account chosen then saved, removing push access, the calls to Xero per push.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpFromLine, CircleCheck, Lock, Send } from "lucide-react";
import { Button, EmptyState, ErrorState, Panel, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { when } from "./Accounting";
import { Calls, composioUrl, confirmBox, errText, Fact, Group, InvoiceLink, isDone, KindIcon, PushCard, smallButton, STATUS, underWay, useAct, Workflow, type PushCall, type PushKind, type PushStatus, type Tone } from "./XeroPushParts";
import { InvoicesPush, invoiceStatus, invoiceTone, useInvoicePushes } from "./XeroInvoicePush";

export interface PushInfo { available: boolean; enabled: boolean; status: "none" | "pending" | "connected" | "failed"; account_name: string | null; account_currency: string | null; invoices_enabled?: boolean }
export interface PushItem {
  id: string; status: PushStatus; marker: string; invoice_id?: string; invoice_number: string | null; customer_name: string | null; amount: string; currency: string; paid_on: string;
  reference: string | null; xero_seen: { amount_due: string } | null; prepared_by: string; approved_by: string | null; sends: number; prepared_at?: string;
  next_attempt_at: string | null; xero_payment_id: string | null; possible_match_in_xero: string | null; last_error: string | null; calls?: PushCall[];
}
interface Candidate { payment_id: string; invoice_number: string; customer_name: string; amount: string; currency: string; paid_on: string; reference: string | null; source: string; balance: string }
interface Account { id: string; name: string; code: string | null; currency: string | null }
const LIMIT = 20;
const pushes = (n: number) => (n === 1 ? "1 push" : `${n} pushes`);
/** Pushing payments can actually happen: the server switch, the business switch and a working push access (V12-W P3-1). */
export const pushLive = (p: PushInfo | undefined) => Boolean(p?.available && p.enabled && p.status === "connected");

/** Payments: what can be pushed and every push; looked at again every 20 seconds while something is being sent (V12-W P2-2). */
function usePaymentPushes(ready: boolean) {
  const [items, setItems] = useState<PushItem[] | null>(null);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [l, c] = await Promise.all([api<{ items: PushItem[] }>("/accounting/push"), api<{ candidates: Candidate[] }>("/accounting/push/candidates")]);
      setItems(l.items ?? []); setCands(c.candidates ?? []); setLoadError(null);
    } catch (e) { setLoadError(errText(e, "Could not load the payments pushed to Xero.")); }
  }, [ready]);
  useEffect(() => { void load(); }, [load]);
  const moving = (items ?? []).some((i) => underWay(i.status));
  useEffect(() => {
    if (!moving) return;
    const t = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(t);
  }, [moving, load]);
  useEffect(() => {
    const fn = () => void load();
    window.addEventListener("nochase:refresh", fn);
    return () => window.removeEventListener("nochase:refresh", fn);
  }, [load]);
  return { items, cands, loadError, load };
}

export function PushToXero({ push, connected, onChanged }: { push: PushInfo | undefined; connected: boolean; onChanged: () => void }) {
  const ready = Boolean(push?.available && connected);
  const payments = usePaymentPushes(ready);
  const invoices = useInvoicePushes(ready ? "/accounting/push/invoices" : null);
  const [signInAgain, setSignInAgain] = useState(false); // Xero refused the invoices' permissions: the sign-in stands out
  const anyOn = push?.status === "connected" && Boolean(push.enabled || push.invoices_enabled);
  const head = (
    <h2 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn("grid h-7 w-7 place-items-center rounded-lg", anyOn ? "bg-accent/15 text-accent2" : "bg-card2 text-muted")}><ArrowUpFromLine size={15} /></span>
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
        <ul className="grid gap-2 lg:grid-cols-2">
          <Off title="Invoices" text="Invoices made in NoChase aren't created in Xero." />
          <Off title="Payments" text="Record it in Xero too; it won't count twice." />
        </ul>
      </Panel>
    );
  }
  if (!connected) return <Panel>{head}<p className="text-[12.5px] text-muted">Connect Xero first. Then an Admin can set up pushing invoices and approved payments.</p></Panel>;
  return (
    <Panel>
      {head}
      <p className="mb-3 max-w-3xl text-[12.5px] text-muted">Nothing is sent until an Admin approves it, one by one. NoChase checks Xero first, so nothing is created or paid twice. Invoices and payments are switched on and approved separately.</p>
      <PushAccess push={push} highlight={signInAgain} onChanged={onChanged} />
      <div className="grid items-start gap-2.5 lg:grid-cols-2">
        <InvoicesPush pushes={invoices} onChanged={onChanged} onPermissions={setSignInAgain} />
        <PaymentsPush push={push} pushes={payments} onChanged={onChanged} />
      </div>
      <PushHistory invoices={invoices.list?.items ?? null} payments={payments.items} failed={Boolean(invoices.loadError || payments.loadError)} />
    </Panel>
  );
}

/** The one Xero sign-in both workflows write with. Having it switches nothing on. */
function PushAccess({ push, highlight, onChanged }: { push: PushInfo; highlight: boolean; onChanged: () => void }) {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const [params, setParams] = useSearchParams();
  const [confirmOff, setConfirmOff] = useState(false);
  const { busy, act, messages } = useAct(async () => onChanged());
  const check = () => void act("checking", () => api<{ message: string }>("/accounting/push/connect/confirm", { method: "POST" }), (r) => r.message);
  // back from the push sign-in (?push=back): Composio's ids leave the address bar too (V12-W P3-3)
  const started = useRef(false);
  useEffect(() => {
    if (started.current || params.get("push") !== "back") return;
    started.current = true;
    const next = new URLSearchParams(params);
    for (const k of ["push", "status", "connected_account_id"]) next.delete(k);
    setParams(next, { replace: true });
    if (isAdmin) check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const signIn = () => void act("opening", async () => {
    const r = await api<{ redirect_url: string }>("/accounting/push/connect", { method: "POST" });
    if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
    window.location.assign(r.redirect_url);
  }, () => "Opening the sign-in…");
  const closeOff = () => { setConfirmOff(false); setTimeout(() => document.getElementById("push-access-off")?.focus(), 0); };
  const set = push.status === "connected";
  return (
    <section aria-labelledby="push-access" className="mb-3 rounded-xl bg-card px-3 py-2.5 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 id="push-access" className="font-semibold text-ink">Access to write in Xero</h3>
        <Pill tone={set ? "ok" : push.status === "none" ? "neutral" : "warn"}>{set ? "Set up" : push.status === "pending" ? "Waiting for sign-in" : push.status === "failed" ? "Needs reconnecting" : "Not set up"}</Pill>
        {isAdmin ? (
          <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <Button variant={set && !highlight ? "ghost" : "accent"} className={smallButton} disabled={busy !== ""} onClick={signIn}>{busy === "opening" ? "Opening…" : set ? "Sign in again" : push.status === "failed" ? "Reconnect push" : "Set up push"}</Button>
            {!set && push.status !== "none" ? <Button variant="ghost" className={smallButton} disabled={busy !== ""} onClick={check}>{busy === "checking" ? "Checking…" : "I've signed in: check again"}</Button> : null}
            {push.status !== "none" && !confirmOff ? <Button id="push-access-off" variant="ghost" className={smallButton} disabled={busy !== ""} onClick={() => setConfirmOff(true)}>Remove push access</Button> : null}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[12px] text-muted">{set ? "One sign-in for invoices and payments. Each has its own switch below." : isAdmin ? "Sign in once for both; then switch on invoices, payments or both." : "An Admin sets this up first."}</p>
      {confirmOff ? (
        <div role="group" aria-label="Confirm removing push access" onKeyDown={(e) => { if (e.key === "Escape") closeOff(); }} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-panel px-3 py-2">
          Remove NoChase's write access to Xero? Invoices and payments both switch off; reading your books carries on.
          <Button autoFocus variant="accent" className={smallButton} onClick={() => { setConfirmOff(false); void act("removing", () => api<{ revoke_failed: boolean }>("/accounting/push/connection", { method: "DELETE" }), (r) => (r.revoke_failed ? "Removed here. Composio couldn't be reached to remove the access; remove it there too." : "Push access removed.")); }}>Yes, remove</Button>
          <Button variant="ghost" className={smallButton} onClick={closeOff}>No</Button>
        </div>
      ) : null}
      {messages}
    </section>
  );
}

// a status that says what is true now (V12-W P3-2)
const paymentStatus = (i: PushItem, live: boolean) => (i.status === "approved" && !live ? "Approved, waiting: payments are off or need reconnecting" : STATUS[i.status].label);

/** "Payments" under Push to Xero: its own switch and bank account, what can be pushed, and every push that isn't finished. */
function PaymentsPush({ push, pushes: p, onChanged }: { push: PushInfo; pushes: ReturnType<typeof usePaymentPushes>; onChanged: () => void }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const isAdmin = role === "admin";
  const canPrepare = role === "admin" || role === "member";
  const { items, cands, loadError, load } = p;
  const [chosen, setPicked] = useState<string[]>([]);
  const picked = chosen.filter((id) => cands.some((x) => x.payment_id === id));
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [account, setAccount] = useState("");
  const [confirm, setConfirm] = useState<PushItem | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const approveRefs = useRef(new Map<string, HTMLButtonElement>());
  const live = pushLive(push);
  const { busy, act, messages } = useAct(async () => { onChanged(); await load(); });
  useEffect(() => { if (confirm) yesRef.current?.focus(); }, [confirm]);
  function closeConfirm() {
    const id = confirm?.id;
    setConfirm(null);
    setTimeout(() => { if (id) approveRefs.current.get(id)?.focus(); }, 0);
  }
  const loadAccounts = () => void act("accounts", async () => setAccounts((await api<{ accounts: Account[] }>("/accounting/xero/accounts")).accounts ?? []), () => "");

  const open = (items ?? []).filter((i) => !isDone(i.status));
  const waiting = open.filter((i) => i.status === "waiting_approval");
  const rest = open.filter((i) => i.status !== "waiting_approval");
  const approveHint = !push.enabled ? "Payments are switched off: an Admin switches them on to approve." : push.status !== "connected" ? "Push access needs setting up or reconnecting before approving." : null;
  const card = (i: PushItem) => (
    <PushCard key={i.id} kind="payment" invoiceId={i.invoice_id} number={i.invoice_number ?? "Invoice"} client={i.customer_name ?? ""} label={paymentStatus(i, live)} tone={STATUS[i.status].tone} amount={`${i.amount} ${i.currency}`}
      extra={<> · paid {i.paid_on} · {i.marker}{i.prepared_by === me?.user.id ? " · prepared by you" : ""}</>} actions={rowActions(i)}>
      {i.status === "waiting_approval" && i.xero_seen ? <span className="block text-muted">Xero owing when prepared: <span className="num">{i.xero_seen.amount_due} {i.currency}</span></span> : null}
      {i.last_error ? <span className={cn("mt-0.5 block break-words", i.status === "failed" || i.status === "blocked" ? "text-due" : "text-muted")}>{i.last_error}</span> : null}
      {(i.status === "unknown" || i.status === "approved") && i.next_attempt_at ? <span className="block text-dim">Next try {when(i.next_attempt_at)}</span> : null}
      {i.status === "unknown" ? <span className="block text-dim">Xero didn't answer clearly. NoChase checks Xero before sending again, so it can't be paid twice; it can't be cancelled.</span> : null}
      <Calls kind="payment" calls={i.calls} />
    </PushCard>
  );
  return (
    <Workflow id="push-payments" kind="payment" title="Payments" text="Record approved payments in Xero from NoChase. Never more than the invoice still owes there."
      on={live ? <Pill tone="ok">On</Pill> : push.enabled ? <Pill tone="warn">On, but waiting: push access</Pill> : <Pill>Off</Pill>}>
      <dl className="mb-3 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-2">
        <Fact label="Bank account in Xero">{push.account_name ?? "Not chosen"}{push.account_currency ? ` (${push.account_currency})` : ""}</Fact>
      </dl>
      {isAdmin && (push.status === "connected" || push.enabled) ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {push.status !== "connected" ? null : accounts ? (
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
              onClick={() => void act("switching", () => api("/accounting/push/settings", { method: "PUT", body: { enabled: !push.enabled } }), () => (push.enabled ? "Payments are off. Approved payments wait." : "Payments are on."))}>
              {push.enabled ? "Switch payments off" : "Switch payments on"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : null}

      {/* ready to push */}
      {push.status === "connected" ? (
        <Group id="push-ready" title="Payments that can be pushed">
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
        </Group>
      ) : null}

      {confirm ? (
        <div role="group" aria-label={`Confirm recording ${confirm.amount} ${confirm.currency} in Xero`} onKeyDown={(e) => { if (e.key === "Escape") closeConfirm(); }}
          className={confirmBox}>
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
            <Button variant="ghost" onClick={closeConfirm}>Not now</Button>
          </div>
        </div>
      ) : null}
      {waiting.length ? <Group id="push-waiting" title={`Waiting for approval (${waiting.length})`} hint={isAdmin ? approveHint : null}><ul className="flex flex-col gap-2" aria-label="Payments waiting for approval">{waiting.map(card)}</ul></Group> : null}
      {rest.length ? <Group id="push-open" title={`On the way or to fix (${rest.length})`}><ul className="flex flex-col gap-2" aria-label="Payments on the way or to fix">{rest.map(card)}</ul></Group> : null}
      {messages}
    </Workflow>
  );

  function rowActions(i: PushItem): ReactNode {
    const mine = i.prepared_by === me?.user.id;
    const what = `${i.amount} ${i.currency} on ${i.invoice_number ?? "the invoice"}`;
    const b: ReactNode[] = [];
    if (isAdmin && i.status === "waiting_approval") {
      b.push(<Button key="a" ref={(el) => { if (el) approveRefs.current.set(i.id, el); else approveRefs.current.delete(i.id); }} variant="accent" className={smallButton} aria-label={`Review and approve ${what}`}
        disabled={busy !== "" || !live} onClick={() => setConfirm(i)}>Review and approve</Button>);
    }
    if (isAdmin && (i.status === "failed" || i.status === "blocked")) b.push(<Button key="r" variant="ghost" className={smallButton} aria-label={`Retry ${what}`} disabled={busy !== ""} onClick={() => void act("retrying", () => api(`/accounting/push/${i.id}/retry`, { method: "POST" }), () => "Checked Xero again. It waits for approval.")}>Retry</Button>);
    if (isAdmin && i.status === "blocked" && i.possible_match_in_xero) b.push(<Button key="m" variant="ghost" className={smallButton} aria-label={`Mark ${what} as already in Xero`} disabled={busy !== ""} onClick={() => void act("marking", () => api(`/accounting/push/${i.id}/mark-in-xero`, { method: "POST" }), () => "Linked to the payment already in Xero. Nothing was sent.")}>Mark as already in Xero</Button>);
    if ((isAdmin || mine) && i.sends === 0 && ["waiting_approval", "approved", "blocked", "failed"].includes(i.status)) b.push(<Button key="c" variant="ghost" className={smallButton} aria-label={`Cancel the push of ${what}`} disabled={busy !== ""} onClick={() => void act("cancelling", () => api(`/accounting/push/${i.id}/cancel`, { method: "POST" }), () => "Cancelled. Nothing was sent.")}>Cancel</Button>);
    return b.length ? <span className="flex flex-wrap gap-1.5">{b}</span> : null;
  }
}


interface Entry { key: string; kind: PushKind; at: string; invoiceId: string | null; number: string; client: string; amount: string; label: string; tone: Tone; note: string | null; bad: boolean; calls: PushCall[] | undefined }
const FIRST = 10;
/** Every push of both kinds, newest first: what it was, how it ended and each call to Xero. Nothing is done from here. */
function PushHistory({ invoices, payments, failed }: { invoices: Parameters<typeof invoiceStatus>[0][] | null; payments: PushItem[] | null; failed: boolean }) {
  const [only, setOnly] = useState<"all" | PushKind>("all");
  const [all, setAll] = useState(false);
  const bad = (s: PushStatus) => s === "failed" || s === "blocked";
  const entries: Entry[] = [
    ...(invoices ?? []).map((p): Entry => ({ key: `i-${p.id}`, kind: "invoice", at: p.prepared_at ?? "", invoiceId: p.invoice_id, number: p.invoice_number, client: p.customer_name, amount: `${p.total} ${p.currency}`, label: invoiceStatus(p), tone: invoiceTone(p),
      note: p.status === "sent" && p.total_differs ? `In Xero, total differs: ${p.xero_total ? `${p.xero_total} ${p.currency} there` : "NoChase can't read it there"}` : p.last_error, bad: bad(p.status), calls: p.calls })),
    ...(payments ?? []).map((i): Entry => ({ key: `p-${i.id}`, kind: "payment", at: i.prepared_at ?? "", invoiceId: i.invoice_id ?? null, number: i.invoice_number ?? "Invoice", client: i.customer_name ?? "", amount: `${i.amount} ${i.currency}`, label: STATUS[i.status].label, tone: STATUS[i.status].tone,
      note: i.last_error, bad: bad(i.status), calls: i.calls })),
  ].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  const of = (k: typeof only) => (k === "all" ? entries : entries.filter((e) => e.kind === k));
  const shown = of(only);
  const loading = !failed && (invoices === null || payments === null);
  return (
    <section aria-labelledby="push-history" className="mt-4 border-t border-line pt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 id="push-history" className="text-[13.5px] font-semibold text-ink">Push history</h3>
        {entries.length ? (
          <div role="group" aria-label="Show in the push history" className="flex gap-1 rounded-lg bg-card p-1">
            {([["all", "All"], ["invoice", "Invoices"], ["payment", "Payments"]] as const).map(([k, l]) => (
              <button key={k} type="button" aria-pressed={only === k} onClick={() => { setOnly(k); setAll(false); }} className={cn("min-h-8 rounded-md px-3 text-[12.5px] font-medium", only === k ? "bg-panel text-ink shadow-sm" : "text-muted hover:text-ink")}>{l} ({of(k).length})</button>
            ))}
          </div>
        ) : null}
      </div>
      {loading ? <p className="text-[12.5px] text-muted">Loading…</p> : shown.length ? (
        <ul className="flex flex-col divide-y divide-line rounded-xl border border-edge" aria-label="Pushes, newest first">
          {(all ? shown : shown.slice(0, FIRST)).map((e) => (
            <li key={e.key} className="px-3 py-2 text-[12.5px]">
              <div className="grid gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"><KindIcon kind={e.kind} /><span className="text-muted">{e.kind === "invoice" ? "Invoice" : "Payment on"}</span><InvoiceLink id={e.invoiceId} number={e.number} /><span className="min-w-0 break-words text-muted">{e.client}</span></span>
                <span className="flex flex-wrap items-center gap-2 sm:justify-end"><span className="num font-semibold text-ink">{e.amount}</span><Pill tone={e.tone}>{e.label}</Pill></span>
              </div>
              {e.at ? <span className="block text-[11.5px] text-dim">Prepared {when(e.at)}</span> : null}
              {e.note ? <span className={cn("block break-words text-[12px]", e.bad ? "text-due" : "text-muted")}>{e.note}</span> : null}
              <Calls kind={e.kind} calls={e.calls} />
            </li>
          ))}
        </ul>
      ) : entries.length ? <p className="text-[12.5px] text-muted">No {only === "invoice" ? "invoices" : "payments"} pushed yet.</p>
        : failed ? null : <EmptyState icon={<CircleCheck size={18} />} title="No pushes yet">Invoices and payments sent to Xero, and what Xero answered, appear here.</EmptyState>}
      {failed ? <p className="mt-1 text-[12px] text-accent2">Part of the history couldn't be loaded. Try again above.</p> : null}
      {shown.length > FIRST ? <Button variant="ghost" className={cn("mt-2", smallButton)} aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${shown.length}`}</Button> : null}
      <p className="mt-2 text-[11.5px] text-dim">Up to the last 100 of each. Who prepared and approved each one, and when, is in the Activity log: <Link to="/settings/activity?action=invoice_push_sent" className="text-accent2 underline">invoices sent</Link>, <Link to="/settings/activity?action=push_sent" className="text-accent2 underline">payments sent</Link>.</p>
    </section>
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
