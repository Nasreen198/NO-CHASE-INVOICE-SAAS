import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, ErrorNote, Field, fieldClass, Input, Panel, PanelTitle, Pill } from "./ui";
import { api, ApiError, type InvoiceDetail } from "../lib/api";
import { lineTotal, minorToInput, priceMinor, quantityMilli, rateHundredths, taxOf, trimQty } from "../lib/invoiceMath";
import { formatMoney } from "../lib/money";
import { SERVICE_GROUPS } from "../lib/serviceCatalog";

interface DraftLine {
  description: string;
  quantity: string;
  unit_price: string;
  customMode?: boolean;
}

interface CatalogueService {
  id: string;
  name: string;
  unit_price?: string | number | null;
  unit?: string | null;
}

const CUSTOM_OPTION = "__custom__";

export function ImportedInvoiceEditForm({
  invoice,
  onCancel,
  onSaved,
}: {
  invoice: InvoiceDetail;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const exp = invoice.currency_exponent;
  const [lines, setLines] = useState<DraftLine[]>(() =>
    invoice.lines?.length
      ? invoice.lines.map((l) => ({
          description: l.description,
          quantity: trimQty(l.quantity),
          unit_price: minorToInput(l.unit_price_minor, exp),
        }))
      : [{ description: "", quantity: "1", unit_price: "" }],
  );
  const [taxRate, setTaxRate] = useState(() => (invoice.tax_rate ? trimQty(invoice.tax_rate) : "0"));
  const [taxOverride, setTaxOverride] = useState(() => (invoice.tax_minor != null ? minorToInput(invoice.tax_minor, exp) : ""));
  const [services, setServices] = useState<CatalogueService[]>([]);
  const descRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<{ services: CatalogueService[] }>("/services")
      .then((r) => {
        if (active && Array.isArray(r?.services)) setServices(r.services);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  const catalogueMap = useMemo(() => {
    const map = new Map<string, CatalogueService>();
    for (const s of services) {
      if (!s?.name) continue;
      map.set(s.name.toLowerCase(), s);
      if (s.unit) map.set(`${s.name} (${s.unit})`.toLowerCase(), s);
    }
    for (const g of SERVICE_GROUPS) {
      for (const item of g.items) {
        if (!map.has(item.toLowerCase())) map.set(item.toLowerCase(), { id: item, name: item });
      }
    }
    return map;
  }, [services]);

  const serviceGroups = useMemo(() => {
    const ownNames = new Set(services.map((s) => s.name.toLowerCase()));
    return SERVICE_GROUPS
      .map((g) => ({ group: g.group, items: g.items.filter((x) => !ownNames.has(x.toLowerCase())) }))
      .filter((g) => g.items.length > 0);
  }, [services]);

  const m = (v: bigint | string) => formatMoney(v.toString(), invoice.currency, exp);
  const existingTotal = BigInt(invoice.total_minor);

  const parsedLines = lines.map((l) => {
    const q = quantityMilli(l.quantity);
    const p = priceMinor(l.unit_price, exp);
    const total = q !== null && p !== null ? lineTotal(q, p) : null;
    return { valid: l.description.trim().length > 0 && total !== null, total };
  });
  const allLinesValid = lines.length > 0 && parsedLines.every((l) => l.valid);
  const subtotal = allLinesValid ? parsedLines.reduce((sum, l) => sum + l.total!, 0n) : null;
  const rate = rateHundredths(taxRate);
  const explicitTax = taxOverride.trim() ? priceMinor(taxOverride, exp) : null;
  const taxValid = taxOverride.trim() ? explicitTax !== null : rate !== null;
  const tax = !taxValid || subtotal === null ? null : (explicitTax !== null ? explicitTax : taxOf(subtotal, rate!));
  const calculatedTotal = subtotal !== null && tax !== null ? subtotal + tax : null;
  const diff = calculatedTotal !== null ? existingTotal - calculatedTotal : null;
  const reconciles = diff === 0n;

  function updateLine(idx: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  }

  function selectCatalogueItem(idx: number, value: string) {
    if (value === CUSTOM_OPTION) {
      updateLine(idx, { customMode: true });
      setTimeout(() => descRefs.current[idx]?.focus(), 0);
      return;
    }
    if (!value) {
      updateLine(idx, { customMode: false });
      return;
    }
    const entry = catalogueMap.get(value.toLowerCase());
    const patch: Partial<DraftLine> = {
      description: entry ? (entry.unit ? `${entry.name} (${entry.unit})` : entry.name) : value,
      customMode: false,
    };
    if (entry?.unit_price != null && String(entry.unit_price).trim() !== "") {
      patch.unit_price = String(entry.unit_price);
    }
    updateLine(idx, patch);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!allLinesValid || !taxValid || !reconciles) {
      setError("Line items, subtotal, and tax must reconcile exactly with the existing invoice total.");
      return;
    }
    setBusy(true);
    try {
      await api(`/invoices/${invoice.id}/details`, {
        method: "PUT",
        body: {
          lines: lines.map((l) => ({
            description: l.description.trim(),
            quantity: l.quantity.trim(),
            unit_price: l.unit_price.trim(),
          })),
          tax_rate: taxRate.trim() || "0",
          ...(taxOverride.trim() ? { tax: taxOverride.trim() } : {}),
        },
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save invoice details.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="p-5">
      <PanelTitle aside={`Target total: ${m(existingTotal)}`}>Edit invoice details</PanelTitle>
      <p className="mb-4 text-[12.5px] text-muted">
        Add or correct line items and tax for <b className="text-ink">{invoice.invoice_number}</b>. The existing invoice total ({m(existingTotal)}), payments, and sync identifiers are preserved.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          {lines.map((line, i) => {
            const rowTotal = parsedLines[i]?.total;
            const trimmed = line.description.trim();
            const matchedEntry = trimmed ? catalogueMap.get(trimmed.toLowerCase()) : undefined;
            const selectValue = line.customMode
              ? CUSTOM_OPTION
              : matchedEntry
                ? matchedEntry.name
                : trimmed
                  ? CUSTOM_OPTION
                  : "";
            return (
              <div key={i} className="flex flex-col gap-2.5 rounded-xl border border-edge bg-raised p-3">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field label={`Item ${i + 1} catalogue`} htmlFor={`imp-svc-${i}`} need="optional">
                    <select
                      id={`imp-svc-${i}`}
                      className={fieldClass}
                      value={selectValue}
                      onChange={(e) => selectCatalogueItem(i, e.target.value)}
                    >
                      <option value="">Choose from Items &amp; Services (optional)</option>
                      {services.length > 0 ? (
                        <optgroup label="Your services">
                          {services.map((s) => (
                            <option key={s.id} value={s.name}>
                              {s.unit ? `${s.name} (${s.unit})` : s.name}
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      {serviceGroups.map((g) => (
                        <optgroup key={g.group} label={g.group}>
                          {g.items.map((item) => (
                            <option key={item} value={item}>{item}</option>
                          ))}
                        </optgroup>
                      ))}
                      <option value={CUSTOM_OPTION}>Custom / manual item</option>
                    </select>
                  </Field>
                  <Field label={`Item ${i + 1} description`} htmlFor={`imp-desc-${i}`} need="required">
                    <Input
                      ref={(el) => { descRefs.current[i] = el; }}
                      id={`imp-desc-${i}`}
                      required
                      maxLength={500}
                      value={line.description}
                      onChange={(e) => updateLine(i, { description: e.target.value, customMode: false })}
                      placeholder="Service or item description"
                    />
                  </Field>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-[120px_160px_1fr] sm:items-end">
                  <Field label="Qty" htmlFor={`imp-qty-${i}`} need="required">
                    <Input
                      id={`imp-qty-${i}`}
                      required
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) => updateLine(i, { quantity: e.target.value })}
                    />
                  </Field>
                  <Field label={`Unit price (${invoice.currency})`} htmlFor={`imp-price-${i}`} need="required">
                    <Input
                      id={`imp-price-${i}`}
                      required
                      inputMode="decimal"
                      value={line.unit_price}
                      onChange={(e) => updateLine(i, { unit_price: e.target.value })}
                      placeholder="0.00"
                    />
                  </Field>
                  <div className="flex items-center justify-between gap-2 sm:justify-end sm:pb-1">
                    <span className="text-[12.5px] font-semibold tabular-nums text-ink">
                      {rowTotal != null ? m(rowTotal) : "–"}
                    </span>
                    {lines.length > 1 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="px-2 py-2 text-xs"
                        aria-label={`Remove item ${i + 1}`}
                        onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <Trash2 size={14} aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
          <div>
            <Button
              type="button"
              variant="ghost"
              className="px-3 py-1.5 text-xs"
              onClick={() => setLines((prev) => [...prev, { description: "", quantity: "1", unit_price: "" }])}
            >
              <Plus size={14} aria-hidden /> Add line item
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tax rate (%)" htmlFor="imp-tax-rate" hint="0 to 100, up to 2 decimals">
            <Input
              id="imp-tax-rate"
              inputMode="decimal"
              value={taxRate}
              onChange={(e) => { setTaxRate(e.target.value); setTaxOverride(""); }}
            />
          </Field>
          <Field label={`Tax amount (${invoice.currency})`} htmlFor="imp-tax-override" need="optional" hint="Overrides calculated tax if needed">
            <Input
              id="imp-tax-override"
              inputMode="decimal"
              value={taxOverride}
              onChange={(e) => setTaxOverride(e.target.value)}
              placeholder={subtotal !== null && rate !== null ? minorToInput(taxOf(subtotal, rate), exp) : "0.00"}
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-edge bg-raised px-4 py-3 text-[13px] tabular-nums">
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <span><span className="text-muted">Subtotal: </span><b>{subtotal !== null ? m(subtotal) : "–"}</b></span>
            <span><span className="text-muted">Tax: </span><b>{tax !== null ? m(tax) : "–"}</b></span>
            <span><span className="text-muted">Calculated: </span><b>{calculatedTotal !== null ? m(calculatedTotal) : "–"}</b></span>
            <span><span className="text-muted">Invoice total: </span><b>{m(existingTotal)}</b></span>
          </div>
          {reconciles ? (
            <Pill tone="ok">Reconciles</Pill>
          ) : diff !== null ? (
            <Pill tone="warn">Off by {m(diff < 0n ? -diff : diff)}</Pill>
          ) : (
            <Pill tone="warn">Enter valid amounts</Pill>
          )}
        </div>

        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="accent" disabled={busy || !allLinesValid || !taxValid || !reconciles}>
            {busy ? "Saving…" : "Save invoice details"}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </Panel>
  );
}
