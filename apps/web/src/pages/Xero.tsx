/**
 * The Xero page (2026-12-08, Nasreen's brief): an integration workspace, not a Settings form. It shows only what the
 * existing integration does (M11, D69/D71), on the existing endpoints:
 *   - the connection: GET /accounting/connection, POST /accounting/connect and /connection/confirm, DELETE /connection;
 *   - pulling from the books: POST /accounting/sync. One sync brings in invoices, clients and payments together (credit
 *     notes count through the amount due); there's no sync of one kind on its own, so the page doesn't offer one;
 *   - pushing to the books, in one section (PushToXero): invoices made in NoChase (M14, D82) and approved payments (M12,
 *     D79), each with its own switch, settings and approval, and one history; while the server switch is off (the
 *     default) it says nothing is pushed and has no buttons;
 *   - sync activity: the last syncs the API returns (5), with what each changed and what couldn't come in.
 * Xero stays the system of record; NoChase follows its amounts and keeps its own items (holds, promises, reminders).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownToLine, CalendarClock, CircleCheck, CreditCard, FileText, History, Lock, PlugZap, ReceiptText, RefreshCw, TriangleAlert, Users } from "lucide-react";
import { Button, EmptyState, ErrorNote, ErrorState, Panel, PanelTitle, Pill, SkeletonRows } from "../components/ui";
import { changesIn, NAMES, plural, runSummary, useBooks, when, type CompanyChoice, type Run } from "../components/Accounting";
import { ImportedPanel, PushToXero } from "../components/XeroPush";
import { cn } from "../lib/cn";

const RESULT: Record<Run["status"], { label: string; tone: "ok" | "warn" | "neutral" | "accent" }> = {
  ok: { label: "Succeeded", tone: "ok" },
  partial: { label: "Succeeded, items to check", tone: "warn" },
  failed: { label: "Failed", tone: "accent" },
  running: { label: "Running", tone: "neutral" },
};
const KIND: Record<string, string> = { invoice: "Invoice", client: "Client", payment: "Payment", sync: "Sync" };
const how = (r: Run) => (r.trigger === "daily" ? "Daily sync" : r.trigger === "auto" ? "Automatic sync (every 15 minutes)" : "Sync now");

export function XeroPage() {
  const b = useBooks({ handleReturn: true });
  const { info, c, connected, name, runs, lastOk, problems, busy } = b;
  const [confirmOff, setConfirmOff] = useState(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const offRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (confirmOff) yesRef.current?.focus(); }, [confirmOff]);
  const closeConfirm = () => { setConfirmOff(false); setTimeout(() => offRef.current?.focus(), 0); };
  async function disconnect() {
    setConfirmOff(false);
    if (await b.disconnect()) setTimeout(() => statusRef.current?.focus(), 0); // the buttons that had focus are gone (review M11-W7)
  }

  if (!info) {
    return b.loadError ? <ErrorState message={b.loadError} onRetry={() => void b.load()} />
      : <Panel><SkeletonRows rows={6} label={`Loading the ${name} connection…`} /></Panel>;
  }
  const setUp = info.available.length > 0;
  const failedRuns = runs.filter((r) => r.status === "failed").length;
  const ended = Boolean(connected && c?.sign_in_ended);
  const lastFailed = runs[0]?.status === "failed";
  // syncing needs the connection and the accounting service switched on for NoChase
  const canSyncHere = connected && setUp && b.canSync;
  const syncButton = (label = "Sync now") => (
    <Button variant={ended ? "ghost" : "accent"} disabled={busy !== ""} onClick={() => void b.syncNow()}>
      <RefreshCw size={14} className={cn("mr-1.5 inline", busy === "syncing" && "animate-spin motion-reduce:animate-none")} aria-hidden />
      {busy === "syncing" ? "Syncing…" : label}
    </Button>
  );

  // the connection stays until the new sign-in is confirmed, and nothing is cancelled in Xero (V14-26, V14-27)
  const signInAgain = (variant: "accent" | "ghost") => (
    <Button variant={variant} disabled={busy !== ""} onClick={() => void b.connect(c!.provider)}>{busy === "opening" ? "Opening…" : "Sign in again"}</Button>
  );

  return (
    <div className="flex flex-col gap-2.5">
      {/* ---- the connection ---- */}
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span aria-hidden className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent2"><PlugZap size={20} /></span>
            <div className="min-w-0">
              <h2 className="text-[17px] font-semibold tracking-tight text-ink">{name}</h2>
              <p className="max-w-2xl text-[12.5px] text-muted">{connected && info.push?.available && info.push.status === "connected" && (info.push.enabled || info.push.invoices_enabled)
                ? `Reads your books. Pushes only ${[info.push.invoices_enabled ? "draft invoices" : "", info.push.enabled ? "payments" : ""].filter(Boolean).join(" and ")} an Admin approves; never anything else.` : "Read only. NoChase never changes your books."}</p>
            </div>
          </div>
          {!setUp ? <Pill>Not set up yet</Pill> : connected ? (ended ? <Pill tone="warn">Sign-in ended</Pill> : <Pill tone="ok">Connected</Pill>) : c?.status === "pending" ? <Pill tone="warn">Waiting for sign-in</Pill>
            : c?.status === "failed" ? <Pill tone="warn">Needs reconnecting</Pill> : <Pill>Not connected</Pill>}
        </div>

        <dl className="mt-4 grid gap-x-6 gap-y-3 text-[12.5px] sm:grid-cols-2 xl:grid-cols-4">
          <Fact label="Organisation">{connected ? <b className="break-words">{c?.org_name ?? "Name not shown"}</b> : "—"}</Fact>
          <Fact label="Connected since">{connected ? when(c?.connected_at ?? null) : "—"}</Fact>
          <Fact label="Last sync">{runs[0] ? <>{when(runs[0].started_at)} <span className="text-muted">· {how(runs[0])}</span></> : "Not synced yet"}</Fact>
          <Fact label="Automatic sync"><span className="inline-flex items-center gap-1.5"><CalendarClock size={14} aria-hidden className="text-dim" />Every 15 minutes, and every morning before the daily check</span></Fact>
        </dl>

        {setUp ? (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {b.isAdmin && !connected ? (
              <>
                {info.available.length > 1 ? (
                  <label className="flex items-center gap-2 text-[12.5px]">
                    <span>Tool</span>
                    <select className="rounded-lg border border-line bg-panel px-2 py-1.5" value={b.choice} onChange={(e) => b.setChoice(e.target.value as typeof b.choice)}>
                      {info.available.map((p) => <option key={p} value={p}>{NAMES[p]}</option>)}
                    </select>
                  </label>
                ) : null}
                <Button variant="accent" disabled={busy !== ""} onClick={() => void b.connect()}>{busy === "opening" ? "Opening…" : busy === "checking" ? "Checking…" : c?.status === "failed" ? `Reconnect ${name}` : `Connect ${NAMES[b.choice]}`}</Button>
              </>
            ) : null}
            {connected && ended ? (
              <p role="alert" className="w-full text-[12.5px] font-semibold text-accent2">
                The {name} sign-in has ended, so nothing syncs. {b.isAdmin ? `Sign in again${c?.org_name ? ` and choose ${c.org_name}` : ""}; don’t disconnect.` : "An Admin has to sign in again."}
              </p>
            ) : null}
            {connected && ended && b.isAdmin ? signInAgain("accent") : null}
            {canSyncHere ? syncButton() : null}
            {connected && !ended && b.isAdmin ? signInAgain("ghost") : null}
            {b.isAdmin && c && c.status !== "disconnected" ? <Button variant="ghost" disabled={busy !== ""} onClick={() => void b.check()}>{busy === "checking" ? "Checking…" : c.status === "connected" ? "Check the connection" : "I've signed in: check again"}</Button> : null}
            {connected && b.isAdmin && !confirmOff ? <Button ref={offRef} variant="ghost" disabled={busy !== ""} onClick={() => setConfirmOff(true)}>Disconnect</Button> : null}
            {confirmOff ? (
              <span role="group" aria-label={`Confirm disconnecting ${name}`} onKeyDown={(e) => { if (e.key === "Escape") closeConfirm(); }} className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
                Disconnect {name}? Synced invoices stay in NoChase but stop updating.
                <Button ref={yesRef} variant="accent" className="px-3 py-1.5 text-xs" onClick={() => void disconnect()}>Yes, disconnect</Button>
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={closeConfirm}>No</Button>
              </span>
            ) : null}
            {!b.isAdmin && !connected ? <p className="text-[12px] text-dim">Only an Admin can connect {name}.</p> : null}
            {connected && !b.canSync ? <p className="text-[12px] text-dim">Viewers can see the syncs; an Admin or the Accounts team syncs.</p> : null}
          </div>
        ) : (
          <p className="mt-4 border-t border-line pt-3 text-[12.5px] text-muted">Accounting sync isn't switched on yet. Import invoices and payments from a CSV meanwhile.</p>
        )}
        {b.companies ? <ChooseCompany key={b.companies.companies.map((o) => o.id).join()} choice={b.companies} busy={busy !== ""} onChoose={(id) => void b.chooseCompany(id).then(() => setTimeout(() => statusRef.current?.focus(), 0))} /> : null}
        <p className="mt-2 text-[11.5px] text-dim">You sign in on {name}'s own page; NoChase never stores your password.</p>
        <p ref={statusRef} tabIndex={-1} role="status" className={cn("mt-1 text-[12.5px]", b.notice?.warn ? "font-semibold text-accent2" : "text-ok")}>{b.notice?.text ?? ""}</p>
        {b.error ? <ErrorNote>{b.error}</ErrorNote> : null}
      </Panel>

      {/* ---- key figures (connected, after a sync) ---- */}
      {connected && runs.length ? (
        <ul className="grid grid-cols-2 gap-2.5 xl:grid-cols-4" aria-label="Sync at a glance">
          <Stat icon={<CircleCheck size={16} />} label="Last successful sync" value={lastOk ? when(lastOk.finished_at ?? lastOk.started_at) : "None yet"} note={lastOk ? how(lastOk) : "No sync has finished yet"} />
          <Stat icon={<History size={16} />} label="Changes in that sync" value={lastOk ? String(changesIn(lastOk)) : "—"} note="Invoices, clients and payments added or updated" />
          <Stat icon={<TriangleAlert size={16} />} label="Needs attention" value={String(problems.length)} note={problems.length ? "Couldn't come in; fix them in your books" : "Everything came in"} hot={problems.length > 0} />
          <Stat icon={<RefreshCw size={16} />} label="Failed syncs" value={String(failedRuns)} note={`Of the last ${plural(runs.length, "sync", "syncs")}`} hot={failedRuns > 0} />
        </ul>
      ) : null}

      {/* ---- pull ---- */}
      <Panel>
        <Direction icon={<ArrowDownToLine size={15} />} title={`Pull from ${name}`} flow={`${name} → NoChase`} tone="ok" />
        <p className="mb-3 text-[12.5px] text-muted">Every 15 minutes, every morning and on Sync now. {name} wins for amounts, dates and clients.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          <Operation icon={<FileText size={16} />} title="Invoices" text="Added and updated. Invoices made in NoChase are never overwritten."
            last={lastOk ? `${lastOk.invoices_added} new · ${lastOk.invoices_updated} updated · ${lastOk.invoices_voided} voided` : null} />
          <Operation icon={<Users size={16} />} title="Contacts" text="Matched or added. Details you entered stay."
            last={lastOk ? `${plural(lastOk.customers_added, "new client")}` : null} />
          <Operation icon={<CreditCard size={16} />} title="Payments" text="Update balances. Paid invoices stop their reminders."
            last={lastOk ? `${plural(lastOk.payments_recorded, "payment")} recorded` : null} />
          <Operation icon={<ReceiptText size={16} />} title="Credit notes" text="Lower the amount due."
            last={lastOk ? "Counted with the payments" : null} />
        </ul>
        {canSyncHere ? <div className="mt-3 flex flex-wrap items-center gap-2">{syncButton(`Sync all from ${name}`)}</div> : null}
      </Panel>

      {/* ---- push: invoices and payments ---- */}
      <PushToXero push={c?.provider === "xero" || !c ? info.push : undefined} connected={connected && c?.provider === "xero"} onChanged={() => void b.load()} />

      {/* ---- needs attention ---- */}
      {connected || problems.length ? (
        <Panel>
          <PanelTitle id="needs-attention" aside={lastOk ? `From the sync of ${when(lastOk.started_at)}` : undefined}>Needs attention</PanelTitle>
          {problems.length ? (
            <>
              <ul className="flex flex-col divide-y divide-line">
                {problems.map((p, k) => (
                  <li key={k} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-[12.5px]">
                    <Pill tone="warn">{KIND[p.kind] ?? p.kind}</Pill>
                    <span className="min-w-0 flex-1 break-words"><b>{p.ref}</b>: {p.reason}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-dim">Fix these in {name}; they come in at the next sync.</p>
            </>
          ) : <EmptyState icon={<CircleCheck size={18} />} title="Nothing needs attention">{lastOk ? "Everything in the last sync came in." : "Items that can't come in are listed here after a sync."}</EmptyState>}
        </Panel>
      ) : null}

      {/* ---- read only: what came in (M12) ---- */}
      {connected ? <ImportedPanel name={name} /> : null}

      {/* ---- sync activity ---- */}
      <Panel>
        <PanelTitle aside={runs.length ? `The last ${plural(runs.length, "sync", "syncs")}` : undefined}>Sync activity</PanelTitle>
        {lastFailed && canSyncHere && !ended ? (
          <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-[12.5px] text-accent2">
            <span>The last sync failed: {runs[0]!.error ?? "no reason given"}. Nothing was changed.</span>
            <Button variant="ghost" disabled={busy !== ""} onClick={() => void b.syncNow()}>{busy === "syncing" ? "Syncing…" : "Try again"}</Button>
          </div>
        ) : null}
        {runs.length ? (
          <ul className="flex flex-col gap-2" aria-label="Syncs, newest first">
            {runs.map((r) => (
              <li key={r.id} className="grid gap-2 rounded-xl border border-edge bg-raised p-3 text-[12.5px] sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto] sm:items-center">
                <span className="min-w-0"><b className="block">{when(r.started_at)}</b><span className="text-muted">{how(r)}</span></span>
                <span className="flex min-w-0 flex-col items-start gap-1">
                  <Pill tone={RESULT[r.status].tone}>{RESULT[r.status].label}</Pill>
                  <span className={cn("break-words", r.status === "failed" ? "text-due" : "text-muted")}>{r.status === "failed" ? r.error ?? "No reason given" : runSummary(r)}</span>
                </span>
                <span className="num flex gap-4 text-[12px] sm:justify-end">
                  <span><b className="block text-[14px] text-ink">{r.status === "failed" ? "—" : changesIn(r)}</b><span className="text-dim">changes</span></span>
                  <span><b className={cn("block text-[14px]", r.problems.length ? "text-accent2" : "text-ink")}>{r.status === "failed" ? "—" : r.problems.length}</b><span className="text-dim">to check</span></span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={<History size={18} />} title="No syncs yet">
            {connected ? "Press Sync now, or wait for the morning sync." : `Syncs appear here once ${name} is connected.`}
          </EmptyState>
        )}
        <p className="mt-3 text-[11.5px] text-dim">Every sync is also in the <Link to="/settings/activity?action=books_synced" className="text-accent2 underline">Activity log</Link>.</p>
      </Panel>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium uppercase tracking-[0.06em] text-dim">{label}</dt>
      <dd className="mt-0.5 break-words text-ink">{children}</dd>
    </div>
  );
}

function Stat({ icon, label, value, note, hot = false }: { icon: ReactNode; label: string; value: string; note: string; hot?: boolean }) {
  return (
    <li className="flex min-w-0 flex-col gap-1 rounded-[var(--radius-panel)] border border-edge bg-panel p-3.5">
      <span className="flex items-center gap-2 text-[13px] font-semibold text-ink"><span aria-hidden className={hot ? "text-accent2" : "text-dim"}>{icon}</span>{label}</span>
      <span className={cn("num break-words text-[20px] font-semibold leading-tight", hot ? "text-accent2" : "text-ink")}>{value}</span>
      <span className="text-[11.5px] text-muted">{note}</span>
    </li>
  );
}

function Direction({ icon, title, flow, tone }: { icon: ReactNode; title: string; flow: string; tone: "ok" | "neutral" }) {
  return (
    <h2 className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[14px] font-semibold tracking-tight text-ink">
      <span className="flex items-center gap-2">
        <span aria-hidden className={cn("grid h-7 w-7 place-items-center rounded-lg", tone === "ok" ? "bg-ok/15 text-ok" : "bg-card2 text-muted")}>{icon}</span>
        {title}
      </span>
      <span className="rounded-full bg-card px-2.5 py-1 text-[11px] font-medium text-muted">{flow}</span>
    </h2>
  );
}

function Operation({ icon, title, text, last, off = false }: { icon: ReactNode; title: string; text: string; last?: string | null; off?: boolean }) {
  return (
    <li className={cn("flex gap-3 rounded-xl border p-3", off ? "border-dashed border-line bg-transparent" : "border-edge bg-raised")}>
      <span aria-hidden className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg", off ? "bg-card text-dim" : "bg-card2 text-ink")}>{off ? <Lock size={15} /> : icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={cn("text-[13px] font-semibold", off ? "text-muted" : "text-ink")}>{title}</h3>
          {off ? <Pill>Not available</Pill> : <Pill tone="ok">In every sync</Pill>}
        </div>
        <p className="mt-0.5 text-[12px] text-muted">{text}</p>
        {last ? <p className="mt-1 text-[11.5px] text-dim">Last sync: <span className="text-ink">{last}</span></p> : null}
      </div>
    </li>
  );
}

/** The sign-in reaches several companies (Xero lists every one this person ever connected): nothing is connected until one is chosen. */
function ChooseCompany({ choice, busy, onChoose }: { choice: CompanyChoice; busy: boolean; onChoose: (id: string) => void }) {
  const name = NAMES[choice.provider];
  const [id, setId] = useState("");
  const other = Boolean(choice.previous && id && id !== choice.previous);
  return (
    <form aria-label={`Choose the ${name} company`} className="mt-3 flex flex-col gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-[12.5px]" onSubmit={(e) => { e.preventDefault(); if (id) onChoose(id); }}>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 font-semibold">Which {name} company is this business&rsquo;s?</legend>
        {choice.companies.map((o, k) => (
          <label key={o.id} className="flex min-w-0 items-center gap-2">
            <input type="radio" name="xero-company" autoFocus={k === 0} value={o.id} checked={id === o.id} onChange={() => setId(o.id)} />
            <span className="min-w-0 break-words">{o.name}{o.id === choice.previous ? <span className="text-muted"> (connected before)</span> : null}</span>
          </label>
        ))}
      </fieldset>
      {other ? <p className="font-semibold text-accent2">Not the company connected before: its invoices stop updating, the new one&rsquo;s come in, and push switches off.</p> : null}
      <div><Button type="submit" variant="accent" disabled={busy || !id}>{busy ? "Connecting…" : "Connect this company"}</Button></div>
    </form>
  );
}
