/**
 * Milestone 14 (D82, Razeen 2026-12-15 via Nasreen): create invoices made in NoChase in Xero, as drafts.
 *   - SendToXero, on the invoice page: "Send to Xero" prepares it, shows exactly what Xero will get, and an Admin approves;
 *   - XeroInvoicePanel, on the Xero page: the set-up (switch, sales account, tax rates) and every invoice sent or waiting.
 * Nothing is sent without an Admin's approval. Endpoints: /accounting/push/invoices (+ /:id/approve, /cancel, /retry,
 * /mark-in-xero) and /accounting/push/invoice-settings (+ /options).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpFromLine, CircleCheck, FileText, Send } from "lucide-react";
import { Button, EmptyState, ErrorNote, ErrorState, Panel, PanelTitle, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError } from "../lib/api";
import { refreshAll } from "./Activity";
import { cn } from "../lib/cn";
import { when } from "./Accounting";
import { composioUrl, OUTCOME } from "./XeroPush";

type Status = "waiting_approval" | "approved" | "sending" | "sent" | "failed" | "blocked" | "unknown" | "cancelled" | "deleted_in_xero";
interface Party { name: string; email: string | null; address: string | null }
interface Call { at: string; step: "lookup" | "contact" | "send"; http_status: number | null; outcome: string; detail: string | null }
export interface InvoicePush {
  id: string; status: Status; invoice_id: string; invoice_number: string; customer_name: string; currency: string; total: string; expected_xero_total: string; rounding_differs: boolean;
  contact_mode: "existing" | "create"; prepared_by: string; sends: number; next_attempt_at: string | null;
  content: {
    reference: string | null; issue_date: string; due_date: string; subtotal: string; tax: string; tax_rate: string; tax_name: string; account_code: string; account_name: string | null;
    lines: Array<{ description: string; quantity: string; unit_price: string; line_total: string }>; contact: Party;
  };
  xero_invoice_id: string | null; xero_status: string | null; xero_total: string | null; total_differs: boolean; possible_match_in_xero: string | null; last_error: string | null; calls?: Call[];
}
interface List { available: boolean; ready: boolean; items: InvoicePush[] }
interface Settings {
  available: boolean; enabled: boolean; push_status: "none" | "pending" | "connected" | "failed"; sales_account: { code: string; name: string | null } | null;
  tax_map: Array<{ rate: string; tax_type: string; tax_name: string }>; rates_in_use: string[];
}
interface Options { accounts: Array<{ code: string; name: string }>; tax_rates: Array<{ type: string; name: string; rate: string }> }

const STATUS: Record<Status, { label: string; tone: "ok" | "warn" | "neutral" | "accent" }> = {
  waiting_approval: { label: "Waiting for approval", tone: "warn" },
  approved: { label: "Approved, sending soon", tone: "neutral" },
  sending: { label: "Sending", tone: "neutral" },
  unknown: { label: "Checking Xero", tone: "warn" },
  sent: { label: "In Xero", tone: "ok" },
  failed: { label: "Failed", tone: "accent" },
  blocked: { label: "Blocked", tone: "accent" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  deleted_in_xero: { label: "Deleted in Xero", tone: "warn" },
};
/** What the invoice is in Xero now, in words. */
const IN_XERO: Record<string, string> = { DRAFT: "In Xero as a draft", SUBMITTED: "In Xero, waiting for approval there", AUTHORISED: "In Xero, approved", PAID: "In Xero, paid", VOIDED: "Voided in Xero", DELETED: "Deleted in Xero" };
const STEP: Record<Call["step"], string> = { lookup: "Looked for the invoice number", contact: "Looked up or added the client", send: "Created the invoice" };
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
const statusText = (p: InvoicePush) => (p.status === "sent" ? IN_XERO[p.xero_status ?? "DRAFT"] ?? "In Xero" : STATUS[p.status].label);
const underWay = (p: InvoicePush) => p.status === "approved" || p.status === "sending" || p.status === "unknown";
const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", ...(body === undefined ? {} : { body }) });

/** Runs one action, then puts the focus on its result, so it never drops to the page (as V12-W P2-1). */
function useAct(reload: () => Promise<void>) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<ApiError | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  async function act<T>(what: string, fn: () => Promise<T>, done: (r: T) => string) {
    setBusy(what); setError(null); setNotice(null);
    try { const said = done(await fn()); setNotice(said); await reload(); refreshAll(); if (said) setTimeout(() => statusRef.current?.focus(), 0); }
    catch (e) { setError(e instanceof ApiError ? e : "That didn't work. Try again."); await reload(); setTimeout(() => errorRef.current?.focus(), 0); }
    finally { setBusy(""); }
  }
  const messages = (
    <>
      <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 text-[12.5px] text-ok">{notice ?? ""}</p>
      {error ? <div ref={errorRef} tabIndex={-1}><ErrorNote>{typeof error === "string" ? error : error.message}</ErrorNote></div> : null}
    </>
  );
  return { busy, act, messages, errorCode: error instanceof ApiError ? error.code : null };
}

/** The list for one invoice, or for the business; looked at again every 20 seconds while something is being sent. */
function useInvoicePushes(path: string | null) {
  const [list, setList] = useState<List | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!path) return;
    try { const r = await api<Partial<List>>(path); setList({ available: Boolean(r.available), ready: Boolean(r.ready), items: r.items ?? [] }); setLoadError(null); }
    catch (e) { setLoadError(errText(e, "Could not load the invoices sent to Xero.")); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const fn = () => void load();
    window.addEventListener("nochase:refresh", fn);
    return () => window.removeEventListener("nochase:refresh", fn);
  }, [load]);
  const moving = (list?.items ?? []).some(underWay);
  useEffect(() => {
    if (!moving) return;
    const t = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(t);
  }, [moving, load]);
  return { list, loadError, load };
}

/** Exactly what Xero will get, as approved (plan 4.3). */
function Preview({ p }: { p: InvoicePush }) {
  const c = p.content;
  const money = (v: string) => `${v} ${p.currency}`;
  return (
    <div className="grid gap-2 text-[12.5px] sm:grid-cols-2">
      <dl className="min-w-0 rounded-lg border border-edge bg-panel p-2.5">
        <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">Client in Xero</dt>
        <dd className="mt-1 break-words text-ink"><b>{c.contact.name}</b> <span className="text-muted">({p.contact_mode === "create" ? "a new contact is added" : "already there"})</span></dd>
        {c.contact.email ? <dd className="break-words text-muted">{c.contact.email}</dd> : null}
        {c.contact.address ? <dd className="whitespace-pre-line break-words text-muted">{c.contact.address}</dd> : null}
      </dl>
      <dl className="min-w-0 rounded-lg border border-edge bg-panel p-2.5">
        <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">Invoice</dt>
        <dd className="mt-1 break-words text-ink"><b>{p.invoice_number}</b>, as a draft</dd>
        <dd className="text-muted">Dated {c.issue_date}, due {c.due_date}</dd>
        {c.reference ? <dd className="break-words text-muted">Reference {c.reference}</dd> : null}
        <dd className="break-words text-muted">Sales account {c.account_name ?? c.account_code} ({c.account_code})</dd>
      </dl>
      <div className="min-w-0 rounded-lg border border-edge bg-panel p-2.5 sm:col-span-2">
        <ul className="num flex flex-col divide-y divide-line" aria-label={`Lines of ${p.invoice_number} for Xero`}>
          {c.lines.map((l, k) => (
            <li key={k} className="flex items-start justify-between gap-3 py-1.5 first:pt-0"><span className="min-w-0 break-words">{l.description} <span className="text-muted">({l.quantity} × {l.unit_price})</span></span><span className="shrink-0">{l.line_total}</span></li>
          ))}
        </ul>
        <dl className="num mt-1 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-t border-line pt-1.5">
          <dt className="text-muted">Subtotal</dt><dd className="text-right">{money(c.subtotal)}</dd>
          <dt className="break-words text-muted">Tax {c.tax_rate}% (Xero: {c.tax_name})</dt><dd className="text-right">{money(c.tax)}</dd>
          <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{money(p.total)}</dd>
        </dl>
        {p.rounding_differs ? <p className="mt-1.5 text-[12px] font-semibold text-accent2">Xero rounds tax on every line, so its total will be {money(p.expected_xero_total)} instead of {money(p.total)}. Once approved in Xero, NoChase follows Xero&rsquo;s total.</p> : null}
      </div>
    </div>
  );
}

function Approve({ p, busy, onYes, onNo }: { p: InvoicePush; busy: boolean; onYes: () => void; onNo: () => void }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => { yes.current?.focus(); }, []);
  return (
    <div role="group" aria-label={`Confirm sending ${p.invoice_number} to Xero`} onKeyDown={(e) => { if (e.key === "Escape") onNo(); }} className="mt-3 flex flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3">
      <p className="text-[12.5px] font-semibold text-ink">Create this invoice in Xero, as a draft?</p>
      <Preview p={p} />
      <p className="text-[12px] text-muted">Your accountant approves the draft in Xero. From then on it&rsquo;s changed or voided there, and NoChase follows.</p>
      <div className="flex flex-wrap gap-2">
        <Button ref={yes} variant="accent" disabled={busy} onClick={onYes}>{busy ? "Checking Xero…" : "Approve and send"}</Button>
        <Button variant="ghost" onClick={onNo}>Not now</Button>
      </div>
    </div>
  );
}

/** The facts of one push, with Xero's answers. */
function Facts({ p }: { p: InvoicePush }) {
  const bad = p.status === "failed" || p.status === "blocked";
  return (
    <div className="text-[12.5px]">
      {p.status === "sent" && p.total_differs ? <p className="font-semibold text-accent2">In Xero, total differs: <span className="num">{p.xero_total} {p.currency}</span> there, {p.total} {p.currency} when it was sent.</p> : null}
      {p.last_error ? <p className={cn("break-words", bad ? "text-due" : "text-muted")}>{p.last_error}</p> : null}
      {(p.status === "unknown" || p.status === "approved") && p.next_attempt_at ? <p className="text-dim">Next try {when(p.next_attempt_at)}</p> : null}
      {p.status === "unknown" ? <p className="text-dim">Xero didn&rsquo;t answer clearly. NoChase looks for the invoice before sending again, so it can&rsquo;t be created twice; it can&rsquo;t be cancelled.</p> : null}
      {p.calls?.length ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11.5px] text-accent2">Calls to Xero ({p.calls.length})</summary>
          <ul className="mt-1 flex flex-col gap-0.5 text-[11.5px] text-muted">
            {p.calls.map((c, k) => <li key={k} className="break-words">{when(c.at)} · {STEP[c.step]} · {OUTCOME[c.outcome] ?? c.outcome}{c.http_status ? ` (${c.http_status})` : ""}{c.detail ? `: ${c.detail}` : ""}</li>)}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** The buttons of one push: approve (opens the facts first), retry, link, cancel. */
function Actions({ p, ready, busy, act, onApprove }: { p: InvoicePush; ready: boolean; busy: string; act: ReturnType<typeof useAct>["act"]; onApprove: () => void }) {
  const { me } = useAuth();
  const admin = me?.membership?.role === "admin";
  const cls = "px-3 py-1.5 text-xs";
  const url = `/accounting/push/invoices/${p.id}`;
  const b: ReactNode[] = [];
  if (admin && p.status === "waiting_approval") b.push(<Button key="a" id={`approve-${p.id}`} variant="accent" className={cls} aria-label={`Review and approve ${p.invoice_number}`} disabled={busy !== "" || !ready} onClick={onApprove}>Review and approve</Button>);
  if (admin && (p.status === "failed" || p.status === "blocked")) b.push(<Button key="r" variant="ghost" className={cls} aria-label={`Retry ${p.invoice_number}`} disabled={busy !== ""} onClick={() => void act("retrying", () => post<InvoicePush>(`${url}/retry`), (r) => (r.status === "sent" ? "It was already in Xero. Linked; nothing was sent." : "It waits for approval again."))}>Retry</Button>);
  if (admin && p.status === "blocked" && p.possible_match_in_xero) b.push(<Button key="m" variant="ghost" className={cls} aria-label={`Link ${p.invoice_number} to the invoice in Xero`} disabled={busy !== ""} onClick={() => void act("marking", () => post(`${url}/mark-in-xero`), () => "Linked to the invoice already in Xero. Nothing was sent.")}>It&rsquo;s this one: link it</Button>);
  if ((admin || p.prepared_by === me?.user.id) && p.sends === 0 && ["waiting_approval", "approved", "blocked", "failed"].includes(p.status)) b.push(<Button key="c" variant="ghost" className={cls} aria-label={`Cancel sending ${p.invoice_number}`} disabled={busy !== ""} onClick={() => void act("cancelling", () => post(`${url}/cancel`), () => "Cancelled. Nothing was sent.")}>Cancel</Button>);
  return b.length ? <span className="flex flex-wrap gap-1.5">{b}</span> : null;
}

/** On the page of an invoice made in NoChase: its state in Xero, and "Send to Xero" when it can be sent. Shows nothing while the server switch is off. */
export function SendToXero({ invoiceId, number, lifecycle, linked, onChanged }: { invoiceId: string; number: string; lifecycle: string; linked: boolean; onChanged: () => void }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const { list, loadError, load } = useInvoicePushes(`/accounting/push/invoices?invoice_id=${invoiceId}`);
  const { busy, act, messages } = useAct(async () => { await load(); onChanged(); });
  const [confirm, setConfirm] = useState(false);
  const p = list?.items[0];
  // it became linked in the background: the page shows Void and payments again by what is true now
  const sent = p?.status === "sent";
  useEffect(() => { if (sent && !linked) onChanged(); }, [sent]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list?.available || (loadError && !list)) return null;
  const canPrepare = role === "admin" || role === "member";
  const replaceable = !p || p.status === "cancelled" || p.status === "deleted_in_xero" || ((p.status === "blocked" || p.status === "failed") && p.sends === 0 && (role === "admin" || p.prepared_by === me?.user.id));
  const offer = lifecycle === "open" && !linked && replaceable;
  if (!p && !offer) return null;
  const close = () => { setConfirm(false); setTimeout(() => document.getElementById(p ? `approve-${p.id}` : "send-to-xero")?.focus(), 0); };
  return (
    <Panel>
      <PanelTitle aside={p ? <Pill tone={p.status === "sent" && p.total_differs ? "warn" : STATUS[p.status].tone}>{statusText(p)}</Pill> : undefined}>Xero</PanelTitle>
      {p ? <Facts p={p} /> : null}
      {p?.status === "waiting_approval" && !confirm ? <div className="mt-2"><p className="mb-2 text-[12.5px] text-muted">{role === "admin" ? "Check what Xero will get, then approve." : "An Admin approves it before anything is sent."}</p><Preview p={p} /></div> : null}
      {p && !confirm ? <div className="mt-2"><Actions p={p} ready={list.ready} busy={busy} act={act} onApprove={() => setConfirm(true)} /></div> : null}
      {p && confirm && p.status === "waiting_approval" ? (
        <Approve p={p} busy={busy === "approving"} onNo={close}
          onYes={() => void act("approving", () => post(`/accounting/push/invoices/${p.id}/approve`), () => "Approved. NoChase creates it in Xero in a moment; this page updates by itself.").then(() => setConfirm(false))} />
      ) : null}
      {offer ? (
        list.ready ? (
          canPrepare ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button id="send-to-xero" variant="accent" disabled={busy !== ""} onClick={() => void act("preparing", () => post("/accounting/push/invoices", { invoice_id: invoiceId }), () => (role === "admin" ? "Ready: check what Xero will get, then approve." : "Ready. An Admin approves it before anything is sent."))}>
                <Send size={14} className="mr-1.5 inline" aria-hidden />{busy === "preparing" ? "Checking Xero…" : p && p.status !== "cancelled" ? "Send to Xero again" : "Send to Xero"}
              </Button>
              <span className="text-[12px] text-muted">Creates {number} in Xero as a draft, after an Admin approves.</span>
            </div>
          ) : null
        ) : <p className="mt-1 text-[12.5px] text-muted">Sending invoices to Xero is off. An Admin switches it on on the <Link to="/integrations/xero" className="text-accent2 underline">Xero page</Link>.</p>
      ) : null}
      {messages}
    </Panel>
  );
}

/** On the Xero page: the set-up and every invoice sent or waiting. */
export function XeroInvoicePanel({ connected }: { connected: boolean }) {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const { list, loadError, load } = useInvoicePushes(connected ? "/accounting/push/invoices" : null);
  const [s, setS] = useState<Settings | null>(null);
  const [opts, setOpts] = useState<Options | null>(null);
  const [account, setAccount] = useState("");
  const [map, setMap] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<InvoicePush | null>(null);
  const loadSettings = useCallback(async () => { if (connected) setS(await api<Settings>("/accounting/push/invoice-settings").catch(() => null)); }, [connected]);
  useEffect(() => { void loadSettings(); }, [loadSettings]);
  const { busy, act, messages, errorCode } = useAct(async () => { await Promise.all([load(), loadSettings()]); });
  if (!connected || !s?.available) return null; // the server switch is off: the push panel says so

  const ready = s.push_status === "connected";
  const items = list?.items ?? [];
  // the percentages that need a Xero tax rate: those on invoices that can be sent, and those matched already
  const rates = [...new Set([...s.rates_in_use, ...s.tax_map.map((t) => t.rate)])].sort((a, b) => Number(a) - Number(b));
  const missing = s.rates_in_use.filter((r) => !s.tax_map.some((t) => t.rate === r));
  async function edit() {
    const o = await api<Options>("/accounting/push/invoice-settings/options");
    setOpts(o); setAccount(s?.sales_account?.code ?? "");
    const next: Record<string, string> = {};
    for (const r of rates) {
      const same = o.tax_rates.filter((t) => Number(t.rate) === Number(r));
      next[r] = s?.tax_map.find((t) => t.rate === r)?.tax_type ?? (same.length === 1 ? same[0]!.type : "");
    }
    setMap(next);
    return o;
  }
  async function signIn() {
    const r = await post<{ redirect_url: string }>("/accounting/push/connect");
    if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
    window.location.assign(r.redirect_url);
  }
  const select = "min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 py-1.5";
  return (
    <Panel>
      <h2 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
        <span className="flex items-center gap-2"><span aria-hidden className={cn("grid h-7 w-7 place-items-center rounded-lg", s.enabled && ready ? "bg-accent/15 text-accent2" : "bg-card2 text-muted")}><ArrowUpFromLine size={15} /></span>Send invoices to Xero</span>
        <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-muted">NoChase → Xero</span>
      </h2>
      <p className="mb-3 text-[12.5px] text-muted">Invoices made in NoChase, created in Xero as drafts after an Admin approves each one. Open an issued invoice and press Send to Xero.</p>
      <dl className="mb-3 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-3">
        <Fact label="Sending invoices">{s.enabled && ready ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>}</Fact>
        <Fact label="Sales account in Xero">{s.sales_account ? `${s.sales_account.name ?? "Account"} (${s.sales_account.code})` : "Not chosen"}</Fact>
        <Fact label="Tax rates">{s.tax_map.length ? s.tax_map.map((t) => <span key={t.rate} className="block">{t.rate}% = {t.tax_name}</span>) : "Not matched"}{missing.length ? <span className="block text-accent2">Not matched: {missing.map((r) => `${r}%`).join(", ")}</span> : null}</Fact>
      </dl>
      {!ready ? <p className="mb-3 text-[12.5px] text-muted">{isAdmin ? "Set up push first (under Push to Xero)." : "An Admin sets up push access first."}</p> : isAdmin ? (
        opts ? (
          <form aria-label="Sales account and tax rates" className="mb-3 flex flex-col gap-2 rounded-xl bg-card p-3 text-[12.5px]" onSubmit={(e) => {
            e.preventDefault();
            void act("saving", () => api("/accounting/push/invoice-settings", { method: "PUT", body: { sales_account_code: account, tax_map: Object.entries(map).filter(([, t]) => t).map(([rate, tax_type]) => ({ rate, tax_type })) } }), () => { setOpts(null); return "Saved."; });
          }}>
            <label className="flex min-w-0 flex-wrap items-center gap-2"><span className="w-32 shrink-0">Sales account</span>
              <select autoFocus className={select} value={account} required onChange={(e) => setAccount(e.target.value)}><option value="">Choose…</option>{opts.accounts.map((a) => <option key={a.code} value={a.code}>{a.name} ({a.code})</option>)}</select></label>
            {rates.map((r) => {
              const same = opts.tax_rates.filter((t) => Number(t.rate) === Number(r));
              return (
                <label key={r} className="flex min-w-0 flex-wrap items-center gap-2"><span className="w-32 shrink-0">Tax {r}% is</span>
                  {same.length ? <select className={select} value={map[r] ?? ""} onChange={(e) => setMap((m) => ({ ...m, [r]: e.target.value }))}><option value="">Not matched</option>{same.map((t) => <option key={t.type} value={t.type}>{t.name} ({t.rate}%)</option>)}</select>
                    : <span className="text-muted">Xero has no {r}% tax rate for sales. Add it in Xero, then open this again.</span>}</label>
              );
            })}
            {!rates.length ? <p className="text-muted">No tax percentages to match yet: they appear here once you make an invoice.</p> : null}
            <div className="flex flex-wrap gap-2"><Button type="submit" variant="accent" disabled={busy !== "" || !account}>{busy === "saving" ? "Saving…" : "Save"}</Button><Button type="button" variant="ghost" onClick={() => setOpts(null)}>Close</Button></div>
          </form>
        ) : (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button variant={s.sales_account && !missing.length ? "ghost" : "accent"} disabled={busy !== ""} onClick={() => void act("options", edit, () => "")}>{busy === "options" ? "Loading…" : s.sales_account ? "Change account and tax rates" : "Choose account and tax rates"}</Button>
            <Button variant={s.enabled ? "ghost" : "accent"} disabled={busy !== "" || (!s.enabled && !s.sales_account)}
              onClick={() => void act("switching", () => api("/accounting/push/invoice-settings", { method: "PUT", body: { enabled: !s.enabled } }), () => (s.enabled ? "Sending invoices is off. Approved invoices wait." : "Sending invoices is on."))}>
              {busy === "switching" ? "Checking Xero…" : s.enabled ? "Switch sending invoices off" : "Switch sending invoices on"}
            </Button>
            <Button variant={errorCode === "push_permissions" ? "accent" : "ghost"} disabled={busy !== ""} onClick={() => void act("opening", signIn, () => "Opening the sign-in…")}>{busy === "opening" ? "Opening…" : "Sign in again"}</Button>
          </div>
        )
      ) : null}
      {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : null}
      {confirm ? (
        <Approve p={confirm} busy={busy === "approving"} onNo={() => { const id = confirm.id; setConfirm(null); setTimeout(() => document.getElementById(`approve-${id}`)?.focus(), 0); }}
          onYes={() => { const c = confirm; void act("approving", () => post(`/accounting/push/invoices/${c.id}/approve`), () => "Approved. NoChase creates it in Xero in a moment; this list updates by itself.").then(() => setConfirm(null)); }} />
      ) : null}
      {items.length ? (
        <ul className="mt-2 flex flex-col gap-2" aria-label="Invoices sent to Xero, newest first">
          {items.map((p) => (
            <li key={p.id} className="grid gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <span className="flex flex-wrap items-center gap-2"><FileText size={14} aria-hidden className="text-dim" /><Link to={`/invoices/${p.invoice_id}`} className="break-words font-semibold text-ink underline decoration-line underline-offset-2 hover:text-accent2">{p.invoice_number}</Link><span className="min-w-0 break-words text-muted">{p.customer_name}</span><Pill tone={p.status === "sent" && p.total_differs ? "warn" : STATUS[p.status].tone}>{statusText(p)}</Pill></span>
                <span className="num mt-0.5 block font-semibold text-ink">{p.total} {p.currency}</span>
                <Facts p={p} />
              </div>
              <Actions p={p} ready={Boolean(list?.ready)} busy={busy} act={act} onApprove={() => setConfirm(p)} />
            </li>
          ))}
        </ul>
      ) : list ? <EmptyState icon={<CircleCheck size={18} />} title="No invoices sent yet">Invoices sent to Xero, and what Xero answered, appear here.</EmptyState> : <p className="text-[12.5px] text-muted">Loading…</p>}
      {messages}
    </Panel>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">{label}</dt><dd className="mt-0.5 break-words text-ink">{children}</dd></div>;
}
