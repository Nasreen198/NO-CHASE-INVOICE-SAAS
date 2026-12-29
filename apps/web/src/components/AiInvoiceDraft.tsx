/**
 * UI redesign Phase B: "Create with AI" (was "Fill from an email", renamed 2026-12-09) at the top of the invoice form, against POST /ai/invoice-draft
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
  if (line) return `Item ${Number(line[1]) + 1}: ${line[2] === "quantity" ? "quantity" : line[2] === "unit_price" ? "unit price" : "description"}`;
  return ({ client_name: "Client company", contact_name: "Client name", email: "Email", phone: "Contact number", currency: "Currency", issue_date: "Issue date",
    due_date: "Due date", terms_days: "Payment terms", po_number: "PO number", notes: "Notes", lines: "Items" } as Record<string, string>)[k] ?? k;
}

const MAX = 4000;

export function AiInvoiceDraft({ onApply, onJump }: { onApply: (a: DraftAnswer) => void; onJump?: (field: string) => void }) {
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
    <section data-flag="ai-invoice" aria-labelledby="ai-fill-title" className={cn("rounded-[var(--radius-panel)] border bg-panel px-4 py-3 transition-colors", open ? "border-accent/60" : "border-dashed border-edge hover:border-accent/60")}>
      <button type="button" aria-expanded={open} aria-controls="ai-fill-body" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2.5 text-left">
        <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-need text-accent2"><Sparkles size={15} /></span>
        <span className="min-w-0">
          <span id="ai-fill-title" className="block text-[13.5px] font-semibold">Create with AI</span>
          <span className="block text-[11.5px] text-muted">Paste an email or describe the work. You review everything before saving.</span>
        </span>
        <ChevronDown size={15} aria-hidden className={cn("ml-auto shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div id="ai-fill-body" className="mt-3 flex flex-col gap-2.5">
          {off ? (
            <p role="status" className="rounded-lg bg-card px-3 py-2 text-[12.5px]"><b className="font-semibold">AI isn't set up yet.</b> <span className="text-muted">Fill in the invoice yourself; everything else works as usual.</span></p>
          ) : (
            <>
              <label htmlFor="ai-fill-text" className="text-[12px] font-medium text-muted">Paste the client's email, or describe the work</label>
              <textarea id="ai-fill-text" rows={4} maxLength={MAX} className={fieldClass} value={text} onChange={(e) => setText(e.target.value)}
                placeholder="e.g. Please invoice Acme Studio for 3 days of design at 1,250 USD a day, PO-7781, due in 30 days." />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="accent" disabled={busy || n < 3} onClick={() => void suggest()}><Sparkles size={14} aria-hidden />{busy ? "Reading…" : "Suggest invoice details"}</Button>
                {n ? <button type="button" onClick={() => { setText(""); setResult(null); setError(null); }} className="text-[12px] text-muted underline hover:text-ink">Clear</button> : null}
                <span className="num ml-auto text-[11px] text-dim">{n} / {MAX}</span>
              </div>
              <p className="text-[11px] text-dim">Nothing is saved or issued from here. Email addresses and phone numbers are hidden before the text goes to the AI.</p>
            </>
          )}
          {error ? <p role="alert" className="text-[12px] font-semibold text-accent2">{error}</p> : null}
          {result ? (
            <div role="status" className="flex flex-col gap-1.5 rounded-lg bg-card px-3 py-2 text-[12px]">
              <p><b className="font-semibold">Suggestions filled in below for review.</b> <span className="text-muted">Check every field; nothing is saved until you save the draft.</span></p>
              {result.needs_confirmation.length ? (
                <div className="text-muted">
                  <span className="font-semibold text-accent2">Please confirm</span> <span>(outlined in gold until you change them):</span>
                  <ul className="mt-1 flex flex-wrap gap-1.5" aria-label="Fields to confirm">
                    {result.needs_confirmation.map((k) => (
                      <li key={k}>
                        {onJump ? <button type="button" onClick={() => onJump(k)} className="rounded-md border border-need-line bg-need px-2 py-0.5 text-[11.5px] font-semibold text-ink hover:brightness-95">{fieldWords(k)}</button>
                          : <span className="rounded-md bg-need px-2 py-0.5 text-[11.5px] font-semibold text-ink">{fieldWords(k)}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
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
