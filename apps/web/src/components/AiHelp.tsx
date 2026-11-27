import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "./ui";
import { api, ApiError, type ReplyCategory } from "../lib/api";

/** What the AI suggests for a pasted reply (FR-17 P1). Every field may be empty; the person decides. */
export interface ReplySuggestion {
  category: ReplyCategory | null; quote: string | null; promise_date: string | null; promise_amount: string | null;
  until: string | null; dispute_reason: string | null; summary: string | null;
}

/** AI messages that mean "do it by hand" are shown as information, not as an error. */
const AI_INFO = new Set(["ai_off", "ai_limit", "ai_unavailable", "ai_changed_facts"]);
const note = (e: unknown, fallback: string) => (e instanceof ApiError ? { info: AI_INFO.has(e.code), text: e.message } : { info: false, text: fallback });

/**
 * "Paste the client's reply" + "Suggest with AI" (FR-17 P1). Contact details and long numbers are removed before
 * anything leaves NoChase; the suggestion only fills the form below, and the person saves it.
 */
export function AiReplySuggest({ onSuggest }: { onSuggest: (s: ReplySuggestion) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ info: boolean; text: string } | null>(null);
  const [quote, setQuote] = useState<string | null>(null);

  async function suggest() {
    setBusy(true); setMsg(null); setQuote(null);
    try {
      const r = await api<{ suggestion: ReplySuggestion }>("/responses/suggest", { method: "POST", body: { text } });
      onSuggest(r.suggestion);
      setQuote(r.suggestion.quote);
      setMsg(r.suggestion.category
        ? { info: true, text: "Suggestion filled in below. Check it before saving." }
        : { info: true, text: "The AI wasn't sure. Choose the details yourself." });
    } catch (e) {
      setMsg(note(e, "AI help didn't work. Choose the details yourself."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg bg-panel p-3 sm:col-span-2">
      <label htmlFor="ai-reply" className="text-xs font-medium text-muted">Paste the client's reply (optional, for an AI suggestion)</label>
      <textarea id="ai-reply" rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
        className="mt-1.5 w-full rounded-lg border border-field bg-card px-3 py-2 text-[13px] text-ink focus:border-accent2"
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
export function AiWording({ reminderId, onUse }: { reminderId: string; onUse: (body: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [proposal, setProposal] = useState<{ body: string; ok: boolean; problems: string[] } | null>(null);
  const [msg, setMsg] = useState<{ info: boolean; text: string } | null>(null);

  async function suggest() {
    setBusy(true); setMsg(null); setProposal(null);
    try {
      const r = await api<{ body: string; checks: { ok: boolean; problems: string[] } }>(`/reminders/${reminderId}/reword`, { method: "POST", body: {} });
      setProposal({ body: r.body, ok: r.checks.ok, problems: r.checks.problems });
    } catch (e) {
      setMsg(note(e, "AI help didn't work. Your wording stays as it is."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl bg-card p-3 text-[12.5px]">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" className="px-3 py-1.5 text-xs" disabled={busy} onClick={() => void suggest()}>
          <Sparkles size={13} aria-hidden /> {busy ? "Writing…" : "Suggest friendlier wording (AI)"}
        </Button>
        <span className="text-[11px] text-dim">Names, amounts, dates and invoice numbers are locked: the AI can't change them.</span>
      </div>
      <div aria-live="polite">
        {msg ? <p className={msg.info ? "mt-2 text-muted" : "mt-2 font-semibold text-accent2"}>{msg.text}</p> : null}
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
