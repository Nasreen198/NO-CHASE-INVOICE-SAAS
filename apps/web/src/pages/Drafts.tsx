import { useCallback, useEffect, useState } from "react";
import { cn } from "../lib/cn";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, MailCheck } from "lucide-react";
import { AiWording } from "../components/AiHelp";
import { ChannelPill, SimulationNotice, WhatsAppOptionsPreview } from "../components/WhatsApp";
import { Button, EmptyState, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill, SkeletonRows, PageSkeleton } from "../components/ui";
import { refreshAll } from "../components/Activity";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime, REPLY_LABEL, type Draft, type ReplyCategory } from "../lib/api";
import { formatMoney } from "../lib/money";
import { reminderDeliverySentence, reminderStatusLabel, sendAcceptedNotice } from "../lib/reminder-status";

/** What to do with a draft in each state (Phase B; approval is never skipped). */
const NEXT: Record<Draft["status"], string> = {
  draft: "Read the message, change it if you like, then approve it. Sending is a separate step.",
  blocked: "Fix what blocks it (shown here), then approve it.",
  approved: "Check it once more, then press Send.",
  queued: "Clear the reason shown, then press Send again. It does not send by itself.",
  failed: "Fix the problem shown, then press Try sending again, or discard it.",
  sent: "Nothing: it was sent. Replies go under Replies.",
  cancelled: "Nothing: this draft was cancelled.",
};

interface ClientHistory {
  reminders: Array<{ id: string; status: string; channel?: string; delivery_status?: "sent" | "delivered" | "read" | "failed" | null; subject: string; created_at: string; sent_at: string | null; invoice_numbers: string[] }>;
  replies: Array<{ id: string; category: ReplyCategory; received_on: string; note: string | null; invoice_numbers: string[] }>;
}
/** Phase B: the client's earlier reminders and replies, so the reviewer sees what happened before (read-only). */
function BeforeThis({ customerId, draftId }: { customerId: string; draftId: string }) {
  const [h, setH] = useState<ClientHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<ClientHistory>(`/clients/${encodeURIComponent(customerId)}`).then(setH).catch((e) => setError(e instanceof Error ? e.message : "Could not load the history"));
  }, [customerId]);
  const day = (at: string) => { try { return pgTime(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); } catch { return at; } };
  const earlier = h?.reminders.filter((r) => r.id !== draftId).slice(0, 5) ?? [];
  const replies = h?.replies.slice(0, 5) ?? [];
  return (
    <Panel>
      <PanelTitle aside={<Link to={`/clients/${customerId}`} className="text-accent2 underline">Client page</Link>}>Before this</PanelTitle>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {!h && !error ? <SkeletonRows rows={3} label="Loading earlier reminders and replies…" /> : null}
      {h ? (
        <div className="grid gap-4 text-[12.5px] md:grid-cols-2">
          <section aria-labelledby="bt-rem">
            <h3 id="bt-rem" className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-dim">Earlier reminders</h3>
            {earlier.length ? (
              <ul className="divide-y divide-line">
                {earlier.map((r) => (
                  <li key={r.id} className="py-1.5">
                    <Link to={`/approvals/${r.id}`} className="font-medium hover:text-accent2">{r.subject}</Link>
                    <span className="block text-muted">{r.status === "sent" && r.sent_at ? `${reminderStatusLabel(r.status, r.channel, r.delivery_status ?? null)} ${day(r.sent_at)}` : `${r.status[0]!.toUpperCase()}${r.status.slice(1)}, ${day(r.created_at)}`}{r.invoice_numbers.length ? ` · ${r.invoice_numbers.join(", ")}` : ""}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted">None: this is the first reminder.</p>}
          </section>
          <section aria-labelledby="bt-rep">
            <h3 id="bt-rep" className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-dim">Replies from the client</h3>
            {replies.length ? (
              <ul className="divide-y divide-line">
                {replies.map((r) => (
                  <li key={r.id} className="py-1.5">
                    <span className="flex flex-wrap items-center gap-2"><Pill tone={r.category === "dispute" || r.category === "opt_out" ? "warn" : "neutral"}>{REPLY_LABEL[r.category] ?? r.category}</Pill><span className="text-dim">{day(r.received_on)}</span></span>
                    {r.note ? <span className="mt-0.5 block">{r.note}</span> : null}
                  </li>
                ))}
              </ul>
            ) : <p className="text-muted">No replies recorded.</p>}
          </section>
        </div>
      ) : null}
    </Panel>
  );
}

/** Status as words (never colour alone). */
function DraftStatus({ d }: { d: Draft }) {
  if (d.status === "draft") return <Pill tone="ok">Checks passed: ready to approve</Pill>;
  if (d.status === "blocked") return <Pill tone="accent">Blocked</Pill>;
  if (d.status === "approved") return <Pill tone="ok">Approved: ready to send</Pill>;
  if (d.status === "queued") return <Pill tone="warn">Waiting</Pill>;
  if (d.status === "sent") return <Pill tone={d.channel === "whatsapp" && !["delivered", "read"].includes(d.delivery_status ?? "") ? "neutral" : "ok"}>{reminderStatusLabel(d.status, d.channel, d.delivery_status)}</Pill>;
  if (d.status === "failed") return <Pill tone="accent">Failed: not sent</Pill>;
  return <Pill>Cancelled</Pill>;
}
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** The approval queue (FR-14): drafts to approve, approved reminders to send, and recent outcomes. */
export function Drafts() {
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [data, setData] = useState<{ open: Draft[]; recent: Draft[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const adminOnly = useAdminOnlyApproval();
  const load = useCallback(() => {
    api<{ open: Draft[]; recent: Draft[] }>("/reminders").then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load drafts"));
  }, []);
  useEffect(() => { load(); }, [load]);
  // Bulk approve: only drafts whose checks passed and that have no warnings (FR-14).
  const clean = data?.open.filter((d) => d.status === "draft" && d.checks?.ok && !(d.checks.warnings ?? []).length) ?? [];
  async function approveAll() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await api<{ results: Array<{ status: string }> }>("/reminders/approve-bulk", { method: "POST", body: { ids: clean.map((d) => d.id) } });
      const n = r.results.filter((x) => x.status === "approved").length;
      setNotice(`${n} approved${n < r.results.length ? `, ${r.results.length - n} skipped (open them to see why)` : ""}. Nothing is sent until you press Send.`);
      load(); refreshAll();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not approve."); }
    finally { setBusy(false); }
  }
  const row = (d: Draft) => (
    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px] transition-colors hover:border-accent/50">
      <span className="min-w-0 flex-1">
        <Link to={`/approvals/${d.id}`} className="font-semibold hover:text-accent2">{d.customer_name}</Link>{" "}
        <ChannelPill channel={d.channel} />
        <span className="block break-words text-muted sm:ml-2 sm:inline">{d.template_label} · {d.facts_snapshot.invoices.map((i) => i.number).join(", ")} · to <span className="[overflow-wrap:anywhere]">{d.recipient}</span></span>
        {d.status === "sent" && d.sent_at ? <span className="block text-[11.5px] text-dim">{d.channel === "whatsapp" ? `${reminderStatusLabel(d.status, d.channel, d.delivery_status)} · ${when(d.sent_at)}` : `Sent ${when(d.sent_at)}`}</span>
          : d.block_reason ? <span className="block text-[11.5px] text-dim">{d.block_reason}</span> : null}
      </span>
      <DraftStatus d={d} />
    </li>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle aside={<Link to="/priority" className="text-accent2 underline">Priority list</Link>}>Reminder drafts</PanelTitle>
        <p className="mb-3 text-[12.5px] text-muted">Nothing is sent without approval.</p>
        {canWrite && !adminOnly && clean.length > 1 ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => void approveAll()}>Approve all {clean.length} without warnings</Button>
            <span className="text-[11.5px] text-dim">Drafts with warnings are approved one by one.</span>
          </div>
        ) : null}
        {notice ? <p role="status" className="mb-3 text-[12.5px] text-ok">{notice}</p> : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!data && !error ? <SkeletonRows rows={4} label="Loading drafts…" /> : null}
        {data && !data.open.length ? <EmptyState icon={<MailCheck size={18} />} title="Nothing waiting for approval">Prepare a reminder from the <Link to="/priority" className="text-accent2 underline">priority list</Link>.</EmptyState> : null}
        <ul className="flex flex-col gap-2">{data?.open.map(row)}</ul>
      </Panel>
      {data?.recent.length ? (
        <Panel>
          <PanelTitle>Recently sent or closed</PanelTitle>
          <ul className="flex flex-col gap-2">{data.recent.map(row)}</ul>
        </Panel>
      ) : null}
    </div>
  );
}

/** True for a Member of a company where only Admins approve: the buttons would only be refused. */
function useAdminOnlyApproval(): boolean {
  const { me } = useAuth();
  const member = me?.membership?.role === "member";
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!member) return;
    let live = true;
    api<{ admin_only_approval?: boolean }>("/settings").then((s) => { if (live) setOn(s?.admin_only_approval === true); }).catch(() => undefined);
    return () => { live = false; };
  }, [member]);
  return member && on;
}

/** FR-12/14/15/16: review one reminder: recipient, invoices, the text (editable), the checks, then approve and send. */
export function DraftReview() {
  // ids go into API paths encoded, so a crafted address can't reach another route (security review S-21)
  const id = encodeURIComponent(useParams().id ?? "");
  const nav = useNavigate();
  const { me } = useAuth();
  const canWrite = me?.membership?.role === "admin" || me?.membership?.role === "member";
  const [d, setD] = useState<Draft | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"rebuild" | "discard" | null>(null);
  const [recipientOk, setRecipientOk] = useState(false);
  const [notNowOpen, setNotNowOpen] = useState(false);
  const [notNowReason, setNotNowReason] = useState("");
  const [notNowUntil, setNotNowUntil] = useState("");
  const adminOnly = useAdminOnlyApproval();

  const show = (x: Draft) => { setD(x); setSubject(x.subject); setBody(x.body); };
  const load = useCallback(async () => {
    try { show(await api<Draft>(`/reminders/${id}`)); } catch (e) { setError(e instanceof Error ? e.message : "Could not load the draft"); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const x = await api<Draft>(`/reminders/${id}`, { method: "PATCH", body: { subject, body } });
      show(x);
      setNotice(x.checks?.ok ? "Saved. All checks pass." : "Saved, but the checks found problems.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save.");
      if (e instanceof ApiError && e.code === "facts_changed") void load();
    } finally { setBusy(false); }
  }
  async function rebuild() {
    if (!d) return;
    setBusy(true); setError(null);
    try { const x = await api<Draft>("/reminders/generate", { method: "POST", body: { customer_id: d.customer_id } }); nav(`/approvals/${x.id}`); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not rebuild the draft."); }
    finally { setBusy(false); }
  }
  async function approve() {
    setBusy(true); setError(null); setNotice(null);
    try {
      await api(`/reminders/${id}/approve`, { method: "POST", body: recipientOk ? { confirm_recipient: true } : {} });
      await load(); refreshAll();
      setNotice("Approved. Check it once more, then press Send.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not approve.");
      if (e instanceof ApiError && e.code === "facts_changed") void load();
    } finally { setBusy(false); }
  }
  async function send() {
    if (!d) return;
    const channel = d.channel;
    const recipient = d.recipient;
    setBusy(true); setError(null); setNotice(null);
    try {
      const r = await api<{ status: string; message: string; simulated?: boolean }>(`/reminders/${id}/send`, { method: "POST", body: {} });
      await load(); refreshAll();
      // simulation mode: say so (with the link to the on-screen phone), never "awaiting delivery" for a message that can't leave NoChase
      if (r.status === "sent") setNotice(r.simulated ? r.message : sendAcceptedNotice(channel, recipient)); else setError(r.message);
    } catch (e) {
      if (e instanceof ApiError && e.code === "facts_changed" && (e.details as { new_draft_id?: string } | undefined)?.new_draft_id) {
        nav(`/approvals/${(e.details as { new_draft_id: string }).new_draft_id}`);
        setError(e.message);
      } else {
        setError(e instanceof ApiError ? e.message : "Could not send.");
        void load();
      }
    } finally { setBusy(false); }
  }
  async function notNow() {
    setBusy(true); setError(null);
    try {
      await api(`/reminders/${id}/not-now`, { method: "POST", body: { reason: notNowReason, until: notNowUntil } });
      setNotNowOpen(false);
      await load(); refreshAll();
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save."); }
    finally { setBusy(false); }
  }
  async function discard() {
    setBusy(true); setError(null);
    try { await api(`/reminders/${id}/discard`, { method: "POST", body: {} }); void load(); refreshAll(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not discard."); }
    finally { setBusy(false); }
  }

  if (error && !d) return <Panel><ErrorNote>{error}</ErrorNote></Panel>;
  if (!d) return <PageSkeleton label="Loading draft…" />;
  const open = ["draft", "blocked", "approved", "queued", "failed"].includes(d.status);
  const canRebuild = d.status === "draft" || d.status === "blocked"; // the API refuses to replace an approved, waiting or failed one
  const approvedNow = ["approved", "queued", "failed"].includes(d.status);
  const needsRecipientOk = (d.checks?.warnings ?? []).some((w) => w.startsWith("CONFIRM RECIPIENT"));
  const dirty = subject !== d.subject || body !== d.body;

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <Link to="/approvals" className="mb-3 inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink"><ArrowLeft size={14} /> Drafts</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-tight">{d.customer_name}</h2>
            <p className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">{d.template_label} · <ChannelPill channel={d.channel} /> · To: <b className="font-semibold text-ink">{d.recipient}</b></p>
          </div>
          <DraftStatus d={d} />
        </div>
        <p className="mt-2 text-[12.5px]"><b className="font-semibold">Next: </b><span className="text-muted">{NEXT[d.status]}</span></p>
        {d.status === "cancelled" ? (
          <p className="mt-3 rounded-lg bg-card px-3 py-2 text-[12.5px]">
            This draft was cancelled: {d.block_reason}.{" "}
            {d.replaced_by ? <Link to={`/approvals/${d.replaced_by}`} className="text-accent2 underline">Open the new draft</Link> : null}
          </p>
        ) : null}
        {d.checks?.warnings?.length ? <ul className="mt-3 list-disc pl-5 text-[12px] text-warn">{d.checks.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
        {d.status === "sent" && d.sent_at ? <p className={`mt-3 rounded-lg px-3 py-2 text-[12.5px] ${d.channel === "whatsapp" && !["delivered", "read"].includes(d.delivery_status ?? "") ? "bg-card text-muted" : "bg-ok/10 text-ok"}`}>{reminderDeliverySentence(d.channel, d.delivery_status ?? null, d.recipient, when(d.sent_at))}</p> : null}
        {d.status === "draft" && d.block_reason ? (
          <p className="mt-3 rounded-lg bg-card px-3 py-2 text-[12.5px]"><b className="font-semibold">Back for review: </b>{d.block_reason}</p>
        ) : null}
        {["blocked", "queued", "failed"].includes(d.status) && d.block_reason ? (
          <p className="mt-3 rounded-lg bg-card px-3 py-2 text-[12.5px]"><b className="font-semibold">{d.status === "queued" ? "Waiting: " : d.status === "failed" ? "Not sent: " : "Blocked: "}</b>{d.block_reason}</p>
        ) : null}
        {open && d.facts_changed ? (
          <p role="alert" className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">
            The records have changed since this draft was made: {d.facts_changed}. {canRebuild ? "Start again from the template before using it." : "Discard this reminder and prepare a new one before using it."}
          </p>
        ) : null}
      </Panel>

      <Panel>
        <PanelTitle aside="from your records, at the time of the draft">Invoices in this reminder</PanelTitle>
        <ul className="grid gap-2 sm:hidden" aria-label="Invoices in this reminder">
          {d.facts_snapshot.invoices.map((i) => (
            <li key={i.id} className="num rounded-xl border border-edge bg-raised p-3 text-[12px]">
              <div className="flex items-baseline justify-between gap-2"><Link to={`/invoices/${i.id}`} className="font-semibold hover:text-accent2">{i.number}</Link><b>{formatMoney(i.balance_minor, i.currency, i.exponent)}</b></div>
              <p className="mt-1 text-muted">Invoiced {formatMoney(i.total_minor, i.currency, i.exponent)} · received {formatMoney(i.received_minor, i.currency, i.exponent)}</p>
              <p className="text-dim">Due {i.due_date ?? "–"} · {i.days_late} days late</p>
            </li>
          ))}
        </ul>
        <div className="relative hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[520px] text-left text-[12.5px] tabular-nums">
            <caption className="sr-only">Invoices and amounts in this reminder</caption>
            <thead className="text-[11px] text-dim"><tr>{["Invoice", "Invoiced", "Received", "Balance", "Due", "Late"].map((h) => <th key={h} scope="col" className="py-1.5 pr-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {d.facts_snapshot.invoices.map((i) => (
                <tr key={i.id} className="border-t border-line">
                  <td className="py-1.5 pr-3"><Link to={`/invoices/${i.id}`} className="hover:text-accent2">{i.number}</Link></td>
                  <td className="py-1.5 pr-3">{formatMoney(i.total_minor, i.currency, i.exponent)}</td>
                  <td className="py-1.5 pr-3">{formatMoney(i.received_minor, i.currency, i.exponent)}</td>
                  <td className="py-1.5 pr-3 font-semibold">{formatMoney(i.balance_minor, i.currency, i.exponent)}</td>
                  <td className="py-1.5 pr-3 text-muted">{i.due_date ?? "–"}</td>
                  <td className="py-1.5 pr-3 text-muted">{i.days_late} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[12.5px]">Total: {d.facts_snapshot.totals.map((t) => formatMoney(t.balance_minor, t.currency, t.exponent)).join(" and ")} <span className="text-dim">(each currency on its own)</span></p>
      </Panel>

      <BeforeThis customerId={d.customer_id} draftId={d.id} />

      <Panel>
        <PanelTitle aside={d.template_label}>Message</PanelTitle>
        <div className="flex flex-col gap-3">
          {d.channel !== "whatsapp" ? <Field label="Subject" htmlFor="dr-subject"><Input id="dr-subject" maxLength={200} disabled={!open || !canWrite} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field> : null}
          <Field label="Message" htmlFor="dr-body" hint={d.channel === "whatsapp" ? "A WhatsApp reminder uses fixed wording (it must match the template Meta approved), so it can't be edited. The facts in it come from your records." : undefined}>
            <textarea id="dr-body" rows={d.channel === "whatsapp" ? 6 : 14} maxLength={5000} disabled={!open || !canWrite || d.channel === "whatsapp"} value={body} onChange={(e) => setBody(e.target.value)}
              className={cn(fieldClass, "font-mono text-[12.5px] leading-relaxed")} />
          </Field>
          {d.channel === "whatsapp" ? <WhatsAppOptionsPreview /> : null}
        </div>
        {/* FR-12 P1: AI wording; only fills the box, the person saves */}
        {open && canWrite && d.channel !== "whatsapp" && (d.status === "draft" || d.status === "blocked") ? <AiWording key={d.id} reminderId={d.id} dirty={dirty} onStale={() => void load()} onUse={(b) => { setBody(b); setNotice(null); }} /> : null}
        <div className="mt-3 rounded-xl bg-card p-3 text-[12.5px]" aria-live="polite">
          <p className="mb-1 font-semibold">Checks</p>
          {d.checks?.ok ? <p className="text-ok">Every amount, date and invoice matches your records; no forbidden wording or links.</p> : (
            <ul className="list-disc pl-5 text-accent2">{(d.checks?.problems ?? []).map((p) => <li key={p}>{p}</li>)}</ul>
          )}
        </div>
        {notice ? <p role="status" className="mt-3 text-[12.5px] text-ok">{notice}{notice.startsWith("Simulated") ? <> <Link className="text-accent2 underline" to="/whatsapp-simulator">Open the simulator</Link></> : null}</p> : null}
        {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {open && canWrite ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {d.channel !== "whatsapp" ? <Button variant="accent" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save and re-check"}</Button> : null}
            {confirm ? (
              <span className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-2 py-1 text-[12px]">
                {confirm === "rebuild" ? "Replace this text with a fresh draft from the template?" : "Discard this draft?"}{dirty ? " Your unsaved changes will be lost." : ""}
                <Button variant="accent" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => { const c = confirm; setConfirm(null); void (c === "rebuild" ? rebuild() : discard()); }}>Yes</Button>
                <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => setConfirm(null)}>No</Button>
              </span>
            ) : (
              <>
                {canRebuild ? <Button variant="ghost" disabled={busy} onClick={() => setConfirm("rebuild")}>Start again from the template</Button> : null}
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm("discard")}>Discard draft</Button>
              </>
            )}
          </div>
        ) : null}
        {approvedNow && canWrite ? <p className="mt-2 text-[11.5px] text-dim">Editing an approved reminder sends it back for approval.</p> : null}
      </Panel>

      {open && canWrite ? (
        <Panel>
          <PanelTitle aside="a person approves the exact text">Approve and send</PanelTitle>
          {d.channel === "whatsapp" ? <div className="mb-3 empty:hidden"><SimulationNotice /></div> : null}
          {d.status === "draft" && adminOnly ? (
            <p className="text-[12.5px] text-muted">Only an Admin can approve reminders in your company. This one is waiting for an Admin.</p>
          ) : d.status === "draft" ? (
            <div className="flex flex-col gap-3 text-[12.5px]">
              {needsRecipientOk ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-0.5 h-5 w-5 accent-accent" checked={recipientOk} onChange={(e) => setRecipientOk(e.target.checked)} />
                  <span>I checked that <b>{d.recipient}</b> is the right person for {d.customer_name}.</span>
                </label>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="accent" disabled={busy || dirty || (needsRecipientOk && !recipientOk)} onClick={() => void approve()}>Approve this text</Button>
                {dirty ? <span className="text-[11.5px] text-dim">Save your changes first.</span> : <span className="text-[11.5px] text-dim">The approval is valid for 48 hours and only for this exact text.</span>}
              </div>
            </div>
          ) : d.status === "blocked" ? (
            <p className="text-[12.5px] text-muted">Fix the problems above (or start again from the template) before approving.</p>
          ) : (
            <div className="flex flex-col gap-2 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="accent" disabled={busy || dirty} onClick={() => void send()}>{busy ? "Checking and sending…" : d.status === "failed" ? "Try sending again" : "Send now"}</Button>
                <span className="text-[11.5px] text-dim">
                  Just before sending, the invoices, holds, disputes and recipient are checked again. {d.channel === "whatsapp" ? "Only test phones receive WhatsApp messages in the demo." : "Only test inboxes receive emails in the demo."}
                  {d.approval_expires_at ? ` Approval valid until ${when(d.approval_expires_at)}.` : ""}
                </span>
              </div>
            </div>
          )}
          <div className="mt-3 border-t border-line pt-3 text-[12.5px]">
            {notNowOpen ? (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Why not now?" htmlFor="nn-reason"><Input id="nn-reason" value={notNowReason} maxLength={300} onChange={(e) => setNotNowReason(e.target.value)} /></Field>
                <Field label="Hold until" htmlFor="nn-until"><Input id="nn-until" type="date" value={notNowUntil} onChange={(e) => setNotNowUntil(e.target.value)} /></Field>
                <Button variant="ghost" disabled={busy || notNowReason.trim().length < 3 || !notNowUntil} onClick={() => void notNow()}>Hold the invoices</Button>
                <Button variant="ghost" onClick={() => setNotNowOpen(false)}>Cancel</Button>
              </div>
            ) : (
              <button type="button" className="text-muted underline hover:text-ink" onClick={() => setNotNowOpen(true)}>Not now: hold these invoices until a date</button>
            )}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
