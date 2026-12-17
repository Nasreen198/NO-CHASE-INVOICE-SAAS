/**
 * Milestone 11 (D69): the accounting tool, read through Composio. READ ONLY: NoChase never changes the books.
 * `useBooks` holds the connection, its actions (connect and confirm: Admin; Sync now: Admin and the Accounts team;
 * disconnect: Admin) and the recent syncs. The Xero page (pages/Xero.tsx) is built on it; Settings > Integrations shows
 * `BooksLinkCard`, a short status card that opens that page (2026-12-08).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Pill } from "./ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, pgTime } from "../lib/api";
import { refreshAll } from "./Activity";
import type { PushInfo } from "./XeroPush";

// Zoho Books can no longer be chosen (D78, gap report A9: the API offers QuickBooks and Xero only). Its name stays so an
// older Zoho connection or sync run still reads correctly.
export type Provider = "quickbooks" | "xero" | "zoho_books";
export const NAMES: Record<Provider, string> = { quickbooks: "QuickBooks", xero: "Xero", zoho_books: "Zoho Books" };
export interface Connection { provider: Provider; org_name: string | null; status: "pending" | "connected" | "failed" | "disconnected"; connected_at: string | null;
  /** the last sync failed because the tool refused the sign-in: only signing in again helps (V14-27) */
  sign_in_ended?: boolean }
export interface Run {
  id: string; provider: Provider; trigger: "daily" | "manual" | "auto"; status: "running" | "ok" | "partial" | "failed"; started_at: string; finished_at: string | null;
  customers_added: number; invoices_added: number; invoices_updated: number; invoices_voided: number; payments_recorded: number;
  problems: Array<{ kind: string; ref: string; reason: string }>; error: string | null;
}
export interface Info { available: Provider[]; connection: Connection | null; runs: Run[]; push?: PushInfo }

export const when = (d: string | null) => {
  if (!d) return "—";
  const t = pgTime(d);
  return Number.isNaN(t.getTime()) ? "—" : t.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);
/** The sign-in address must be Composio's own. */
const composioUrl = (u: string) => { try { const x = new URL(u); return x.protocol === "https:" && (x.hostname === "composio.dev" || x.hostname.endsWith(".composio.dev")); } catch { return false; } };
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What one sync changed in NoChase (the API counts changes, not every record it read). */
export const changesIn = (r: Run) => r.customers_added + r.invoices_added + r.invoices_updated + r.invoices_voided + r.payments_recorded;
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

/** One sign-in reaches several companies: which one is this business's? (V14-25) */
export interface CompanyChoice { provider: Provider; companies: Array<{ id: string; name: string }>; previous: string | null }
interface Confirmed { status: string; provider: Provider; org_name: string | null; companies?: Array<{ id: string; name: string }>; previous_company?: string | null; sign_in_unfinished?: boolean }
export type Busy = "" | "opening" | "checking" | "syncing" | "disconnecting";

/** The accounting connection and its actions. `handleReturn`: finish a sign-in when the page opens with ?accounting=back. */
export function useBooks({ handleReturn = false }: { handleReturn?: boolean } = {}) {
  const { me } = useAuth();
  const role = me?.membership?.role;
  const isAdmin = role === "admin";
  const canSync = role === "admin" || role === "member";
  const [params, setParams] = useSearchParams();
  const [info, setInfo] = useState<Info | null>(null);
  const [choice, setChoice] = useState<Provider>("xero");
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNoticeText] = useState<{ text: string; warn: boolean } | null>(null);
  const setNotice = (text: string | null, warn = false) => setNoticeText(text ? { text, warn } : null);
  const [busy, setBusy] = useState<Busy>("");
  const [companies, setCompanies] = useState<CompanyChoice | null>(null);
  const started = useRef(false);
  /** Finishes a sign-in, or checks it; true when a person must first say which company. */
  const confirm = async (orgId?: string) => {
    const r = await api<Confirmed>("/accounting/connection/confirm", { method: "POST", ...(orgId ? { body: { org_id: orgId } } : {}) });
    setCompanies(r.status === "choose_company" ? { provider: r.provider, companies: r.companies ?? [], previous: r.previous_company ?? null } : null);
    return r;
  };
  const connectedText = (r: Confirmed) => `${NAMES[r.provider]} connected${r.org_name ? `: ${r.org_name}` : ""}. Press Sync now to bring in your invoices.`;
  /** What a check or a return from sign-in says: the new sign-in, or (not finished) what is true of the earlier one. */
  const tell = (r: Confirmed, works: string) => {
    if (r.status === "choose_company") return;
    const left = r.sign_in_unfinished ? "The new sign-in wasn't finished. " : "";
    if (r.status === "connected") setNotice(left ? `${left}The earlier one still works.` : works, Boolean(left));
    else setNotice(`${left}${NAMES[r.provider]} isn't connected now. Sign in again.`, true);
  };
  const load = useCallback(() => api<Info>("/accounting/connection").then((i) => {
    setInfo(i); setLoadError(null);
    const c = i.connection;
    // a waiting or failed sign-in is finished (or retried) with its own tool, never another one (review M11-W1)
    if (c && (c.status === "pending" || c.status === "failed")) setChoice(c.provider);
    else if (i.available[0]) setChoice((cur) => (i.available.includes(cur) ? cur : i.available[0]!));
  }).catch((e) => setLoadError(errText(e, "Could not load the accounting status."))), []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const back = handleReturn && params.get("accounting") === "back";
    const tidy = () => {
      const next = new URLSearchParams(params);
      for (const k of ["accounting", "status", "connected_account_id"]) next.delete(k);
      setParams(next, { replace: true });
    };
    if (back && isAdmin) {
      setBusy("checking");
      confirm()
        .then((r) => tell(r, connectedText(r)))
        .catch((e) => setError(errText(e, "Could not confirm the connection.")))
        .finally(() => { setBusy(""); tidy(); void load(); });
    } else {
      if (back) tidy();
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function connect(provider: Provider = choice) {
    setBusy("opening"); setError(null); setNotice(null); setCompanies(null);
    try {
      const r = await api<{ redirect_url: string }>("/accounting/connect", { method: "POST", body: { provider } });
      if (!composioUrl(r.redirect_url)) throw new Error("Unexpected sign-in address.");
      window.location.assign(r.redirect_url);
    } catch (e) { setError(errText(e, "Could not start the connection.")); setBusy(""); }
  }
  async function check() {
    setBusy("checking"); setError(null); setNotice(null);
    try {
      const r = await confirm();
      tell(r, "The connection works.");
      await load();
      // newer than the failed sync: the page stops saying the sign-in has ended
      if (r.status === "connected") setInfo((i) => (i?.connection ? { ...i, connection: { ...i.connection, sign_in_ended: false } } : i));
    }
    catch (e) { setError(errText(e, "Could not check the connection.")); } finally { setBusy(""); }
  }
  async function chooseCompany(id: string) {
    setBusy("checking"); setError(null); setNotice(null);
    try {
      const r = await confirm(id);
      if (r.status === "connected") setNotice(connectedText(r)); else if (r.status !== "choose_company") setNotice(`${NAMES[r.provider]} didn't connect. Try again.`, true);
      await load();
    } catch (e) { setError(errText(e, "Could not connect that company.")); } finally { setBusy(""); }
  }
  async function syncNow() {
    setBusy("syncing"); setError(null); setNotice(null);
    try {
      const r = await api<Run>("/accounting/sync", { method: "POST" });
      setNotice(`Synced: ${runSummary(r)}${r.problems.length ? `. ${plural(r.problems.length, "item")} couldn't come in (see Needs attention).` : "."}`);
      refreshAll();
    } catch (e) { setError(errText(e, "Could not sync.")); }
    finally { setBusy(""); void load(); }
  }
  async function disconnect(): Promise<boolean> {
    setBusy("disconnecting"); setError(null); setNotice(null); setCompanies(null);
    try {
      const r = await api<{ revoke_failed?: boolean }>("/accounting/connection", { method: "DELETE" });
      setNotice(r.revoke_failed ? "Disconnected here. Composio couldn't be reached to remove the access; remove it there too." : "Disconnected. Synced invoices stay; they no longer update.", Boolean(r.revoke_failed));
      await load();
      return true;
    } catch (e) { setError(errText(e, "Could not disconnect.")); return false; } finally { setBusy(""); }
  }

  const c = info?.connection ?? null;
  const connected = c?.status === "connected";
  const name = c ? NAMES[c.provider] : NAMES[choice];
  // this tool's syncs only (after switching tools the older tool's runs stay in the list)
  const runs = (info?.runs ?? []).filter((r) => !c || r.provider === c.provider);
  const lastOk = runs.find((r) => r.status === "ok" || r.status === "partial") ?? null;
  return {
    info, loadError, load, error, notice, busy, choice, setChoice, isAdmin, canSync,
    c, connected, name, runs, last: runs[0] ?? null, lastOk, problems: lastOk?.problems ?? [],
    connect, check, syncNow, disconnect, companies, chooseCompany,
  };
}

/** Settings > Integrations: the accounting tool's status in one line, and the way to its own page. */
export function BooksLinkCard() {
  const { info, loadError, c, connected, name, last } = useBooks();
  const tools = info?.available.length ? info.available.map((p) => NAMES[p]).join(", ") : "Xero";
  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 max-w-xl">
          <p className="text-[13px] font-semibold">Accounting: {connected ? name : tools}</p>
          <p className="text-[12px] text-muted">Synced every 15 minutes, every morning and on Sync now. {info?.push?.available && info.push.enabled && info.push.status === "connected" ? "Pushes only payments an Admin approves." : "Read only."}</p>
        </div>
        {!info ? <Pill>{loadError ? "Couldn't check" : "Checking…"}</Pill> : !info.available.length ? <Pill>Not set up yet</Pill>
          : connected ? (c?.sign_in_ended ? <Pill tone="warn">Sign in again</Pill> : <Pill tone="ok">Connected</Pill>) : c?.status === "pending" ? <Pill tone="warn">Waiting for sign-in</Pill>
          : c?.status === "failed" ? <Pill tone="warn">Needs reconnecting</Pill> : <Pill>Not connected</Pill>}
      </div>
      <p className="text-[12.5px]">
        {connected ? <>Company: <b className="break-words">{c?.org_name ?? "name not shown"}</b><span className="text-muted"> · {last ? `last sync ${when(last.started_at)}` : "not synced yet"}</span> · </> : null}
        <Link to="/integrations/xero" className="font-semibold text-accent2 underline">Open the {connected ? name : "Xero"} page</Link>
        <span className="text-muted"> for syncing, sync activity and the connection</span>
      </p>
    </li>
  );
}
