/** Time zones from the browser; currencies from the official ISO 4217 list (no country default; D7, C9). */
import { ISO_CURRENCIES } from "./currencies";

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** All IANA time zones the browser knows, with the browser's own zone first (it may be an alias, e.g. Asia/Calcutta). */
export function timeZones(current?: string): string[] {
  const all = Intl.supportedValuesOf("timeZone");
  const extra = [current, browserTimeZone()].filter((z): z is string => !!z && !all.includes(z));
  return [...new Set([...extra, ...all])];
}

/** All ISO 4217 money currencies (same list as the database), labelled with the browser's names for them. */
export function currencies(): Array<{ code: string; label: string }> {
  const names = new Intl.DisplayNames(undefined, { type: "currency" });
  return Object.keys(ISO_CURRENCIES).map((code) => ({ code, label: `${code} · ${names.of(code) ?? code}` }));
}
