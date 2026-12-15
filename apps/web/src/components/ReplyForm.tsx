import { useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, fieldClass, Input } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, REPLY_LABEL, type ReplyAction, type ReplyCategory } from "../lib/api";
import { todayIn } from "../pages/Invoices";
import { AiReplySuggest, dateToCheck, type ReplySuggestion } from "./AiHelp";

const selectClass = fieldClass;
const DISPUTE_REASONS: Array<[string, string]> = [
  ["rate", "Rate / hours"], ["scope", "Scope"], ["po", "PO"], ["wrong_amount", "Wrong amount"], ["quality", "Quality"], ["other", "Other"],
];
/** Replies about particular invoices (the next step is taken on each one). */
const NEEDS_INVOICES: ReplyCategory[] = ["payment_claimed", "promise", "more_time", "dispute", "missing_po"];
/** What NoChase does next for each kind of reply, shown before saving. */
const NEXT: Record<ReplyCategory, string> = {
  payment_claimed: "The invoices go on hold while you check your bank. No reminders meanwhile.",
  promise: "The promise is recorded. No reminder before the promised date (plus the grace days).",
  more_time: "The invoices are paused until the date you pick.",
  dispute: "A dispute is opened. No reminders until it is resolved.",
  missing_po: "The invoices wait for the PO number. No reminders meanwhile.",
  opt_out: "The billing contact is opted out. No reminder goes to them again; only an Admin can assign another billing contact.",
  question: "A task is added under \"Needs you today\" so someone answers the client.",
  other: "A task is added under \"Needs you today\" so someone follows up.",
};
const DAY = 86_400_000;
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export interface ReplyInvoice { id: string; number: string }

/**
 * FR-17: record what a client said (read in the person's own mailbox; D12) and take the next step.
 * The API saves the reply and every next step together, or nothing (it says which invoice stopped it).
 */
export function ReplyForm({ customerId, customerName, invoices, preselect = [], onDone, onCancel, initialText, idPrefix }: {
  customerId: string; customerName: string; invoices: ReplyInvoice[]; preselect?: string[];
  onDone: (result: { id?: string; actions: ReplyAction[] }) => void; onCancel: () => void;
  /** M10: a client email's text, put in the AI box ready for a suggestion */
  initialText?: string;
  /** Prefix for the form's element ids, so two forms on one page don't share ids (default "rf", used by the e2e test) */
  idPrefix?: string;
}) {
  const idp = idPrefix ?? "rf";
  const { me } = useAuth();
  const today = todayIn(me?.business?.time_zone);
  const [category, setCategory] = useState<ReplyCategory | "">("");
  const [picked, setPicked] = useState<string[]>(preselect.length ? preselect : invoices.length === 1 ? [invoices[0]!.id] : []);
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // the last AI suggestion: saved with the reply (gap report A6) and used to flag a date to check (A7)
  const [ai, setAi] = useState<ReplySuggestion | null>(null);
  // A date the AI worked out (A7) is saved only once the person ticks that they checked it (M12 review).
  const [dateChecked, setDateChecked] = useState(false);
  const unsureDate = dateToCheck(ai) && Boolean(
    (category === "promise" && ai?.promise_date && f.promise_date === ai.promise_date)
    || (category === "more_time" && ai?.until && f.until === ai.until));
  const needsInvoices = category !== "" && NEEDS_INVOICES.includes(category);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!category) { setError("Pick what the client said."); return; }
    if (needsInvoices && !picked.length) { setError("Tick the invoice(s) the reply is about."); return; }
    if (unsureDate && !dateChecked) { setError("Check the date against the client's email, then tick that you checked it."); return; }
    setBusy(true); setError(null);
    try {
      const r = await api<{ id: string; actions: ReplyAction[] }>("/responses", {
        method: "POST",
        body: {
          customer_id: customerId, category, invoice_ids: needsInvoices ? picked : [],
          received_on: f.received_on || undefined, note: f.note || undefined,
          promise_date: category === "promise" ? f.promise_date : undefined,
          promise_amount: category === "promise" && picked.length === 1 && f.promise_amount ? f.promise_amount : undefined,
          until: category === "more_time" ? f.until : undefined, dispute_reason: category === "dispute" ? f.dispute_reason ?? "rate" : undefined,
          ai_suggestion: ai ?? undefined,
        },
      });
      onDone(r);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Nothing was saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-3 rounded-xl bg-card p-3 sm:grid-cols-2" aria-labelledby={`${idp}-title`}>
      <h3 id={`${idp}-title`} className="text-[13px] font-semibold sm:col-span-2">Record a reply from {customerName}</h3>
      <AiReplySuggest customerId={customerId} initialText={initialText} onSuggest={(s: ReplySuggestion) => {
        // A new suggestion replaces the previous one's details (audit W3): category-specific fields are set from it,
        // empty where the AI found nothing, so an old amount or date can't stay behind. The person's own note is kept.
        setAi(s);
        setDateChecked(false);
        if (s.category) { setCategory(s.category); setError(null); }
        setF((x) => ({ ...x,
          promise_date: s.promise_date ?? "", promise_amount: s.promise_amount ?? "", until: s.until ?? "",
          ...(s.dispute_reason ? { dispute_reason: s.dispute_reason } : {}),
          ...(s.summary && !x.note ? { note: s.summary } : {}) }));
      }} />
      <Field label="What did the client say?" htmlFor={`${idp}-cat`}>
        <select id={`${idp}-cat`} required className={selectClass} value={category} onChange={(e) => { setCategory(e.target.value as ReplyCategory); setError(null); }}>
          <option value="">Pick one…</option>
          {(Object.keys(REPLY_LABEL) as ReplyCategory[]).map((c) => <option key={c} value={c}>{REPLY_LABEL[c]}</option>)}
        </select>
      </Field>
      <Field label="Reply received on" htmlFor={`${idp}-on`} hint="Leave empty for today.">
        <Input id={`${idp}-on`} type="date" max={today} value={f.received_on ?? ""} onChange={set("received_on")} />
      </Field>
      {needsInvoices ? (
        <fieldset className="sm:col-span-2">
          <legend className="mb-1.5 text-xs font-medium text-muted">Which invoices? (required)</legend>
          {invoices.length ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {invoices.map((i) => (
                <label key={i.id} className="flex min-h-8 items-center gap-2 text-[13px]">
                  <input type="checkbox" className="h-5 w-5 accent-accent" checked={picked.includes(i.id)}
                    onChange={(e) => setPicked(e.target.checked ? [...picked, i.id] : picked.filter((x) => x !== i.id))} />
                  {i.number}
                </label>
              ))}
            </div>
          ) : <p className="text-[12px] text-muted">This client has no open invoices.</p>}
        </fieldset>
      ) : null}
      {category === "promise" ? (
        <>
          <Field label="Promised date (required)" htmlFor={`${idp}-pd`}
            hint={dateToCheck(ai) && ai?.promise_date && f.promise_date === ai.promise_date ? "Check this date: the AI worked it out, the reply doesn't state it exactly." : "From today up to one year ahead."}>
            <Input id={`${idp}-pd`} type="date" required min={today} max={plusDays(today, 365)} value={f.promise_date ?? ""} onChange={set("promise_date")} />
          </Field>
          {picked.length <= 1 ? (
            <Field label="Amount promised (optional)" htmlFor={`${idp}-pa`} hint="Leave empty for the full balance.">
              <Input id={`${idp}-pa`} inputMode="decimal" value={f.promise_amount ?? ""} onChange={set("promise_amount")} />
            </Field>
          ) : (
            <p className="self-end text-[12px] text-muted">With several invoices, the promise is for the full balance of each. For a part-payment, record one invoice at a time.</p>
          )}
        </>
      ) : null}
      {category === "more_time" ? (
        <Field label="Pause until (required)" htmlFor={`${idp}-until`}
          hint={dateToCheck(ai) && ai?.until && f.until === ai.until ? "Check this date: the AI worked it out, the reply doesn't state it exactly." : "From today up to one year ahead."}>
          <Input id={`${idp}-until`} type="date" required min={today} max={plusDays(today, 365)} value={f.until ?? ""} onChange={set("until")} />
        </Field>
      ) : null}
      {unsureDate ? (
        <label className="flex min-h-8 items-center gap-2 text-[13px] sm:col-span-2">
          <input type="checkbox" className="h-5 w-5 accent-accent" checked={dateChecked} onChange={(e) => setDateChecked(e.target.checked)} />
          I checked this date against the client's email
        </label>
      ) : null}
      {category === "dispute" ? (
        <Field label="What is disputed?" htmlFor={`${idp}-dr`}>
          <select id={`${idp}-dr`} className={selectClass} value={f.dispute_reason ?? "rate"} onChange={set("dispute_reason")}>
            {DISPUTE_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
      ) : null}
      <div className="sm:col-span-2">
        <Field label="Note (optional)" htmlFor={`${idp}-note`} hint="In your own words, e.g. their payment reference. Don't paste the whole email.">
          <textarea id={`${idp}-note`} rows={2} maxLength={1000} className={selectClass} value={f.note ?? ""} onChange={set("note")} />
        </Field>
      </div>
      {category ? <p className="rounded-lg bg-panel px-3 py-2 text-[12px] text-muted sm:col-span-2"><b className="text-ink">Next step:</b> {NEXT[category]}</p> : null}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="accent" disabled={busy}>{busy ? "Saving…" : "Save reply"}</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      {error ? <div className="sm:col-span-2"><ErrorNote>{error}</ErrorNote></div> : null}
    </form>
  );
}

/** What happened after a reply was saved, in plain words (the reply and its steps are saved together). */
export function ReplyOutcome({ actions }: { actions: ReplyAction[] }) {
  const steps = [...new Set(actions.filter((a) => a.ok).map((a) => a.action))];
  return <span>Reply saved.{steps.length ? ` ${steps.join(" · ").replace(/^./, (c) => c.toUpperCase())}.` : ""}</span>;
}

/** The saved-reply notice: kept in an always-present live region so screen readers announce it. */
export function ReplyNotice({ actions }: { actions: ReplyAction[] | null }) {
  return (
    <div aria-live="polite">
      {actions ? <p className="mt-2 rounded-lg bg-ok/10 px-3 py-2 text-[12.5px] text-ok"><ReplyOutcome actions={actions} /></p> : null}
    </div>
  );
}
