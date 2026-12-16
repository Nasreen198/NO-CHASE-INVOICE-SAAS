/**
 * Fact check and policy check for reminder drafts (FR-12; safety policies P1, P2, P5, P9, P10; AC-13).
 * Pure functions. They run on every draft (template or edited) and again before approval and send.
 * Every problem is named, so the person knows exactly what to fix. Strict by design: when in doubt, block.
 *
 * Audit V4-01/V4-02 (2026-11-23): the text is normalised first; amounts are matched LINE BY LINE with their
 * currency (an invoice line may only show that invoice's own figures, a "total" line only the true per-currency
 * totals); percentages, amounts in words, numeric dates and dates without a year are refused.
 */
import { ISO_CURRENCIES } from "./currencies.js";
import { formatAmount, formatDate, type FactsSnapshot, type SnapshotInvoice } from "./templates.js";

export interface CheckResult { ok: boolean; problems: string[]; warnings: string[] }

/** Normalise for checking: Unicode-compatible forms, lower case, no-break spaces, hyphens and runs of spaces. */
export function normaliseForPolicy(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[  -​]/g, " ").replace(/[-_‐-―]/g, " ").replace(/\s+/g, " ");
}

/**
 * Forbidden wording (safety research §1, P1 threats, P2 fees/interest/discounts, P6 misleading claims), as patterns
 * that also catch plurals and spacing/hyphen variants. A starting point, not a legal standard.
 */
const POLICY: Array<[RegExp, string]> = [
  [/\blegal (action|proceedings?|steps?)\b/, "legal action"],
  [/\b(court|courts|tribunal)\b/, "court"],
  [/\b(solicitors?|lawyers?|attorneys?|legal counsel)\b/, "lawyer / solicitor"],
  [/\b(sue|sued|suing|lawsuit|litigation)\b/, "suing"],
  [/\bdebt collect(or|ors|ion)\b|\bcollections? agenc(y|ies)\b|\bcollection agents?\b/, "debt collector"],
  [/\bcredit (rating|ratings|report|reports|score|scores|bureau)\b/, "credit rating"],
  [/\bbailiffs?\b/, "bailiff"],
  [/\b(late|admin|administration|processing|reminder|collection) (fee|fees|charge|charges)\b/, "fee"],
  [/\bfees?\b/, "fee"],
  [/\b(surcharges?|penalt(y|ies)|fines?)\b/, "penalty"],
  [/\binterest\b/, "interest"],
  [/\b(charges?|charged|charging)\b/, "charges"],
  [/\bdiscounts?\b/, "discount"],
  [/\bfinal (demand|notice|warning|reminder)\b/, "final demand"],
  [/\bsuspend(ed|ing)? (your |our )?(service|services|account|access)\b/, "suspending service"],
];

/** Links of any kind (P9): URLs, bare domains, mailto and HTML anchors. Plain email addresses are allowed. */
function hasLink(raw: string): boolean {
  const s = raw.normalize("NFKC").toLowerCase();
  if (/https?:\/\/|www\.|mailto:|<\s*a\b|href\s*=/.test(s)) return true;
  const noEmails = s.replace(/[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/g, " ");
  return /\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|ly|co|app|in|uk|biz|info|me|link|pay|xyz|site|online|page|to|gl|us|eu|de|au|ca|sg|ae)\b(\/\S*)?/.test(noEmails);
}

/** Policy check (P1, P2, P6, P9): no threats, fees, interest, discounts or links. */
export function policyCheck(subject: string, body: string): CheckResult {
  const text = normaliseForPolicy(`${subject}\n${body}`);
  const problems: string[] = [];
  const found: string[] = [];
  for (const [re] of POLICY) {
    const m = text.match(re);
    // Report the phrase found; skip one already covered by a longer phrase ("late fee" covers "fee").
    if (m && !found.some((f) => f.includes(m[0]))) found.push(m[0]);
  }
  for (const f of found) problems.push(`"${f}" is not allowed in a reminder`);
  if (hasLink(`${subject}\n${body}`)) problems.push("Links are not allowed in a reminder");
  return { ok: problems.length === 0, problems: [...new Set(problems)], warnings: [] };
}

// ---------------------------------------------------------------------------------------------------------------
// Fact check
// ---------------------------------------------------------------------------------------------------------------
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MONTH = "(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CURRENCY_WORDS = "dollars?|bucks|rupees?|rs\\.?|euros?|pounds?|quid|yen|yuan|renminbi|dinars?|riyals?|rials?|dirhams?|francs?|pesos?|rands?|reais|real|won|ringgit|baht|kron(a|or|e|er)|shillings?|naira|cedis?|lakhs?|crores?";
const NUMBER_WORDS = "zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|lakh|crore";
const CODES = Object.keys(ISO_CURRENCIES).join("|");
const NUM = "\\d[\\d,]*(?:\\.\\d+)?";

/** "$" -> USD, "₹" -> INR ... built from how the snapshot's currencies are written. Unknown signs map to "?". */
function symbolMap(s: FactsSnapshot): Map<string, string> {
  const m = new Map<string, string>();
  for (const t of s.totals) {
    const sign = formatAmount("1", t.currency, t.exponent).replace(/[\d.,\s-]/g, "");
    if (sign) m.set(sign.toLowerCase(), t.currency);
  }
  return m;
}

interface Money { text: string; currency: string | null; digits: string }

/** All amounts on one line (after names, invoice numbers and dates are removed). */
function amountsOn(line: string, signs: Map<string, string>, problems: string[]): Money[] {
  const out: Money[] = [];
  let rest = line;
  const take = (re: RegExp, cur: (m: RegExpExecArray) => string | null, num: (m: RegExpExecArray) => string) => {
    rest = rest.replace(re, (...args) => {
      const m = args.slice(0, -2) as unknown as RegExpExecArray;
      out.push({ text: m[0].trim(), currency: cur(m), digits: num(m).replace(/,/g, "") });
      return " ";
    });
  };
  // sign or code BEFORE the number: "$600.00", "A$ 3,000", "USD 12.34", "usd650", "₹350,000.00"
  take(new RegExp(`(?:(?<![a-z])([a-z]{1,3})?([$€£¥₹₩₫₱₦₪₴₸₺₼₾])|\\b(${CODES})\\b)\\s?(${NUM})`, "gi"), (m) => {
    if (m[3]) return m[3].toUpperCase();
    return signs.get(`${(m[1] ?? "").toLowerCase()}${m[2]}`) ?? signs.get(m[2]!) ?? "?";
  }, (m) => m[4]!);
  // code or currency word AFTER the number: "650 USD", "650 dollars", "5 lakh rupees"
  take(new RegExp(`(${NUM})\\s?(?:(${CODES})\\b|(${CURRENCY_WORDS})\\b)`, "gi"), (m) => (m[2] ? m[2].toUpperCase() : "?word"), (m) => m[1]!);
  // amounts in words: "fifty dollars"
  if (new RegExp(`\\b(${NUMBER_WORDS})\\b[\\s-]*(\\b(${NUMBER_WORDS})\\b[\\s-]*)*(${CURRENCY_WORDS}|${CODES})\\b`, "i").test(rest)) {
    problems.push("Write amounts in figures, as in the records (e.g. $600.00)");
  }
  // percentages are never allowed (no interest, P2)
  if (/\d\s?%|\bper ?cent\b/i.test(rest)) problems.push("Percentages are not allowed in a reminder");
  // bare grouped or decimal numbers: "4,000.00", "600.00"
  take(new RegExp(`\\b\\d{1,3}(?:,\\d{2,3})+(?:\\.\\d+)?\\b|\\b\\d+\\.\\d+\\b`, "g"), () => null, (m) => m[0]);
  return out;
}

/** All dates on one line; refused formats are reported. Returns ISO dates and the line without them. */
function datesOn(line: string, problems: string[]): { dates: Array<{ iso: string; text: string }>; rest: string } {
  const dates: Array<{ iso: string; text: string }> = [];
  let rest = line;
  const add = (y: string, mo: number, d: string, text: string) => dates.push({ iso: `${y}-${String(mo).padStart(2, "0")}-${d.padStart(2, "0")}`, text: text.trim() });
  rest = rest.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (t, y, mo, d) => { add(y, Number(mo), d, t); return " "; });
  rest = rest.replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH},?(?:\\s+(\\d{4}))?\\b`, "gi"), (t, d, mo, y) => {
    if (!y) { problems.push(`Write the full date with the year ("${t.trim()}")`); return " "; }
    add(y, MONTHS[mo.slice(0, 3).toLowerCase()]!, d, t); return " ";
  });
  rest = rest.replace(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, "gi"), (t, mo, d, y) => {
    if (!y) { problems.push(`Write the full date with the year ("${t.trim()}")`); return " "; }
    add(y, MONTHS[mo.slice(0, 3).toLowerCase()]!, d, t); return " ";
  });
  rest = rest.replace(/\b\d{1,4}[/.]\d{1,2}[/.]\d{1,4}\b/g, (t) => { problems.push(`Write dates like 31 Oct 2026, not "${t}"`); return " "; });
  return { dates, rest };
}

/** Finds an invoice number as a whole token (not inside another number, amount or word). */
function tokenRe(n: string, flags = "i"): RegExp {
  const numeric = /^\d+$/.test(n);
  // A purely numeric invoice number only counts with an invoice word or '#' before it (so "3 Nov" is not invoice 3).
  const pre = numeric ? "(?:invoice|inv\\.?|no\\.?|number|#)\\s*#?\\s*" : "(?<![\\w.$€£¥₹-])";
  return new RegExp(`${pre}${escapeRe(n)}(?![\\w-]|[.,]\\d)`, flags);
}

/**
 * Fact check: every invoice of the snapshot is listed in the message; no other invoice of the business appears;
 * on each line, every amount (with its currency) and every date must be one that line may show.
 * `otherNumbers` = the business's invoice numbers that are NOT in this draft (paid, held, other clients...).
 */
export function factCheck(s: FactsSnapshot, subject: string, body: string, otherNumbers: string[]): CheckResult {
  const problems: string[] = [];
  const signs = symbolMap(s);
  const names = [s.business.name, s.customer.name, s.recipient.email, s.recipient.name ?? ""].filter(Boolean).sort((a, b) => b.length - a.length);
  const mine = [...s.invoices].sort((a, b) => b.number.length - a.number.length);

  for (const i of s.invoices) if (!tokenRe(i.number).test(body)) problems.push(`${i.number} is missing from the message`);

  const amountsOf = (inv: SnapshotInvoice[]) => new Set(inv.flatMap((i) => [i.total_minor, i.received_minor, i.credit_minor, i.balance_minor]
    .map((m) => `${i.currency}|${formatAmount(m, i.currency, i.exponent).replace(/[^\d.]/g, "")}`)));
  const totals = new Set(s.totals.map((t) => `${t.currency}|${formatAmount(t.balance_minor, t.currency, t.exponent).replace(/[^\d.]/g, "")}`));
  const promiseDates = new Set(s.invoices.map((i) => i.promise_date).filter((d): d is string => !!d));

  for (const raw of [subject, ...body.split(/\r?\n/)]) {
    let line = raw.normalize("NFKC").replace(/ /g, " ");
    // Names first, but only as whole words: a client "Acme" keeps invoice "ACME-001" (M5 find), and a client
    // "Studio 54" can't make a line look like it is about invoice "54" (V5 review).
    for (const n of names) line = line.replace(new RegExp(`(?<![\\w-])${escapeRe(n)}(?![\\w-])`, "gi"), " ");
    // which of this draft's invoices the line is about
    const about = mine.filter((i) => tokenRe(i.number).test(line));
    for (const i of mine) line = line.replace(tokenRe(i.number, "gi"), " ");
    for (const n of otherNumbers.filter(Boolean).sort((a, b) => b.length - a.length)) {
      if (tokenRe(n).test(line)) problems.push(`${n} is not part of this reminder (paid, on hold, disputed or another client's)`);
      line = line.replace(tokenRe(n, "gi"), " ");
    }
    const { dates, rest } = datesOn(line, problems);
    const isTotal = /\btotal\b/i.test(line);
    const allowedDates = new Set<string>([s.today, ...promiseDates]);
    for (const i of about) for (const d of [i.due_date, i.issue_date, i.promise_date]) if (d) allowedDates.add(d);
    for (const d of dates) if (!allowedDates.has(d.iso)) problems.push(`The date "${d.text}" doesn't match the records${about.length ? ` for ${about.map((i) => i.number).join(", ")}` : ""}`);

    const allowed = isTotal ? totals : about.length ? amountsOf(about) : totals;
    for (const a of amountsOn(rest, signs, problems)) {
      if (a.currency === "?" || a.currency === "?word") { problems.push(`The amount "${a.text}" is not written in this reminder's currency`); continue; }
      const ok = a.currency
        ? allowed.has(`${a.currency}|${a.digits}`)
        : [...allowed].some((k) => k.endsWith(`|${a.digits}`));
      if (!ok) problems.push(`The amount "${a.text}" doesn't match the records${isTotal ? " (total)" : about.length ? ` for ${about.map((i) => i.number).join(", ")}` : ""}`);
    }
  }
  return { ok: problems.length === 0, problems: [...new Set(problems)], warnings: [] };
}

/** Both checks together, as stored on the draft. */
export function runChecks(s: FactsSnapshot, subject: string, body: string, otherNumbers: string[], opts: { needsSubject?: boolean } = {}) {
  const fact = factCheck(s, subject, body, otherNumbers);
  const policy = policyCheck(subject, body);
  const problems = [...fact.problems, ...policy.problems];
  // A WhatsApp message has no subject (M13); an email always needs one.
  if (opts.needsSubject !== false && !subject.trim()) problems.push("The subject is empty");
  return { ok: problems.length === 0, problems, fact_ok: fact.ok, policy_ok: policy.ok };
}

export { formatDate };
