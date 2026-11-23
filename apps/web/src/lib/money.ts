/** Money display. Amounts arrive as exact minor-unit strings (bigint); never turned into floats. */

/** "15000000", 2 -> "150000.00" */
export function toDecimal(minor: string, exponent: number): string {
  const neg = minor.startsWith("-");
  const digits = (neg ? minor.slice(1) : minor).padStart(exponent + 1, "0");
  const out = exponent ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}` : digits;
  return neg ? `-${out}` : out;
}

/** Formats in the invoice's own currency with its own decimals, e.g. "$150,000.00", "¥1,500", "KWD 12.345". */
export function formatMoney(minor: string, currency: string, exponent: number, locale?: string): string {
  const decimal = toDecimal(minor, exponent);
  try {
    const f = new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent });
    // A decimal string keeps full precision (Intl.NumberFormat v3); no Number() conversion.
    return f.format(decimal as unknown as number);
  } catch {
    return `${currency} ${decimal}`;
  }
}
