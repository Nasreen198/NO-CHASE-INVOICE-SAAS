# Milestone 2: Import and payments (validation-report.md)

## Milestone
Milestone 2, Import and payments. **Goal:** invoices, clients, contacts and payments can be imported from CSV, payments can also be entered by hand, and every invoice shows its exact balance in its own currency (FR-02 to FR-05).

## Date
2026-11-23

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent, given the code and the requirements but not the builder's conclusions.
- **Tests, fixes and this report:** Claude (AI pair) with Nasreen Banu A.

## Executive Result
**Built:** all of the milestone's acceptance criteria pass.

**Review findings:** 17, with no P0 or P1.
- **Fixed:** 16, each with a regression test.
- **V2-04:** needs a product decision. It was sent to Razeen (sheet item 19, D27) and does not block Milestone 3's start.

**Tests:** API **172/172** against the test project (through the restricted login), web **9/9**, Python checks, type-checks and production builds all pass.

**Database:** migrations 0800 and 0900 are on the test and demo projects, and the two are identical (0100–0900).

**Not yet done:**
- **Merge and deploy:** the merge to `main` (which deploys) waits for Nasreen's go-ahead.
- **Signed-in check:** a signed-in look at the new screens in a browser hasn't happened.

## Requirements Coverage
| Requirement | Location | Test | Status |
|---|---|---|---|
| FR-02 AC1–AC3, edge cases (duplicate in file, change needs reason, paid locked) | `imports.ts` plan/apply, `routes-m2.ts` | `m2.test.ts` FR-02, M2-T01 | PASS |
| FR-03 AC1–AC5, edge cases (BOM, grouping, lowercase, blank rows) | `money.ts`, `csv.ts`, `imports.ts` | `m2-unit`, M2-T02..T06, V2-06/07 | PASS (AC3 unquoted form fixed, V2-07) |
| FR-04 AC1–AC3, edge cases (unknown invoice, overpayment, reversal) | `planPayments`, `applyPayments`, `syncLifecycle` | M2-T07, FR-04, V2-12 | PASS (overpaid now also stored as a review task) |
| FR-05 AC1–AC3, credit above balance, integers only | `invoice_balances` view, `syncLifecycle` | FR-05, M2-T08/T09 | PASS |
| FR-05 "withdraw drafts on payment" | — | — | N/A until reminders exist (M4/M5) |
| NFR-INTEG (integer money, constraints, transactions) | bigint end to end, ledger, locks | M2-T10, V2-01 race test | PASS |
| NFR-PERF (import of 1,000 rows ≤ 10 s) | batched statements | M2-T11: 7.0 s | PASS (measured India → Ireland; changes are now one statement too) |
| M2 AC1–AC5 | — | M2-T01, T03/T04, T07, T11 | PASS |

## Functional Testing
- **Happy paths:** fixtures (20 invoices across 2 businesses), a 10-row file, changes with reasons, manual payments, credits, reversals and overpayment.
- **Negative paths:**
  - every FR-03 rule
  - currency mismatch
  - duplicates
  - a future date
  - draft and void invoices
  - over-limit credits and reversals
  - a committed batch committed twice
  - an expired preview
  - a 5,001-row file
- **Roles and foreign IDs:**
  - a Viewer gets 403 on every write route, even with an empty body;
  - another business's invoice or batch gives 404, and the attempt is logged.
- **Concurrency:** an import commit racing a manual payment never leaves a void invoice with a payment.

## Implementation Testing
- **API: 172/172.** By file: M1 47, audit and re-audit 24, currency 12, D17 7, auth 9, db 1, M2 unit 25, M2 database 45.
- **Web: 9/9.** Covers money display, axe accessibility on Dashboard, Settings, Login, Onboarding, Invoices and Import, and UI primitives.

## Integration Testing
- **Supabase:** the database (pooler, restricted login `nochase_api`), Auth (JWKS) and RLS, all exercised by the suite.
- **Render:** not redeployed yet (the merge waits).
- **Other integrations:** none new in this milestone.

## Regression Testing
- **Earlier suites:** every Milestone 1 test passes. One test was updated on purpose: the import route is now built, so a Member's empty upload gets 400 instead of 501.
- **Python checks:** 50/50, 74/74, 60/60, 52/52 and 17/17, plus the currency drift check.
- **Type-checks and builds:** both pass.

## Database Validation
- **Migration 0800:**
  - a draft may lack a due date (D22);
  - import batches go from preview to commit;
  - payments are allowed only on issued invoices;
  - payments are a ledger: the API role has no update or delete right.
- **Migration 0900:** expired previews, and the `private.batch_business` lookup.
- **Roles:** the browser role still reads only. Every write goes through `api_user` with role checks. Views use `security_invoker`.
- **Impossible states, now prevented:**
  - a void invoice with payments (lock plus check);
  - duplicate reopen holds;
  - a lifecycle that disagrees with the balance (recomputed on every money change).

## Migration Validation
New files only (0800, 0900). Applied to test, tests passed, then applied to demo. The drift check shows the two projects identical.

## Security Review
**Checked:**
- Tenant isolation on all 6 new routes, by business scoping and RLS, with logged 404s.
- Role checked before the body is read.
- No SQL string building from input; ILIKE is escaped.
- CSV formula escaping on export, including a formula after leading spaces.
- Body limit 4 MB, 5,000 rows, and a rate limit of 20 imports a minute per client.
- Stored previews capped at 20 open per business and 24 h, with file content cleared on commit or expiry.
- Error messages show no database internals.

**Not checked:**
- a penetration test;
- the live deploy (pending).

## Performance Review
- **Imports:** 1,000 rows (200 clients) previewed and committed in 7.0 s from the developer PC. Changes to existing invoices are now one statement, not one per row.
- **Invoice list:** pages of 100, up to 500, with a count query.
- **Index:** `invoices (business_id, due_date)` was added.

## Responsive Validation
- **Layout:**
  - the new tables scroll sideways inside their own box on phones, as the page contract allows;
  - the page body does not scroll sideways;
  - the phone menu now has Invoices and Import.
- **Not yet done:** a signed-in look at 375 to 1920 px in a real browser (reading the test login was blocked). Covered for now by component and axe tests.

## UI/UX Comparison
- **Tokens and components:** the approved ones (panels, pills with text, accent buttons).
- **No mockup:** this milestone's screens follow the dashboard style (D16). A visual review is still open, as noted above.

## Forecasted Testing
- **Exercised:**
  - 0- and 3-decimal currencies;
  - values beyond 2^53;
  - a CSV with a BOM, CRLF line ends and multi-line cells;
  - repeated query parameters;
  - double commit;
  - concurrent commit and payment.
- **Deferred:** 5,000-row timing on the live server.

## Code Quality Review
- **Dependencies:** none new.
- **Structure:** money and CSV are small pure modules with unit tests.
- **Leftovers:** no TODOs or debug code.

## Documentation Review
Updated to match the build:
- `implementation-report.md`, `test.md`, `issues.md` and `milestone.md`;
- `decisions.md` (D8 and D22–D28);
- `requirements-traceability.md`;
- this report.

## Unauthorized Assumptions
- **D22–D26 and D8:** built as recommended, and sent to Razeen in the decision sheet.
- **D28:** small import behaviours, recorded for review.
- **D27:** needs his decision before it is built.

## Issues Identified
Findings V2-01 to V2-17 (independent review):
- **P2:**
  - V2-01: commit didn't lock invoices;
  - V2-02: audit could record unapplied changes;
  - V2-03: previews stored forever;
  - V2-04: a wrong credit note can't be corrected.
- **P3:** V2-05 to V2-14.
- **P4:** V2-15 to V2-17.

## Issues Fixed
V2-01, 02, 03, 05, 06, 07, 08, 09, 10, 11, 12, 13 (documented as D28; changes now batched), 14, 15, 16 and 17. Each fix has a regression test in `m2-unit.test.ts` or `m2.test.ts` ("Milestone 2 audit fixes").

## Remaining Issues
- **V2-04 (P2):** correcting a wrong credit note. **Approved by Razeen (D27, 2026-11-23):** a credit note can be reversed; built in Milestone 3 (CHG-12).
- **Decisions:** D8 and D22–D27 **approved by Razeen on 2026-11-23**. D28 (small import behaviours) awaits the developer's review.
- **Merge and live check:** merge to `main`, then check the live deploy.
- **Signed-in check:** a signed-in visual and responsive check of the Invoices and Import pages (P4).

## Risk Assessment
- **Low:** if Razeen changes a D22–D26 decision, each is a small, contained change.
- **R-03 (balances):** mitigated by integer money, locks and recomputing the lifecycle.

## Requirement Traceability Status
FR-02 to FR-05 are PASS in `requirements-traceability.md`.

## Live deploy check (2026-11-23, after merge to `main`)
- **API:** the new routes answer 401 without sign-in (the old version gave 404), so the new API is live. `/health` is OK.
- **Web:**
  - new bundle live;
  - CSV templates served (`text/csv`);
  - CSP and `nosniff` headers present.
- **Signed in:** using Nasreen's existing session in the app's browser, pages viewed only and nothing changed:
  - Invoices (empty state) and Import load through the live API with no console errors;
  - no sideways scroll at desktop width or at 375 px.
- **Found and fixed:** at 375 px the phone menu (now 5 items) pushed "Log out" off screen. It now wraps onto two rows, and the redeploy was re-checked: every item is visible at 375 px.
- **Still open:** a look at the screens **with data** (an import done by a person) on the live site.

## Final Green-Gate Status
🟢 **MILESTONE VERIFIED: SAFE TO PROCEED**

**Update 2026-11-23:**
- Razeen approved D8 and D22–D27, and put WhatsApp on hold (CHG-11; WhatsApp was never part of this milestone).
- Nasreen accepted D28.
- With these, no unapproved assumption is left open.

**What passed (Prompt 2, section 20):**
- **Requirements:** every Milestone 2 requirement is implemented, and FR-02 to FR-05 and AC1–AC5 pass.
- **Findings:** no P0 or P1. Every P2 is fixed, except V2-04, which became the approved new feature D27, scheduled for Milestone 3.
- **Tests:** API 172/172, web 9/9, Python checks, type-checks and builds. Data integrity is confirmed (bigint money, ledger, locks, lifecycle follows balance).
- **Security:** tenant isolation, role checks and formula-safe export, as checked above.
- **Responsive:** live check at 375 px and desktop, with the phone-menu fix re-checked.
- **Database:** test and demo are identical (migrations 0100–0900).
- **Live:** deployed and verified.
- **Docs and traceability:** match the build.

**Recorded follow-ups (not defects; none blocks Milestone 3):**

| Item | Note |
|---|---|
| D27: reversal of a credit note | Built in Milestone 3 (CHG-12) |
| A look at Invoices and Import with synthetic data on the live site | When Nasreen imports the template |
| Database tests in CI (needs GitHub secrets), `DATABASE_CA_CERT`, Playwright | Carried from Milestone 1 |

## Permission to Proceed
🟢 **SAFE TO PROCEED TO MILESTONE 3.**
