/**
 * Money as integers only (PRD §10, D7): amounts are bigint minor units with the currency's ISO 4217 exponent.
 * Never floats, never summed across currencies. Transport and storage use decimal strings for big values.
 */
import { ISO_CURRENCIES } from "./currencies.js";

const BIGINT_MAX = 9223372036854775807n; // Postgres bigint

export type Exponent = 0 | 2 | 3;

/** Currency check with the PRD's wording (FR-03 AC1/AC2). Lowercase is normalised. */
export function checkCurrency(raw: string): { code: string; exponent: Exponent } | { error: string } {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return { error: "Invalid currency code" };
  const exponent = ISO_CURRENCIES[code];
  if (exponent === undefined) return { error: "Currency not supported" };
  return { code, exponent };
}

/** Example amount for messages: 150000.00 / 1500 / 12.345 */
function example(exponent: Exponent): string {
  return exponent === 0 ? "1500" : exponent === 3 ? "12.345" : "150000.00";
}

/**
 * Parses a positive decimal amount into minor units: "150000.00" -> 15000000n (USD), "1500" -> 1500n (JPY).
 * Digits and at most one dot only: no grouping commas, symbols, signs or spaces inside.
 */
export function parseAmount(raw: string, currency: string, exponent: Exponent): { minor: bigint } | { error: string } {
  const v = raw.trim();
  if (v === "") return { error: "Amount is required" };
  if (!/^\d+(\.\d+)?$/.test(v)) return { error: `Use digits and a dot, e.g. ${example(exponent)}` };
  const [whole, frac = ""] = v.split(".") as [string, string?];
  if (frac.length > exponent) {
    return {
      error: exponent === 0
        ? `${currency} has no decimal places, e.g. 1500`
        : `${currency} allows at most ${exponent} decimal places, e.g. ${example(exponent)}`,
    };
  }
  const minor = BigInt(whole) * 10n ** BigInt(exponent) + (exponent ? BigInt(frac.padEnd(exponent, "0")) : 0n);
  if (minor <= 0n) return { error: "Amount must be more than zero" };
  if (minor > BIGINT_MAX) return { error: "Amount is too large" };
  return { minor };
}

/** Minor units back to a plain decimal string: 15000000n, 2 -> "150000.00". */
export function toDecimal(minor: bigint | string, exponent: number): string {
  const m = BigInt(minor);
  const neg = m < 0n;
  const s = (neg ? -m : m).toString().padStart(exponent + 1, "0");
  const out = exponent ? `${s.slice(0, -exponent)}.${s.slice(-exponent)}` : s;
  return neg ? `-${out}` : out;
}
