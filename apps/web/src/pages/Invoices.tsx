import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download, FileText } from "lucide-react";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill, SkeletonRows, useMedia } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, download, type InvoiceListItem, type InvoiceRow } from "../lib/api";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";
import { refreshAll } from "../components/Activity";
import { pushLive } from "../components/XeroPush";
import type { Info as BooksInfo } from "../components/Accounting";

const selectClass = fieldClass;

/** Status from the rules engine: always text plus colour, never colour alone (REQ-UI-002). */
export function StatusPill({ i }: { i: Pick<InvoiceRow, "status"> }) {
  return <Pill tone={i.status.tone}>{i.status.label}</Pill>;
}

/** Today in the business's time zone, as YYYY-MM-DD (the server checks the same way; V2-17). */
export function todayIn(timeZone: string | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
const PAGE = 100;

/** Phase B: orders for the loaded rows (the API returns them by due date). Balances are compared within one currency. */
const SORTS = {
  due: { label: "Due date, oldest first", cmp: (a: InvoiceRow, b: InvoiceRow) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") },
  due_desc: { label: "Due date, newest first", cmp: (a: InvoiceRow, b: InvoiceRow) => (b.due_date ?? "0000").localeCompare(a.due_date ?? "0000") },
  balance: { label: "Balance, highest first (by currency)", cmp: (a: InvoiceRow, b: InvoiceRow) => a.currency.localeCompare(b.currency) || (BigInt(b.balance_minor) > BigInt(a.balance_minor) ? 1 : BigInt(b.balance_minor) < BigInt(a.balance_minor) ? -1 : 0) },
  client: { label: "Client, A to Z", cmp: (a: InvoiceRow, b: InvoiceRow) => a.customer_name.localeCompare(b.customer_name) || (a.due_date ?? "").localeCompare(b.due_date ?? "") },
  number: { label: "Invoice number", cmp: (a: InvoiceRow, b: InvoiceRow) => a.invoice_number.localeCompare(b.invoice_number, undefined, { numeric: true }) },
} as const;
type SortKey = keyof typeof SORTS;

/** FR-04: record a payment, credit note or reversal against one invoice. */
export function PaymentForm({ invoice, onDone, onCancel }: { invoice: InvoiceListItem; onDone: (msg: string) => void; onCancel: () => void }) {
  const { me } = useAuth();
  const today = todayIn(me?.business?.time_zone);
  const [kind, setKind] = useState("payment");
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = invoice.id.slice(0, 8);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ warnings: Array<{ message: string }> }>(`/invoices/${invoice.id}/payments`, {
        method: "POST", body: { kind, amount: amount.trim(), currency: invoice.currency, paid_on: paidOn, reference: reference.trim() || undefined },
      });
      onDone(r.warnings[0]?.message ?? `Recorded on ${invoice.invoice_number}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not record the payment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl bg-card p-3 sm:grid-cols-2 lg:grid-cols-5" aria-label={`Record a payment on ${invoice.invoice_number}`}>
      <Field label="Type" htmlFor={`k-${id}`}>
        <select id={`k-${id}`} className={selectClass} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="payment">Payment</option>
          <option value="credit_note">Credit note</option>
          <option value="reversal">Reversal (payment bounced)</option>
          <option value="credit_reversal">Credit note reversal (undo a wrong credit note)</option>
        </select>
      </Field>
      <Field label={`Amount (${invoice.currency})`} htmlFor={`a-${id}`} hint={invoice.currency_exponent ? `Digits and a dot, up to ${invoice.currency_exponent} decimals` : "Whole numbers only"}>
        <Input id={`a-${id}`} inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={invoice.currency_exponent ? `0.${"0".repeat(invoice.currency_exponent)}` : "0"} />
      </Field>
      <Field label="Paid on" htmlFor={`d-${id}`}>
        <Input id={`d-${id}`} type="date" required max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      </Field>
      <Field label="Reference (optional)" htmlFor={`r-${id}`}>
        <Input id={`r-${id}`} maxLength={200} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Bank ref, UTR, cheque no." />
      </Field>
      <div className="flex items-end gap-2">
        <Button type="submit" variant="accent" disabled={busy}>{busy ? "Saving…" : "Record"}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      {error ? <div className="sm:col-span-2 lg:col-span-5"><ErrorNote>{error}</ErrorNote></div> : null}
    </form>
  );
}

/**
 * Lists the dashboard opens (2026-12-08): `?view=` is a status group of the dashboard's Invoice status card (the same
 * status codes as STATUS_GROUP in routes-dash.ts) and `?age=` a group of Owed by age (the unpaid balance of open
 * invoices by days past the due date, as GET /dashboard/outstanding counts it). Both run on the invoices loaded.
 */
type Preset = { label: string; lifecycle: "open" | "settled" | ""; test: (i: InvoiceRow) => boolean };
const owing = (i: InvoiceRow) => i.lifecycle === "open" && BigInt(i.balance_minor) > 0n;
const codes = (...c: string[]) => (i: InvoiceRow) => c.includes(i.status.code);
export const INVOICE_VIEWS: Record<string, Preset> = {
  overdue: { label: "Overdue", lifecycle: "open", test: codes("overdue", "broken_promise", "partially_paid_overdue") },
  not_due: { label: "Not due yet", lifecycle: "open", test: codes("sent", "due_today", "partially_paid") },
  on_hold: { label: "On hold (holds, disputes and promises)", lifecycle: "open", test: codes("on_hold", "disputed", "promised") },
  promised: { label: "Promised to pay", lifecycle: "open", test: codes("promised") },
  paid: { label: "Paid", lifecycle: "settled", test: codes("paid", "overpaid") },
  draft_void: { label: "Draft or void", lifecycle: "", test: (i) => i.lifecycle === "draft" || i.lifecycle === "void" },
};
export const INVOICE_AGES: Record<string, Preset> = {
  not_due: { label: "Owed, not due yet", lifecycle: "open", test: (i) => owing(i) && i.position !== "overdue" },
  d1_30: { label: "Owed, 1–30 days overdue", lifecycle: "open", test: (i) => owing(i) && i.position === "overdue" && i.days_late <= 30 },
  d31_60: { label: "Owed, 31–60 days overdue", lifecycle: "open", test: (i) => owing(i) && i.position === "overdue" && i.days_late > 30 && i.days_late <= 60 },
  d60_plus: { label: "Owed, 60+ days overdue", lifecycle: "open", test: (i) => owing(i) && i.position === "overdue" && i.days_late > 60 },
};

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** FR-05: every invoice with its exact balance in its own currency. Never summed across currencies. */
export function Invoices() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [items, setItems] = useState<InvoiceRow[] | null>(null);
  // the same rule as the invoice page: a payment on an invoice from the books is recorded there, unless push to Xero is on
  const anyXero = canWrite && !!items?.some((i) => i.external_provider === "xero");
  const [pushOn, setPushOn] = useState(false);
  useEffect(() => {
    if (!anyXero) return;
    let live = true;
    api<BooksInfo>("/accounting/connection")
      .then((b) => { if (live) setPushOn(pushLive(b.push) && b.connection?.provider === "xero" && b.connection.status === "connected"); })
      .catch(() => { if (live) setPushOn(false); });
    return () => { live = false; };
  }, [anyXero]);
  const recordHere = (i: InvoiceRow) => !i.external_provider || (i.external_provider === "xero" && pushOn);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState("");
  // the dashboard's key figures link here with ?status= (D77); changing the filter keeps the address in step
  const [params, setParams] = useSearchParams();
  const STATUSES = ["open", "settled", "draft", "void"];
  const status = STATUSES.includes(params.get("status") ?? "") ? params.get("status")! : "";
  // choosing a status yourself replaces a list opened from the dashboard
  const setStatus = (v: string) => setParams((p) => { const n = new URLSearchParams(p); n.delete("view"); n.delete("age"); if (v) n.set("status", v); else n.delete("status"); return n; }, { replace: true });
  const viewKey = params.get("view") ?? "", ageKey = params.get("age") ?? "";
  const preset = Object.hasOwn(INVOICE_VIEWS, viewKey) ? INVOICE_VIEWS[viewKey]! : Object.hasOwn(INVOICE_AGES, ageKey) ? INVOICE_AGES[ageKey]! : null;
  const clearPreset = () => setParams((p) => { const n = new URLSearchParams(p); n.delete("view"); n.delete("age"); return n; }, { replace: true });
  const apiStatus = preset ? preset.lifecycle : status;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [shown, setShown] = useState(PAGE);
  const latest = useRef(0);
  const wide = useMedia("(min-width: 1280px)");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [sort, setSort] = useState<SortKey>("due");
  const narrowed = Boolean(dueFrom || dueTo);
  // due-date filters and the order work on the rows loaded (up to 500); the page says so when not all are loaded
  const rows = useMemo(() => {
    if (!items) return null;
    const kept = items.filter((i) => (!preset || preset.test(i)) && (!dueFrom || (i.due_date !== null && i.due_date >= dueFrom)) && (!dueTo || (i.due_date !== null && i.due_date <= dueTo)));
    return [...kept].sort(SORTS[sort].cmp);
  }, [items, preset, dueFrom, dueTo, sort]);

  // Only the newest request may update the list, so slow answers can't overwrite newer ones (V2-17).
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setError(null);
    setLoading(true);
    // a list opened from the dashboard reads up to 500 invoices of that kind, then picks the matching ones
    const params = new URLSearchParams({ limit: String(preset ? 500 : shown) });
    if (q.trim()) params.set("q", q.trim());
    if (apiStatus) params.set("status", apiStatus);
    try {
      const r = await api<{ items: InvoiceRow[]; total: number }>(`/invoices?${params}`);
      if (ticket !== latest.current) return;
      setItems(r.items);
      setTotal(r.total);
    } catch (e) {
      if (ticket === latest.current) setError(e instanceof Error ? e.message : "Could not load invoices");
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [q, apiStatus, preset, shown]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1"><PanelTitle aside={rows ? (preset ? plural(rows.length, "invoice") : `${rows.length} of ${total}`) : undefined}>Invoices</PanelTitle></div>
        {/* the imports left the side menu (2026-12-08): they're here and in the title bar's Create menu */}
        {canWrite ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Link to="/import" className="rounded-lg border border-edge px-3 py-1.5 text-[12px] font-semibold transition-colors hover:bg-card">Import invoices</Link>
            <Link to="/payments/import" className="rounded-lg border border-edge px-3 py-1.5 text-[12px] font-semibold transition-colors hover:bg-card">Import payments</Link>
            <Link to="/invoices/new" className="rounded-lg bg-ink px-3 py-1.5 text-[12px] font-semibold text-panel hover:opacity-90">New invoice</Link>
          </div>
        ) : null}
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-2.5">
        <div className="min-w-[200px] flex-1">
          <Field label="Search" htmlFor="inv-q"><Input id="inv-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice number or client" /></Field>
        </div>
        <div className="w-40">
          <Field label="Status" htmlFor="inv-s">
            <select id="inv-s" className={selectClass} value={preset ? apiStatus : status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="open">Open</option>
              <option value="settled">Paid</option>
              <option value="draft">Draft</option>
              <option value="void">Void</option>
            </select>
          </Field>
        </div>
        <div className="w-[150px]">
          <Field label="Due from" htmlFor="inv-from"><Input id="inv-from" type="date" value={dueFrom} max={dueTo || undefined} onChange={(e) => setDueFrom(e.target.value)} /></Field>
        </div>
        <div className="w-[150px]">
          <Field label="Due to" htmlFor="inv-to"><Input id="inv-to" type="date" value={dueTo} min={dueFrom || undefined} onChange={(e) => setDueTo(e.target.value)} /></Field>
        </div>
        <div className="w-[230px] max-sm:w-full">
          <Field label="Sort by" htmlFor="inv-sort">
            <select id="inv-sort" className={selectClass} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
              {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
            </select>
          </Field>
        </div>
        {narrowed ? <Button variant="ghost" onClick={() => { setDueFrom(""); setDueTo(""); }}>Clear dates</Button> : null}
        <Button variant="ghost" onClick={() => download("/invoices/export.csv", "nochase-invoices.csv").catch((e) => setError(e.message))}><Download size={15} /> Export CSV</Button>
      </div>
      {preset ? (
        <p role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-card px-3 py-2 text-[12.5px]">
          <span>Showing <b className="font-semibold">{preset.label}</b>{ageKey && !viewKey ? ", by the unpaid balance and due date, as on the dashboard" : ""}.</span>
          <button type="button" onClick={clearPreset} className="font-semibold text-accent2 underline">Show all invoices</button>
        </p>
      ) : null}
      {loading && !items && !error ? <SkeletonRows rows={6} label="Loading invoices…" /> : null}
      {notice ? <p role="status" className="mb-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">{notice}</p> : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {preset && items && items.length < total ? (
        <p className="mb-2 text-[11.5px] text-dim">Only the first {items.length} of {total} invoices were checked. Search to find others.</p>
      ) : null}
      {!preset && items && items.length < total && (narrowed || sort !== "due") ? (
        <p className="mb-2 text-[11.5px] text-dim">Due dates and the order apply to the {items.length} invoices loaded so far. Use Show more, or search, to include the other {total - items.length}.</p>
      ) : null}
      {rows && rows.length === 0 ? (
        q || status || narrowed || preset ? <EmptyState icon={<FileText size={18} />} title="No invoices match">Try another search, status or due dates.</EmptyState>
          : <EmptyState icon={<FileText size={18} />} title="No invoices yet" action={canWrite ? <Link to="/import" className="mt-1 text-[12.5px] font-semibold text-accent2 underline">Import a CSV to get started</Link> : undefined} />
      ) : null}
      {/* phones, tablets and small laptops: one card per invoice (D77); the full table from 1280 px */}
      {rows && rows.length > 0 && !wide ? (
        <ul className={cn("grid gap-2 md:grid-cols-2", loading && "opacity-70")} aria-label="Invoices">
          {rows.map((i) => {
            const received = (BigInt(i.paid_minor) - BigInt(i.reversed_minor)).toString();
            const issued = i.lifecycle === "open" || i.lifecycle === "settled";
            return (
              <li key={i.id} className={cn("flex flex-col gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px]", paying === i.id && "md:col-span-2")}>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <Link to={`/invoices/${i.id}`} className="font-semibold underline decoration-line underline-offset-2 hover:text-accent2">{i.invoice_number}</Link>
                    <span className="block truncate text-muted" title={i.customer_name}>{i.customer_name}</span>
                  </span>
                  <span className="num shrink-0 text-right text-[14px] font-semibold">{formatMoney(i.balance_minor, i.currency, i.currency_exponent)}<span className="block text-[11px] font-normal text-dim">balance</span></span>
                </div>
                <dl className="num grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-x-3 gap-y-2 text-[11.5px]">
                  <div><dt className="text-dim">Due</dt><dd className="whitespace-nowrap">{i.due_date ?? "–"}</dd></div>
                  <div><dt className="text-dim">Total</dt><dd>{formatMoney(i.total_minor, i.currency, i.currency_exponent)}</dd></div>
                  <div><dt className="text-dim">Paid</dt><dd>{formatMoney(received, i.currency, i.currency_exponent)}</dd></div>
                </dl>
                <div><StatusPill i={i} /><p className="mt-1 text-[11.5px] leading-snug text-muted">{i.next_step}</p></div>
                {canWrite && issued && recordHere(i) ? (
                  <Button variant="outline" className="self-start px-2.5 py-1.5 text-xs" aria-expanded={paying === i.id} onClick={() => setPaying(paying === i.id ? null : i.id)}>
                    Record payment<span className="sr-only"> on {i.invoice_number}</span>
                  </Button>
                ) : null}
                {paying === i.id ? <PaymentForm invoice={i} onCancel={() => setPaying(null)} onDone={(msg) => { setPaying(null); setNotice(msg); void load(); refreshAll(); }} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {rows && rows.length > 0 && wide ? (
        <div className={cn("relative overflow-x-auto", loading && "opacity-70")}>
          <table className="num w-full min-w-[900px] border-collapse text-left text-[12.5px]">
            <caption className="sr-only">Invoices with their balance in each invoice's own currency</caption>
            <thead className="text-[11px] text-dim">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">Invoice</th>
                <th scope="col" className="py-2 pr-3 font-medium">Client</th>
                <th scope="col" className="py-2 pr-3 font-medium">Due</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Total</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Paid</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Credits</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Balance</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status and next step</th>
                {canWrite ? <th scope="col" className="py-2 font-medium"><span className="sr-only">Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => {
                // FR-05: "received" is money paid (less reversals); credit notes are shown on their own.
                const received = (BigInt(i.paid_minor) - BigInt(i.reversed_minor)).toString();
                const issued = i.lifecycle === "open" || i.lifecycle === "settled";
                return (
                  <Fragment key={i.id}>
                    <tr className="border-t border-line align-middle transition-colors hover:bg-card/60">
                      <td className="py-2.5 pr-3 font-medium"><Link to={`/invoices/${i.id}`} className="underline decoration-line underline-offset-2 hover:text-accent2">{i.invoice_number}</Link></td>
                      <td className="max-w-[220px] truncate py-2.5 pr-3 text-muted" title={i.customer_name}>{i.customer_name}</td>
                      <td className="py-2.5 pr-3 text-muted">{i.due_date ?? "–"}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{formatMoney(i.total_minor, i.currency, i.currency_exponent)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-muted">{formatMoney(received, i.currency, i.currency_exponent)}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-muted">{(() => { const c = (BigInt(i.credit_minor) - BigInt(i.credit_reversed_minor)).toString(); return c === "0" ? "–" : formatMoney(c, i.currency, i.currency_exponent); })()}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{formatMoney(i.balance_minor, i.currency, i.currency_exponent)}</td>
                      <td className="max-w-[260px] py-2.5 pr-3">
                        <StatusPill i={i} />
                        <p className="mt-1 text-[11px] leading-snug text-muted">{i.next_step}</p>
                      </td>
                      {canWrite ? (
                        <td className="py-2.5 text-right">
                          {issued && recordHere(i) ? <Button variant="ghost" className="px-2.5 py-1.5 text-xs" aria-expanded={paying === i.id} onClick={() => setPaying(paying === i.id ? null : i.id)}>Record payment</Button> : null}
                        </td>
                      ) : null}
                    </tr>
                    {paying === i.id ? (
                      <tr>
                        <td colSpan={canWrite ? 9 : 8} className="pb-3">
                          <PaymentForm invoice={i} onCancel={() => setPaying(null)} onDone={(msg) => { setPaying(null); setNotice(msg); void load(); refreshAll(); }} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {!preset && items && items.length < total ? (
        <div className="mt-3 flex items-center gap-3">
          <Button variant="ghost" disabled={loading} onClick={() => setShown((n) => Math.min(n + PAGE, 500))}>{loading ? "Loading…" : "Show more"}</Button>
          {shown >= 500 ? <p className="text-[12px] text-dim">Showing the first 500. Search or filter to find others.</p> : null}
        </div>
      ) : null}
    </Panel>
  );
}
