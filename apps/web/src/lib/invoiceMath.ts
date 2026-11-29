/**
 * M9: the same line and tax maths as the API (apps/api/src/invoice-math.ts), for the live totals on the form.
 * The API recomputes and stores the real figures; this only shows them while typing.
 */
const halfUp = (num: bigint, den: bigint) => (num * 2n + den) / (2n * den);

export function quantityMilli(raw: string): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d{1,3})?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  const q = BigInt(w) * 1000n + BigInt(f.padEnd(3, "0"));
  return q > 0n && q <= 1_000_000_000n ? q : null;
}
export function rateHundredths(raw: string): bigint | null {
  const v = raw.trim() || "0";
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  const r = BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
  return r <= 10_000n ? r : null;
}
export function priceMinor(raw: string, exponent: number): bigint | null {
  const v = raw.trim();
  if (!/^\d+(\.\d+)?$/.test(v)) return null;
  const [w, f = ""] = v.split(".") as [string, string?];
  if (f.length > exponent) return null;
  return BigInt(w) * 10n ** BigInt(exponent) + (exponent ? BigInt(f.padEnd(exponent, "0")) : 0n);
}
export const lineTotal = (q: bigint, p: bigint) => halfUp(q * p, 1000n);
export const taxOf = (subtotal: bigint, rate: bigint) => halfUp(subtotal * rate, 10_000n);

/** Minor units to a plain decimal for an input box: 600000n, 2 → "6000.00". */
export function minorToInput(minor: string | bigint, exponent: number): string {
  const s = BigInt(minor).toString().padStart(exponent + 1, "0");
  return exponent ? `${s.slice(0, -exponent)}.${s.slice(-exponent)}` : s;
}
/** "2.500" → "2.5", "1.000" → "1". */
export const trimQty = (q: string) => (q.includes(".") ? q.replace(/0+$/, "").replace(/\.$/, "") : q);
