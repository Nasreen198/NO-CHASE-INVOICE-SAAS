import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ReadEmails } from "../components/Mailbox";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Calendar, CheckCircle2, Clock, FileText, Mail, MessageSquare, Pencil, ShieldAlert } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill, useMedia, PageSkeleton } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime, type InvoiceDetail as Detail, type ReplyAction } from "../lib/api";
import { ReplyForm, ReplyNotice } from "../components/ReplyForm";
import { refreshAll } from "../components/Activity";
import { formatMoney } from "../lib/money";
import { PaymentForm, StatusPill, todayIn } from "./Invoices";
import { downloadInvoicePdf, openInvoiceTab } from "../lib/invoicePdf";
import { trimQty } from "../lib/invoiceMath";
import { PhoneField } from "../components/PhoneField";
import { WhatsAppContact } from "../components/WhatsApp";
import { phoneText, splitPhone, toE164 } from "../lib/dialCodes";
import { pushLive } from "../components/XeroPush";
import { SendToXero } from "../components/XeroInvoicePush";
import { hasCompleteImportedPdfDetails, SendInvoice } from "../components/SendInvoice";
import { ImportedInvoiceEditForm } from "../components/ImportedInvoiceEditForm";
import { PdfPreviewModal } from "../components/PdfPreviewModal";
import type { Info as BooksInfo } from "../components/Accounting";

const selectClass = fieldClass;
const DISPUTE_REASONS: Array<[string, string]> = [
  ["rate", "Rate / hours"], ["scope", "Scope"], ["po", "PO"], ["wrong_amount", "Wrong amount"], ["quality", "Quality"], ["other", "Other"],
];
const HOLD_TYPES: Array<[string, string]> = [
  ["manual", "Pause until a date"], ["missing_po", "Missing PO"], ["awaiting_client_approval", "Awaiting client approval"], ["wrong_contact", "Wrong contact"],
];
const HOLD_LABEL: Record<string, string> = {
  manual: "Paused", claimed_paid: "Client says paid", missing_po: "Missing PO", awaiting_client_approval: "Awaiting client approval",
  wrong_contact: "Wrong contact", reopened_needs_review: "Reopened: needs review", customer_query: "Client has a question",
};
type Action = "payment" | "claim" | "promise" | "hold" | "dispute" | "resolve" | "optout" | "contact" | "overpaid" | "void" | "issue" | "discard" | null;

/** A small form wrapper: runs the call, shows its error, reports success. */
function ActionForm({ title, submit, onDone, onCancel, children, label = "Save" }: {
  title: string; submit: () => Promise<unknown>; onDone: () => void; onCancel: () => void; children: ReactNode; label?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await submit(); onDone(); } catch (err) { setError(err instanceof ApiError ? err.message : "Something went wrong."); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} className="grid gap-3 rounded-xl bg-card p-3 sm:grid-cols-2" aria-label={title}>
      <p className="text-[13px] font-semibold sm:col-span-2">{title}</p>
      {children}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="accent" disabled={busy}>{busy ? "Saving…" : label}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      {error ? <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div> : null}
    </form>
  );
}

/**
 * M9 (D63, D64): an invoice made in NoChase: its lines and totals, and the draft / issue / void / PDF actions.
 * Drafts are never chased; issuing puts the invoice under the normal rules; mistakes after issuing are voided.
 */
function CreatedInvoice({ d, mayBeInXero, canWrite, action, open, onCancel, reload, onNotice, onDiscarded }: {
  d: Detail; mayBeInXero: boolean; canWrite: boolean; action: Action; open: (a: Action) => void; onCancel: () => void; reload: () => Promise<void>;
  onNotice: (m: string | null) => void; onDiscarded: () => void;
}) {
  const [reason, setReason] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const m = (v: string) => formatMoney(v, d.currency, d.currency_exponent);
  async function pdf() {
    setPdfError(null);
    // The tab must open during the click itself, or pop-up blockers stop it (audit V9-W1).
    const w = openInvoiceTab();
    if (!w) { setPdfError("Your browser blocked the new tab. Allow pop-ups for NoChase, then try again."); return; }
    setPdfBusy(true);
    try {
      await downloadInvoicePdf(d, w);
    } catch (e) { setPdfError(e instanceof Error ? e.message : "Could not make the PDF."); } finally { setPdfBusy(false); }
  }
  const draft = d.lifecycle === "draft";
  // M14: once it's in Xero, NoChase follows Xero's total; a PDF with lines that don't add up to it isn't offered
  const inBooks = Boolean(d.external_provider);
  const differs = inBooks && Boolean(d.subtotal_minor && d.tax_minor) && BigInt(d.subtotal_minor!) + BigInt(d.tax_minor!) !== BigInt(d.total_minor);
  const wideLines = useMedia("(min-width: 640px)");
  const { me } = useAuth();
  const tz = me?.business?.time_zone ?? "UTC";
  return (
    <Panel>
      <PanelTitle aside={draft ? "Draft: not chased until issued" : d.lifecycle === "void" ? "Voided" : `Issued${d.issued_at ? ` ${new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(pgTime(d.issued_at))}` : ""}`}>Invoice lines</PanelTitle>
      {d.lifecycle === "void" && d.voided_reason ? <p className="mb-3 rounded-lg bg-card px-3 py-2 text-[12.5px]">Voided: {d.voided_reason}</p> : null}
      {/* phones: one line per card (D77) */}
      {!wideLines ? (
        <ul className="num flex flex-col text-[13px]" aria-label={`Lines of invoice ${d.invoice_number}`}>
          {(d.lines ?? []).map((l) => (
            <li key={l.position} className="flex items-start justify-between gap-3 border-t border-line py-2 first:border-t-0">
              <span className="min-w-0"><span className="block break-words">{l.description}</span><span className="block text-[11.5px] text-muted">{trimQty(l.quantity)} × {m(l.unit_price_minor)}</span></span>
              <span className="shrink-0 font-semibold">{m(l.line_total_minor)}</span>
            </li>
          ))}
        </ul>
      ) : (
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Lines of ${d.invoice_number} (scrolls sideways on small screens)`}>
        <table className="w-full min-w-[480px] text-left text-[13px] tabular-nums">
          <caption className="sr-only">Lines of invoice {d.invoice_number}</caption>
          <thead><tr className="text-[11px] text-dim"><th scope="col" className="py-1.5 font-medium">Description</th><th scope="col" className="py-1.5 text-right font-medium">Qty</th><th scope="col" className="py-1.5 text-right font-medium">Unit price</th><th scope="col" className="py-1.5 text-right font-medium">Amount</th></tr></thead>
          <tbody>
            {(d.lines ?? []).map((l) => (
              <tr key={l.position} className="border-t border-line"><td className="py-2 pr-3">{l.description}</td><td className="py-2 text-right">{trimQty(l.quantity)}</td><td className="py-2 text-right">{m(l.unit_price_minor)}</td><td className="py-2 text-right">{m(l.line_total_minor)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
      <dl className="ml-auto mt-3 grid max-w-xs grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-[13px] tabular-nums">
        <dt className="text-muted">Subtotal</dt><dd className="text-right">{d.subtotal_minor ? m(d.subtotal_minor) : "–"}</dd>
        <dt className="text-muted">Tax {d.tax_rate ? `${trimQty(d.tax_rate)}%` : ""}</dt><dd className="text-right">{d.tax_minor ? m(d.tax_minor) : "–"}</dd>
        <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{m(d.total_minor)}</dd>
      </dl>
      {differs ? <p className="mt-2 text-right text-[12px] text-muted">The total is Xero&rsquo;s; it differs from the lines above. Send the invoice from Xero.</p> : null}
      {d.notes ? <p className="mt-3 whitespace-pre-line text-[12.5px] text-muted">Notes: {d.notes}</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" disabled={pdfBusy || differs} onClick={() => void pdf()}>{pdfBusy ? "Making the PDF…" : draft ? "Download draft PDF" : "Download PDF"}</Button>
        {canWrite && draft ? (
          <>
            <Link to={`/invoices/${d.id}/edit`} className="rounded-lg bg-card2 px-3 py-2 text-[13px] font-semibold hover:opacity-90">Edit</Link>
            <Button variant="accent" onClick={() => open("issue")}>Issue the invoice</Button>
            <Button variant="ghost" onClick={() => open("discard")}>Discard the draft</Button>
          </>
        ) : null}
        {canWrite && d.lifecycle === "open" && !inBooks && !mayBeInXero ? <Button variant="ghost" onClick={() => { setReason(""); open("void"); }}>Void the invoice</Button> : null}
      </div>
      {pdfError ? <div className="mt-2"><ErrorNote>{pdfError}</ErrorNote></div> : null}

      {action === "issue" ? (
        <div className="mt-3"><ActionForm title={`Issue ${d.invoice_number}? It is then locked and chased like any other invoice when it's overdue.`} label="Issue it"
          submit={() => api(`/invoices/${d.id}/issue`, { method: "POST" })} onCancel={onCancel}
          onDone={() => { onCancel(); onNotice(`${d.invoice_number} is issued.`); void reload(); refreshAll(); }}><span /></ActionForm></div>
      ) : null}
      {action === "discard" ? (
        <div className="mt-3"><ActionForm title={`Discard the draft ${d.invoice_number}? This can't be undone.`} label="Discard it"
          submit={() => api(`/invoices/${d.id}`, { method: "DELETE" })} onCancel={onCancel} onDone={onDiscarded}><span /></ActionForm></div>
      ) : null}
      {action === "void" ? (
        <div className="mt-3"><ActionForm title={`Void ${d.invoice_number}`} label="Void it"
          submit={() => api(`/invoices/${d.id}/void`, { method: "POST", body: { reason } })} onCancel={onCancel}
          onDone={() => { onCancel(); onNotice(`${d.invoice_number} is voided. Make a new invoice if it needs to be sent again.`); void reload(); refreshAll(); }}>
          <div className="sm:col-span-2"><Field label="Reason (required)" htmlFor="void-reason" hint="Kept in the activity log."><Input id="void-reason" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
        </ActionForm></div>
      ) : null}
    </Panel>
  );
}

/**
 * Read-only line-items table for imported or synced invoices, with an action to edit details or preview the PDF.
 */
function ImportedInvoiceLines({
  d,
  canEdit,
  pdfReady,
  onEdit,
  onPreviewPdf,
}: {
  d: Detail;
  canEdit: boolean;
  pdfReady: boolean;
  onEdit: () => void;
  onPreviewPdf: () => void;
}) {
  const lines = d.lines ?? [];
  const m = (v: string) => formatMoney(v, d.currency, d.currency_exponent);
  const wideLines = useMedia("(min-width: 640px)");
  return (
    <Panel className="p-5">
      <PanelTitle aside={lines.length ? `${lines.length} item${lines.length === 1 ? "" : "s"}` : "No line items"}>Imported line items</PanelTitle>
      {!lines.length ? (
        <p className="text-[13px] text-muted">
          No line items or tax breakdown were included when this invoice was imported.{" "}
          {canEdit ? "Add the line items and tax details to generate an accurate PDF, or attach the original PDF below." : ""}
        </p>
      ) : (
        <>
          {!wideLines ? (
            <ul className="num flex flex-col text-[13px]" aria-label={`Lines of invoice ${d.invoice_number}`}>
              {lines.map((l) => (
                <li key={l.position} className="flex items-start justify-between gap-3 border-t border-line py-2.5 first:border-t-0">
                  <span className="min-w-0">
                    <span className="block break-words font-medium text-ink">{l.description}</span>
                    <span className="block text-[11.5px] text-muted">{trimQty(l.quantity)} × {m(l.unit_price_minor)}</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{m(l.line_total_minor)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Lines of ${d.invoice_number} (scrolls sideways on small screens)`}>
              <table className="w-full min-w-[480px] text-left text-[13px] tabular-nums">
                <caption className="sr-only">Lines of invoice {d.invoice_number}</caption>
                <thead>
                  <tr className="border-b border-line text-[11px] uppercase tracking-wider text-dim">
                    <th scope="col" className="py-2 font-semibold">Description</th>
                    <th scope="col" className="py-2 text-right font-semibold">Qty</th>
                    <th scope="col" className="py-2 text-right font-semibold">Unit price</th>
                    <th scope="col" className="py-2 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {lines.map((l) => (
                    <tr key={l.position} className="hover:bg-raised/60">
                      <td className="py-2.5 pr-3 font-medium text-ink">{l.description}</td>
                      <td className="py-2.5 text-right text-muted">{trimQty(l.quantity)}</td>
                      <td className="py-2.5 text-right text-muted">{m(l.unit_price_minor)}</td>
                      <td className="py-2.5 text-right font-semibold text-ink">{m(l.line_total_minor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <dl className="ml-auto mt-4 grid max-w-xs grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1.5 rounded-xl bg-raised px-4 py-3 text-[13px] tabular-nums">
            <dt className="text-muted">Subtotal</dt><dd className="text-right font-medium">{d.subtotal_minor ? m(d.subtotal_minor) : "–"}</dd>
            <dt className="text-muted">Tax {d.tax_rate ? `${trimQty(d.tax_rate)}%` : ""}</dt><dd className="text-right font-medium">{d.tax_minor ? m(d.tax_minor) : "–"}</dd>
            <dt className="border-t border-line pt-1.5 font-semibold text-ink">Total</dt><dd className="border-t border-line pt-1.5 text-right font-semibold text-ink">{m(d.total_minor)}</dd>
          </dl>
        </>
      )}
      {canEdit || pdfReady ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
          {canEdit ? (
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={onEdit}>
              <Pencil size={13} aria-hidden /> Edit invoice details
            </Button>
          ) : null}
          {pdfReady ? (
            <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={onPreviewPdf}>
              <FileText size={13} aria-hidden /> Preview PDF
            </Button>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}

/** FR-07: one invoice with its status, the reason, the next step, holds, actions and history. */
export function InvoiceDetail() {
  // ids go into API paths encoded, so a crafted address can't reach another route (security review S-21)
  const id = encodeURIComponent(useParams().id ?? "");
  const { me } = useAuth();
  const role = me?.membership?.role;
  const canWrite = role === "admin" || role === "member";
  const today = todayIn(me?.business?.time_zone);
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<Action>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mayBeInXero, setMayBeInXero] = useState(false); // being sent, or perhaps there already (M14)
  const [f, setF] = useState<Record<string, string>>({});
  const nav = useNavigate();
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [replying, setReplying] = useState(false);
  const [replied, setReplied] = useState<ReplyAction[] | null>(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [previewingPdf, setPreviewingPdf] = useState(false);
  async function prepareReminder() {
    if (!d) return;
    setDrafting(true); setDraftError(null);
    try {
      const x = await api<{ id: string }>("/reminders/generate", { method: "POST", body: { customer_id: d.customer_id } });
      nav(`/approvals/${x.id}`);
    } catch (e) { const waiting = e instanceof ApiError && e.code === "reminder_waiting" ? (e.details as { reminder_id?: string } | undefined)?.reminder_id : undefined;
      if (waiting) { nav(`/approvals/${waiting}`); return; } // one is already waiting: open it
      setDraftError(e instanceof ApiError ? e.message : "Could not prepare a reminder."); }
    finally { setDrafting(false); }
  }
  const home = me?.business?.home_currency;
  const newPhone = { iso: f.dial ?? splitPhone(null, home).iso, number: f.phone ?? "" };
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const load = useCallback(async () => {
    try { setD(await api<Detail>(`/invoices/${id}/detail`)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Could not load the invoice"); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  // M12 (audit V12-W15): with push to Xero switched on, a payment on a Xero invoice is recorded here and pushed after
  // an Admin approves it (D79 #4); while push is off, payments on it are recorded in Xero and come in at the next sync
  const fromXero = d?.external_provider === "xero";
  const [pushOn, setPushOn] = useState(false);
  useEffect(() => {
    if (!fromXero) return;
    let live = true;
    api<BooksInfo>("/accounting/connection")
      .then((i) => { if (live) setPushOn(pushLive(i.push) && i.connection?.provider === "xero" && i.connection.status === "connected"); })
      .catch(() => { if (live) setPushOn(false); });
    return () => { live = false; };
  }, [fromXero]);
  const recordHere = !d?.external_provider || (fromXero && pushOn);
  const open = (a: Action) => { setAction(a); setF({}); setNotice(null); };
  const done = (msg: string) => () => { setAction(null); setNotice(msg); void load(); };

  if (error) return <Panel><ErrorNote>{error}</ErrorNote><p className="mt-3 text-[12.5px]"><Link to="/invoices" className="text-accent2 underline">Back to invoices</Link></p></Panel>;
  if (!d) return <PageSkeleton label="Loading invoice…" />;

  const m = (v: string) => formatMoney(v, d.currency, d.currency_exponent);
  const paid = (BigInt(d.paid_minor) - BigInt(d.reversed_minor)).toString();
  const credits = (BigInt(d.credit_minor) - BigInt(d.credit_reversed_minor)).toString();
  const owed = d.lifecycle === "open" && BigInt(d.balance_minor) > 0n;
  const isAdmin = role === "admin";

  const totalBig = BigInt(d.total_minor);
  const settledBig = totalBig > 0n ? totalBig - BigInt(d.balance_minor) : 0n;
  const settledPct = totalBig > 0n ? Math.max(0, Math.min(100, Number((settledBig * 100n) / totalBig))) : 0;
  const sourceLabel = d.external_provider
    ? { quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" }[d.external_provider]
    : d.source === "import" ? "CSV import" : "Created in NoChase";

  const hasCompleteDetails = d.source !== "created" && hasCompleteImportedPdfDetails(d);
  const importedPdfReady = Boolean(d.original_pdf_name) || hasCompleteDetails;
  const canEditImportedDetails = canWrite && d.source !== "created" && d.lifecycle === "open" && !d.dispute;

  return (
    <div className="flex flex-col gap-4">
      {previewingPdf ? (
        <PdfPreviewModal
          invoiceId={d.id}
          invoiceNumber={d.invoice_number}
          pdfKind={d.original_pdf_name ? "original" : "generated"}
          pdfFileName={d.original_pdf_name}
          onClose={() => setPreviewingPdf(false)}
        />
      ) : null}
      <Panel className="p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Link to="/invoices" className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition-colors hover:text-ink">
            <ArrowLeft size={14} aria-hidden /> Invoices
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-edge bg-raised px-2.5 py-1 text-[11px] font-medium text-muted">
              <FileText size={12} aria-hidden /> {sourceLabel}
            </span>
            <StatusPill i={d} />
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 border-b border-line pb-5 sm:flex-row sm:items-end">
          <div className="min-w-0">
            <h2 className="text-[24px] font-semibold tracking-tight text-ink sm:text-[28px]">{d.invoice_number}</h2>
            <p className="mt-1 text-[13px] text-muted">
              <Link to={`/clients/${d.customer_id}`} className="font-medium text-ink underline decoration-edge underline-offset-2 hover:text-accent2">
                {d.customer_name}
              </Link>
              {d.po_number ? <span className="ml-2 text-dim">· PO {d.po_number}</span> : null}
              {d.due_date ? <span className="ml-2 text-dim">· Due {d.due_date}</span> : null}
            </p>
          </div>
          <div className="flex flex-col items-start gap-1 sm:items-end">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-dim">Balance due</span>
            <span className={`text-[28px] font-semibold leading-none tracking-tight tabular-nums sm:text-[32px] ${owed && d.days_late > 0 ? "text-due" : "text-ink"}`}>
              {m(d.balance_minor)}
            </span>
            <span className="text-[12px] text-muted tabular-nums">of {m(d.total_minor)} total</span>
          </div>
        </div>

        <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-edge bg-raised p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
              <Clock size={12} aria-hidden /> Why it's unpaid
            </dt>
            <dd className="mt-1.5 text-[13px] font-medium text-ink">{d.reason}</dd>
          </div>
          <div className="rounded-xl border border-edge bg-raised p-3.5">
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-dim">
              <Calendar size={12} aria-hidden /> Next step{d.review_date ? ` · ${d.review_date}` : ""}
            </dt>
            <dd className="mt-1.5 text-[13px] font-semibold text-ink">{d.next_step}</dd>
          </div>
          <div className="rounded-xl border border-edge bg-raised p-3.5">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-dim">Paid &amp; credited</dt>
            <dd className="mt-1.5 text-[15px] font-semibold tabular-nums text-ink">{m(paid)}</dd>
            <dd className="mt-0.5 text-[11.5px] text-muted tabular-nums">
              {BigInt(credits) > 0n ? `${m(credits)} in credit notes` : `${settledPct}% settled`}
            </dd>
          </div>
          <div className="rounded-xl border border-edge bg-raised p-3.5">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-dim">Reminder status</dt>
            <dd className="mt-1.5 flex flex-wrap items-center gap-2">
              {d.chase.allowed ? (
                <Pill tone="ok"><span className="inline-flex items-center gap-1"><CheckCircle2 size={11} aria-hidden /> Ready to chase</span></Pill>
              ) : (
                <span className="text-[12.5px] text-muted">
                  <ShieldAlert size={13} aria-hidden className="mr-1 inline text-warn" />
                  Blocked: <b className="font-semibold text-ink">{d.chase.reason}</b>
                </span>
              )}
            </dd>
          </div>
        </dl>

        {canWrite && (d.chase.allowed || d.chase.reason === "Missing PO") ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-[12.5px] text-muted">Prepare a draft reminder for {d.customer_name} to review before sending.</p>
            <Button variant="accent" className="px-4 py-2 text-xs" disabled={drafting} onClick={() => void prepareReminder()}>
              {drafting ? "Preparing…" : "Prepare a reminder for this client"}
            </Button>
          </div>
        ) : null}
      </Panel>

      {d.external_provider ? (
        <div className="rounded-[var(--radius-panel)] border border-edge bg-raised px-4 py-3 text-[12.5px] text-muted">
          {d.source === "created" ? "Made in NoChase, now in" : "From"} <b className="text-ink">{{ quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" }[d.external_provider]}</b>:{" "}
          {recordHere ? (
            <>amount and dates follow your books. A payment you record here goes to Xero once an Admin approves it on the{" "}
              <Link to="/integrations/xero" className="text-accent2 underline">Xero page</Link>. Reversals aren&rsquo;t pushed: delete the payment in Xero too.</>
          ) : (
            <>amount, dates and payments follow your books. Record payments and changes there; they come in at the next sync while the tool is connected.</>
          )}
        </div>
      ) : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {d.source === "created" ? (
            <CreatedInvoice d={d} mayBeInXero={mayBeInXero} canWrite={canWrite} action={action} open={open} onCancel={() => setAction(null)} reload={load} onNotice={setNotice}
              onDiscarded={() => nav("/invoices")} />
          ) : editingDetails ? (
            <ImportedInvoiceEditForm
              invoice={d}
              onCancel={() => setEditingDetails(false)}
              onSaved={() => { setEditingDetails(false); setNotice("Invoice line and tax details saved."); void load(); }}
            />
          ) : (
            <ImportedInvoiceLines
              d={d}
              canEdit={canEditImportedDetails}
              pdfReady={importedPdfReady}
              onEdit={() => setEditingDetails(true)}
              onPreviewPdf={() => setPreviewingPdf(true)}
            />
          )}
          {canWrite && d.lifecycle !== "draft" && d.lifecycle !== "void" ? (
            <SendInvoice
              invoiceId={d.id}
              onSent={() => void load()}
              canUploadOriginalPdf={d.source !== "created"}
              originalPdfName={d.original_pdf_name ?? null}
              hasCompleteDetails={hasCompleteDetails}
              onPreviewPdf={() => setPreviewingPdf(true)}
            />
          ) : null}
          {d.source === "created" && d.lifecycle !== "draft" ? <SendToXero invoiceId={d.id} number={d.invoice_number} lifecycle={d.lifecycle} linked={Boolean(d.external_provider)} onChanged={() => void load()} onMayBeInXero={setMayBeInXero} /> : null}

          <Panel className="p-5">
            <PanelTitle>Holds and promises</PanelTitle>
            {notice ? <p role="status" className="mb-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">{notice}</p> : null}
            <ul className="flex flex-col gap-2 text-[13px]">
              {d.dispute ? (
                <li className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-raised p-3">
                  <span><Pill tone="warn">Disputed</Pill> <span className="ml-1">{DISPUTE_REASONS.find(([k]) => k === d.dispute!.reason)?.[1] ?? d.dispute.reason}{d.dispute.note ? `: ${d.dispute.note}` : ""}</span></span>
                  {canWrite ? <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => open("resolve")}>Resolve dispute</Button> : null}
                </li>
              ) : null}
              {d.holds.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-raised p-3">
                  <span><Pill tone="warn">{HOLD_LABEL[h.type] ?? h.type}</Pill> <span className="ml-1 text-muted">{h.reason ?? ""}{h.until ? ` · ${h.type === "claimed_paid" ? "check on" : "until"} ${h.until}` : ""}</span></span>
                  {canWrite ? <ReleaseHold hold={h} today={today} onDone={done("Hold released.")} /> : null}
                </li>
              ))}
              {d.promise ? (
                <li className="rounded-xl border border-edge bg-raised p-3">{d.promise.status === "broken" || d.status?.code === "broken_promise" ? <Pill tone="accent">Broken promise</Pill> : <Pill tone="warn">Promise</Pill>} <span className="ml-1">{d.promise.amount_minor ? m(d.promise.amount_minor) : "Full balance"} by {d.promise.date}{d.promise.channel ? ` (${d.promise.channel})` : ""}</span></li>
              ) : null}
              {!d.dispute && !d.holds.length && !d.promise ? <li className="text-muted">Nothing recorded.</li> : null}
            </ul>

            {canWrite && owed ? (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                {recordHere ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => open("payment")}>Record payment</Button> : null}
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open("claim")}>Client says paid</Button>
                {!d.dispute ? <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open("promise")}>Record a promise</Button> : null}
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open("hold")}>Put on hold</Button>
                {!d.dispute ? <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open("dispute")}>Mark disputed</Button> : null}
              </div>
            ) : null}
            {canWrite && d.lifecycle === "settled" ? (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                {recordHere ? <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => open("payment")}>Record a reversal or correction</Button> : null}
                {d.needs_you_today && d.status.code === "overpaid" ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => open("overpaid")}>Overpayment reviewed</Button> : null}
              </div>
            ) : null}

            <div className="mt-3">
              {action === "payment" ? <PaymentForm invoice={d} onCancel={() => setAction(null)} onDone={(msg) => done(msg)()} /> : null}
              {action === "claim" ? (
                <ActionForm title="Client says they already paid" label="Pause reminders" onCancel={() => setAction(null)} onDone={done("Reminders paused while the payment is checked.")}
                  submit={() => api(`/invoices/${id}/holds`, { method: "POST", body: { type: "claimed_paid", claimed_on: f.on || today, reference: f.ref || undefined } })}>
                  <Field label="Date they said it was paid" htmlFor="c-on"><Input id="c-on" type="date" max={today} value={f.on ?? today} onChange={set("on")} /></Field>
                  <Field label="Payment reference (optional)" htmlFor="c-ref"><Input id="c-ref" maxLength={200} value={f.ref ?? ""} onChange={set("ref")} placeholder="UTR, cheque no., bank ref" /></Field>
                  <p className="text-[11.5px] text-muted sm:col-span-2">Nothing is marked paid until a payment is recorded. If none arrives by the check date, NoChase asks you to follow up.</p>
                </ActionForm>
              ) : null}
              {action === "promise" ? (
                <ActionForm title="Client promised to pay" onCancel={() => setAction(null)} onDone={done("Promise recorded.")}
                  submit={() => api(`/invoices/${id}/promises`, { method: "POST", body: { date: f.date ?? "", amount: f.amount || undefined, channel: f.channel || undefined } })}>
                  <Field label="Promised date" htmlFor="p-date"><Input id="p-date" type="date" min={today} required value={f.date ?? ""} onChange={set("date")} /></Field>
                  <Field label={`Amount (${d.currency}, optional)`} htmlFor="p-amt" hint="Leave empty for the full balance"><Input id="p-amt" inputMode="decimal" value={f.amount ?? ""} onChange={set("amount")} /></Field>
                  <Field label="How they promised (optional)" htmlFor="p-ch"><Input id="p-ch" maxLength={50} value={f.channel ?? ""} onChange={set("channel")} placeholder="phone, email, meeting" /></Field>
                </ActionForm>
              ) : null}
              {action === "hold" ? (
                <ActionForm title="Put reminders on hold" onCancel={() => setAction(null)} onDone={done("Hold added.")}
                  submit={() => api(`/invoices/${id}/holds`, { method: "POST", body: { type: f.type ?? "manual", reason: f.reason || undefined, until: (f.type ?? "manual") === "manual" ? f.until ?? "" : undefined } })}>
                  <Field label="Why" htmlFor="h-type">
                    <select id="h-type" className={selectClass} value={f.type ?? "manual"} onChange={set("type")}>
                      {HOLD_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </Field>
                  {(f.type ?? "manual") === "manual" ? <Field label="Until" htmlFor="h-until"><Input id="h-until" type="date" min={today} required value={f.until ?? ""} onChange={set("until")} /></Field> : <span />}
                  <Field label={(f.type ?? "manual") === "manual" ? "Reason" : "Note (optional)"} htmlFor="h-reason"><Input id="h-reason" maxLength={300} required={(f.type ?? "manual") === "manual"} value={f.reason ?? ""} onChange={set("reason")} /></Field>
                </ActionForm>
              ) : null}
              {action === "dispute" ? (
                <ActionForm title="Client disputes this invoice" label="Mark disputed" onCancel={() => setAction(null)} onDone={done("Marked disputed. No reminders until it is resolved.")}
                  submit={() => api(`/invoices/${id}/disputes`, { method: "POST", body: { reason: f.reason ?? "rate", note: f.note || undefined } })}>
                  <Field label="What is disputed" htmlFor="d-r">
                    <select id="d-r" className={selectClass} value={f.reason ?? "rate"} onChange={set("reason")}>{DISPUTE_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                  </Field>
                  <Field label="Note (optional)" htmlFor="d-n"><Input id="d-n" maxLength={1000} value={f.note ?? ""} onChange={set("note")} /></Field>
                </ActionForm>
              ) : null}
              {action === "resolve" && d.dispute ? (
                <ActionForm title="Resolve the dispute" label="Resolve" onCancel={() => setAction(null)} onDone={done("Dispute resolved.")}
                  submit={() => api(`/disputes/${d.dispute!.id}/resolve`, { method: "POST", body: { outcome: f.outcome ?? "rejected", note: f.note || undefined, credit_amount: (f.outcome ?? "rejected") === "upheld" ? f.credit ?? "" : undefined } })}>
                  <Field label="Outcome" htmlFor="r-o">
                    <select id="r-o" className={selectClass} value={f.outcome ?? "rejected"} onChange={set("outcome")}>
                      <option value="rejected">Rejected: the invoice stands</option>
                      <option value="upheld">Upheld: the client was right (credit note)</option>
                    </select>
                  </Field>
                  {(f.outcome ?? "rejected") === "upheld"
                    ? <Field label={`Credit note amount (${d.currency})`} htmlFor="r-c"><Input id="r-c" inputMode="decimal" required value={f.credit ?? ""} onChange={set("credit")} /></Field>
                    : <span />}
                  <Field label={(f.outcome ?? "rejected") === "rejected" ? "Why (required)" : "Note (optional)"} htmlFor="r-n"><Input id="r-n" maxLength={1000} required={(f.outcome ?? "rejected") === "rejected"} value={f.note ?? ""} onChange={set("note")} /></Field>
                </ActionForm>
              ) : null}
              {action === "optout" && d.contact ? (
                <ActionForm title={`Stop reminders to ${d.contact.email ?? "this contact"}?`} label="Yes, they opted out" onCancel={() => setAction(null)} onDone={done("Contact opted out. This can't be undone; an Admin can assign another billing contact.")}
                  submit={() => api(`/contacts/${d.contact!.id}`, { method: "PATCH", body: { opted_out: true, reason: f.reason || undefined } })}>
                  <Field label="What they said (optional)" htmlFor="o-r"><Input id="o-r" maxLength={300} value={f.reason ?? ""} onChange={set("reason")} /></Field>
                  <p className="text-[11.5px] text-muted sm:col-span-2">This is permanent for this contact. No reminder will ever go to them again.</p>
                </ActionForm>
              ) : null}
              {action === "overpaid" ? (
                <ActionForm title="Mark the overpayment as reviewed" onCancel={() => setAction(null)} onDone={done("Overpayment marked as reviewed.")}
                  submit={() => api(`/invoices/${id}/overpayment-reviewed`, { method: "POST", body: { note: f.note ?? "" } })}>
                  <Field label="What was done" htmlFor="ov-n"><Input id="ov-n" required maxLength={300} value={f.note ?? ""} onChange={set("note")} placeholder="e.g. Refunded USD 50.00 on 24 Nov" /></Field>
                </ActionForm>
              ) : null}
              {action === "contact" ? (
                <ActionForm title="Assign another billing contact" onCancel={() => setAction(null)} onDone={done("Billing contact changed.")}
                  submit={async () => {
                    const phone = newPhone.number.trim() ? toE164(newPhone.iso, newPhone.number) : undefined;
                    if (phone === null) throw new ApiError(400, "validation_failed", "Check the contact number: choose the country code and type the rest of the number.");
                    return api(`/customers/${d.customer_id}/billing-contact`, { method: "POST", body: { email: f.email ?? "", name: f.name || undefined, phone } });
                  }}>
                  <Field label="Email" htmlFor="b-e"><Input id="b-e" type="email" required value={f.email ?? ""} onChange={set("email")} /></Field>
                  <Field label="Name (optional)" htmlFor="b-n"><Input id="b-n" maxLength={200} value={f.name ?? ""} onChange={set("name")} /></Field>
                  <PhoneField id="b-p" label="Contact number (optional)" home={home} value={newPhone} onChange={(v) => setF((x) => ({ ...x, dial: v.iso, phone: v.number }))} />
                </ActionForm>
              ) : null}
            </div>
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Panel className="p-5">
            <PanelTitle aside={d.currency}>Money</PanelTitle>
            {totalBig > 0n ? (
              <div className="mb-4">
                <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-muted">
                  <span>Settlement progress</span>
                  <span className="font-semibold tabular-nums text-ink">{settledPct}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-track">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${settledPct}%` }} />
                </div>
              </div>
            ) : null}
            <dl className="grid grid-cols-2 gap-y-2.5 text-[13px] tabular-nums">
              <dt className="text-muted">Total</dt><dd className="text-right font-medium">{m(d.total_minor)}</dd>
              <dt className="text-muted">Paid</dt><dd className="text-right">{m(paid)}</dd>
              <dt className="text-muted">Credit notes</dt><dd className="text-right">{m(credits)}</dd>
              <dt className="border-t border-line pt-2 font-semibold text-ink">Balance</dt><dd className="border-t border-line pt-2 text-right font-semibold text-ink">{m(d.balance_minor)}</dd>
              <dt className="border-t border-line pt-2 text-muted">Issue date</dt><dd className="border-t border-line pt-2 text-right">{d.issue_date ?? "–"}</dd>
              <dt className="text-muted">Due</dt><dd className="text-right">{d.due_date ?? "–"}{owed && d.days_late ? ` (${d.days_late} days late)` : ""}</dd>{/* only while money is owed (Task 9, D9-03) */}
            </dl>
          </Panel>

          <Panel className="p-5">
            <PanelTitle>Billing contact</PanelTitle>
            {d.contact ? (
              <div className="text-[13px]">
                <p className="font-semibold text-ink">{d.contact.name ?? "–"}</p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                  <dt className="flex items-center gap-1 text-muted"><Mail size={12} aria-hidden /> Email</dt>
                  <dd className="break-all">{d.contact.email ?? "No email"}</dd>
                  <dt className="text-muted">Contact number</dt>
                  <dd className="num">{d.contact.phone_e164 ? <a href={`tel:${d.contact.phone_e164}`} className="underline decoration-line underline-offset-2 hover:text-accent2">{phoneText(d.contact.phone_e164)}</a> : "Not added"}</dd>
                </dl>
                {d.contact.opted_out ? <p className="mt-2.5"><Pill tone="warn">Opted out of reminders</Pill></p> : null}
                <WhatsAppContact c={{ phone_e164: null, is_billing: true, ...d.contact }} canWrite={canWrite} onChanged={() => void load()} />
              </div>
            ) : <p className="text-[13px] text-muted">No billing contact. Reminders can't be sent until one is added.</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {canWrite && d.contact && !d.contact.opted_out ? <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => open("optout")}>Client asked to stop reminders</Button> : null}
              {isAdmin ? <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => open("contact")}>Assign another billing contact</Button> : null}
            </div>
            {/* FR-17 / D54 #5: read the client's emails here, then record what they said */}
            <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
              {canWrite && !replying ? (
                <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => { setReplying(true); setReplied(null); }}>
                  <MessageSquare size={13} aria-hidden /> Record a client reply
                </Button>
              ) : null}
              <ReadEmails customerId={d.customer_id} who={d.customer_name} />
            </div>
            {draftError ? <div className="mt-3"><ErrorNote>{draftError}</ErrorNote></div> : null}
            <ReplyNotice actions={replied} />
          </Panel>

          {replying ? (
            <ReplyForm customerId={d.customer_id} customerName={d.customer_name} invoices={[{ id: d.id, number: d.invoice_number }]} preselect={[d.id]}
              onCancel={() => setReplying(false)} onDone={(r) => { setReplying(false); setReplied(r.actions); void load(); refreshAll(); }} />
          ) : null}

          <Panel className="p-5">
            <PanelTitle aside={<span className="flex gap-3"><Link to={`/settings/activity?entity_id=${d.id}`} className="text-accent2 underline">Activity log: this invoice</Link><Link to={`/settings/activity?customer=${d.customer_id}`} className="text-accent2 underline">this client</Link></span>}>History</PanelTitle>
            <ol className="flex flex-col gap-3 text-[12.5px]">
              {d.timeline.map((t, i) => (
                <li key={i} className="relative border-l-2 border-edge pl-3.5">
                  <span aria-hidden className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-accent" />
                  <span className="block text-[11.5px] tabular-nums text-dim">{pgTime(t.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: me?.business?.time_zone })}</span>
                  <span className="mt-0.5 block text-ink">{t.text}{t.reason ? <span className="text-muted"> · {t.reason}</span> : null}</span>
                </li>
              ))}
              {!d.timeline.length ? <li className="text-muted">No history yet.</li> : null}
            </ol>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function ReleaseHold({ hold, today, onDone }: { hold: Detail["holds"][number]; today: string; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const claimWaiting = hold.type === "claimed_paid" && !!hold.until && today < hold.until;
  if (claimWaiting) return <span className="text-[11.5px] text-dim">Record the payment, or release on {hold.until}</span>;
  async function release() {
    setError(null);
    setBusy(true);
    try { await api(`/holds/${hold.id}/release`, { method: "POST", body: { note: note || undefined } }); onDone(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not release the hold."); }
    finally { setBusy(false); }
  }
  if (!asking) return <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => setAsking(true)}>Release</Button>;
  return (
    <span className="flex flex-wrap items-center gap-2">
      <label htmlFor={`rel-${hold.id}`} className="sr-only">Note</label>
      <Input id={`rel-${hold.id}`} className="w-56 py-1.5" placeholder={hold.type === "claimed_paid" ? "What you found (required)" : "Note (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button variant="accent" className="px-2.5 py-1.5 text-xs" disabled={busy} onClick={() => void release()}>{busy ? "Releasing…" : "Release"}</Button>
      {error ? <span role="alert" className="text-[11.5px] text-accent2">{error}</span> : null}
    </span>
  );
}
