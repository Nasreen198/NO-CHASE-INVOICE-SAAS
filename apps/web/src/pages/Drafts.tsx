import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button, ErrorNote, Field, Input, Panel, PanelTitle, Pill } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type Draft } from "../lib/api";
import { formatMoney } from "../lib/money";

function DraftStatus({ d }: { d: Draft }) {
  if (d.status === "draft") return <Pill tone="ok">Checks passed</Pill>;
  if (d.status === "blocked") return <Pill tone="accent">Needs fixing</Pill>;
  if (d.status === "cancelled") return <Pill>Cancelled</Pill>;
  return <Pill>{d.status}</Pill>;
}

/** The queue of reminder drafts (Approvals). Approving and sending come in Milestone 5. */
export function Drafts() {
  const [data, setData] = useState<{ open: Draft[]; recent: Draft[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ open: Draft[]; recent: Draft[] }>("/reminders").then(setData).catch((e) => setError(e instanceof Error ? e.message : "Could not load drafts"));
  }, []);
  const row = (d: Draft) => (
    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-card p-3 text-[12.5px]">
      <span className="min-w-0">
        <Link to={`/approvals/${d.id}`} className="font-semibold hover:text-accent2">{d.customer_name}</Link>
        <span className="ml-2 text-muted">{d.template_label} · {d.facts_snapshot.invoices.map((i) => i.number).join(", ")} · to {d.recipient}</span>
        {d.block_reason ? <span className="block text-[11.5px] text-dim">{d.block_reason}</span> : null}
      </span>
      <DraftStatus d={d} />
    </li>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <PanelTitle aside={<Link to="/priority" className="text-accent2 underline">Priority list</Link>}>Reminder drafts</PanelTitle>
        <p className="mb-3 text-[12.5px] text-muted">One draft per client, checked against your records. Approving and sending arrive in the next milestone; nothing is sent from here.</p>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        {!data && !error ? <p role="status" className="text-[12.5px] text-muted">Loading…</p> : null}
        {data && !data.open.length ? <p className="text-[12.5px] text-muted">No open drafts. Prepare one from the <Link to="/priority" className="text-accent2 underline">priority list</Link>.</p> : null}
        <ul className="flex flex-col gap-2">{data?.open.map(row)}</ul>
      </Panel>
      {data?.recent.length ? (
        <Panel>
          <PanelTitle>Recently closed</PanelTitle>
          <ul className="flex flex-col gap-2">{data.recent.map(row)}</ul>
        </Panel>
      ) : null}
    </div>
  );
}

/** FR-12: review one draft: recipient, invoices, the text (editable), and the fact and policy checks. */
export function DraftReview() {
  const { id = "" } = useParams();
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

  const show = (x: Draft) => { setD(x); setSubject(x.subject); setBody(x.body); };
  const load = useCallback(async () => {
    try { show(await api<Draft>(`/reminders/${id}`)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Could not load the draft"); }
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
  async function discard() {
    setBusy(true); setError(null);
    try { await api(`/reminders/${id}/discard`, { method: "POST", body: {} }); void load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not discard."); }
    finally { setBusy(false); }
  }

  if (error && !d) return <Panel><ErrorNote>{error}</ErrorNote></Panel>;
  if (!d) return <Panel><p role="status" className="text-[12.5px] text-muted">Loading draft…</p></Panel>;
  const open = d.status === "draft" || d.status === "blocked";
  const dirty = subject !== d.subject || body !== d.body;

  return (
    <div className="flex flex-col gap-2.5">
      <Panel>
        <Link to="/approvals" className="mb-3 inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink"><ArrowLeft size={14} /> Drafts</Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold tracking-tight">{d.customer_name}</h2>
            <p className="text-[12.5px] text-muted">{d.template_label} · To: <b className="font-semibold text-ink">{d.recipient}</b></p>
          </div>
          <DraftStatus d={d} />
        </div>
        {d.status === "cancelled" ? (
          <p className="mt-3 rounded-lg bg-card px-3 py-2 text-[12.5px]">
            This draft was cancelled: {d.block_reason}.{" "}
            {d.replaced_by ? <Link to={`/approvals/${d.replaced_by}`} className="text-accent2 underline">Open the new draft</Link> : null}
          </p>
        ) : null}
        {d.checks?.warnings?.length ? <ul className="mt-3 list-disc pl-5 text-[12px] text-warn">{d.checks.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
        {open && d.facts_changed ? (
          <p role="alert" className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">
            The records have changed since this draft was made: {d.facts_changed}. Start again from the template before using it.
          </p>
        ) : null}
      </Panel>

      <Panel>
        <PanelTitle aside="from your records, at the time of the draft">Invoices in this reminder</PanelTitle>
        <div className="relative overflow-x-auto">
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

      <Panel>
        <PanelTitle aside={d.template_label}>Message</PanelTitle>
        <div className="flex flex-col gap-3">
          <Field label="Subject" htmlFor="dr-subject"><Input id="dr-subject" maxLength={200} disabled={!open || !canWrite} value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
          <Field label="Message" htmlFor="dr-body">
            <textarea id="dr-body" rows={14} maxLength={5000} disabled={!open || !canWrite} value={body} onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-lg border border-field bg-card px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink focus:border-accent2 disabled:opacity-70" />
          </Field>
        </div>
        <div className="mt-3 rounded-xl bg-card p-3 text-[12.5px]" aria-live="polite">
          <p className="mb-1 font-semibold">Checks</p>
          {d.checks?.ok ? <p className="text-ok">Every amount, date and invoice matches your records; no forbidden wording or links.</p> : (
            <ul className="list-disc pl-5 text-accent2">{(d.checks?.problems ?? []).map((p) => <li key={p}>{p}</li>)}</ul>
          )}
        </div>
        {notice ? <p role="status" className="mt-3 text-[12.5px] text-ok">{notice}</p> : null}
        {error ? <div className="mt-3"><ErrorNote>{error}</ErrorNote></div> : null}
        {open && canWrite ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="accent" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save and re-check"}</Button>
            {confirm ? (
              <span className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-2 py-1 text-[12px]">
                {confirm === "rebuild" ? "Replace this text with a fresh draft from the template?" : "Discard this draft?"}{dirty ? " Your unsaved changes will be lost." : ""}
                <Button variant="accent" className="px-2.5 py-1 text-xs" disabled={busy} onClick={() => { const c = confirm; setConfirm(null); void (c === "rebuild" ? rebuild() : discard()); }}>Yes</Button>
                <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => setConfirm(null)}>No</Button>
              </span>
            ) : (
              <>
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm("rebuild")}>Start again from the template</Button>
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm("discard")}>Discard draft</Button>
              </>
            )}
            <span className="self-center text-[11.5px] text-dim">Approval and sending arrive in the next milestone.</span>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
