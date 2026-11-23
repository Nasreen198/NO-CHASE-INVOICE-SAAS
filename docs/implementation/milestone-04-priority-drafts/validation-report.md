# Milestone 4: Priority and drafts (validation-report.md)

## Milestone
Milestone 4, Priority and drafts. **Goal:** a ranked priority list that explains itself, and one combined, fact-checked reminder draft per client from the approved templates, going to the right recipient.

## Date
2026-11-23

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent, which also ran adversarial probes against the checks.
- **Fixes, tests and this report:** Claude (AI pair) with Nasreen Banu A.

## Executive Result
**The review found real gaps:**
- **V4-01, P0:** the policy check let plurals and variants through ("late fees", "lawyers", bare links).
- **V4-02, P0:** the fact check let wrong currencies, fake totals and swapped amounts through.

So milestone AC2 ("seeded fact errors caught 100%") **failed at review**.

**The fixes:**
- **Policy check:** normalises the text, matches patterns, blocks any link.
- **Fact check:** works line by line with currency. Percentages, amounts in words, numeric dates and dates without a year are refused.
- **Tested:** **every bypass the reviewer found is now a regression test, and all are blocked.** The approved templates still pass in every currency exponent.

**Findings:** all 13 (V4-01 to V4-13) are fixed, and none needed a product decision.

**Tests:** API **337/337**, web **12/12**, Python checks, type-checks and builds all pass.

**Database:** migration 1200 is on the test and demo projects, and the two are identical (0100–1200).

## Requirements Coverage
| Requirement | Location | Test | Status |
|---|---|---|---|
| FR-11 AC1–AC3, ties and mixed currencies | `priority.ts` (amount band per currency, total order) | M4-T01, V4-05 (all 6 input orders give the same ranking) | PASS |
| FR-12 AC1 ($600 + $250 = $850, one draft) | `templates.ts`, `reminders.ts` | M4-T02 | PASS |
| FR-12 AC2 ("late fee" blocked, phrase named) | `checks.ts` policyCheck | M4-T05, 26 variants (V4-01) | PASS |
| FR-12 AC3 (omitted invoice blocked) | `checks.ts` factCheck | M4 tests | PASS |
| FR-12 AC4 (AI timeout → template) | — | — | N/A until AI (Milestone 7) |
| FR-12 edges (two currencies give two totals; a held invoice cancels its draft) | `reminders.ts` | M4-T03, M4-T08 | PASS |
| FR-13 (no contact, invalid email, opted out; shared email needs confirmation; trailing spaces) | `buildCandidate` | M4-T07, V4-10 | PASS (the send-time recipient checks, AC1/AC2, come in Milestone 5) |
| Milestone AC1 (one draft per client, totals per currency) | | M4-T02/T03, V4-04 | PASS |
| Milestone AC2 (seeded fact errors caught 100%) | `checks.ts` | M4-T04: 8 original + 16 reviewer bypasses + JPY/KWD/INR templates clean | PASS (after fixes) |
| Milestone AC3 (missing PO → PO request) | `reminders.ts` | M4-T06, V4-11 | PASS |
| Milestone AC4 (recipient change detected) | `recheckDrafts` | AC4 test | PASS |
| Milestone AC5 (every priority row has a reason) | `priority.ts` | M4-T01 | PASS |

## Functional Testing
- **Pure tests (65, in CI):**
  - the templates in every currency exponent;
  - 8 seeded fact errors plus 16 reviewer bypasses;
  - 26 policy variants;
  - false positives (names containing numbers, "courtesy", email addresses);
  - the priority order, including permutations.
- **Database tests (24):**
  - draft per client; two currencies; PO request; broken promise; no contact;
  - one open draft per client;
  - edits re-checked;
  - drafts follow the facts: hard stop, recipient change, payment, invoice moved to another client, new invoice imported;
  - reads don't change anything;
  - shared recipient; PO note;
  - roles, tenants and the audit trail.

## Implementation Testing
- **API: 337/337 in 13 files.** It includes M4 unit 65 and M4 database 24.
- **Web: 12/12.** Accessibility covers the Priority, Drafts and draft review pages.

## Integration Testing
Supabase (restricted login, RLS, the unique index), exercised by the suite. No external integrations in this milestone.

## Regression Testing
- **Earlier suites:** all M1–M3 tests still pass.
- **Python checks:** 6 groups pass.
- **Type-checks and builds:** both pass.

## Database Validation
- **Migration 1200:**
  - draft authorship, last change and the stored checks;
  - **one open draft per client** (unique index);
  - indexes;
  - the `reminder_business` owner lookup.
- **Roles:** the browser still reads only; drafts are written only through the API with role checks.

## Migration Validation
New file only. Applied to test, tests passed, then applied to demo. The drift check shows the two identical.

## Security Review
**Checked:**
- Tenant isolation on all 6 new routes, with logged 404s.
- Role checked before the body is read; Viewers read only.
- A draft never contains another client's invoice numbers (test).
- Policy check (threats, fees, interest, discounts, links) and fact check (amounts with currency, dates, invoice set) on every draft and edit.
- Re-checked rows are locked in a fixed order.
- All SQL is parameterised; every action is audited.

**Not checked:** a penetration test.

## Performance Review
- **Priority:** one evaluation for the whole business, plus one query.
- **Reads:** GET routes no longer write anything.
- **Re-checks:** run only on writes that touch a draft's facts.

## Responsive Validation
Component and accessibility tests pass. The draft table scrolls inside its own box at 375 px. The live check comes after deploy.

## UI/UX Comparison
- **Style:** approved tokens and components.
- **Draft review:** shows To, the invoices, totals per currency, the named check results and warnings.
- **Safety:** destructive buttons ask for confirmation; a changed draft is flagged read-only.

## Forecasted Testing
- **Exercised:** mixed currencies, numeric invoice numbers, names with digits, shared emails, a PO invoice alongside ready ones, stale payment data after drafting.
- **Deferred:** AI wording (Milestone 7) will go through the same checks.

## Code Quality Review
- **Structure:** templates, checks and priority are pure modules with tests.
- **Leftovers:** no TODOs.

## Documentation Review
- **Updated:**
  - `implementation-report.md`, `test.md` and `milestone.md`;
  - `decisions.md` (D34–D36 approved);
  - `assets.md` (AS-07 approved);
  - traceability;
  - this report.
- **D34 refinement:** the amount comparison is now an amount band per currency, so the sort is a total order. The approved rule (amounts only compared within a currency) is unchanged.

## Unauthorized Assumptions
None open:
- **AS-07 (template wording):** approved by Nasreen.
- **D34–D36:** approved by Nasreen (to be revisited if Razeen asks).

## Issues Identified
Findings V4-01 to V4-13 (independent review):
- **P0:**
  - V4-01: policy check bypassed;
  - V4-02: fact check bypassed.
- **P1:**
  - V4-03: a moved invoice stayed in the old client's draft.
- **P2:** V4-04 to V4-07.
- **P3:** V4-08 to V4-12.
- **P4:** V4-13.

## Issues Fixed
All, each with a regression test ("Milestone 4 audit" in `m4-unit.test.ts` and `m4.test.ts`).

## Remaining Issues
- **Milestone 5:**
  - **send-time re-check:** the approval and send steps must call the same re-check and checks;
  - **recipient confirmation:** approval must require the "confirm recipient" flag when shown;
  - **recipient rules:** FR-13 AC1/AC2 (recipient changed since approval; allowlist).
- **Deploy:** merge to `main`, deploy, live check.

## Risk Assessment
- **R-19 (wrong recipient):** mitigated by recipient checks, the shared-email confirmation and drafts rebuilt on contact change.
- **Wrong facts in a reminder:** strongly reduced by the line-and-currency fact check. Still a heuristic: Milestone 5's human approval stays mandatory (P4).

## Requirement Traceability Status
FR-11, FR-12 and FR-13 are PASS in `requirements-traceability.md`. FR-13's send-time parts are in Milestone 5.

## Live deploy check (2026-11-23, after merge to `main`)
- **API:** `/priority` and the draft routes answer 401 without sign-in; `/health` is OK.
- **Web:** the new bundle is live.
- **Signed in:** using Nasreen's existing session, pages viewed only and nothing created. No console errors anywhere.
  - **Priority page:** 8 clients ranked with reason sentences, each in its own currency (€9,800.00 · 101 days late, £4,200.00, A$3,000.00, $3,000.00, ¥125,000, KWD 310.500…); "Prepare reminder" shown; no sideways scroll.
  - **Dashboard:** the Priority card shows the top 5.
  - **Approvals:** loads ("No open drafts").
- **Not done:** no draft was created on the live site (that would write data). Making a draft is covered by the tests and is for Nasreen to try.

## Final Green-Gate Status
🟢 **MILESTONE VERIFIED: SAFE TO PROCEED**

**What passed (Prompt 2, section 20):**
- **Requirements:** FR-11 to FR-13 for this milestone, and AC1–AC5.
- **Findings:** both P0 check bypasses and the P1 are fixed, each proven by regression tests. Every finding is fixed.
- **Tests:** API 337/337, web 12/12, Python checks, type-checks and builds.
- **Approvals:** AS-07 and D34–D36 approved, so no unapproved assumption is left open.
- **Live:** deployed and verified. Test and demo databases are identical (0100–1200).

**Carried into Milestone 5 (its scope, not defects):**
- approval and send call the same checks and re-check;
- recipient confirmation;
- the FR-13 send-time rules (recipient changed since approval; test-inbox allowlist).

## Permission to Proceed
🟢 **SAFE TO PROCEED TO MILESTONE 5.**
