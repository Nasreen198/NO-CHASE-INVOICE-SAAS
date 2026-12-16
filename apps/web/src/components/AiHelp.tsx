import { useState, useId, useEffect } from "react";
import { cn } from "../lib/cn";
import { Sparkles } from "lucide-react";
import { Button, fieldClass } from "./ui";
import { api, ApiError, type ReplyCategory } from "../lib/api";

/** What the AI suggests for a pasted reply (FR-17 P1). Every field may be empty; the person decides. */
export interface ReplySuggestion {
  category: ReplyCategory | null; possible_opt_out?: boolean; quote: string | null; promise_date: string | null; promise_amount: string | null;
  until: string | null; dispute_reason: string | null; summary: string | null;
  /** gap report A7: false when the AI worked the date out (e.g. "next Monday") instead of reading it in the reply */
  date_sure?: boolean;
}

/** A suggested date the reply didn't state exactly: the person must check it before saving. */
export const dateToCheck = (s: ReplySuggestion | null) => Boolean(s && (s.promise_date || s.until) && !s.date_sure);

/** AI messages that mean "do it by hand" are shown as information, not as an error. */
const AI_INFO = new Set(["ai_off", "ai_limit", "ai_unavailable", "ai_changed_facts", "rate_limited"]);
const note = (e: unknown, fallback: string) => (e instanceof ApiError ? { info: AI_INFO.has(e.code), text: e.message } : { info: false, text: fallback });

/**
 * "Paste the client's reply" + "Suggest with AI" (FR-17 P1). Contact details and long numbers are removed before
 * anything leaves NoChase; the suggestion only fills the form below, and the person saves it.
 */
/** customerId: lets the AI see this client's open balances and today's date (no names), to work out "half" or "the 20th". */
export function AiReplySuggest({ onSuggest, customerId, initialText }: { onSuggest: (s: ReplySuggestion) => void; customerId?: string; initialText?: string }) {
  const [text, setText] = useState(initialText ?? "");
  const aiId = useId(); // unique per form (two reply forms can be open on one page)
  // The email's text can arrive after the form opened: fill the box while it is still empty (audit V10-W3).
  useEffect(() => { if (initialText) setText((t) => t || initialText); }, [initialText]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ info: boolean; text: string } | null>(null);
  const [quote, setQuote] = useState<string | null>(null);

  async function suggest() {
    setBusy(true); setMsg(null); setQuote(null);
    try {
      const r = await api<{ suggestion: ReplySuggestion }>("/responses/suggest", { method: "POST", body: customerId ? { text, customer_id: customerId } : { text } });
      onSuggest(r.suggestion);
      setQuote(r.suggestion.quote);
      setMsg(r.suggestion.possible_opt_out
        // stopping reminders is final for this contact, so it is never chosen for the person
        ? { info: true, text: "The AI thinks the client asked to stop reminders. If that's right, choose \"Asked to stop reminders\" yourself." }
        : r.suggestion.category
          ? { info: true, text: dateToCheck(r.suggestion)
            ? "Suggestion filled in below. The reply doesn't give an exact date, so the AI worked one out: check the date before saving."
            : "Suggestion filled in below (it replaces earlier suggested details). Check it before saving." }
          : { info: true, text: "The AI wasn't sure. Choose the details yourself." });
    } catch (e) {
      setMsg(note(e, "AI help didn't work. Choose the details yourself."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg bg-panel p-3 sm:col-span-2">
      <label htmlFor={aiId} className="text-xs font-medium text-muted">Paste the client's reply (optional, for an AI suggestion)</label>
      <textarea autoFocus id={aiId} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
        className={cn(fieldClass, "mt-1.5")}
        placeholder="e.g. Thanks for the reminder, we will pay half by 5 December." />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button type="button" variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy || text.trim().length < 3} onClick={() => void suggest()}>
          <Sparkles size={13} aria-hidden /> {busy ? "Reading…" : "Suggest with AI"}
        </Button>
        <span className="text-[11px] text-dim">Emails, phone and account numbers are removed first. Nothing is saved until you press Save reply.</span>
      </div>
      <div aria-live="polite">
        {msg ? <p className={msg.info ? "mt-2 text-[12px] text-muted" : "mt-2 text-[12px] font-semibold text-accent2"}>{msg.text}</p> : null}
        {quote ? <p className="mt-1 text-[12px] text-muted">Based on: <q className="text-ink">{quote}</q></p> : null}
      </div>
    </div>
  );
}

/**
 * "Suggest friendlier wording" for a draft (FR-12 P1). Names, amounts, dates and invoice numbers are locked, so the AI
 * can only change the words around them; the result is fact-checked. "Use this wording" only fills the message box:
 * the person still presses "Save and re-check".
 */
export function AiWording({ reminderId, onUse, dirty = false, onStale }: {
  reminderId: string; onUse: (body: string) => void;
  /** unsaved edits in the message box: the AI works from the SAVED text, so save first (audit W1) */
  dirty?: boolean;
  /** the draft changed elsewhere (409 not_editable): reload it */
  onStale?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<{ body: string; ok: boolean; problems: string[] } | null>(null);
  const [msg, setMsg] = useState<{ info: boolean; text: string } | null>(null);

  async function suggest() {
    setBusy(true); setMsg(null); setProposal(null);
    try {
      const r = await api<{ body: string; checks: { ok: boolean; problems: string[] } }>(`/reminders/${reminderId}/reword`, { method: "POST", body: {} });
      setProposal({ body: r.body, ok: r.checks.ok, problems: r.checks.problems });
    } catch (e) {
      if (e instanceof ApiError && e.code === "not_editable") onStale?.();
      setMsg(note(e, "AI help didn't work. Your wording stays as it is."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl bg-card p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy || dirty} onClick={() => void suggest()}>
          <Sparkles size={13} aria-hidden /> {busy ? "Writing…" : "Suggest friendlier wording (AI)"}
        </Button>
        <span className="text-[11px] text-dim">
          {dirty ? "Save your changes first: the AI works from the saved text." : "Names, amounts, dates and invoice numbers are locked: the AI can't change them."}
        </span>
      </div>
      {/* only a short status is announced; the suggested email itself is not read out (audit W12) */}
      <div aria-live="polite">
        {msg ? <p className={msg.info ? "mt-2 text-muted" : "mt-2 font-semibold text-accent2"}>{msg.text}</p> : null}
        {proposal ? <p className="sr-only">Suggested wording ready below.</p> : null}
      </div>
      <div>
        {proposal ? (
          <div className="mt-3">
            <p className="mb-1 font-semibold">Suggested wording</p>
            <pre className="whitespace-pre-wrap rounded-lg bg-panel p-3 font-mono text-[12px] leading-relaxed">{proposal.body}</pre>
            <p className={proposal.ok ? "mt-1.5 text-ok" : "mt-1.5 text-accent2"}>
              {proposal.ok ? "The checks pass: every amount, date and invoice matches your records." : `The checks found problems: ${proposal.problems.join("; ")}`}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {proposal.ok ? <Button variant="accent" className="px-3 py-1.5 text-xs" onClick={() => { onUse(proposal.body); setProposal(null); setMsg({ info: true, text: "Wording copied into the message. Press \"Save and re-check\" to keep it." }); }}>Use this wording</Button> : null}
              <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => setProposal(null)}>Keep mine</Button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
