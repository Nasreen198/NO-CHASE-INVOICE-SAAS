/**
 * What the two push workflows on the Xero page share on screen (2026-12-16): statuses, the card of one push, its calls
 * to Xero, and how an action ends. Only looks and focus: every rule and every permission is the server's, per workflow
 * (payments: routes-m12.ts, invoices: routes-m14.ts).
 */
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CreditCard, FileText } from "lucide-react";
import { ErrorNote, Pill } from "./ui";
import { ApiError } from "../lib/api";
import { refreshAll } from "./Activity";
import { when } from "./Accounting";

export type Tone = "ok" | "warn" | "neutral" | "accent";
export type PushStatus = "waiting_approval" | "approved" | "sending" | "sent" | "failed" | "blocked" | "unknown" | "cancelled" | "deleted_in_xero";
export const STATUS: Record<PushStatus, { label: string; tone: Tone }> = {
  waiting_approval: { label: "Waiting for approval", tone: "warn" },
  approved: { label: "Approved, sending soon", tone: "neutral" },
  sending: { label: "Sending", tone: "neutral" },
  unknown: { label: "Checking Xero", tone: "warn" },
  sent: { label: "In Xero", tone: "ok" },
  failed: { label: "Failed", tone: "accent" },
  blocked: { label: "Blocked", tone: "accent" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  deleted_in_xero: { label: "Deleted in Xero", tone: "warn" },
};
/** Nothing more happens to these by itself or by a person: they're only in the history. */
export const isDone = (s: PushStatus) => s === "sent" || s === "cancelled" || s === "deleted_in_xero";
export const underWay = (s: PushStatus) => s === "approved" || s === "sending" || s === "unknown";

export interface PushCall { at: string; step: string; http_status: number | null; outcome: string; detail: string | null }
const STEP = {
  payment: { check: "Read the invoice", lookup: "Looked for the payment", send: "Sent the payment" },
  invoice: { lookup: "Looked for the invoice number", contact: "Looked up or added the client", send: "Created the invoice" },
} as Record<PushKind, Record<string, string>>;
const OUTCOME: Record<string, string> = { ok: "OK", refused: "Refused", rate_limited: "Asked to slow down", auth: "Connection refused", no_answer: "No clear answer", conflict: "Conflict", duplicate_found: "Already there", not_found: "Not found" };
export type PushKind = "invoice" | "payment";

export const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
export const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };

/** Runs one action, then puts the focus on its result, so it never drops to the page (V12-W P2-1). */
export function useAct(reload: () => Promise<void>) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<ApiError | string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  async function act<T>(what: string, fn: () => Promise<T>, done: (r: T) => string) {
    setBusy(what); setError(null); setNotice(null);
    try { const said = done(await fn()); setNotice(said); await reload(); refreshAll(); if (said) setTimeout(() => statusRef.current?.focus(), 0); }
    catch (e) { setError(e instanceof ApiError ? e : "That didn't work. Try again."); await reload(); setTimeout(() => errorRef.current?.focus(), 0); }
    finally { setBusy(""); }
  }
  const messages = (
    <>
      <p ref={statusRef} tabIndex={-1} role="status" className="mt-2 text-[12.5px] text-ok">{notice ?? ""}</p>
      {error ? <div ref={errorRef} tabIndex={-1}><ErrorNote>{typeof error === "string" ? error : error.message}</ErrorNote></div> : null}
    </>
  );
  return { busy, act, messages, errorCode: error instanceof ApiError ? error.code : null };
}
export type Act = ReturnType<typeof useAct>["act"];

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="min-w-0"><dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">{label}</dt><dd className="mt-0.5 break-words text-ink">{children}</dd></div>;
}

/** Every call NoChase made to Xero for one push. */
export function Calls({ kind, calls }: { kind: PushKind; calls: PushCall[] | undefined }) {
  if (!calls?.length) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[11.5px] text-accent2">Calls to Xero ({calls.length})</summary>
      <ul className="mt-1 flex flex-col gap-0.5 text-[11.5px] text-muted">
        {calls.map((c, k) => <li key={k} className="break-words">{when(c.at)} · {STEP[kind][c.step] ?? c.step} · {OUTCOME[c.outcome] ?? c.outcome}{c.http_status ? ` (${c.http_status})` : ""}{c.detail ? `: ${c.detail}` : ""}</li>)}
      </ul>
    </details>
  );
}

export const KindIcon = ({ kind }: { kind: PushKind }) => (kind === "invoice" ? <FileText size={14} aria-hidden className="shrink-0 text-dim" /> : <CreditCard size={14} aria-hidden className="shrink-0 text-dim" />);
const numberCls = "break-words font-semibold text-ink";
export const InvoiceLink = ({ id, number }: { id: string | null | undefined; number: string }) =>
  (id ? <Link to={`/invoices/${id}`} className={`${numberCls} underline decoration-line underline-offset-2 hover:text-accent2`}>{number}</Link> : <b className={numberCls}>{number}</b>);

/** One push that isn't finished: the same card for an invoice and a payment. */
export function PushCard({ kind, invoiceId, number, client, label, tone, amount, extra, children, actions }: {
  kind: PushKind; invoiceId?: string | null; number: string; client: string; label: string; tone: Tone; amount: string; extra?: ReactNode; children?: ReactNode; actions: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px]">
      <div className="min-w-0">
        <span className="flex flex-wrap items-center gap-2"><KindIcon kind={kind} /><InvoiceLink id={invoiceId} number={number} /><span className="min-w-0 break-words text-muted">{client}</span><Pill tone={tone}>{label}</Pill></span>
        <span className="mt-0.5 block break-words text-muted"><span className="num font-semibold text-ink">{amount}</span>{extra}</span>
        {children}
      </div>
      {actions}
    </li>
  );
}

/** A titled group of cards inside a workflow ("Waiting for approval (2)"). */
export function Group({ id, title, hint, children }: { id: string; title: string; hint?: string | null; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-4">
      <h4 id={id} className="mb-1.5 text-[12.5px] font-semibold text-ink">{title}</h4>
      {hint ? <p className="mb-1.5 text-[12px] text-dim">{hint}</p> : null}
      {children}
    </section>
  );
}

/** One of the two workflows: its name, what it does, and whether it's on. */
export function Workflow({ id, kind, title, text, on, children }: { id: string; kind: PushKind; title: string; text: string; on: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-edge p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2"><h3 id={id} className="flex items-center gap-2 text-[13.5px] font-semibold text-ink"><KindIcon kind={kind} />{title}</h3>{on}</div>
      <p className="mb-3 text-[12.5px] text-muted">{text}</p>
      {children}
    </section>
  );
}
export const confirmBox = "mt-3 flex flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-[12.5px]";
export const smallButton = "px-3 py-1.5 text-xs";
