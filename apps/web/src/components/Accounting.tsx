/**
 * Milestone 11 (D69): the accounting tool, read through Composio. READ ONLY: NoChase never changes the books.
 * Settings > Integrations: connect (Admin), status, Sync now (Admin and Accounts team), recent syncs and problems.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button, ErrorNote, Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime } from "../lib/api";
import { refreshAll } from "./Activity";

// Zoho Books can no longer be chosen (D78, gap report A9: the API offers QuickBooks and Xero only). Its name stays so an
// older Zoho connection or sync run still reads correctly.
type Provider = "quickbooks" | "xero" | "zoho_books";
const NAMES: Record<Provider, string> = { quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" };
interface Connection { provider: Provider; org_name: string | null; status: "pending" | "connected" | "failed" | "disconnected"; connected_at: string | null }
interface Run {
  id: string; provider: Provider; trigger: "daily" | "manual"; status: "running" | "ok" | "partial" | "failed"; started_at: string; finished_at: string | null;
  customers_added: number; invoices_added: number; invoices_updated: number; invoices_voided: number; payments_recorded: number;
  problems: Array<{ kind: string; ref: string; reason: string }>; error: string | null;
}
interface Info { available: Provider[]; connection: Connection | null; runs: Run[] }

const when = (d: string | null) => {
  if (!d) return "—";
  const t = pgTime(d);
  return Number.isNaN(t.getTime()) ? "—" : t.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
/** The sign-in address must be Composio's own. */
const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function runSummary(r: Run): string {
  if (r.status === "running") return "Running…";
  if (r.status === "failed") return `Failed: ${r.error ?? "no reason given"}`;
  const parts = [
    r.invoices_added ? `${plural(r.invoices_added, "new invoice")}` : "",
    r.invoices_updated ? `${plural(r.invoices_updated, "invoice")} updated` : "",
    r.invoices_voided ? `${plural(r.invoices_voided, "invoice")} voided` : "",
    r.payments_recorded ? `${plural(r.payments_recorded, "payment")} recorded` : "",
    r.customers_added ? `${plural(r.customers_added, "new client")}` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "No changes";
}

export function AccountingCard() {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const isAdmin = role === "admin";
  const canSync = role === "admin" || role === "member";
  const [params, setParams] = useSearchParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [choice, setChoice] = useState<Provider>("quickbooks");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNoticeText] = useState<{ text: string; warn: boolean } | null>(null);
  const setNotice = (text: string | null, warn = false) => setNoticeText(text ? { text, warn } : null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState<"" | "opening" | "checking" | "syncing" | "disconnecting">("");
  const [confirmOff, setConfirmOff] = useState(false);
  const started = useRef(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  const offRef = useRef<HTMLButtonElement>(null);
  const load = useCallback(() => api<Info>("/accounting/connection").then((i) => {
    setInfo(i);
    const c = i.connection;
    // a waiting or failed sign-in is finished (or retried) with its own tool, never another one (review M11-W1)
    if (c && (c.status === "pending" || c.status === "failed")) setChoice(c.provider);
    else if (i.available[0]) setChoice((cur) => (i.available.includes(cur) ? cur : i.available[0]!));
  }).catch((e) => setError(errText(e, "Could not load the accounting status."))), []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const back = params.get("accounting") === "back";
    const tidy = () => {
      const next = new URLSearchParams(params);
      for (const k of ["accounting", "status", "connected_account_id"]) next.delete(k);
      setParams(next, { replace: true });
    };
    if (back && isAdmin) {
      setBusy("checking");
      api<{ status: string; provider: Provider; org_name: string | null }>("/accounting/connection/confirm", { method: "POST" })
        .then((r) => (r.status === "connected"
          ? setNotice(`${NAMES[r.provider]} connected${r.org_name ? `: ${r.org_name}` : ""}. Press Sync now to bring in your invoices.`)
          : setNotice(`${NAMES[r.provider]} didn't connect. Try again.`, true)))
        .catch((e) => setError(errText(e, "Could not confirm the connection.")))
        .finally(() => { setBusy(""); if (back) tidy(); void load(); });
    } else {
      if (back) tidy();
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (confirmOff) yesRef.current?.focus(); }, [confirmOff]);

  async function connect() {
    setBusy("opening"); setError(null); setNotice(null);
    try {
      const r = await api<{ redirect_url: string }>("/accounting/connect", { method: "POST", body: { provider: choice } });
      if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
      window.location.assign(r.redirect_url);
    } catch (e) { setError(errText(e, "Could not start the connection.")); setBusy(""); }
  }
  async function check() {
    setBusy("checking"); setError(null); setNotice(null);
    try {
      const r = await api<{ status: string }>("/accounting/connection/confirm", { method: "POST" });
      if (r.status === "connected") setNotice("The connection works."); else setNotice("The connection needs reconnecting.", true);
      await load();
    }
    catch (e) { setError(errText(e, "Could not check the connection.")); } finally { setBusy(""); }
  }
  async function syncNow() {
    setBusy("syncing"); setError(null); setNotice(null);
    try {
      const r = await api<Run>("/accounting/sync", { method: "POST" });
      setNotice(`Synced: ${runSummary(r)}${r.problems.length ? `. ${plural(r.problems.length, "item")} couldn't come in (see below).` : "."}`);
      refreshAll();
    } catch (e) { setError(errText(e, "Could not sync.")); }
    finally { setBusy(""); void load(); }
  }
  async function disconnect() {
    setBusy("disconnecting"); setError(null); setNotice(null); setConfirmOff(false);
    try {
      const r = await api<{ revoke_failed?: boolean }>("/accounting/connection", { method: "DELETE" });
      setNotice(r.revoke_failed ? "Disconnected here. Composio couldn't be reached to remove the access; remove it there too." : "Disconnected. Synced invoices stay; they no longer update.", Boolean(r.revoke_failed));
      await load();
      setTimeout(() => statusRef.current?.focus(), 0); // the buttons that had focus are gone (review M11-W7)
    } catch (e) { setError(errText(e, "Could not disconnect.")); } finally { setBusy(""); }
  }

  const c = info?.connection;
  const connected = c?.status === "connected";
  const name = c ? NAMES[c.provider] : NAMES[choice];
  // this tool's syncs only (after switching tools the older tool's runs stay in the list)
  const runs = (info?.runs ?? []).filter((r) => !c || r.provider === c.provider);
  const last = runs[0];
  const problemRun = runs.find((r) => r.status === "ok" || r.status === "partial");
  const problems = problemRun?.problems ?? [];
  const toolList = info?.available.length ? info.available.map((p) => NAMES[p]).join(", ") : "QuickBooks";
  return (
    <li className="flex flex-col gap-2 border-t border-line py-3 first:border-t-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <p className="text-[13px] font-semibold">Accounting: {connected ? name : toolList}</p>
          <p className="text-[12px] text-muted">Clients, invoices and payments come in from your books every morning before the daily check, and whenever you press Sync now. Read only: NoChase never changes your books. A payment recorded there stops the reminders here.</p>
        </div>
        {!info ? <Pill>Checking…</Pill> : !info.available.length ? <Pill>Not set up yet</Pill>
          : connected ? <Pill tone="ok">Connected</Pill> : c?.status === "pending" ? <Pill tone="warn">Waiting for sign-in</Pill>
          : c?.status === "failed" ? <Pill tone="warn">Needs reconnecting</Pill> : <Pill>Not connected</Pill>}
      </div>
      {connected ? (
        <p className="text-[12.5px]">
          Company: <b className="break-words">{c?.org_name ?? "name not shown"}</b>
          {last ? <span className="text-muted"> · last sync {when(last.started_at)} ({last.trigger === "daily" ? "daily" : "Sync now"}): {runSummary(last)}</span> : <span className="text-muted"> · not synced yet</span>}
        </p>
      ) : null}
      {info?.available.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && !connected ? (
            <>
              {info.available.length > 1 ? (
                <label className="flex items-center gap-2 text-[12.5px]">
                  <span>Tool</span>
                  <select className="rounded-lg border border-line bg-panel px-2 py-1.5" value={choice} onChange={(e) => setChoice(e.target.value as Provider)}>
                    {info.available.map((p) => <option key={p} value={p}>{NAMES[p]}</option>)}
                  </select>
                </label>
              ) : null}
              <Button disabled={busy !== ""} onClick={() => void connect()}>{busy === "opening" ? "Opening…" : busy === "checking" ? "Checking…" : c?.status === "failed" ? `Reconnect ${name}` : `Connect ${NAMES[choice]}`}</Button>
            </>
          ) : null}
          {connected && canSync ? <Button variant="accent" disabled={busy !== ""} onClick={() => void syncNow()}>{busy === "syncing" ? "Syncing…" : "Sync now"}</Button> : null}
          {isAdmin && c && c.status !== "disconnected" ? <Button variant="ghost" disabled={busy !== ""} onClick={() => void check()}>{busy === "checking" ? "Checking…" : c.status === "connected" ? "Check the connection" : "I've signed in: check again"}</Button> : null}
          {connected && isAdmin && !confirmOff ? <Button ref={offRef} variant="ghost" disabled={busy !== ""} onClick={() => setConfirmOff(true)}>Disconnect</Button> : null}
          {confirmOff ? (
            <span role="group" aria-label={`Confirm disconnecting ${name}`} onKeyDown={(e) => { if (e.key === "Escape") { setConfirmOff(false); setTimeout(() => offRef.current?.focus(), 0); } }} className="flex flex-wrap items-center gap-2 rounded-lg bg-card px-3 py-2 text-[12.5px]">
              Disconnect {name}? Synced invoices stay in NoChase but stop updating.
              <Button ref={yesRef} variant="accent" className="px-3 py-1.5 text-xs" onClick={() => void disconnect()}>Yes</Button>
              <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={() => { setConfirmOff(false); setTimeout(() => offRef.current?.focus(), 0); }}>No</Button>
            </span>
          ) : null}
        </div>
      ) : null}
      {info?.available.length && !isAdmin && !connected ? <p className="text-[12px] text-dim">Only an Admin can connect the accounting tool.</p> : null}
      <p ref={statusRef} tabIndex={-1} role="status" className={notice?.warn ? "text-[12px] font-semibold text-accent2" : "text-[12px] text-ok"}>{notice?.text ?? ""}</p>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      {problems.length ? (
        <details className="text-[12px]">
          <summary className="cursor-pointer font-semibold text-accent2">{plural(problems.length, "item")} couldn't come in (sync of {when(problemRun!.started_at)})</summary>
          <ul className="mt-1.5 flex flex-col gap-1 pl-4">
            {problems.map((p, k) => <li key={k} className="list-disc break-words"><b>{p.ref}</b>: {p.reason}</li>)}
          </ul>
          <p className="mt-1 text-dim">Fix them in {name}; they come in at the next sync.</p>
        </details>
      ) : null}
      {runs.length > 1 ? (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-muted">Recent syncs</summary>
          <ul className="mt-1.5 flex flex-col gap-1">
            {runs.map((r) => <li key={r.id} className="break-words"><span className="text-muted">{when(r.started_at)} · {r.trigger === "daily" ? "daily" : "Sync now"} ·</span> {runSummary(r)}</li>)}
          </ul>
        </details>
      ) : null}
    </li>
  );
}
