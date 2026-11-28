/**
 * Milestone 8 (CHG-20, D57): exchange rates for the dashboard's converted figures. DISPLAY ONLY.
 * Balances, statuses, reminders and every stored amount stay in their own currency; nothing here is saved on an invoice.
 *
 * - Rates come once a day from ExchangeRate-API's open access endpoint (free, no key; only "USD" is sent) and are kept
 *   in public.fx_rates as "units per 1 USD". A conversion goes through USD: home = amount × perUsd(home) / perUsd(from).
 * - Maths is exact: amounts are bigint minor units, rates are scaled to 10^12 integers, the result is rounded half-up
 *   (away from zero for negative amounts) to the home currency's minor unit.
 * - Rates older than STALE_AFTER_DAYS, or none at all, mean "no conversion": the dashboard shows per-currency figures.
 */
import type { Tx } from "./db.js";
import { daysBetween } from "./rules.js";

export const FX_SOURCE = "ExchangeRate-API (open access)";
export const FX_SOURCE_URL = "https://www.exchangerate-api.com";
export const FX_URL = "https://open.er-api.com/v6/latest/USD";
/** Rates older than this are not used (the source updates daily; a few missed days are tolerated). */
export const STALE_AFTER_DAYS = 7;
/** A full answer lists ~160 currencies; fewer than this is treated as broken, so it can't replace good rates (V8-A2). */
export const MIN_CURRENCIES = 100;
/** The answer is ~5 KB; anything over this is refused unread (V8-A7). */
const MAX_BYTES = 1_000_000;
const SCALE = 12;
const TEN = (n: number) => 10n ** BigInt(n);

/** "83.1234" → 83123400000000n (× 10^12). Rejects anything that isn't a plain positive decimal. */
export function scaleRate(text: string): bigint {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) throw new Error("bad rate");
  const frac = (m[2] ?? "").slice(0, SCALE).padEnd(SCALE, "0");
  const v = BigInt(m[1]!) * TEN(SCALE) + BigInt(frac);
  if (v <= 0n) throw new Error("bad rate");
  return v;
}

/** Converts minor units of one currency into minor units of another (rates scaled by scaleRate). Half-up rounding. */
export function convertMinor(amount: bigint, fromExp: number, toExp: number, perUsdFrom: bigint, perUsdTo: bigint): bigint {
  const num = amount * perUsdTo * TEN(toExp);
  const den = perUsdFrom * TEN(fromExp);
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const q = (abs * 2n + den) / (2n * den); // round half up on the absolute value
  return neg ? -q : q;
}

export interface Rates { day: string; source: string; perUsd: Map<string, bigint> }
export type RatesResult = { ok: true; rates: Rates } | { ok: false; reason: "no_rates" | "stale_rates"; day: string | null };

/** The latest saved day of rates, if it is recent enough for `today` (the business's date). Read-only. */
export async function loadRates(tx: Tx, today: string): Promise<RatesResult> {
  const { rows } = await tx.query<{ day: string; currency: string; per_usd: string; source: string }>(
    `select day::text, currency::text, per_usd::text, source from public.fx_rates
      where day = (select max(day) from public.fx_rates where day <= $1::date + 1)`, [today]);
  if (!rows.length) return { ok: false, reason: "no_rates", day: null };
  const day = rows[0]!.day;
  if (daysBetween(day, today) > STALE_AFTER_DAYS) return { ok: false, reason: "stale_rates", day };
  const perUsd = new Map<string, bigint>();
  for (const r of rows) {
    try { perUsd.set(r.currency, scaleRate(r.per_usd)); } catch { /* skip a value that can't be read */ }
  }
  return { ok: true, rates: { day, source: rows[0]!.source, perUsd } };
}

/** Converter bound to a home currency; returns null for a currency the rates don't list. */
export function converter(rates: Rates, home: string, homeExp: number) {
  const to = rates.perUsd.get(home);
  return (amount: bigint, currency: string, exp: number): bigint | null => {
    if (currency === home) return exp === homeExp ? amount : convertMinor(amount, exp, homeExp, 1n, 1n);
    const from = rates.perUsd.get(currency);
    if (!from || !to) return null;
    return convertMinor(amount, exp, homeExp, from, to);
  };
}

// ---------------------------------------------------------------- fetching (background job only)

export interface FetchedRates { day: string; rates: Record<string, number>; source: string }
export type RatesFetcher = () => Promise<FetchedRates>;

/** GET the open access endpoint (10 s limit). Throws on anything unexpected; nothing is saved then. */
export const fetchOpenErApi: RatesFetcher = async () => {
  const res = await fetch(FX_URL, { signal: AbortSignal.timeout(10_000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`rates source answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("rates source sent too much data");
  let body: { result?: string; base_code?: string; time_last_update_unix?: number; rates?: Record<string, number> };
  try { body = JSON.parse(text); } catch { throw new Error("rates source sent an unexpected answer"); }
  if (body.result !== "success" || body.base_code !== "USD" || !body.rates || typeof body.time_last_update_unix !== "number") {
    throw new Error("rates source sent an unexpected answer");
  }
  const day = new Date(body.time_last_update_unix * 1000).toISOString().slice(0, 10);
  const rates = Object.fromEntries(Object.entries(body.rates).filter(([k, v]) => /^[A-Z]{3}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0));
  if (!rates.USD) throw new Error("rates source sent no USD rate");
  if (Object.keys(rates).length < MIN_CURRENCIES) throw new Error("rates source sent too few currencies");
  return { day, rates, source: FX_SOURCE };
};
