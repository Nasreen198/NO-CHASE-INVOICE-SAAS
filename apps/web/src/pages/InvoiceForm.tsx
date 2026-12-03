import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, CircleDashed, Plus, Trash2 } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, useMedia } from "../components/ui";
import { useAuth } from "../auth/AuthProvider";
import { api, ApiError, type InvoiceDetail } from "../lib/api";
import { currencies } from "../lib/locale";
import { ISO_CURRENCIES } from "../lib/currencies";
import { formatMoney } from "../lib/money";
import { cn } from "../lib/cn";
import { lineTotal, minorToInput, priceMinor, quantityMilli, rateHundredths, taxOf, trimQty } from "../lib/invoiceMath";
import { todayIn } from "./Invoices";
import { DIAL_CODES, defaultDialIso, EMAIL_OK, toE164 } from "../lib/dialCodes";
import { COMMON_SERVICES, SERVICE_GROUPS } from "../lib/serviceCatalog";
import { AiInvoiceDraft, type DraftAnswer } from "../components/AiInvoiceDraft";

const selectClass = fieldClass;
const areaClass = fieldClass;
interface Client { id: string; name: string; email: string | null }
interface Line { description: string; quantity: string; unit_price: string; other?: boolean }
const blankLine = (): Line => ({ description: "", quantity: "1", unit_price: "" });
const OTHER = "__other__";
/** YYYY-MM-DD plus n days (calendar dates only; no time zone involved). */
const plusDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); if (Number.isNaN(d.getTime())) return ""; d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** A numbered group inside the form. */
function Section({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div><h2 className="text-[13.5px] font-semibold">{title}</h2>{hint ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{hint}</p> : null}</div>
      {children}
    </section>
  );
}

/**
 * M9 (D63, D64): make or edit a DRAFT invoice. Lines + one tax rate; the totals update while typing (the API
 * recomputes and stores them). Saving keeps it a draft; issuing is a separate step on the invoice page.
 */
export function InvoiceForm() {
  // encoded before it goes into an API path (security review S-21)
  const raw = useParams().id;
  const id = raw === undefined ? undefined : encodeURIComponent(raw);
  const editing = Boolean(id);
  const { me } = useAuth();
  const nav = useNavigate();
  const home = me?.business?.home_currency ?? "USD";
  const [clients, setClients] = useState<Client[] | null>(null);
  const [clientMode, setClientMode] = useState<"existing" | "new">("existing");
  const [customerId, setCustomerId] = useState("");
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
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!editing);

  useEffect(() => {
    // the business's services (Settings > Services, D72): lines pick from it, or "Other" to type anything else
    api<{ services: Array<{ name: string }> }>("/services").then((r) => setServices(r.services.map((s) => s.name))).catch(() => setServices([]));
    api<{ clients: Client[] }>("/clients").then((r) => {
      setClients(r.clients);
      if (!editing && r.clients.length === 0) setClientMode("new");
    }).catch(() => setClients([]));
    if (!editing) {
      api<{ invoice_number: string }>("/invoices/next-number").then((r) => setNumber((n) => n || r.invoice_number)).catch(() => undefined);
      return;
    }
    api<InvoiceDetail>(`/invoices/${id}/detail`).then((d) => {
      if (d.source !== "created" || d.lifecycle !== "draft") { nav(`/invoices/${id}`, { replace: true }); return; }
      setCustomerId(d.customer_id); setClientMode("existing");
      setCurrency(d.currency); setIssueDate(d.issue_date ?? todayIn(me?.business?.time_zone));
      setDueMode("date"); setDueDate(d.due_date ?? ""); setPo(d.po_number ?? ""); setNotes(d.notes ?? "");
      setRate(d.tax_rate ? trimQty(d.tax_rate) : "0"); setNumber(d.invoice_number);
      setLines((d.lines ?? []).map((l) => ({ description: l.description, quantity: trimQty(l.quantity), unit_price: minorToInput(l.unit_price_minor, d.currency_exponent) })));
      setLoaded(true);
    }).catch((e) => { setError(e instanceof Error ? e.message : "Could not load the invoice"); setLoaded(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, id]);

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
    if (f.lines.length) setLines(f.lines.map((l) => ({ description: l.description ?? "", quantity: l.quantity ?? "", unit_price: l.unit_price ?? "" })));
    // which box each name stands for: a matched client is in the list, so its name needs no check there
    setAiCheck(new Set(needs_confirmation.map((k) => (k === "client_name" && match ? "" : k)).filter(Boolean)));
  }
  const due = dueMode === "terms" ? (/^\d{1,3}$/.test(terms) && Number(terms) <= 365 ? plusDays(issueDate, Number(terms)) : "") : dueDate;
  const clientName = clientMode === "existing" ? clients?.find((c) => c.id === customerId)?.name ?? "" : nc.name.trim();
  // what still stops saving, in plain words (the API checks all of it again)
  const checks: Array<[boolean, string]> = [
    [clientMode === "existing" ? Boolean(customerId) : Boolean(nc.name.trim() && nc.contact_name.trim() && toE164(nc.dial, nc.phone) && EMAIL_OK.test(nc.email.trim())),
      clientMode === "existing" ? "A client is chosen" : "The new client's company, name, number and email"],
    [Boolean(issueDate && due && due >= issueDate), "Issue date, and a due date on or after it"],
    [lines.every((l) => l.description.trim()), "Every item has a service"],
    [calc.ok, "Quantities, prices and the tax rate are valid"],
  ];

  const setLine = (i: number, k: keyof Line, v: string) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v } : l)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (clientMode === "existing" && !customerId) { setError("Choose a client, or add a new one."); return; }
    let phone: string | null = null;
    if (clientMode === "new") {
      phone = toE164(nc.dial, nc.phone);
      if (!phone) { setError("Enter the contact number without the country code (choose the code from the list), e.g. 98765 43210."); return; }
      if (!EMAIL_OK.test(nc.email.trim())) { setError("Enter a valid email, like name@company.com."); return; }
    }
    if (lines.some((l) => !l.description.trim())) { setError("Choose a service for every item, or pick Other and type it."); return; }
    const body: Record<string, unknown> = {
      currency, issue_date: issueDate, tax_rate: rate.trim() || "0", po_number: po || null, notes: notes || null,
      invoice_number: number || null,
      lines: lines.map((l) => ({ description: l.description, quantity: l.quantity, unit_price: l.unit_price })),
      ...(dueMode === "terms" ? { terms_days: Number(terms) } : { due_date: dueDate }),
      ...(clientMode === "existing" ? { customer_id: customerId }
        : { new_client: { name: nc.name, email: nc.email.trim(), contact_name: nc.contact_name, phone, address: nc.address || undefined } }),
    };
    setBusy(true);
    try {
      const r = editing
        ? await api<{ id: string }>(`/invoices/${id}`, { method: "PATCH", body })
        : await api<{ id: string }>("/invoices", { method: "POST", body });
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
  if (!loaded) return <Panel><p role="status" className="text-[12.5px] text-muted">Loading invoice…</p></Panel>;

  return (
    <form onSubmit={submit} onChangeCapture={(e) => {
      const k = (e.target as HTMLElement).getAttribute("data-ai");
      if (k && aiCheck.has(k)) setAiCheck((s) => { const n = new Set(s); n.delete(k); return n; });
    }} className="grid items-start gap-2.5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]" aria-label={editing ? "Edit draft invoice" : "New invoice"}>
      <div className="flex min-w-0 flex-col gap-2.5">
      {!editing ? <AiInvoiceDraft onApply={applyAi} /> : null}
      <Panel>
        <Link to={editing ? `/invoices/${id}` : "/invoices"} className="mb-3 inline-flex items-center gap-1.5 text-[12px] text-muted hover:text-ink"><ArrowLeft size={14} /> {editing ? "Back to the invoice" : "Invoices"}</Link>
        <PanelTitle aside="Saved as a draft until you issue it">{editing ? `Edit draft ${number}` : "New invoice"}</PanelTitle>
        <div className="flex flex-col gap-6">
          <Section title="1. Client" hint="Who pays this invoice.">
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Client</legend>
            <div className="flex flex-wrap gap-4 text-[13px]">
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="clientMode" checked={clientMode === "existing"} onChange={() => setClientMode("existing")} disabled={!clients?.length} /> Existing client</label>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="clientMode" checked={clientMode === "new"} onChange={() => setClientMode("new")} /> New client</label>
            </div>
            {clientMode === "existing" ? (
              <select aria-label="Client" {...ai("client_name")} className={selectClass} value={customerId} onChange={(e) => setCustomerId(e.target.value)} required>
                <option value="">{clients === null ? "Loading clients…" : "Choose a client"}</option>
                {clients?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>)}
              </select>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {/* D72 (Nasreen, 2026-11-30): company, the person, a phone (WhatsApp later) and an email are all needed */}
                <Field label="Client company" htmlFor="nc-name"><Input id="nc-name" {...ai("client_name")} required maxLength={200} autoComplete="organization" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} /></Field>
                <Field label="Client name" htmlFor="nc-contact" hint="The person you deal with."><Input id="nc-contact" {...ai("contact_name")} required maxLength={200} autoComplete="name" value={nc.contact_name} onChange={(e) => setNc({ ...nc, contact_name: e.target.value })} /></Field>
                <Field label="Contact number" htmlFor="nc-phone" hint="Used for WhatsApp later.">
                  <div className="flex gap-2">
                    <select aria-label="Country code" className={`${selectClass.replace("w-full ", "")} w-[112px] shrink-0 sm:w-[150px]`} value={nc.dial} onChange={(e) => setNc({ ...nc, dial: e.target.value })}>
                      {DIAL_CODES.map((d) => <option key={d.iso} value={d.iso}>+{d.dial} {d.name}</option>)}
                    </select>
                    <Input id="nc-phone" {...ai("phone")} className="min-w-0 flex-1" required type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} placeholder="98765 43210" value={nc.phone}
                      aria-invalid={nc.phone !== "" && !toE164(nc.dial, nc.phone)} onChange={(e) => setNc({ ...nc, phone: e.target.value })} />
                  </div>
                </Field>
                <Field label="Email" htmlFor="nc-email" hint="Reminders go here (test inboxes only in the demo).">
                  <Input id="nc-email" {...ai("email")} type="email" required maxLength={254} autoComplete="email" value={nc.email}
                    aria-invalid={nc.email !== "" && !EMAIL_OK.test(nc.email.trim())} aria-describedby={nc.email !== "" && !EMAIL_OK.test(nc.email.trim()) ? "nc-email-bad" : undefined}
                    onChange={(e) => setNc({ ...nc, email: e.target.value })} />
                  {nc.email !== "" && !EMAIL_OK.test(nc.email.trim()) ? <span id="nc-email-bad" className="text-[11.5px] font-semibold text-accent2">Check the email, like name@company.com</span> : null}
                </Field>
                <Field label="Client address (optional)" htmlFor="nc-address"><Input id="nc-address" maxLength={500} value={nc.address} onChange={(e) => setNc({ ...nc, address: e.target.value })} /></Field>
              </div>
            )}
          </fieldset>
          </Section>

          <Section title="2. Invoice details" hint="Number, currency and dates. The PO number is the client's purchase order, if they use one.">
          <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Invoice number" htmlFor="inv-number" hint="The next free number; you can change it while this is a draft.">
            <Input id="inv-number" maxLength={40} pattern="[A-Za-z0-9\/_.\-]{1,40}" value={number} onChange={(e) => setNumber(e.target.value)} />
          </Field>
          <Field label="Currency" htmlFor="inv-currency">
            <select id="inv-currency" {...ai("currency")} className={selectClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {currencies().map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Issue date" htmlFor="inv-issue"><Input id="inv-issue" {...ai("issue_date")} type="date" required value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-muted">Due</legend>
            <div className="flex flex-wrap items-center gap-3 text-[13px]">
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="dueMode" checked={dueMode === "terms"} onChange={() => setDueMode("terms")} /> In</label>
              <Input aria-label="Payment terms in days" {...ai("terms_days")} type="number" min={0} max={365} className="w-20" value={terms} disabled={dueMode !== "terms"} required={dueMode === "terms"} onChange={(e) => setTerms(e.target.value)} />
              <span>days</span>
              <label className="flex min-h-11 items-center gap-2"><input type="radio" name="dueMode" checked={dueMode === "date"} onChange={() => setDueMode("date")} /> On</label>
              <Input aria-label="Due date" {...ai("due_date")} type="date" className="w-auto" value={dueDate} disabled={dueMode !== "date"} required={dueMode === "date"} onChange={(e) => setDueDate(e.target.value)} />
            </div>
            {dueMode === "terms" && due ? <p className="num text-[11.5px] text-muted">Due on {due}</p> : null}
          </fieldset>
          <Field label="PO number (optional)" htmlFor="inv-po"><Input id="inv-po" {...ai("po_number")} maxLength={100} value={po} onChange={(e) => setPo(e.target.value)} /></Field>
          </div>
          </Section>
        </div>
      </Panel>

      <Panel>
        <Section title={`3. Items (${currency})`} hint={<><b className="font-semibold text-ink">Items</b> are the rows on this invoice. Each item picks a <b className="font-semibold text-ink">service</b>: something you sell, from your list in <Link to="/settings/business" className="text-accent2 underline">Settings, Business profile</Link>, or Other to type anything. Changing an item here never changes your list of services.</>}>
        <ol className="flex flex-col gap-3">
          {lines.map((l, i) => (
            <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl border border-edge bg-raised p-3 sm:grid-cols-[minmax(0,1fr)_90px_140px_120px_auto] sm:items-end">
              <Field label={`Item ${i + 1}: service`} htmlFor={`l-d-${i}`}>
                {(() => {
                  // the business's own services first, then the common ones, then "Other" (D74)
                  const mine = services ?? [];
                  const list = [...mine, ...COMMON_SERVICES.filter((c) => !mine.some((m) => m.toLowerCase() === c.toLowerCase()))];
                  const typed = l.other || (l.description !== "" && !list.includes(l.description));
                  return (
                    <div className="flex flex-col gap-1.5">
                      <select id={`l-d-${i}`} {...ai(`lines[${i}].description`)} className={selectClass} value={typed ? OTHER : l.description} required
                        onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? (e.target.value === OTHER ? { ...x, other: true, description: list.includes(x.description) ? "" : x.description } : { ...x, other: false, description: e.target.value }) : x)))}>
                        <option value="">Choose a service</option>
                        {mine.length ? <optgroup label="Your services">{mine.map((s) => <option key={s} value={s}>{s}</option>)}</optgroup> : null}
                        {SERVICE_GROUPS.map((g) => {
                          const items = g.items.filter((c) => !mine.some((m) => m.toLowerCase() === c.toLowerCase()));
                          return items.length ? <optgroup key={g.group} label={g.group}>{items.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup> : null;
                        })}
                        <option value={OTHER}>Other (type it)</option>
                      </select>
                      {typed ? <Input aria-label={`Item ${i + 1}: other service`} required maxLength={500} placeholder="Describe the work" value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} /> : null}
                    </div>
                  );
                })()}
              </Field>
              <div className="self-end sm:order-last">
                <button type="button" aria-label={`Remove item ${i + 1}`} disabled={lines.length === 1} onClick={() => { setLines((ls) => ls.filter((_, j) => j !== i)); setAiCheck((s) => new Set([...s].filter((k) => !k.startsWith("lines[")))); }}
                  className="grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-card2 hover:text-ink disabled:opacity-40"><Trash2 size={16} /></button>
              </div>
              <div className="col-span-2 grid grid-cols-[72px_minmax(0,1fr)_minmax(0,1fr)] gap-2 sm:contents">
                <Field label="Quantity" htmlFor={`l-q-${i}`}><Input id={`l-q-${i}`} {...ai(`lines[${i}].quantity`)} aria-label={`Item ${i + 1}: Quantity`} inputMode="decimal" required value={l.quantity} aria-invalid={quantityMilli(l.quantity) === null} onChange={(e) => setLine(i, "quantity", e.target.value)} /></Field>
                <Field label="Price each" htmlFor={`l-p-${i}`}><Input id={`l-p-${i}`} {...ai(`lines[${i}].unit_price`)} aria-label={`Item ${i + 1}: Price each`} inputMode="decimal" required placeholder={exp === 0 ? "1500" : exp === 3 ? "12.345" : "150.00"} value={l.unit_price} aria-invalid={l.unit_price !== "" && priceMinor(l.unit_price, exp) === null} onChange={(e) => setLine(i, "unit_price", e.target.value)} /></Field>
                <div className="flex flex-col gap-1.5"><span className="text-xs font-medium text-muted">Amount</span><span className="py-2 text-right text-[13px] tabular-nums">{calc.each[i] != null ? money(calc.each[i]!) : "–"}</span></div>
              </div>
            </li>
          ))}
        </ol>
        <Button type="button" variant="ghost" className="self-start" onClick={() => setLines((ls) => [...ls, blankLine()])} disabled={lines.length >= 200}><Plus size={14} /> Add an item</Button>
        </Section>
      </Panel>

      <Panel>
        <Section title="4. Tax, totals and notes">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_280px]">
          <Field label="Notes on the invoice (optional)" htmlFor="inv-notes" hint="Printed on the invoice, e.g. what the work covered.">
            <textarea id="inv-notes" {...ai("notes")} rows={3} maxLength={2000} className={areaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 self-start text-[13px] tabular-nums">
            <dt className="text-muted">Subtotal</dt><dd className="text-right">{calc.ok ? money(calc.subtotal) : "–"}</dd>
            <dt><label htmlFor="inv-rate" className="text-muted">Tax rate (%)</label></dt>
            <dd className="text-right"><Input id="inv-rate" inputMode="decimal" className="w-24 text-right" value={rate} aria-invalid={rateHundredths(rate) === null} onChange={(e) => setRate(e.target.value)} /></dd>
            <dt className="text-muted">Tax</dt><dd className="text-right">{calc.ok ? money(calc.tax) : "–"}</dd>
            <dt className="border-t border-line pt-2 font-semibold">Total</dt><dd className="border-t border-line pt-2 text-right text-[16px] font-semibold">{calc.ok ? money(calc.total) : "–"}</dd>
          </dl>
        </div>
        <p role="status" aria-live="polite" className="text-[12px] font-semibold text-accent2 empty:hidden">
          {calc.ok || (rateHundredths(rate) !== null && lines.every((l) => l.unit_price === "" && quantityMilli(l.quantity) !== null)) ? "" : rateHundredths(rate) === null ? "Tax rate must be 0 to 100, with at most 2 decimals."
            : `Check item ${calc.each.findIndex((x) => x === null) + 1}: quantity more than 0 (up to 3 decimals) and a price with ${exp === 0 ? `no decimals for ${currency}` : `at most ${exp} decimals for ${currency}`}.`}
        </p>
        <p className="text-[11px] text-dim">No bank, card or UPI details go on NoChase invoices: the PDF asks the client to contact you for payment details.</p>
        </Section>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save the draft" : "Save as draft"}</Button>
        <Link to={editing ? `/invoices/${id}` : "/invoices"} className="text-[13px] text-muted underline">Cancel</Link>
        <span className="text-[12px] text-dim">You issue it from the invoice page once it's saved.</span>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
      </div>

      {/* live preview beside the form on wide screens: only what is typed on the left; nothing is saved from here */}
      {wide ? (
        <aside aria-label="Invoice preview" className="sticky top-[104px] flex flex-col gap-2.5">
          <Panel className="p-0">
            <p className="rounded-t-[var(--radius-panel)] border-b border-line bg-card px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-dim">Preview</p>
            <div className="flex flex-col gap-4 px-4 py-4 text-[12.5px]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="truncate text-[14px] font-semibold">{me?.business?.name ?? ""}</p><p className="text-muted">Invoice <span className="num">{number || "–"}</span></p></div>
                <span className="rounded-full bg-card2 px-2 py-0.5 text-[11px] font-semibold text-muted">Draft</span>
              </div>
              <dl className="num grid grid-cols-2 gap-x-3 gap-y-2">
                <div className="col-span-2"><dt className="text-[11px] text-dim">Bill to</dt><dd className="truncate font-medium">{clientName || <span className="text-dim">No client yet</span>}</dd></div>
                <div><dt className="text-[11px] text-dim">Issued</dt><dd>{issueDate || "–"}</dd></div>
                <div><dt className="text-[11px] text-dim">Due</dt><dd>{due || "–"}</dd></div>
                {po ? <div className="col-span-2"><dt className="text-[11px] text-dim">PO</dt><dd className="truncate">{po}</dd></div> : null}
              </dl>
              <table className="num w-full table-fixed text-left">
                <caption className="sr-only">Items in the preview</caption>
                <thead className="text-[11px] text-dim"><tr><th scope="col" className="pb-1 font-medium">Item</th><th scope="col" className="w-12 pb-1 text-right font-medium">Qty</th><th scope="col" className="w-28 pb-1 text-right font-medium">Amount</th></tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className="border-t border-line align-top">
                      <td className="truncate py-1.5 pr-2">{l.description || <span className="text-dim">Item {i + 1}</span>}</td>
                      <td className="py-1.5 pr-2 text-right text-muted">{l.quantity || "–"}</td>
                      <td className="py-1.5 text-right">{calc.each[i] != null ? money(calc.each[i]!) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <dl className="num grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-line pt-2">
                <dt className="text-muted">Subtotal</dt><dd className="text-right">{calc.ok ? money(calc.subtotal) : "–"}</dd>
                <dt className="text-muted">Tax{rateHundredths(rate) !== null && rate.trim() && rate.trim() !== "0" ? ` (${rate.trim()}%)` : ""}</dt><dd className="text-right">{calc.ok ? money(calc.tax) : "–"}</dd>
                <dt className="font-semibold">Total</dt><dd className="text-right text-[15px] font-semibold">{calc.ok ? money(calc.total) : "–"}</dd>
              </dl>
              {notes.trim() ? <p className="whitespace-pre-line border-t border-line pt-2 text-[12px] text-muted">{notes}</p> : null}
            </div>
          </Panel>
          <Panel>
            <h2 className="mb-2 text-[13px] font-semibold">Before you save</h2>
            <ul className="flex flex-col gap-1.5 text-[12.5px]">
              {checks.map(([ok, text]) => (
                <li key={text} className={cn("flex items-start gap-2", ok ? "text-ink" : "text-muted")}>
                  {ok ? <CheckCircle2 size={15} className="mt-px shrink-0 text-ok" aria-hidden /> : <CircleDashed size={15} className="mt-px shrink-0 text-dim" aria-hidden />}
                  <span>{text}<span className="sr-only">{ok ? ": done" : ": not yet"}</span></span>
                </li>
              ))}
            </ul>
          </Panel>
        </aside>
      ) : null}
    </form>
  );
}
