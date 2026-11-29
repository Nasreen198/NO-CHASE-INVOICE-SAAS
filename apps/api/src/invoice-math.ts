/**
 * M9 (D63 #1): line and tax maths for invoices made in NoChase. Exact: bigint minor units, quantities as thousandths,
 * tax rates as hundredths of a percent; every rounding is half-up to the currency's minor unit.
 *   line total = quantity × unit price            (rounded once per line)
 *   tax        = subtotal × rate / 100            (rounded once, on the subtotal)
 *   total      = subtotal + tax
 */
export const MAX_LINES = 200;
const BIGINT_MAX = 9223372036854775807n;

/** "2.5" → 2500n (thousandths). Up to 3 decimals, more than 0, at most 1,000,000. */
export function parseQuantity(raw: string): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  const q = BigInt(w) * 1000n + BigInt(f.padEnd(3, "0"));
  return q > 0n && q <= 1_000_000_000n ? q : null;
}

/** "18" / "7.25" → 1800n / 725n (hundredths of a percent). 0 to 100, up to 2 decimals. */
export function parseTaxRate(raw: string): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  const r = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  return r <= 10_000n ? r : null;
}

/** Unit price in minor units; "0" is allowed (a free line). */
export function parseUnitPrice(raw: string, exponent: number): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  if (f.length > exponent) return null;
  const minor = BigInt(w) * 10n ** BigInt(exponent) + (exponent ? BigInt(f.padEnd(exponent, "0")) : 0n);
  return minor <= BIGINT_MAX ? minor : null;
}

const halfUp = (num: bigint, den: bigint) => (num * 2n + den) / (2n * den); // num, den >= 0

export function lineTotal(quantityMilli: bigint, unitPriceMinor: bigint): bigint {
  return halfUp(quantityMilli * unitPriceMinor, 1000n);
}

export function totals(lines: Array<{ quantityMilli: bigint; unitPriceMinor: bigint }>, rateHundredths: bigint) {
  const lineTotals = lines.map((l) => lineTotal(l.quantityMilli, l.unitPriceMinor));
  const subtotal = lineTotals.reduce((a, b) => a + b, 0n);
  const tax = halfUp(subtotal * rateHundredths, 10_000n);
  return { lineTotals, subtotal, tax, total: subtotal + tax, tooLarge: subtotal + tax > BIGINT_MAX };
}

/** Quantity thousandths back to a short decimal: 2500n → "2.5", 1000n → "1". */
export function quantityText(milli: bigint): string {
  const w = milli / 1000n;
  const f = (milli % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return f ? `${w}.${f}` : `${w}`;
}
