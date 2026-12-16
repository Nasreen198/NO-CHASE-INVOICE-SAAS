/**
 * Milestone 14 (D82, Razeen 2026-12-15 via Nasreen): create invoices made in NoChase in Xero, as drafts.
 *   - SendToXero, on the invoice page: "Send to Xero" prepares it, shows exactly what Xero will get, and an Admin approves;
 *   - InvoicesPush, under "Push to Xero" on the Xero page: the set-up (switch, sales account, tax rates) and every invoice
 *     that isn't finished. Finished ones are in the push history there (XeroPush.tsx).
 * Nothing is sent without an Admin's approval. Endpoints: /accounting/push/invoices (+ /:id/approve, /cancel, /retry,
 * /mark-in-xero) and /accounting/push/invoice-settings (+ /options).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Send } from "lucide-react";
import { Button, ErrorNote, ErrorState, Panel, PanelTitle, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api } from "../lib/api";
import { cn } from "../lib/cn";
import { when } from "./Accounting";
import { Calls, confirmBox, errText, Fact, Group, isDone, PushCard, smallButton, STATUS, underWay, useAct, Workflow, type Act, type PushCall, type PushStatus } from "./XeroPushParts";

interface Party { name: string; email: string | null; address: string | null }
export interface InvoicePush {
  id: string; status: PushStatus; invoice_id: string; invoice_number: string; customer_name: string; currency: string; total: string; expected_xero_total: string; rounding_differs: boolean;
  contact_mode: "existing" | "create"; prepared_by: string; sends: number; next_attempt_at: string | null;
  content: {
    reference: string | null; issue_date: string; due_date: string; subtotal: string; tax: string; tax_rate: string; tax_name: string; account_code: string; account_name: string | null;
    lines: Array<{ description: string; quantity: string; unit_price: string; line_total: string }>; contact: Party;
  };
  xero_invoice_id: string | null; xero_status: string | null; xero_total: string | null; total_differs: boolean; possible_match_in_xero: string | null; last_error: string | null; calls?: PushCall[]; prepared_at?: string;
}
interface List { available: boolean; ready: boolean; items: InvoicePush[] }
interface Settings {
  available: boolean; enabled: boolean; push_status: "none" | "pending" | "connected" | "failed"; sales_account: { code: string; name: string | null } | null;
  tax_map: Array<{ rate: string; tax_type: string; tax_name: string }>; rates_in_use: string[];
}
interface Options { accounts: Array<{ code: string; name: string }>; tax_rates: Array<{ type: string; name: string; rate: string }> }

/** What the invoice is in Xero now, in words. */
const IN_XERO: Record<string, string> = { DRAFT: "In Xero as a draft", SUBMITTED: "In Xero, waiting for approval there", AUTHORISED: "In Xero, approved", PAID: "In Xero, paid", VOIDED: "Voided in Xero", DELETED: "Deleted in Xero" };
const LINKED = "Linked to the invoice already in Xero. Nothing was sent.";
export const invoiceStatus = (p: InvoicePush) => (p.status === "sent" ? IN_XERO[p.xero_status ?? "DRAFT"] ?? "In Xero" : STATUS[p.status].label);
export const invoiceTone = (p: InvoicePush) => (p.status === "sent" && p.total_differs ? "warn" : STATUS[p.status].tone);
const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: "POST", ...(body === undefined ? {} : { body }) });

/** The list for one invoice, or for the business; looked at again every 20 seconds while something is being sent. */
export function useInvoicePushes(path: string | null) {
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
  const moving = (list?.items ?? []).some((p) => underWay(p.status));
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
    <div role="group" aria-label={`Confirm sending ${p.invoice_number} to Xero`} onKeyDown={(e) => { if (e.key === "Escape") onNo(); }} className={confirmBox}>
      <p className="text-[12.5px] font-semibold text-ink">Create this invoice in Xero, as a draft?</p>
      <Preview p={p} />
      <p className="text-[12px] text-muted">Your accountant approves the draft in Xero. From then on it&rsquo;s changed or voided there, and NoChase follows. Notes on the invoice aren&rsquo;t sent.</p>
      <div className="flex flex-wrap gap-2">
        <Button ref={yes} variant="accent" disabled={busy} onClick={onYes}>{busy ? "Checking Xero…" : "Approve and send"}</Button>
        <Button variant="ghost" onClick={onNo}>Not now</Button>
      </div>
    </div>
  );
}

interface Match { number: string; status: string; contact_name: string | null; same_contact: boolean; total: string; currency: string; date: string; due_date: string }
/** "It's this one": what that invoice is in Xero next to this one, before linking them (V14-07). */
function LinkIt({ p, busy, onYes, onNo }: { p: InvoicePush; busy: boolean; onYes: () => void; onNo: () => void }) {
  const [m, setM] = useState<Match | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    box.current?.focus();
    api<Match>(`/accounting/push/invoices/${p.id}/match`).then((r) => { if (live) setM(r); }).catch((e: unknown) => { if (live) setError(errText(e, "Xero couldn't be read. Try again.")); });
    return () => { live = false; };
  }, [p.id]);
  const rows: Array<[string, string, string]> = m ? [
    ["Client", m.contact_name ?? "Not known", p.content.contact.name], ["Total", `${m.total} ${m.currency}`, `${p.total} ${p.currency}`],
    ["Dates", `${m.date}, due ${m.due_date}`, `${p.content.issue_date}, due ${p.content.due_date}`]] : [];
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={`Confirm linking ${p.invoice_number}`} onKeyDown={(e) => { if (e.key === "Escape") onNo(); }} className={confirmBox}>
      <p className="font-semibold text-ink">Is the {p.invoice_number} in Xero this invoice?</p>
      {error ? <ErrorNote>{error}</ErrorNote> : !m ? <p role="status" className="text-muted">Reading it from Xero…</p> : (
        <dl className="flex flex-col gap-1.5">
          {rows.map(([k, x, n]) => <div key={k} className="min-w-0"><dt className="text-dim">{k}</dt><dd className="break-words text-ink">Xero: {x}</dd><dd className="break-words text-muted">NoChase: {n}</dd></div>)}
        </dl>
      )}
      {m && !m.same_contact ? <p className="font-semibold text-accent2">It belongs to another contact in Xero. Link it only if you&rsquo;re sure; the client itself isn&rsquo;t linked to that contact.</p> : null}
      <p className="text-[12px] text-muted">Once linked, NoChase follows that invoice. Nothing is sent.</p>
      <div className="flex flex-wrap gap-2"><Button variant="accent" disabled={busy || !m} onClick={onYes}>{busy ? "Linking…" : "Yes, link it"}</Button><Button variant="ghost" onClick={onNo}>Not now</Button></div>
    </div>
  );
}

/** The facts of one push, with Xero's answers. */
function Facts({ p, ready }: { p: InvoicePush; ready: boolean }) {
  const bad = p.status === "failed" || p.status === "blocked";
  return (
    <div className="text-[12.5px]">
      {p.status === "sent" && p.total_differs ? <p className="font-semibold text-accent2">In Xero, total differs: {p.xero_total ? <><span className="num">{p.xero_total} {p.currency}</span> there, </> : "NoChase can't read the total there; it was "}<span className="num">{p.total} {p.currency}</span> when it was sent.</p> : null}
      {p.last_error ? <p className={cn("break-words", bad ? "text-due" : "text-muted")}>{p.last_error}</p> : null}
      {ready && (p.status === "unknown" || p.status === "approved") && p.next_attempt_at ? <p className="text-dim">Next try {when(p.next_attempt_at)}</p> : null}
      {p.status === "unknown" ? <p className="text-dim">Xero didn&rsquo;t answer clearly. NoChase looks for the invoice before sending again, so it can&rsquo;t be created twice; it can&rsquo;t be cancelled.</p> : null}
      <Calls kind="invoice" calls={p.calls} />
    </div>
  );
}

/** The buttons of one push: approve (opens the facts first), retry, link, cancel. */
function Actions({ p, ready, busy, act, onApprove, onLink, prepareHere }: { p: InvoicePush; ready: boolean; busy: string; act: Act; onApprove: () => void; onLink: () => void; prepareHere?: boolean }) {
  const { me } = useAuth();
  const admin = me?.membership?.role === "admin";
  const cls = smallButton;
  const url = `/accounting/push/invoices/${p.id}`;
  const b: ReactNode[] = [];
  if (admin && p.status === "waiting_approval") b.push(<Button key="a" id={`approve-${p.id}`} variant="accent" className={cls} aria-label={`Review and approve ${p.invoice_number}`} disabled={busy !== "" || !ready} onClick={onApprove}>Review and approve</Button>);
  // blocked before anything was sent: what was prepared doesn't hold any more, so it's prepared again (retrying the same would block again)
  const stale = p.status === "blocked" && p.sends === 0;
  if (prepareHere && stale && (admin || p.prepared_by === me?.user.id)) b.push(<Button key="p" variant="ghost" className={cls} aria-label={`Prepare ${p.invoice_number} again`} disabled={busy !== "" || !ready} onClick={() => void act("preparing", () => post("/accounting/push/invoices", { invoice_id: p.invoice_id }), () => "Prepared again. It waits for approval.")}>Prepare again</Button>);
  if (admin && (p.status === "failed" || (p.status === "blocked" && !stale))) b.push(<Button key="r" variant="ghost" className={cls} aria-label={`Retry ${p.invoice_number}`} disabled={busy !== ""} onClick={() => void act("retrying", () => post<InvoicePush>(`${url}/retry`), (r) => (r.status === "sent" ? "It was already in Xero. Linked; nothing was sent." : "It waits for approval again."))}>Retry</Button>);
  if (admin && p.status === "blocked" && p.possible_match_in_xero) b.push(<Button key="m" variant="ghost" className={cls} aria-label={`Link ${p.invoice_number} to the invoice in Xero`} id={`link-${p.id}`} disabled={busy !== ""} onClick={onLink}>It&rsquo;s this one: link it</Button>);
  if ((admin || p.prepared_by === me?.user.id) && p.sends === 0 && ["waiting_approval", "approved", "blocked", "failed"].includes(p.status)) b.push(<Button key="c" variant="ghost" className={cls} aria-label={`Cancel sending ${p.invoice_number}`} disabled={busy !== ""} onClick={() => void act("cancelling", () => post(`${url}/cancel`), () => "Cancelled. Nothing was sent.")}>Cancel</Button>);
  if (!b.length) return null;
  const waits = admin && !ready && (p.status === "waiting_approval" || (prepareHere && stale));
  return <span className="flex min-w-0 flex-col gap-1"><span className="flex flex-wrap gap-1.5">{b}</span>{waits ? <span className="text-[11.5px] text-muted">Sending invoices is off; switch it on first.</span> : null}</span>;
}

/** On the page of an invoice made in NoChase: its state in Xero, and "Send to Xero" when it can be sent. Shows nothing while the server switch is off. */
export function SendToXero({ invoiceId, number, lifecycle, linked, onChanged, onMayBeInXero }: { invoiceId: string; number: string; lifecycle: string; linked: boolean; onChanged: () => void; onMayBeInXero?: (yes: boolean) => void }) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const { list, loadError, load } = useInvoicePushes(`/accounting/push/invoices?invoice_id=${invoiceId}`);
  const { busy, act, messages } = useAct(async () => { await load(); onChanged(); });
  const [confirm, setConfirm] = useState(false);
  const [linking, setLinking] = useState(false);
  const p = list?.items[0];
  // sent, or perhaps: the server refuses a void until it's known, so the page doesn't offer it (V14-12)
  const mayBe = Boolean(p && (p.status === "sending" || p.status === "unknown" || (p.sends > 0 && (p.status === "blocked" || p.status === "failed"))));
  useEffect(() => { onMayBeInXero?.(mayBe); }, [mayBe]); // eslint-disable-line react-hooks/exhaustive-deps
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
      <PanelTitle aside={p ? <Pill tone={invoiceTone(p)}>{invoiceStatus(p)}</Pill> : undefined}>Xero</PanelTitle>
      {p ? <Facts p={p} ready={list.ready} /> : null}
      {p?.status === "waiting_approval" && !confirm ? <div className="mt-2"><p className="mb-2 text-[12.5px] text-muted">{role === "admin" ? "Check what Xero will get, then approve." : "An Admin approves it before anything is sent."}</p><Preview p={p} /></div> : null}
      {p && !confirm && !linking ? <div className="mt-2"><Actions p={p} ready={list.ready} busy={busy} act={act} onApprove={() => setConfirm(true)} onLink={() => setLinking(true)} /></div> : null}
      {p && linking && p.status === "blocked" ? (
        <LinkIt p={p} busy={busy === "marking"} onNo={() => { setLinking(false); setTimeout(() => document.getElementById(`link-${p.id}`)?.focus(), 0); }}
          onYes={() => void act("marking", () => post(`/accounting/push/invoices/${p.id}/mark-in-xero`), () => LINKED).then(() => setLinking(false))} />
      ) : null}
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

/** "Invoices" under Push to Xero: its own switch, sales account and tax rates, and every invoice that isn't finished. */
export function InvoicesPush({ pushes, onChanged, onPermissions }: { pushes: ReturnType<typeof useInvoicePushes>; onChanged: () => void; onPermissions: (missing: boolean) => void }) {
  const { me } = useAuth();
  const isAdmin = me?.membership?.role === "admin";
  const { list, loadError, load } = pushes;
  const [s, setS] = useState<Settings | null>(null);
  const [opts, setOpts] = useState<Options | null>(null);
  const [account, setAccount] = useState("");
  const [map, setMap] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<InvoicePush | null>(null);
  const [linking, setLinking] = useState<InvoicePush | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const loadSettings = useCallback(async () => {
    try {
      const r = await api<Partial<Settings>>("/accounting/push/invoice-settings");
      setS({ available: Boolean(r.available), enabled: Boolean(r.enabled), push_status: r.push_status ?? "none", sales_account: r.sales_account ?? null, tax_map: r.tax_map ?? [], rates_in_use: r.rates_in_use ?? [] });
      setSettingsError(null);
    }
    catch (e) { setSettingsError(errText(e, "Could not load the settings for invoices.")); }
  }, []);
  useEffect(() => {
    const fn = () => void loadSettings();
    fn();
    window.addEventListener("nochase:refresh", fn); // access set up or removed above: say what is true now
    return () => window.removeEventListener("nochase:refresh", fn);
  }, [loadSettings]);
  const { busy, act, messages, errorCode } = useAct(async () => { onChanged(); await Promise.all([load(), loadSettings()]); });
  useEffect(() => { onPermissions(errorCode === "push_permissions"); }, [errorCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const access = s?.push_status === "connected";
  const on = Boolean(s?.enabled && access);
  const ready = Boolean(list?.ready);
  const open = (list?.items ?? []).filter((p) => !isDone(p.status));
  const waiting = open.filter((p) => p.status === "waiting_approval");
  const rest = open.filter((p) => p.status !== "waiting_approval");
  // the percentages that need a Xero tax rate: those on invoices that can be sent, and those matched already
  const rates = s ? [...new Set([...s.rates_in_use, ...s.tax_map.map((t) => t.rate)])].sort((a, b) => Number(a) - Number(b)) : [];
  const missing = s ? s.rates_in_use.filter((r) => !s.tax_map.some((t) => t.rate === r)) : [];
  async function edit() {
    const o = await api<Options>("/accounting/push/invoice-settings/options");
    setOpts(o); setAccount(o.accounts.some((a) => a.code === s?.sales_account?.code) ? s!.sales_account!.code : "");
    const next: Record<string, string> = {};
    for (const r of rates) {
      const same = o.tax_rates.filter((t) => Number(t.rate) === Number(r));
      // a saved match Xero no longer has (archived, or another percentage now) is dropped, or nothing could be saved (V14-09)
      const saved = s?.tax_map.find((t) => t.rate === r)?.tax_type;
      next[r] = saved && same.some((t) => t.type === saved) ? saved : same.length === 1 ? same[0]!.type : "";
    }
    setMap(next);
    return o;
  }
  const back = (id: string) => setTimeout(() => document.getElementById(id)?.focus(), 0);
  const card = (p: InvoicePush) => (
    <PushCard key={p.id} kind="invoice" invoiceId={p.invoice_id} number={p.invoice_number} client={p.customer_name} label={p.status === "approved" && s && !on ? "Approved, waiting: invoices are off" : invoiceStatus(p)} tone={invoiceTone(p)} amount={`${p.total} ${p.currency}`}
      extra={<> · due {p.content.due_date}</>}
      actions={<Actions p={p} ready={ready} busy={busy} act={act} prepareHere onApprove={() => { setLinking(null); setConfirm(p); }} onLink={() => { setConfirm(null); setLinking(p); }} />}>
      <Facts p={p} ready={ready} />
    </PushCard>
  );
  const select = "min-w-0 max-w-full rounded-lg border border-line bg-panel px-2 py-1.5";
  return (
    <Workflow id="push-invoices" kind="invoice" title="Invoices" text="Create invoices in Xero from NoChase, as drafts your accountant approves there." on={s ? (on ? <Pill tone="ok">On</Pill> : <Pill>Off</Pill>) : null}>
      {settingsError ? <ErrorState message={settingsError} onRetry={() => void loadSettings()} /> : !s ? <p className="text-[12.5px] text-muted">Loading…</p> : (
        <>
          <dl className="mb-3 grid gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-2">
            <Fact label="Sales account in Xero">{s.sales_account ? `${s.sales_account.name ?? "Account"} (${s.sales_account.code})` : "Not chosen"}</Fact>
            <Fact label="Tax rates">{s.tax_map.length ? s.tax_map.map((t) => <span key={t.rate} className="block">{t.rate}% = {t.tax_name}</span>) : missing.length ? null : "None yet"}{missing.length ? <span className="block text-accent2">Not matched: {missing.map((r) => `${r}%`).join(", ")}</span> : null}</Fact>
          </dl>
          {isAdmin && access ? (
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
                  onClick={() => void act("switching", () => api("/accounting/push/invoice-settings", { method: "PUT", body: { enabled: !s.enabled } }), () => (s.enabled ? "Invoices are off. Approved invoices wait." : "Invoices are on."))}>
                  {busy === "switching" ? "Checking Xero…" : s.enabled ? "Switch invoices off" : "Switch invoices on"}
                </Button>
              </div>
            )
          ) : null}
        </>
      )}
      {loadError ? <ErrorState message={loadError} onRetry={() => void load()} /> : null}
      <p className="text-[12.5px] text-muted">To push one, open an issued invoice made in NoChase and press Send to Xero. <Link to="/invoices" className="text-accent2 underline">Open invoices</Link></p>
      {confirm ? (
        <Approve p={confirm} busy={busy === "approving"} onNo={() => { const id = confirm.id; setConfirm(null); back(`approve-${id}`); }}
          onYes={() => { const c = confirm; void act("approving", () => post(`/accounting/push/invoices/${c.id}/approve`), () => "Approved. NoChase creates it in Xero in a moment; this list updates by itself.").then(() => setConfirm(null)); }} />
      ) : null}
      {linking ? (
        <LinkIt p={linking} busy={busy === "marking"} onNo={() => { const id = linking.id; setLinking(null); back(`link-${id}`); }}
          onYes={() => { const l = linking; void act("marking", () => post(`/accounting/push/invoices/${l.id}/mark-in-xero`), () => LINKED).then(() => setLinking(null)); }} />
      ) : null}
      {waiting.length ? <Group id="inv-waiting" title={`Waiting for approval (${waiting.length})`}><ul className="flex flex-col gap-2" aria-label="Invoices waiting for approval">{waiting.map(card)}</ul></Group> : null}
      {rest.length ? <Group id="inv-open" title={`On the way or to fix (${rest.length})`}><ul className="flex flex-col gap-2" aria-label="Invoices on the way or to fix">{rest.map(card)}</ul></Group> : null}
      {messages}
    </Workflow>
  );
}
