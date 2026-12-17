/**
 * Country calling codes for the client contact number (D72). Sorted by country name; the default follows the
 * business's home currency (India for INR). Numbers are saved with the code, e.g. +919876543210 (E.164).
 */
export interface DialCode { iso: string; name: string; dial: string }

export const DIAL_CODES: DialCode[] = [
  { iso: "AF", name: "Afghanistan", dial: "93" }, { iso: "AR", name: "Argentina", dial: "54" }, { iso: "AU", name: "Australia", dial: "61" },
  { iso: "AT", name: "Austria", dial: "43" }, { iso: "BH", name: "Bahrain", dial: "973" }, { iso: "BD", name: "Bangladesh", dial: "880" },
  { iso: "BE", name: "Belgium", dial: "32" }, { iso: "BT", name: "Bhutan", dial: "975" }, { iso: "BR", name: "Brazil", dial: "55" },
  { iso: "CA", name: "Canada", dial: "1" }, { iso: "CL", name: "Chile", dial: "56" }, { iso: "CN", name: "China", dial: "86" },
  { iso: "CO", name: "Colombia", dial: "57" }, { iso: "CZ", name: "Czechia", dial: "420" }, { iso: "DK", name: "Denmark", dial: "45" },
  { iso: "EG", name: "Egypt", dial: "20" }, { iso: "FI", name: "Finland", dial: "358" }, { iso: "FR", name: "France", dial: "33" },
  { iso: "DE", name: "Germany", dial: "49" }, { iso: "GH", name: "Ghana", dial: "233" }, { iso: "GR", name: "Greece", dial: "30" },
  { iso: "HK", name: "Hong Kong", dial: "852" }, { iso: "HU", name: "Hungary", dial: "36" }, { iso: "IN", name: "India", dial: "91" },
  { iso: "ID", name: "Indonesia", dial: "62" }, { iso: "IE", name: "Ireland", dial: "353" }, { iso: "IL", name: "Israel", dial: "972" },
  { iso: "IT", name: "Italy", dial: "39" }, { iso: "JP", name: "Japan", dial: "81" }, { iso: "JO", name: "Jordan", dial: "962" },
  { iso: "KE", name: "Kenya", dial: "254" }, { iso: "KW", name: "Kuwait", dial: "965" }, { iso: "MY", name: "Malaysia", dial: "60" },
  { iso: "MV", name: "Maldives", dial: "960" }, { iso: "MX", name: "Mexico", dial: "52" }, { iso: "MA", name: "Morocco", dial: "212" },
  { iso: "NP", name: "Nepal", dial: "977" }, { iso: "NL", name: "Netherlands", dial: "31" }, { iso: "NZ", name: "New Zealand", dial: "64" },
  { iso: "NG", name: "Nigeria", dial: "234" }, { iso: "NO", name: "Norway", dial: "47" }, { iso: "OM", name: "Oman", dial: "968" },
  { iso: "PK", name: "Pakistan", dial: "92" }, { iso: "PH", name: "Philippines", dial: "63" }, { iso: "PL", name: "Poland", dial: "48" },
  { iso: "PT", name: "Portugal", dial: "351" }, { iso: "QA", name: "Qatar", dial: "974" }, { iso: "RO", name: "Romania", dial: "40" },
  { iso: "SA", name: "Saudi Arabia", dial: "966" }, { iso: "SG", name: "Singapore", dial: "65" }, { iso: "ZA", name: "South Africa", dial: "27" },
  { iso: "KR", name: "South Korea", dial: "82" }, { iso: "ES", name: "Spain", dial: "34" }, { iso: "LK", name: "Sri Lanka", dial: "94" },
  { iso: "SE", name: "Sweden", dial: "46" }, { iso: "CH", name: "Switzerland", dial: "41" }, { iso: "TW", name: "Taiwan", dial: "886" },
  { iso: "TZ", name: "Tanzania", dial: "255" }, { iso: "TH", name: "Thailand", dial: "66" }, { iso: "TR", name: "Türkiye", dial: "90" },
  { iso: "UG", name: "Uganda", dial: "256" }, { iso: "UA", name: "Ukraine", dial: "380" }, { iso: "AE", name: "United Arab Emirates", dial: "971" },
  { iso: "GB", name: "United Kingdom", dial: "44" }, { iso: "US", name: "United States", dial: "1" }, { iso: "VN", name: "Vietnam", dial: "84" },
];

const BY_CURRENCY: Record<string, string> = {
  INR: "IN", USD: "US", GBP: "GB", EUR: "DE", AUD: "AU", CAD: "CA", SGD: "SG", AED: "AE", SAR: "SA", QAR: "QA", KWD: "KW",
  BHD: "BH", OMR: "OM", JPY: "JP", CNY: "CN", HKD: "HK", MYR: "MY", NZD: "NZ", ZAR: "ZA", LKR: "LK", NPR: "NP", BDT: "BD",
  PKR: "PK", CHF: "CH", SEK: "SE", NOK: "NO", DKK: "DK", THB: "TH", IDR: "ID", PHP: "PH", KRW: "KR", BRL: "BR", MXN: "MX",
};
/** The country picked first, from the business's home currency (India when unknown). */
export const defaultDialIso = (homeCurrency?: string | null) => BY_CURRENCY[homeCurrency ?? ""] ?? "IN";

/** The longest number without its country code. Only used to spot a code typed twice, so only countries that differ from 10 are here. */
const LONGEST: Record<string, number> = { SG: 8, NO: 8, DK: 8, NZ: 8, MV: 7, BR: 11, DE: 11, AT: 13 };

/** Joins a code and the typed number into +<code><digits>; null when it can't be a phone number. */
export function toE164(iso: string, typed: string): string | null {
  const code = DIAL_CODES.find((d) => d.iso === iso)?.dial;
  if (!code) return null;
  let digits = typed.replace(/[\s().-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`; // 0044… is how +44… is dialled
  if (digits.startsWith("+")) return /^\+[1-9][0-9]{6,14}$/.test(digits) ? digits : null; // typed with its own code
  if (iso !== "IT") digits = digits.replace(/^0+/, ""); // a leading trunk 0 isn't dialled after the country code (Italy keeps it)
  if (!/^[0-9]{4,14}$/.test(digits)) return null;
  // "91 98765 43210" with India chosen: the code is in there twice. Refused, not guessed.
  if (digits.startsWith(code) && digits.length > (LONGEST[iso] ?? 10)) return null;
  const e = `+${code}${digits}`;
  return /^\+[1-9][0-9]{6,14}$/.test(e) ? e : null;
}

/** A saved number split back into its country and the rest, for the two fields. A code not in the list stays in the number. */
export function splitPhone(e164: string | null | undefined, homeCurrency?: string | null): { iso: string; number: string } {
  if (!e164) return { iso: defaultDialIso(homeCurrency), number: "" };
  const home = defaultDialIso(homeCurrency);
  const fits = DIAL_CODES.filter((x) => e164.startsWith(`+${x.dial}`)).sort((a, b) => b.dial.length - a.dial.length);
  // +1 is both Canada and the United States: the business's own country first, else the United States
  const d = fits.find((x) => x.iso === home) ?? fits.find((x) => x.iso === "US") ?? fits[0];
  return d ? { iso: d.iso, number: e164.slice(d.dial.length + 1) } : { iso: home, number: e164 };
}

/** A saved number for reading: "+91 98765 43210" (the country code, then the rest in groups). */
export function phoneText(e164: string): string {
  const { iso, number } = splitPhone(e164);
  const d = DIAL_CODES.find((x) => x.iso === iso && e164.startsWith(`+${x.dial}`));
  if (!d || number.startsWith("+")) return e164;
  return `+${d.dial} ${number.length === 10 ? `${number.slice(0, 5)} ${number.slice(5)}` : number}`;
}

/** name@company.com with a 2+ letter ending (same rule as the API). */
export const EMAIL_OK = /^[A-Za-z0-9._%+'-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
