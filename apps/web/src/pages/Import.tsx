import { useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { FileUp } from "lucide-react";
import { Button, ErrorNote, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { api, ApiError, type InvoicePreview, type PaymentPreview, type RowError } from "../lib/api";
import { cn } from "../lib/cn";

type Kind = "invoices" | "payments";
type Preview = InvoicePreview | PaymentPreview;
const MAX_BYTES = 4 * 1024 * 1024;

const TEMPLATES: Record<Kind, { href: string; columns: string }> = {
  invoices: {
    href: "/templates/nochase-invoices-template.csv",
    columns: "invoice_number, customer_name, currency, total, and due_date or issue_date + terms_days. Optional: contact_name, contact_email, po_number, status (open, draft or void).",
  },
  payments: {
    href: "/templates/nochase-payments-template.csv",
    columns: "invoice_number, amount, currency, paid_on. Optional: kind (payment, credit_note or reversal), reference.",
  },
};

function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: Array<[T, string]>; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1.5">
      {tabs.map(([k, text]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cn("rounded-lg px-3 py-1.5 text-[12.5px]", value === k ? "bg-card2 text-ink" : "text-muted hover:text-ink")}>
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

/** FR-02/FR-03/FR-04: upload a CSV, review the preview, commit only when there are 0 errors. */
export function Import({ initial = "invoices" }: { initial?: Kind }) {
  const [kind, setKind] = useState<Kind>(initial);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [tab, setTab] = useState<"new" | "changes" | "errors" | "warnings">("new");
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  function reset(k: Kind) {
    setKind(k); setPreview(null); setError(null); setDone(null); setReasons({});
    if (fileRef.current) fileRef.current.value = "";
  }

  async function upload(file: File) {
    setError(null); setDone(null); setPreview(null); setReasons({});
    if (file.size > MAX_BYTES) { setError("The file is larger than 4 MB. Split it into smaller files."); return; }
    setBusy(true);
    try {
      const csv = await file.text();
      const p = await api<Preview>(`/imports/${kind}`, { method: "POST", body: { csv, file_name: file.name.slice(0, 200) } });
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
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not commit the import.");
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
        <PanelTitle>Import CSV</PanelTitle>
        <Tabs label="What to import" value={kind} onChange={reset} tabs={[["invoices", "Invoices and clients"], ["payments", "Payments"]]} />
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
        {done ? (
          <p role="status" className="mt-3 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok">
            {done} <Link to="/invoices" className="underline">View invoices</Link>
          </p>
        ) : null}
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
          <Tabs label="Preview sections" value={tab} onChange={setTab} tabs={[
            ["new", preview.type === "invoices" ? "New" : "Payments"],
            ...(preview.type === "invoices" ? [["changes", `Changes (${preview.summary.changes})`] as ["changes", string]] : []),
            ["errors", `Errors (${preview.summary.errors})`],
            ["warnings", `Notes (${preview.summary.warnings})`],
          ]} />
          <div className="mt-3 max-h-[420px] overflow-auto" role="tabpanel">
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
