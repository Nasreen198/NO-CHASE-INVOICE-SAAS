import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, Plus, Trash2 } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, useMedia, FormSkeleton } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type InvoiceDetail } from "../lib/api";
import { useAiInvoiceOn } from "../lib/features";
import { currencies } from "../lib/locale";
import { ISO_CURRENCIES } from "../lib/currencies";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";
import { lineTotal, minorToInput, priceMinor, quantityMilli, rateHundredths, taxOf, trimQty } from "../lib/invoiceMath";
import { todayIn } from "./Invoices";
import { DIAL_CODES, defaultDialIso, EMAIL_OK, toE164 } from "../lib/dialCodes";
import { COMMON_SERVICES } from "../lib/serviceCatalog";
import { AiInvoiceDraft, type DraftAnswer } from "../components/AiInvoiceDraft";
import { ClientPicker, type PickClient } from "../components/ClientPicker";

const selectClass = fieldClass;
interface Line { key: number; description: string; quantity: string; unit_price: string }
let lineKeys = 0;
const blankLine = (): Line => ({ key: ++lineKeys, description: "", quantity: "1", unit_price: "" });
/** YYYY-MM-DD plus n days (calendar dates only; no time zone involved). */
const plusDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); if (Number.isNaN(d.getTime())) return ""; d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_OK = /^[A-Za-z0-9/_.-]{1,40}$/;
const LEAVE = "Leave this page? The invoice you're making hasn't been saved, and your changes will be lost.";
/** A saved client's details (GET /clients/:id): the billing contact first. */
interface Saved { contact: string | null; email: string | null; phone: string | null; address: string | null }
type Group = "client" | "details" | "items" | "tax" | "ai";
interface Problem { id: string; group: Group; msg: string }

/** A numbered group inside the form. */
function Section({ title, hint, aside, children }: { title: string; hint?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="text-[14px] font-semibold tracking-tight">{title}</h2>{hint ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{hint}</p> : null}</div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Scroll a field into view and put the cursor in it (the checklist and the AI box jump to fields). */
function goTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  (el as HTMLElement).focus({ preventScroll: true });
}

/**
 * M9 (D63, D64): make or edit a DRAFT invoice. Lines + one tax rate; the totals update while typing (the API
 * recomputes and stores them). Saving keeps it a draft; issuing is a separate step on the invoice page.
 * 2026-12-09: a searchable client list with the saved details, "Create with AI", "Items & services", inline checks
 * with a "Before you save" list that jumps to each field, a preview on every screen size, and a warning before
 * leaving with unsaved changes.
 */
export function InvoiceForm() {
  // encoded before it goes into an API path (security review S-21)
  const raw = useParams().id;
  const id = raw === undefined ? undefined : encodeURIComponent(raw);
  const editing = Boolean(id);
  const { me } = useAuth();
  const nav = useNavigate();
  const home = me?.business?.home_currency ?? "USD";
  const [clients, setClients] = useState<PickClient[] | null>(null);
  const [clientMode, setClientMode] = useState<"existing" | "new">("existing");
  const [customerId, setCustomerId] = useState("");
  const [saved, setSaved] = useState<Saved | "loading" | "error" | null>(null);
  const [nc, setNc] = useState({ name: "", contact_name: "", email: "", phone: "", dial: defaultDialIso(home), address: "" });
  const [services, setServices] = useState<string[] | null>(null);
  const [currency, setCurrency] = useState(home);
  const [issueDate, setIssueDate] = useState(todayIn(me?.business?.time_zone));
  const [dueMode, setDueMode] = useState<"terms" | "date">("terms");
  const [terms, setTerms] = useState("30");
  const [dueDate, setDueDate] = useState("");
  const [po, setPo] = useState("");
  const [notes, setNotes] = useState("");
  const [rate, setRate] = useState("0");
  const [number, setNumber] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [blankLine()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!editing);
  // inline messages: for a field once you've left it, and for all of them after a save attempt
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [tried, setTried] = useState(false);
  const [dirty, setDirty] = useState(false);
  const aiOn = useAiInvoiceOn(!editing);

  useEffect(() => {
    // the business's services (Settings > Services, D72) are suggested for each line; anything else can be typed
    api<{ services: Array<{ name: string }> }>("/services").then((r) => setServices(Array.isArray(r?.services) ? r.services.map((s) => s.name) : [])).catch(() => setServices([]));
    api<{ clients: PickClient[] }>("/clients").then((r) => {
      const list = Array.isArray(r?.clients) ? r.clients : [];
      setClients(list);
      if (!editing && list.length === 0) setClientMode("new");
    }).catch(() => setClients([]));
    if (!editing) {
      api<{ invoice_number: string }>("/invoices/next-number").then((r) => setNumber((n) => n || (typeof r?.invoice_number === "string" ? r.invoice_number : ""))).catch(() => undefined);
      return;
    }
    api<InvoiceDetail>(`/invoices/${id}/detail`).then((d) => {
      if (d.source !== "created" || d.lifecycle !== "draft") { nav(`/invoices/${id}`, { replace: true }); return; }
      setCustomerId(d.customer_id); setClientMode("existing");
      setCurrency(d.currency); setIssueDate(d.issue_date ?? todayIn(me?.business?.time_zone));
      setDueMode("date"); setDueDate(d.due_date ?? ""); setPo(d.po_number ?? ""); setNotes(d.notes ?? "");
      setRate(d.tax_rate ? trimQty(d.tax_rate) : "0"); setNumber(d.invoice_number);
      setLines((d.lines ?? []).map((l) => ({ key: ++lineKeys, description: l.description, quantity: trimQty(l.quantity), unit_price: minorToInput(l.unit_price_minor, d.currency_exponent) })));
      setLoaded(true);
    }).catch((e) => { setError(e instanceof Error ? e.message : "Could not load the invoice"); setLoaded(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, id]);

  // the chosen client's saved details, shown under the list (the invoice uses the client as saved)
  useEffect(() => {
    if (clientMode !== "existing" || !customerId) { setSaved(null); return; }
    let live = true;
    setSaved("loading");
    api<{ client: { address: string | null }; contacts: Array<{ name: string | null; email: string | null; phone_e164: string | null; is_billing: boolean }> }>(`/clients/${encodeURIComponent(customerId)}`)
      .then((r) => {
        if (!live) return;
        const k = r?.contacts?.find((c) => c.is_billing) ?? r?.contacts?.[0];
        setSaved({ contact: k?.name ?? null, email: k?.email ?? null, phone: k?.phone_e164 ?? null, address: r?.client?.address ?? null });
      })
      .catch(() => { if (live) setSaved("error"); });
    return () => { live = false; };
  }, [clientMode, customerId]);

  // unsaved changes: closing or reloading the tab, or following a link inside NoChase, asks first
  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      if (!window.confirm(LEAVE)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", before); document.removeEventListener("click", click, true); };
  }, [dirty]);

  const exp = ISO_CURRENCIES[currency] ?? 2;
  const money = (v: bigint) => formatMoney(v.toString(), currency, exp);
  const calc = useMemo(() => {
    const r = rateHundredths(rate);
    const each = lines.map((l) => {
      const q = quantityMilli(l.quantity);
      const p = priceMinor(l.unit_price, exp);
      return q !== null && p !== null ? lineTotal(q, p) : null;
    });
    if (r === null || each.some((x) => x === null)) return { each, ok: false as const };
    const subtotal = (each as bigint[]).reduce((a, b) => a + b, 0n);
    const tax = taxOf(subtotal, r);
    return { each, ok: true as const, subtotal, tax, total: subtotal + tax };
  }, [lines, rate, exp]);

  const wide = useMedia("(min-width: 1280px)");
  // Phase B: fields the AI suggestion asks the person to confirm, outlined until they change them
  const [aiCheck, setAiCheck] = useState<Set<string>>(new Set());
  const [aiUsed, setAiUsed] = useState(false);
  const [aiOk, setAiOk] = useState(false);
  const ai = (k: string) => ({ "data-ai": k, "data-ai-check": aiCheck.has(k) ? "true" : undefined });
  function applyAi({ fields: f, needs_confirmation }: DraftAnswer) {
    const match = f.client_name ? clients?.find((c) => c.name.trim().toLowerCase() === f.client_name!.trim().toLowerCase()) : undefined;
    if (match) { setClientMode("existing"); setCustomerId(match.id); }
    else if (f.client_name || f.contact_name || f.email || f.phone) {
      setClientMode("new");
      // a +E.164 number goes back into the country list and the number box (the longest matching code wins)
      let dial = nc.dial, phone = nc.phone;
      if (f.phone) {
        const hit = DIAL_CODES.filter((d) => f.phone!.startsWith(`+${d.dial}`)).sort((a, b) => b.dial.length - a.dial.length);
        const pick = hit.find((d) => d.iso === nc.dial && d.dial === hit[0]!.dial) ?? hit[0];
        if (pick) { dial = pick.iso; phone = f.phone.slice(pick.dial.length + 1); }
      }
      setNc({ ...nc, name: f.client_name ?? nc.name, contact_name: f.contact_name ?? nc.contact_name, email: f.email ?? nc.email, dial, phone });
    }
    if (f.currency && currencies().some((c) => c.code === f.currency)) setCurrency(f.currency);
    if (f.issue_date) setIssueDate(f.issue_date);
    if (f.due_date) { setDueMode("date"); setDueDate(f.due_date); }
    else if (f.terms_days !== null) { setDueMode("terms"); setTerms(String(f.terms_days)); }
    if (f.po_number) setPo(f.po_number);
    if (f.notes) setNotes(f.notes);
    if (f.lines.length) setLines(f.lines.map((l) => ({ key: ++lineKeys, description: l.description ?? "", quantity: l.quantity ?? "", unit_price: l.unit_price ?? "" })));
    // which box each name stands for: a matched client is in the list, so its name needs no check there
    setAiCheck(new Set(needs_confirmation.map((k) => (k === "client_name" && match ? "" : k)).filter(Boolean)));
    // an AI-filled invoice is saved only after the person says they've checked it
    setAiUsed(true); setAiOk(false); setDirty(true);
  }
  /** The form field an AI field name stands for. */
  const aiFieldId = (k: string) => {
    const line = /^lines\[(\d+)\]\.(quantity|unit_price|description)$/.exec(k);
    if (line) { const l = lines[Number(line[1])]; return l ? `l-${line[2] === "quantity" ? "q" : line[2] === "unit_price" ? "p" : "d"}-${l.key}` : ""; }
    return ({ client_name: clientMode === "existing" ? "inv-client" : "nc-name", contact_name: "nc-contact", email: "nc-email", phone: "nc-phone", currency: "inv-currency",
      issue_date: "inv-issue", due_date: "inv-due", terms_days: "inv-terms", po_number: "inv-po", notes: "inv-notes", lines: lines[0] ? `l-d-${lines[0].key}` : "" } as Record<string, string>)[k] ?? "";
  };

  const termsOk = /^\d{1,3}$/.test(terms.trim()) && Number(terms) <= 365;
  const due = dueMode === "terms" ? (termsOk && ISO_DAY.test(issueDate) ? plusDays(issueDate, Number(terms)) : "") : dueDate;
  const chosen = clients?.find((c) => c.id === customerId) ?? null;
  const clientName = clientMode === "existing" ? chosen?.name ?? "" : nc.name.trim();
  const savedOk = saved && saved !== "loading" && saved !== "error" ? saved : null;
  const billEmail = clientMode === "existing" ? savedOk?.email ?? chosen?.email ?? "" : nc.email.trim();

  // what still stops saving, field by field (the API checks all of it again)
  const problems: Problem[] = [];
  const add = (id: string, group: Group, msg: string) => problems.push({ id, group, msg });
  if (clientMode === "existing") { if (!customerId) add("inv-client", "client", "Choose a client from the list, or pick New client."); }
  else {
    if (!nc.name.trim()) add("nc-name", "client", "Enter the client's company.");
    if (!nc.contact_name.trim()) add("nc-contact", "client", "Enter the name of the person you deal with.");
    if (!nc.phone.trim()) add("nc-phone", "client", "Enter a contact number.");
    else if (!toE164(nc.dial, nc.phone)) add("nc-phone", "client", "Enter the number without the country code, e.g. 98765 43210.");
    if (!nc.email.trim()) add("nc-email", "client", "Enter an email.");
    else if (!EMAIL_OK.test(nc.email.trim())) add("nc-email", "client", "Check the email, like name@company.com.");
  }
  if (number.trim() && !NUMBER_OK.test(number.trim())) add("inv-number", "details", "Use letters, numbers and / _ . - only (up to 40).");
  if (!ISO_DAY.test(issueDate)) add("inv-issue", "details", "Choose the issue date.");
  if (dueMode === "terms") { if (!termsOk) add("inv-terms", "details", "Enter 0 to 365 days."); }
  else if (!ISO_DAY.test(dueDate)) add("inv-due", "details", "Choose the due date.");
  else if (ISO_DAY.test(issueDate) && dueDate < issueDate) add("inv-due", "details", "The due date can't be before the issue date.");
  lines.forEach((l, i) => {
    if (!l.description.trim()) add(`l-d-${l.key}`, "items", `Item ${i + 1}: select an item or enter a description.`);
    if (quantityMilli(l.quantity) === null) add(`l-q-${l.key}`, "items", `Item ${i + 1}: enter a quantity above 0, with up to 3 decimals.`);
    if (!l.unit_price.trim()) add(`l-p-${l.key}`, "items", `Item ${i + 1}: enter a unit price.`);
    else if (priceMinor(l.unit_price, exp) === null) add(`l-p-${l.key}`, "items", `Item ${i + 1}: enter a price ${exp === 0 ? `with no decimals for ${currency}` : `with up to ${exp} decimals for ${currency}`}.`);
  });
  if (rateHundredths(rate) === null) add("inv-rate", "tax", "Enter a tax rate from 0 to 100, with up to 2 decimals.");
  if (aiUsed && !aiOk) add("ai-confirm", "ai", "Confirm you've checked the details NoChase suggested.");
  const byId = new Map<string, string>();
  for (const p of problems) if (!byId.has(p.id)) byId.set(p.id, p.msg);
  /** The message to show under a field now (after you've left it, or after trying to save). */
  const err = (fid: string) => ((tried || touched.has(fid)) && byId.get(fid)) || null;
  /** aria for a control with an inline message. */
  const inv = (fid: string) => (err(fid) ? { "aria-invalid": true as const, "aria-describedby": `${fid}-err` } : {});

  const groups: Array<{ group: Group; label: string }> = [
    { group: "client", label: clientMode === "existing" ? "Client chosen" : "New client's company, contact, number and email" },
    { group: "details", label: "Invoice number and dates" },
    { group: "items", label: "Items: description, quantity and unit price" },
    { group: "tax", label: "Tax rate" },
    ...(aiUsed ? [{ group: "ai" as const, label: "AI suggestions checked" }] : []),
  ];
  const showGroup = useCallback((g: Group) => {
    const ids = problems.filter((p) => p.group === g).map((p) => p.id);
    if (!ids.length) return;
    setTouched((t) => new Set([...t, ...ids]));
    goTo(ids[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems.map((p) => p.id).join("|")]);

  const setLine = (key: number, k: "description" | "quantity" | "unit_price", v: string) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, [k]: v } : l)));
  function addLine() {
    const l = blankLine();
    setLines((ls) => [...ls, l]); setDirty(true);
    window.setTimeout(() => document.getElementById(`l-d-${l.key}`)?.focus(), 0);
  }
  function removeLine(i: number) {
    const gone = lines[i];
    if (!gone || lines.length === 1) return;
    const next = lines[i + 1] ?? lines[i - 1];
    setLines((ls) => ls.filter((l) => l.key !== gone.key)); setDirty(true);
    // AI outlines point at line numbers, which have just moved
    setAiCheck((s) => new Set([...s].filter((k) => !k.startsWith("lines["))));
    window.setTimeout(() => (next ? document.getElementById(`l-d-${next.key}`)?.focus() : undefined), 0);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (problems.length) { setTried(true); goTo(problems[0]!.id); return; }
    const phone = clientMode === "new" ? toE164(nc.dial, nc.phone) : null;
    const body: Record<string, unknown> = {
      currency, issue_date: issueDate, tax_rate: rate.trim() || "0", po_number: po || null, notes: notes || null,
      invoice_number: number || null,
      lines: lines.map((l) => ({ description: l.description.trim(), quantity: l.quantity, unit_price: l.unit_price })),
      ...(dueMode === "terms" ? { terms_days: Number(terms) } : { due_date: dueDate }),
      ...(clientMode === "existing" ? { customer_id: customerId }
        : { new_client: { name: nc.name, email: nc.email.trim(), contact_name: nc.contact_name, phone, address: nc.address || undefined } }),
    };
    setBusy(true);
    try {
      const r = editing
        ? await api<{ id: string }>(`/invoices/${id}`, { method: "PATCH", body })
        : await api<{ id: string }>("/invoices", { method: "POST", body });
      setDirty(false);
      nav(`/invoices/${r.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the invoice.");
    } finally {
      setBusy(false);
    }
  }

  if (me?.membership?.role === "viewer") {
    return <Panel><p className="text-[13px]">Your role (Viewer) can read invoices but not make or change them.</p><p className="mt-2 text-[12.5px]"><Link to="/invoices" className="text-accent2 underline">Back to invoices</Link></p></Panel>;
  }
  if (!loaded) return <FormSkeleton label="Loading invoice…" />;

  const back = editing ? `/invoices/${id}` : "/invoices";
  const suggestions = [...(services ?? []), ...COMMON_SERVICES.filter((c) => !(services ?? []).some((m) => m.toLowerCase() === c.toLowerCase()))];
  const left = problems.length;

  const checklist = (
    <Panel>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold">Before you save</h2>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", left ? "bg-need text-accent2" : "bg-ok/12 text-ok")}>{left ? `${left} to fix` : "Ready"}</span>
      </div>
      <ul className="flex flex-col gap-1" aria-label="Before you save">
        {groups.map(({ group, label }) => {
          const n = problems.filter((p) => p.group === group).length;
          return (
            <li key={group}>
              {n ? (
                <button type="button" onClick={() => showGroup(group)} aria-label={`Fix: ${label}. ${problems.find((p) => p.group === group)!.msg}`}
                  className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors hover:bg-card">
                  <AlertCircle size={15} className="mt-px shrink-0 text-due" aria-hidden />
                  <span className="min-w-0 flex-1">{label}<span className="block text-[11.5px] text-muted">{problems.find((p) => p.group === group)!.msg}</span></span>
                  <span className="shrink-0 text-[11.5px] font-semibold text-accent2 group-hover:underline">Fix</span>
                </button>
              ) : (
                <span className="flex items-start gap-2 px-2 py-1.5 text-[12.5px]"><CheckCircle2 size={15} className="mt-px shrink-0 text-ok" aria-hidden />{label}<span className="sr-only">: done</span></span>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );

  const preview = (
    <div className="flex flex-col gap-4 px-4 py-4 text-[12.5px]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-dim">{me?.business?.name ?? ""}</p>
          <p className="mt-0.5 text-[18px] font-bold tracking-tight">Invoice <span className="num">{number || "–"}</span></p>
        </div>
        <span className="rounded-full bg-card2 px-2 py-0.5 text-[11px] font-semibold text-muted">Draft</span>
      </div>
      <dl className="num grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-xl bg-card px-3 py-2.5">
        <div className="col-span-2 min-w-0"><dt className="text-[11px] text-dim">Bill to</dt>
          <dd className="truncate text-[13px] font-semibold">{clientName || <span className="font-normal text-dim">No client yet</span>}</dd>
          {billEmail ? <dd className="truncate text-[11.5px] text-muted">{billEmail}</dd> : null}
        </div>
        <div><dt className="text-[11px] text-dim">Issued</dt><dd>{issueDate || "–"}</dd></div>
        <div><dt className="text-[11px] text-dim">Due</dt><dd>{due || "–"}</dd></div>
        {po ? <div className="col-span-2"><dt className="text-[11px] text-dim">PO number</dt><dd className="truncate">{po}</dd></div> : null}
      </dl>
      <table className="num w-full table-fixed text-left">
        <caption className="sr-only">Items in the preview</caption>
        <thead className="text-[11px] text-dim"><tr><th scope="col" className="pb-1 font-medium">Item</th><th scope="col" className="w-28 pb-1 text-right font-medium">Amount</th></tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const p = priceMinor(l.unit_price, exp);
            return (
              <tr key={l.key} className="border-t border-line align-top">
                <td className="py-2 pr-2">
                  <span className="block truncate">{l.description || <span className="text-dim">Item {i + 1}</span>}</span>
                  <span className="block text-[11px] text-muted">{l.quantity || "–"} × {p !== null && l.unit_price ? money(p) : "–"}</span>
                </td>
                <td className="py-2 text-right">{calc.each[i] != null ? money(calc.each[i]!) : "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <dl className="num grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-line pt-2">
        <dt className="text-muted">Subtotal</dt><dd className="text-right">{calc.ok ? money(calc.subtotal) : "–"}</dd>
        <dt className="text-muted">Tax{rateHundredths(rate) !== null && rate.trim() && rate.trim() !== "0" ? ` (${rate.trim()}%)` : ""}</dt><dd className="text-right">{calc.ok ? money(calc.tax) : "–"}</dd>
        <dt className="mt-1 border-t border-line pt-2 font-semibold">Total due</dt><dd className="mt-1 border-t border-line pt-2 text-right text-[16px] font-bold">{calc.ok ? money(calc.total) : "–"}</dd>
      </dl>
      {notes.trim() ? <p className="whitespace-pre-line border-t border-line pt-2 text-[12px] text-muted">{notes}</p> : null}
    </div>
  );

  return (
    <form noValidate onSubmit={submit}
      onChangeCapture={(e) => {
        setDirty(true);
        const k = (e.target as HTMLElement).getAttribute("data-ai");
        if (k && aiCheck.has(k)) setAiCheck((s) => { const n = new Set(s); n.delete(k); return n; });
      }}
      onBlurCapture={(e) => { const fid = (e.target as HTMLElement).id; if (fid && !touched.has(fid)) setTouched((t) => new Set(t).add(fid)); }}
      className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(340px,400px)]" aria-label={editing ? "Edit draft invoice" : "New invoice"}>
      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <Link to={back} className="inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink"><ArrowLeft size={14} /> {editing ? "Back to the invoice" : "Invoices"}</Link>
        <span className="text-[11.5px] text-dim">{editing && number ? <b className="font-semibold text-ink">Draft {number} · </b> : null}<span className="text-due" aria-hidden>*</span> required · saved as a draft until you issue it</span>
      </div>
      {aiOn ? <AiInvoiceDraft onApply={applyAi} onJump={(k) => { const f = aiFieldId(k); if (f) goTo(f); }} /> : null}
      <Panel>
        <div className="flex flex-col gap-6">
          <Section title="1. Client" hint="Who pays this invoice.">
          <fieldset className="flex flex-col gap-3">
            <legend className="sr-only">Client</legend>
            <div role="radiogroup" aria-label="Client" className="inline-flex w-full gap-1 rounded-xl bg-card p-1 sm:w-auto">
              {([["existing", "Existing client"], ["new", "New client"]] as const).map(([k, words]) => (
                <label key={k} className={cn("flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg px-4 text-[13px] transition-colors sm:flex-none has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent2",
                  clientMode === k ? "bg-panel font-semibold shadow-sm" : "text-muted hover:text-ink", k === "existing" && !clients?.length && "cursor-not-allowed opacity-50")}>
                  <input type="radio" name="clientMode" className="sr-only" checked={clientMode === k} onChange={() => setClientMode(k)} disabled={k === "existing" && !clients?.length} />{words}
                </label>
              ))}
            </div>
            {clientMode === "existing" ? (
              <div className="flex flex-col gap-2">
                <Field label="Client" htmlFor="inv-client" need="required" error={err("inv-client")}>
                  <ClientPicker id="inv-client" clients={clients} value={customerId} onChange={(v) => { setCustomerId(v); setDirty(true); }}
                    invalid={Boolean(err("inv-client"))} describedBy={err("inv-client") ? "inv-client-err" : undefined} extra={ai("client_name")} />
                </Field>
                {customerId ? (
                  <div className="rounded-xl border border-edge bg-raised px-3.5 py-3 text-[12.5px]" aria-live="polite">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-dim">Saved details</p>
                      <Link to={`/clients/${encodeURIComponent(customerId)}`} className="text-[11.5px] font-semibold text-accent2 underline">Edit on the client page</Link>
                    </div>
                    {saved === "loading" ? <p className="mt-1 text-muted">Loading the client's details…</p>
                      : saved === "error" ? <p className="mt-1 text-muted">Couldn't load the saved details. The invoice still uses this client as saved.</p>
                      : savedOk ? (
                        <dl className="mt-1.5 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                          <div><dt className="text-[11px] text-dim">Contact</dt><dd>{savedOk.contact || "–"}</dd></div>
                          <div className="min-w-0"><dt className="text-[11px] text-dim">Email</dt><dd className="truncate">{savedOk.email || "–"}</dd></div>
                          <div><dt className="text-[11px] text-dim">Contact number</dt><dd className="num">{savedOk.phone || "–"}</dd></div>
                          <div className="min-w-0"><dt className="text-[11px] text-dim">Address</dt><dd className="truncate">{savedOk.address || "–"}</dd></div>
                        </dl>
                      ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {/* D72 (Nasreen, 2026-11-30): company, the person, a number and an email are needed for a new client */}
                <Field label="Client company" htmlFor="nc-name" need="required" error={err("nc-name")}><Input id="nc-name" {...ai("client_name")} {...inv("nc-name")} required maxLength={200} autoComplete="organization" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
                <Field label="Client name" htmlFor="nc-contact" need="required" hint="The person you deal with." error={err("nc-contact")}><Input id="nc-contact" {...ai("contact_name")} {...inv("nc-contact")} required maxLength={200} autoComplete="name" value={nc.contact_name} onChange={(e) => setNc({ ...nc, contact_name: e.target.value })} /></Field>
                <Field label="Contact number" htmlFor="nc-phone" need="required" hint="Kept with the client's contact details." error={err("nc-phone")}>
                  <div className="flex gap-2">
                    <select aria-label="Country code" className={`${selectClass.replace("w-full ", "")} w-[112px] shrink-0 sm:w-[150px]`} value={nc.dial} onChange={(e) => setNc({ ...nc, dial: e.target.value })}>
                      {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
                    </select>
                    <Input id="nc-phone" {...ai("phone")} {...inv("nc-phone")} className="min-w-0 flex-1" required type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} placeholder="98765 43210" value={nc.phone}
                      onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
                  </div>
                </Field>
                <Field label="Email" htmlFor="nc-email" need="required" hint="Reminders go here (test inboxes only in the demo)." error={err("nc-email")}>
                  <Input id="nc-email" {...ai("email")} {...inv("nc-email")} type="email" required maxLength={254} autoComplete="email" value={nc.email}
                    onChange={(e) => setNc({ ...nc, email: e.target.value })} />
                </Field>
                <Field label="Client address" htmlFor="nc-address" need="optional"><Input id="nc-address" maxLength={500} value={nc.address} onChange={(e) => setNc({ ...nc, address: e.target.value })} /></Field>
              </div>
            )}
          </fieldset>
          </Section>

          <Section title="2. Invoice details" hint="The PO number is the client's purchase order, if they use one.">
          <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Invoice number" htmlFor="inv-number" hint="The next free number; you can change it while this is a draft." error={err("inv-number")}>
            <Input id="inv-number" {...inv("inv-number")} maxLength={40} value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label="Currency" htmlFor="inv-currency" need="required">
            <select id="inv-currency" {...ai("currency")} className={selectClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {currencies().map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Issue date" htmlFor="inv-issue" need="required" error={err("inv-issue")}><Input id="inv-issue" {...ai("issue_date")} {...inv("inv-issue")} type="date" required value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-muted">Due<span className="text-due" aria-hidden> *</span></legend>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
              <label className="flex min-h-10 items-center gap-2"><input type="radio" name="dueMode" checked={dueMode === "terms"} onChange={() => setDueMode("terms")} /> In</label>
              <Input id="inv-terms" aria-label="Payment terms in days" {...ai("terms_days")} {...inv("inv-terms")} type="number" min={0} max={365} className="w-20" value={terms} disabled={dueMode !== "terms"} required={dueMode === "terms"} onChange={(e) => setTerms(e.target.value)} />
              <span>days</span>
              <label className="flex min-h-10 items-center gap-2"><input type="radio" name="dueMode" checked={dueMode === "date"} onChange={() => setDueMode("date")} /> On</label>
              <Input id="inv-due" aria-label="Due date" {...ai("due_date")} {...inv("inv-due")} type="date" className="w-auto" value={dueDate} disabled={dueMode !== "date"} required={dueMode === "date"} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            {err("inv-terms") ? <p id="inv-terms-err" className="text-[11.5px] font-semibold text-due">{err("inv-terms")}</p>
              : err("inv-due") ? <p id="inv-due-err" className="text-[11.5px] font-semibold text-due">{err("inv-due")}</p>
              : dueMode === "terms" && due ? <p className="num text-[11.5px] text-muted">Due on {due}</p> : null}
          </fieldset>
          <Field label="PO number" htmlFor="inv-po" need="optional"><Input id="inv-po" {...ai("po_number")} maxLength={100} value={po} onChange={(e) => setPo(e.target.value)} /></Field>
          </div>
          </Section>
        </div>
      </Panel>

      <Panel>
        <Section title="3. Items & services" hint={<>Products or services: pick from your list (<Link to="/settings/business" className="text-accent2 underline">Settings</Link>) or type any description. Amount = quantity × unit price.</>}
          aside={<span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-muted">{currency}</span>}>
        <datalist id="inv-items">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_88px_132px_132px_40px] gap-2 px-0.5 text-[11px] font-medium text-dim sm:grid">
          <span>Item or service <span className="text-due">*</span></span><span>Quantity <span className="text-due">*</span></span><span>Unit price <span className="text-due">*</span></span><span className="text-right">Amount</span><span />
        </div>
        <ol className="flex flex-col gap-2.5 sm:gap-0" aria-label="Items & services">
          {lines.map((l, i) => {
            const d = `l-d-${l.key}`, q = `l-q-${l.key}`, p = `l-p-${l.key}`;
            const msgs = [d, q, p].map((fid) => [fid, err(fid)] as const).filter(([, m]) => m);
            const pm = priceMinor(l.unit_price, exp), qm = quantityMilli(l.quantity);
            return (
              <li key={l.key} className="rounded-xl border border-edge bg-raised p-3 sm:rounded-none sm:border-0 sm:border-t sm:border-line sm:bg-transparent sm:px-0 sm:py-2.5 sm:first:border-t-0">
                <div className="grid grid-cols-[minmax(0,1fr)_40px] gap-2 sm:grid-cols-[minmax(0,1fr)_88px_132px_132px_40px] sm:items-start">
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={d} className="text-xs font-medium text-muted sm:sr-only">Description</label>
                    <Input id={d} aria-label={`Item ${i + 1}: Description`} list="inv-items" {...ai(`lines[${i}].description`)} {...inv(d)} required maxLength={500} placeholder="Select an item or enter a description"
                      value={l.description} onChange={(e) => setLine(l.key, "description", e.target.value)} />
                  </div>
                  <div className="self-end sm:order-last sm:self-start">
                    <button type="button" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1} onClick={() => removeLine(i)}
                      className="grid h-10 w-10 place-items-center rounded-lg text-muted transition-colors hover:bg-card2 hover:text-due disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted"><Trash2 size={16} /></button>
                  </div>
                  <div className="col-span-2 grid grid-cols-[80px_minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:contents">
                    <div className="flex flex-col gap-1">
                      <label htmlFor={q} className="text-xs font-medium text-muted sm:sr-only">Quantity</label>
                      <Input id={q} aria-label={`Item ${i + 1}: Quantity`} {...ai(`lines[${i}].quantity`)} {...inv(q)} inputMode="decimal" required className="text-right" value={l.quantity} onChange={(e) => setLine(l.key, "quantity", e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor={p} className="text-xs font-medium text-muted sm:sr-only">Unit price</label>
                      <Input id={p} aria-label={`Item ${i + 1}: Unit price`} {...ai(`lines[${i}].unit_price`)} {...inv(p)} inputMode="decimal" required className="text-right" placeholder={exp === 0 ? "1500" : exp === 3 ? "12.345" : "150.00"} value={l.unit_price} onChange={(e) => setLine(l.key, "unit_price", e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-xs font-medium text-muted sm:sr-only">Amount</span>
                      <span className="flex min-h-10 flex-col items-end justify-center text-right tabular-nums" aria-live="polite">
                        <span className="text-[13.5px] font-semibold">{calc.each[i] != null ? money(calc.each[i]!) : "–"}</span>
                        {qm !== null && pm !== null ? <span className="text-[11px] text-dim">{trimQty(l.quantity.trim())} × {money(pm)}</span> : null}
                      </span>
                    </div>
                  </div>
                </div>
                {msgs.length ? <div className="mt-1.5 flex flex-col gap-0.5">{msgs.map(([fid, m]) => <p key={fid} id={`${fid}-err`} className="text-[11.5px] font-semibold text-due">{m}</p>)}</div> : null}
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="outline" className="self-start" onClick={addLine} disabled={lines.length >= 200}><Plus size={14} aria-hidden /> Add line item</Button>
        </Section>
      </Panel>

      <Panel>
        <Section title="4. Tax, totals and notes">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_290px]">
          <Field label="Notes on the invoice" htmlFor="inv-notes" need="optional" hint="Printed on the invoice, e.g. what the work covered.">
            <textarea id="inv-notes" {...ai("notes")} rows={3} maxLength={2000} className={fieldClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex flex-col gap-1 self-start rounded-xl bg-card px-3.5 py-3">
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 text-[13px] tabular-nums">
              <dt className="text-muted">Subtotal</dt><dd className="text-right">{calc.ok ? money(calc.subtotal) : "–"}</dd>
              <dt><label htmlFor="inv-rate" className="text-muted">Tax rate (%)</label></dt>
              <dd className="text-right"><Input id="inv-rate" {...inv("inv-rate")} inputMode="decimal" className="w-24 bg-panel text-right" value={rate} onChange={(e) => setRate(e.target.value)} /></dd>
              <dt className="text-muted">Tax</dt><dd className="text-right">{calc.ok ? money(calc.tax) : "–"}</dd>
              <dt className="border-t border-line pt-2 font-semibold">Total</dt><dd className="border-t border-line pt-2 text-right text-[17px] font-bold">{calc.ok ? money(calc.total) : "–"}</dd>
            </dl>
            {err("inv-rate") ? <p id="inv-rate-err" className="text-[11.5px] font-semibold text-due">{err("inv-rate")}</p> : null}
            {!calc.ok && rateHundredths(rate) !== null ? <p className="text-[11px] text-dim">Totals show once every item has a valid quantity and unit price.</p> : null}
          </div>
        </div>
        <p className="text-[11px] text-dim">No bank, card or UPI details go on NoChase invoices: the PDF asks the client to contact you for payment details.</p>
        </Section>
      </Panel>

      {/* below 1280 px the preview and the checklist come here, before the buttons */}
      {!wide ? (
        <>
          <details className="group rounded-[var(--radius-panel)] border border-edge bg-panel">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[13.5px] font-semibold [&::-webkit-details-marker]:hidden">
              <span>Preview invoice</span>
              <span className="flex items-center gap-2 text-[12.5px] font-semibold tabular-nums">{calc.ok ? money(calc.total) : ""}<ChevronDown size={15} aria-hidden className="text-muted transition-transform group-open:rotate-180" /></span>
            </summary>
            <div className="border-t border-line">{preview}</div>
          </details>
          {checklist}
        </>
      ) : null}

      <div className="sticky bottom-0 z-20 -mx-1 flex flex-col gap-2 rounded-t-[var(--radius-panel)] border border-b-0 border-edge bg-panel/95 px-4 py-3 shadow-[0_-12px_24px_-20px_rgba(10,16,32,0.6)] backdrop-blur sm:mx-0">
        {aiUsed ? (
          <label className="flex items-start gap-2 text-[12.5px]">
            <input id="ai-confirm" type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent2)]" checked={aiOk} onChange={(e) => setAiOk(e.target.checked)} {...inv("ai-confirm")} />
            <span>I've checked the details NoChase suggested.<span className="text-due" aria-hidden> *</span></span>
          </label>
        ) : null}
        {err("ai-confirm") ? <p id="ai-confirm-err" className="text-[11.5px] font-semibold text-due">{err("ai-confirm")}</p> : null}
        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save invoice draft"}{busy ? null : <ArrowRight size={14} aria-hidden />}</Button>
          <Link to={back} className="inline-flex min-h-10 items-center rounded-xl border border-edge px-3.5 text-[13px] font-semibold transition-colors hover:bg-card">Cancel</Link>
          <span className="text-[11.5px] text-dim">{tried && left ? <b className="font-semibold text-due">{left === 1 ? "1 thing to fix before saving." : `${left} things to fix before saving.`}</b> : "Nothing is sent. You issue it from the invoice page after saving."}</span>
        </div>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>
      </div>

      {/* the live preview beside the form on wide screens: only what is typed on the left; nothing is saved from here */}
      {wide ? (
        <aside aria-label="Invoice preview" className="sticky top-[84px] flex max-h-[calc(100vh-100px)] flex-col gap-3 overflow-y-auto">
          <Panel className="p-0">
            <p className="rounded-t-[var(--radius-panel)] border-b border-line bg-card px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-dim">Preview</p>
            {preview}
          </Panel>
          {checklist}
        </aside>
      ) : null}
    </form>
  );
}
