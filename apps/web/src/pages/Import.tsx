import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { FileUp } from "lucide-react";
import { Button, ErrorNote, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { api, ApiError, type InvoicePreview, type PaymentPreview, type RowError } from "../lib/api";
import { refreshAll } from "../components/Activity";
import { cn } from "../lib/cn";

type Kind = "invoices" | "payments";
type Preview = InvoicePreview | PaymentPreview;
// JSON escaping makes the upload larger than the file, so the browser limit stays under the server's 4 MB (V2-17).
const MAX_BYTES = 3 * 1024 * 1024;
const LIST_CAP = 1000;

const TEMPLATES: Record<Kind, { href: string; columns: string }> = {
  invoices: {
    href: "/templates/nochase-invoices-template.csv",
    columns: "invoice_number, customer_name, currency, total, and due_date or issue_date + terms_days. Optional: contact_name, contact_email, po_number, status (open, draft or void), line_items (JSON array with description, quantity, unit_price), subtotal, tax_rate, tax. Complete item and tax details enable an accurate generated PDF; otherwise attach the original PDF on the invoice page.",
  },
  payments: {
    href: "/templates/nochase-payments-template.csv",
    columns: "invoice_number, amount, currency, paid_on. Optional: kind (payment, credit_note or reversal), reference.",
  },
};

/** WAI-ARIA tabs: arrow keys, Home/End, one tab stop (V2-09). */
function Tabs<T extends string>({ id, value, onChange, tabs, label, disabled }: { id: string; value: T; onChange: (v: T) => void; tabs: Array<[T, string]>; label: string; disabled?: boolean }) {
  function onKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const k = tabs[(next + tabs.length) % tabs.length]![0];
    onChange(k);
    document.getElementById(`${id}-tab-${k}`)?.focus();
  }
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {tabs.map(([k, text], i) => (
        <button key={k} id={`${id}-tab-${k}`} role="tab" type="button" aria-selected={value === k} aria-controls={`${id}-panel`}
          tabIndex={value === k ? 0 : -1} disabled={disabled} onClick={() => onChange(k)} onKeyDown={(e) => onKey(e, i)}
          className={cn("rounded-lg px-3 py-1.5 text-[12.5px] disabled:opacity-50", value === k ? "bg-card2 text-ink" : "text-muted hover:text-ink")}>
          {text}
        </button>
      ))}
    </div>
  );
}

function ErrorTable({ errors }: { errors: RowError[] }) {
  return (
    <table className="w-full text-left text-[12.5px]">
      <caption className="sr-only">Errors by row and column</caption>
      <thead className="text-[11px] text-dim"><tr><th scope="col" className="py-1.5 pr-3 font-medium">Row</th><th scope="col" className="py-1.5 pr-3 font-medium">Column</th><th scope="col" className="py-1.5 font-medium">Problem</th></tr></thead>
      <tbody>{errors.map((e, i) => (
        <tr key={i} className="border-t border-line"><td className="py-1.5 pr-3 tabular-nums">{e.row}</td><td className="py-1.5 pr-3 text-muted">{e.column ?? "–"}</td><td className="py-1.5 text-accent2">{e.message}</td></tr>
      ))}</tbody>
    </table>
  );
}

/**
 * Gate G9 (D29): reminders need payment data from the last few days. With no new payments to import,
 * a person confirms the records are up to date instead.
 */
function UpToDate() {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      const r = await api<{ payments_fresh_on: string | null }>("/payments/up-to-date", { method: "POST", body: {} });
      setMsg(`Thanks. Payment data counts as up to date as of ${r.payments_fresh_on}.`);
      refreshAll();
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : "Could not save that.");
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-[12.5px] text-muted">
      <span>No new payments since your last import?</span>
      <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void confirm()}>Payments are up to date</Button>
      {msg ? <span role="status" className="text-ink">{msg}</span> : null}
    </div>
  );
}

/** FR-02/FR-03/FR-04: upload a CSV, review the preview, commit only when there are 0 errors. */
export function Import({ kind }: { kind: Kind }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [tab, setTab] = useState<"new" | "changes" | "errors" | "warnings">("new");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [errorRows, setErrorRows] = useState<RowError[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function reset() {
    setPreview(null); setError(null); setErrorRows([]); setDone(null); setReasons({});
    if (fileRef.current) fileRef.current.value = "";
  }

  async function upload(file: File) {
    setError(null); setErrorRows([]); setDone(null); setPreview(null); setReasons({});
    if (file.size > MAX_BYTES) { setError("The file is larger than 3 MB. Split it into smaller files."); return; }
    const forKind = kind;
    setBusy(true);
    try {
      const csv = await file.text();
      const p = await api<Preview>(`/imports/${forKind}`, { method: "POST", body: { csv, file_name: file.name.slice(0, 200) } });
      setPreview(p);
      setTab(p.errors.length ? "errors" : "new");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not read the file.");
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (!preview) return;
    setBusy(true); setError(null);
    try {
      const r = await api<{ created?: number; updated?: number; customers?: number }>(`/imports/${preview.batch_id}/commit`, {
        method: "POST", body: preview.type === "invoices" && preview.changes.length ? { reasons } : {},
      });
      setDone(preview.type === "invoices"
        ? `Imported: ${r.created ?? 0} new invoice(s), ${r.updated ?? 0} updated, ${r.customers ?? 0} new client(s).`
        : `Recorded ${r.created ?? 0} payment row(s).`);
      setPreview(null);
      refreshAll();
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      // Any refusal means the preview is out of date: clear it and ask for a fresh upload (V2-08).
      const details = e instanceof ApiError ? (e.details as { errors?: RowError[]; invoice_numbers?: string[] } | undefined) : undefined;
      if (e instanceof ApiError && e.code === "reasons_required" && preview.type === "invoices" && details?.invoice_numbers?.every((n) => preview.changes.some((c) => c.invoice_number === n))) {
        setError(e.message);
      } else {
        setError(`${e instanceof ApiError ? e.message : "Could not commit the import."} Nothing was imported. Upload the file again to see a fresh preview.`);
        setErrorRows(details?.errors ?? []);
        setPreview(null);
        if (fileRef.current) fileRef.current.value = "";
      }
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault(); setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) void upload(f);
  }

  const changes = preview?.type === "invoices" ? preview.changes : [];
  const missingReasons = changes.filter((c) => !reasons[c.invoice_number]?.trim()).length;
  const canCommit = !!preview?.can_commit && missingReasons === 0 && !busy;

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle>{kind === "invoices" ? "Import invoices" : "Import payments"}</PanelTitle>
        <div>
        {/* One kind per page (invoices or payments), so a file can't be imported as the wrong kind by a tab left on the other one. */}
        <p className="mt-3 rounded-lg bg-card px-3 py-2 text-[12.5px] text-ink">
          {kind === "invoices"
            ? <>Upload a file of invoices (for example an export from your accounting tool). New clients are added automatically.</>
            : <>Upload a file of payments, credit notes or bounced payments (for example a bank export). To record <b className="font-semibold">one payment</b>, use <Link to="/invoices" className="text-accent2 underline">Record payment on the Invoices page</Link>.</>}
          {" "}<span className="text-muted">Wrong file? Nothing is saved until you confirm the preview, and a {kind === "invoices" ? "payments" : "invoices"} file shows up as errors here, so it can't be imported by mistake.</span>
        </p>
        {kind === "payments" ? <UpToDate /> : null}
        <p className="mt-3 text-[12.5px] text-muted">
          <b className="font-semibold text-ink">Columns:</b> {TEMPLATES[kind].columns} Amounts use digits and a dot (e.g. 1500.00), dates use YYYY-MM-DD.{" "}
          <a className="text-accent2 underline" href={TEMPLATES[kind].href} download>Download the template</a>
        </p>
        <label
          htmlFor="csv-file"
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn("mt-3 flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center text-[12.5px] text-muted",
            dragging ? "border-accent2 bg-accent/5" : "border-line hover:border-field")}
        >
          <FileUp size={22} aria-hidden />
          <span><b className="font-semibold text-ink">Choose a CSV file</b> or drop it here (UTF-8, up to 5,000 rows)</span>
          <input id="csv-file" ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" disabled={busy}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
        </label>
        {busy ? <p role="status" className="mt-3 text-[12.5px] text-muted">Working…</p> : null}
        {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {errorRows.length ? <div className="mt-3 max-h-[260px] overflow-auto"><ErrorTable errors={errorRows} /></div> : null}
        {done ? (
          <p role="status" className="mt-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">
            {done} <Link to="/invoices" className="underline">View invoices</Link>
          </p>
        ) : null}
        </div>
      </Panel>

      {preview ? (
        <Panel>
          <PanelTitle aside={`${preview.rows} row(s) in file`}>Preview</PanelTitle>
          <div className="mb-3 flex flex-wrap gap-2">
            {preview.type === "invoices" ? (
              <>
                <Pill tone="ok">{preview.summary.new_invoices} new invoice(s)</Pill>
                <Pill>{preview.summary.new_customers} new client(s)</Pill>
                <Pill tone={preview.summary.changes ? "warn" : "neutral"}>{preview.summary.changes} change(s)</Pill>
                <Pill>{preview.summary.unchanged} unchanged</Pill>
              </>
            ) : <Pill tone="ok">{preview.summary.payments} payment row(s)</Pill>}
            <Pill tone={preview.summary.errors ? "accent" : "neutral"}>{preview.summary.errors} error(s)</Pill>
          </div>
          <Tabs id="preview" label="Preview sections" value={tab} onChange={setTab} tabs={[
            ["new", preview.type === "invoices" ? "New" : "Payments"],
            ...(preview.type === "invoices" ? [["changes", `Changes (${preview.summary.changes})`] as ["changes", string]] : []),
            ["errors", `Errors (${preview.summary.errors})`],
            ["warnings", `Notes (${preview.summary.warnings})`],
          ]} />
          {Math.max(preview.errors.length, preview.warnings.length, preview.type === "invoices" ? preview.new_invoices.length : preview.payments.length) >= LIST_CAP
            ? <p className="mt-2 text-[11.5px] text-dim">Lists show the first {LIST_CAP.toLocaleString()} rows; the counts above cover the whole file.</p> : null}
          <div id="preview-panel" className="mt-3 max-h-[420px] overflow-auto" role="tabpanel" aria-labelledby={`preview-tab-${tab}`} tabIndex={0}>
            {tab === "errors" ? (preview.errors.length ? <ErrorTable errors={preview.errors} /> : <p className="text-[12.5px] text-muted">No errors.</p>) : null}
            {tab === "warnings" ? (preview.warnings.length
              ? <ul className="list-disc pl-5 text-[12.5px] text-muted">{preview.warnings.map((w, i) => <li key={i}>Row {w.row}: {w.message}</li>)}</ul>
              : <p className="text-[12.5px] text-muted">Nothing to note.</p>) : null}
            {tab === "new" && preview.type === "invoices" ? (preview.new_invoices.length ? (
              <table className="w-full min-w-[640px] text-left text-[12.5px]">
                <caption className="sr-only">New invoices</caption>
                <thead className="text-[11px] text-dim"><tr>{["Row", "Invoice", "Client", "Currency", "Total", "Due", "Status"].map((h) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>{preview.new_invoices.map((i) => (
                  <tr key={i.row} className="border-t border-line"><td className="py-1.5 pr-3 tabular-nums">{i.row}</td><td className="py-1.5 pr-3">{i.invoice_number}</td><td className="py-1.5 pr-3 text-muted">{i.customer_name}</td><td className="py-1.5 pr-3">{i.currency}</td><td className="py-1.5 pr-3 tabular-nums">{i.total}</td><td className="py-1.5 pr-3 text-muted">{i.due_date ?? "–"}</td><td className="py-1.5 pr-3 text-muted">{i.status}</td></tr>
                ))}</tbody>
              </table>
            ) : <p className="text-[12.5px] text-muted">No new invoices.</p>) : null}
            {tab === "new" && preview.type === "payments" ? (preview.payments.length ? (
              <table className="w-full min-w-[640px] text-left text-[12.5px]">
                <caption className="sr-only">Payment rows</caption>
                <thead className="text-[11px] text-dim"><tr>{["Row", "Invoice", "Type", "Amount", "Paid on", "Reference"].map((h) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}</tr></thead>
                <tbody>{preview.payments.map((p) => (
                  <tr key={p.row} className="border-t border-line"><td className="py-1.5 pr-3 tabular-nums">{p.row}</td><td className="py-1.5 pr-3">{p.invoice_number}</td><td className="py-1.5 pr-3 text-muted">{p.kind.replace("_", " ")}</td><td className="py-1.5 pr-3 tabular-nums">{p.currency} {p.amount}</td><td className="py-1.5 pr-3 text-muted">{p.paid_on}</td><td className="py-1.5 pr-3 text-muted">{p.reference ?? "–"}</td></tr>
                ))}</tbody>
              </table>
            ) : <p className="text-[12.5px] text-muted">No payment rows.</p>) : null}
            {tab === "changes" && preview.type === "invoices" ? (changes.length ? (
              <ul className="flex flex-col gap-3">
                {changes.map((c) => (
                  <li key={c.invoice_number} className="rounded-xl bg-card p-3 text-[12.5px]">
                    <p className="font-medium">Row {c.row}: {c.invoice_number}</p>
                    <ul className="mt-1 text-muted">{c.fields.map((f) => <li key={f.field}>{f.field}: {f.from ?? "–"} → <b className="text-ink">{f.to ?? "–"}</b></li>)}</ul>
                    <label htmlFor={`reason-${c.row}`} className="mt-2 block text-xs font-medium text-muted">Reason for this change (required)</label>
                    <Input id={`reason-${c.row}`} maxLength={500} className="mt-1" value={reasons[c.invoice_number] ?? ""}
                      onChange={(e) => setReasons({ ...reasons, [c.invoice_number]: e.target.value })} placeholder="e.g. Discount agreed with the client" />
                  </li>
                ))}
              </ul>
            ) : <p className="text-[12.5px] text-muted">No changes to existing invoices.</p>) : null}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="accent" disabled={!canCommit} onClick={() => void commit()}>Commit import</Button>
            {/* Wrong file? Drop this preview: nothing has been saved yet. */}
            <Button variant="ghost" disabled={busy} onClick={reset}>Cancel: nothing is saved</Button>
            <p className="text-[12px] text-dim">
              {preview.errors.length ? "Fix every error in the file and upload it again. Nothing is imported while errors exist."
                : missingReasons ? `Give a reason for ${missingReasons} change(s).`
                : !preview.can_commit ? "Nothing new to import." : "Ready to import."}
            </p>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
