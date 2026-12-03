/**
 * UI redesign Phase B: "Fill from an email" at the top of the invoice form, against POST /ai/invoice-draft
 * (docs/implementation/ai-invoice-draft/README.md on the backend branch). The answer only fills editable fields of the
 * form; it never saves or issues anything. Fields the server marks are highlighted until the person changes them.
 */
import { useState } from "react";
import { ChevronDown, Sparkles } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Button, fieldClass } from "./ui";
import { cn } from "../lib/cn";

export interface DraftFields {
  client_name: string | null; contact_name: string | null; email: string | null; phone: string | null;
  currency: string | null; issue_date: string | null; due_date: string | null; terms_days: number | null;
  po_number: string | null; notes: string | null;
  lines: Array<{ description: string | null; quantity: string | null; unit_price: string | null }>;
}
export interface DraftAnswer { fields: DraftFields; needs_confirmation: string[]; warnings: Array<{ field: string; message: string }> }

/** Field names from the API, in words, for the "check these" list. */
export function fieldWords(k: string): string {
  const line = /^lines\[(\d+)\]\.(quantity|unit_price|description)$/.exec(k);
  if (line) return `Item ${Number(line[1]) + 1}: ${line[2] === "quantity" ? "quantity" : line[2] === "unit_price" ? "price each" : "service"}`;
  return ({ client_name: "Client company", contact_name: "Client name", email: "Email", phone: "Contact number", currency: "Currency", issue_date: "Issue date",
    due_date: "Due date", terms_days: "Payment terms", po_number: "PO number", notes: "Notes", lines: "Items" } as Record<string, string>)[k] ?? k;
}

const MAX = 4000;

export function AiInvoiceDraft({ onApply }: { onApply: (a: DraftAnswer) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DraftAnswer | null>(null);

  async function suggest() {
    setBusy(true); setError(null); setResult(null);
    try {
      const r = await api<({ available: false }) | ({ available: true } & DraftAnswer)>("/ai/invoice-draft", { method: "POST", body: { text: text.trim() } });
      if (!r.available) { setOff(true); return; }
      setResult(r); onApply(r);
    } catch (e) {
      // the route not being there yet counts as "not set up"; the other refusals have their own words
      if (e instanceof ApiError && (e.status === 404 || e.code === "not_found")) setOff(true);
      else setError(e instanceof ApiError ? e.message : "AI help isn't available right now. Fill in the invoice yourself.");
    } finally { setBusy(false); }
  }

  const n = text.trim().length;
  return (
    <section aria-labelledby="ai-fill-title" className="rounded-[var(--radius-panel)] border border-dashed border-edge bg-panel px-4 py-3">
      <button type="button" aria-expanded={open} aria-controls="ai-fill-body" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left">
        <Sparkles size={15} aria-hidden className="text-accent2" />
        <span id="ai-fill-title" className="text-[13px] font-semibold">Fill from an email or a description</span>
        <span className="text-[11.5px] text-dim">optional · AI</span>
        <ChevronDown size={15} aria-hidden className={cn("ml-auto text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div id="ai-fill-body" className="mt-3 flex flex-col gap-2.5">
          {off ? (
            <p role="status" className="rounded-lg bg-card px-3 py-2 text-[12.5px]"><b className="font-semibold">AI isn't set up yet.</b> <span className="text-muted">Fill in the invoice yourself; everything else works as usual.</span></p>
          ) : (
            <>
              <label htmlFor="ai-fill-text" className="text-[12px] text-muted">Paste the client's email, or describe the work. NoChase suggests the fields below; you check them and save. Nothing is saved or issued from here. Email addresses and phone numbers are hidden before the text goes to the AI.</label>
              <textarea id="ai-fill-text" rows={4} maxLength={MAX} className={fieldClass} value={text} onChange={(e) => setText(e.target.value)}
                placeholder="e.g. Please invoice Acme Studio for 3 days of design at 1,250 USD a day, PO-7781, due in 30 days." />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="ghost" disabled={busy || n < 3} onClick={() => void suggest()}>{busy ? "Reading…" : "Suggest the fields"}</Button>
                <span className="num text-[11px] text-dim">{n} / {MAX}</span>
              </div>
            </>
          )}
          {error ? <p role="alert" className="text-[12px] font-semibold text-accent2">{error}</p> : null}
          {result ? (
            <div role="status" className="flex flex-col gap-1.5 rounded-lg bg-card px-3 py-2 text-[12px]">
              <p><b className="font-semibold">Filled in below. Check every field before you save.</b></p>
              {result.needs_confirmation.length ? (
                <p className="text-muted"><span className="font-semibold text-accent2">Please confirm:</span> {result.needs_confirmation.map(fieldWords).join(", ")} (outlined in gold until you change them).</p>
              ) : null}
              {result.warnings.length ? (
                <ul className="list-disc pl-4 text-muted">{result.warnings.map((w, i) => <li key={i}><b className="font-semibold text-ink">{fieldWords(w.field)}:</b> {w.message}</li>)}</ul>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
