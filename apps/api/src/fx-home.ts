/** M8 (CHG-20): a converter into the business's home currency for today's dashboard, or why there is none. Read-only. */
import type { Tx } from "./db.js";
import { converter, loadRates } from "./fx.js";

export type HomeConversion =
  | { ok: true; day: string; source: string; exponent: number; to: (amount: bigint, currency: string, exp: number) => bigint | null }
  | { ok: false; reason: "no_rates" | "stale_rates" | "home_not_listed"; day: string | null };

export async function homeConversion(tx: Tx, home: string, today: string): Promise<HomeConversion> {
  const fx = await loadRates(tx, today);
  if (!fx.ok) return fx;
  // The source has no rate for the home currency: nothing can be converted into it (audit V8-A3).
  if (!fx.rates.perUsd.has(home)) return { ok: false, reason: "home_not_listed", day: fx.rates.day };
  const { rows } = await tx.query<{ exponent: number }>("select exponent from public.currencies where code = $1", [home]);
  const exponent = rows[0]?.exponent ?? 2;
  return { ok: true, day: fx.rates.day, source: fx.rates.source, exponent, to: converter(fx.rates, home, exponent) };
}
