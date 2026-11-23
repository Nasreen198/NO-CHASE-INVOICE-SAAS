/**
 * Fact check and policy check for reminder drafts (FR-12; safety policies P1, P2, P5, P9; AC-13).
 * Pure functions. They run on every draft, template or edited text, and again before approval and send.
 * A problem is always named, so the person knows exactly what to fix.
 */
import { formatAmount, formatDate, type FactsSnapshot } from "./templates.js";

/** Safety research §1 forbidden phrases (case-insensitive), plus fee/threat variants. A starting point, not a legal standard. */
export const FORBIDDEN_PHRASES = [
  "legal action", "court", "solicitor", "lawyer", "attorney", "debt collector", "collection agency", "collections agency",
  "credit rating", "credit report", "bailiff", "late fee", "late payment fee", "interest charge", "penalty", "final demand",
  "final notice", "suspend your service", "suspend services",
];

export interface CheckResult { ok: boolean; problems: string[]; warnings: string[] }

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (n: string) => n.replace(/,/g, "");

/**
 * Fact check: every invoice of the snapshot is mentioned; no other invoice of the business is; every amount and
 * every date in the text comes from the snapshot.
 * `otherNumbers` = the business's invoice numbers that are NOT in this draft (paid, held, other clients...).
 */
export function factCheck(s: FactsSnapshot, subject: string, body: string, otherNumbers: string[]): CheckResult {
  const problems: string[] = [];
  const text = `${subject}\n${body}`;
  const hasNumber = (n: string) => new RegExp(`(^|[^\\w-])${escapeRe(n)}(?![\\w-])`, "i").test(text);

  // 1. all invoices included; no invoice that isn't part of this reminder
  // Every invoice must be listed in the message itself; the subject alone doesn't count.
  const inBody = (n: string) => new RegExp(`(^|[^\\w-])${escapeRe(n)}(?![\\w-])`, "i").test(body);
  for (const i of s.invoices) if (!inBody(i.number)) problems.push(`${i.number} is missing from the message`);
  for (const n of otherNumbers) if (n && hasNumber(n)) problems.push(`${n} is not part of this reminder (paid, on hold, disputed or another client's)`);

  // Remove invoice numbers and dates before looking for amounts, so "INV-104" or "2026" are not read as money.
  let scrub = text;
  for (const n of [...s.invoices.map((i) => i.number), ...otherNumbers].filter(Boolean).sort((a, b) => b.length - a.length)) {
    scrub = scrub.replace(new RegExp(escapeRe(n), "gi"), " ");
  }

  // 2. dates: "31 Oct 2026" or "2026-10-31" must be a due, issue or promise date in the snapshot (or today)
  const allowedDates = new Set<string>([s.today]);
  for (const i of s.invoices) for (const d of [i.due_date, i.issue_date, i.promise_date]) if (d) allowedDates.add(d);
  const dateRe = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+(\d{4})\b/gi;
  for (const m of text.matchAll(dateRe)) {
    const iso = m[1] ? `${m[1]}-${m[2]}-${m[3]}` : `${m[6]}-${String(MONTHS[m[5]!.slice(0, 3).toLowerCase()]).padStart(2, "0")}-${m[4]!.padStart(2, "0")}`;
    if (!allowedDates.has(iso)) problems.push(`The date "${m[0].trim()}" doesn't match the records`);
  }
  scrub = scrub.replace(dateRe, " ");

  // 3. amounts: grouped numbers (1,000), decimals (12.50) and numbers right after a currency sign or code
  const allowed = new Set<string>();
  const add = (minor: string, cur: string, exp: number) => {
    const f = formatAmount(minor, cur, exp);
    const digits = f.replace(/[^\d.]/g, "");
    allowed.add(norm(digits));
  };
  for (const i of s.invoices) {
    for (const m of [i.total_minor, i.received_minor, i.credit_minor, i.balance_minor]) add(m, i.currency, i.exponent);
  }
  for (const t of s.totals) add(t.balance_minor, t.currency, t.exponent);
  const moneyRe = /(?:[$€£¥₹₩₫]|\b[A-Z]{1,3}\$|\b[A-Z]{3}\s?)\s?\d[\d,]*(?:\.\d+)?|\b\d{1,3}(?:,\d{2,3})+(?:\.\d+)?\b|\b\d+\.\d+\b/g;
  for (const m of scrub.matchAll(moneyRe)) {
    const num = norm((m[0].match(/\d[\d,]*(?:\.\d+)?/) ?? [""])[0]);
    if (!num || allowed.has(num)) continue;
    problems.push(`The amount "${m[0].trim()}" doesn't match the records`);
  }
  return { ok: problems.length === 0, problems: [...new Set(problems)], warnings: [] };
}

/** Policy check: no threats, fees or links (P1, P2, P9). */
export function policyCheck(subject: string, body: string): CheckResult {
  const text = `${subject}\n${body}`.toLowerCase();
  const problems: string[] = [];
  for (const p of FORBIDDEN_PHRASES) {
    if (new RegExp(`\\b${escapeRe(p)}\\b`, "i").test(text)) problems.push(`"${p}" is not allowed in a reminder`);
  }
  if (/https?:\/\/|www\./i.test(text)) problems.push("Links are not allowed in a reminder");
  return { ok: problems.length === 0, problems, warnings: [] };
}

/** Both checks together, as stored on the draft. */
export function runChecks(s: FactsSnapshot, subject: string, body: string, otherNumbers: string[]) {
  const fact = factCheck(s, subject, body, otherNumbers);
  const policy = policyCheck(subject, body);
  const problems = [...fact.problems, ...policy.problems];
  if (!subject.trim()) problems.push("The subject is empty");
  return { ok: problems.length === 0, problems, fact_ok: fact.ok, policy_ok: policy.ok };
}

/** Helper for tests: dates in the template format. */
export { formatDate };
