/** Time zones and currencies from the browser's own data (no country default; D7, C9). */

const NOT_MONEY = new Set(["XAU", "XAG", "XPD", "XPT", "XDR", "XTS", "XXX", "XBA", "XBB", "XBC", "XBD", "XSU", "XUA"]);

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

/** All IANA time zones the browser knows, with the browser's own zone first (it may be an alias, e.g. Asia/Calcutta). */
export function timeZones(current?: string): string[] {
  const all = Intl.supportedValuesOf("timeZone");
  const extra = [current, browserTimeZone()].filter((z): z is string => !!z && !all.includes(z));
  return [...new Set([...extra, ...all])];
}

/** All ISO 4217 money currencies the browser knows, labelled with their names. */
export function currencies(): Array<{ code: string; label: string }> {
  const names = new Intl.DisplayNames(undefined, { type: "currency" });
  return Intl.supportedValuesOf("currency")
    .filter((c) => !NOT_MONEY.has(c))
    .map((code) => ({ code, label: `${code} · ${names.of(code) ?? code}` }));
}
