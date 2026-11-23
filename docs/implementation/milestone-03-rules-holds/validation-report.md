# Milestone 3: Rules engine and holds (validation-report.md)

## Milestone
Milestone 3, Rules engine and holds. **Goal:** every invoice gets a computed status, a plain-language reason and a next step. Promises, disputes, opt-outs, "client says paid" and dated holds work. The chase gate G1–G11 matches the reference rules exactly.

## Date
2026-11-23

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent, given the code and requirements but not the builder's conclusions.
- **Fixes, tests and this report:** Claude (AI pair) with Nasreen Banu A.

## Executive Result
**Rules:** the rules module matches `reference_rules.py` gate for gate, and all **20/20 fixtures** give the expected status, chase result and block reason.

**Review findings:** 14, including one P1 (V3-01).
- **Fixed:** 13, each with a regression test.
- **V3-09:** a conflict between two sections of the design document. Sent to Razeen as D33.

**Tests:** API **248/248**, web **10/10**, Python checks, type-checks and builds all pass.

**Database:** migrations 1000 and 1100 are on the test and demo projects, and the two are identical (0100–1100).

## Requirements Coverage
| Requirement | Location | Test | Status |
|---|---|---|---|
| FR-06 AC1–AC3 (boundary, 20 fixtures, deterministic) and edges (time zone, dispute + opt-out) | `rules.ts`, `status.ts` | M3-T01, T02, T09, T11 | PASS |
| FR-07 AC1–AC3 (no guessed reason, "Disputed: rate/hours" + "Needs a person", full history in order) | `rules.ts`, `routes-m3.ts` timeline | M3-T10, V3-06 | PASS |
| FR-08 AC1–AC3 (hold needs an end date, review dates, weekend → Monday) | `rules.ts`, holds route | m3 tests, V3-10 | PASS ("Needs you today" is live, D30; the daily job is M6) |
| FR-09 AC1–AC2 and edges (replace, disputed refused, kept or bounced) | promises route, `closeClaimsAndPromises`, `addReopenHolds` | M3-T03, FR-09, V3-02 | PASS |
| FR-10 AC1–AC3 and edges (never paid on a claim; payment closes it; check date; paid invoice no-op) | holds route, release route | M3-T06, T07, V3-08 | PASS (AC1 "no draft" holds through the gate; drafts come in M4) |
| FR-18 AC1–AC2 (dispute and opt-out hard stops; no send to an opted-out contact) | disputes routes, opt-out route + 2 DB triggers | M3-T04, T05, V3-01 | PASS (AC1 about approved reminders applies once reminders exist, M5) |
| REQ-DATA-001 (fixture parity) | `rules.ts` | M3-T01 | PASS |
| D27 (credit-note reversal) | migration 1000, `imports.ts` | D27 test | PASS |
| Milestone AC1–AC5 | — | above | PASS |

## Functional Testing
- **Rules (pure, also in CI):** 37 tests:
  - parity on all 20 fixtures;
  - boundaries (due date, promise + 3 days, check date in business days, weekend);
  - precedence;
  - wrong tenant first;
  - stale data.
- **Database (32 tests):**
  - every route, on its happy and refused paths;
  - Viewer 403 before the body is read;
  - cross-business ids give a logged 404 for invoices, holds, disputes, contacts and customers;
  - a bounced payment after a kept promise or a closed claim;
  - an ended hold replaced;
  - overpayment reviewed;
  - an opt-out for a client with no invoices.

## Implementation Testing
- **API: 248/248 in 11 files.** M1 and audits 79, currency 12, D17 7, auth and db 10, M2 70, demo files 7, M3 rules 37, M3 database 32.
- **Web: 10/10.** Accessibility now covers the invoice page.

## Integration Testing
Supabase (restricted login, RLS, triggers), exercised by the suite. No new integrations in this milestone.

## Regression Testing
- **Earlier suites:** all M1 and M2 tests still pass.
- **Python checks:** 50/50, 74/74, 60/60, 52/52 and 17/17, plus the currency drift check.
- **Type-checks and builds:** both pass.

## Database Validation
- **Migration 1000:**
  - credit-note reversal and the balance view (`security_invoker`, same column order);
  - a manual hold needs an end date;
  - one open dispute per invoice;
  - **an opt-out can't be undone, even in the database**;
  - indexes.
- **Migration 1100:**
  - **an opted-out email can't come back as a contact for that client (trigger)**;
  - owner lookups for the logged 404s;
  - indexes for the invoice history.
- **Roles:** the browser role still reads only; disputes can't be changed by it (tested).

## Migration Validation
New files only. Each was applied to test and the tests passed, then applied to demo. The drift check shows test and demo identical. The audit trail is append-only, so older events were **not** rewritten (V3-06 is solved by a lookup instead).

## Security Review
**Checked:**
- Tenant isolation on all 10 new routes, with logged 404s for foreign ids.
- Role checked before the body is read; changing the billing contact is Admin-only.
- Hard stops have no override:
  - dispute: resolve only;
  - opt-out: API refuses, plus 2 database triggers;
  - claim: payment, or a person after the check date.
- All SQL is parameterised.
- Every hold, promise, dispute and contact change is audited.

**Not checked:** a penetration test.

## Performance Review
- **Rules:** `evaluateInvoices` runs a fixed 7 queries for any number of invoices, with no per-invoice loops.
- **Audit writes:** per-client audit writes are one statement.
- **History:** looked up by business and invoice (indexed).
- **Imports:** the 1,000-row import test still passes under 10 s.

## Responsive Validation
- **Invoice page:** single column on phones; the invoice table scrolls inside its own box.
- **Tests:** component and accessibility tests pass.
- **Not yet checked:** the live page at 375 px, after deploy (see below).

## UI/UX Comparison
- **Style:** approved tokens and components (D16).
- **Status:** always shown as text plus colour.
- **Actions:** each one opens one small form, says what it will do, and confirms the result.

## Forecasted Testing
- **Exercised:** midnight time zones (UTC+14 vs UTC−11), weekends, a payment and a bounce in one file, a backdated claim, an ended hold, a client with no invoices.
- **Deferred:** the daily job (M6) for review dates; sending (M5) for gate G10 in real use.

## Code Quality Review
- **Rules:** a pure module with full tests.
- **Leftovers:** no TODOs or debug code.
- **Known leftover:** the unused column `businesses.payments_confirmed_at` (I-3-05, P4).

## Documentation Review
- **Updated:**
  - `implementation-report.md`, `test.md`, `issues.md` and `milestone.md`;
  - `decisions.md` (D29–D33);
  - `requirements-traceability.md`;
  - this report.
- **Deviation recorded:** status is computed in code, not by database views.

## Unauthorized Assumptions
D29–D33 are built as recommended and sent to Razeen:
- **D29:** what fresh payment data means;
- **D30:** "Needs you today" computed live;
- **D31:** dispute reasons and how disputes are resolved;
- **D32:** how a claim ends;
- **D33:** hold precedence against promises.

## Issues Identified
Findings V3-01 to V3-14 (independent review):
- **P1:**
  - V3-01: an opted-out person could be re-added as a "new" contact.
- **P2:**
  - V3-02: bounced payments didn't undo a kept promise or a closed claim;
  - V3-03: an ended hold blocked a new one;
  - V3-04: the dashboard showed "nothing to do" on an error;
  - V3-05: no client-level audit, and one write per invoice.
- **P3:** V3-06 to V3-12, V3-14.
- **P4:** V3-13.

## Issues Fixed
V3-01 to V3-08 and V3-10 to V3-14, each with a regression test ("Milestone 3 audit fixes" in `m3-rules.test.ts` and `m3.test.ts`).

## Remaining Issues
- **V3-09:** hold-versus-promise precedence. **Approved by Razeen (D33):** as built.
- **D29–D33:** approved by Razeen on 2026-11-23.
- **I-3-05 (P4):** drop the unused column in a later migration.
- **Deploy:** merge to `main`, deploy, then a live check.

## Risk Assessment
- **R-02 (wrong reminder):** strongly reduced. The gate is proven against the reference, and the hard stops are enforced in code and in the database.
- **Remaining risk:** sending is not built yet, so the final re-check at send (M5) still has to call the same gate.

## Requirement Traceability Status
FR-06 to FR-10 and FR-18 are PASS in `requirements-traceability.md`.

## Live deploy check (2026-11-23, after merge to `main`)
- **API:** new routes answer 401 without sign-in; `/health` is OK.
- **Web:** the new bundle is live.
- **Signed in:** using Nasreen's existing session in the app's browser, pages viewed only and nothing changed. No console errors anywhere.
  - **Invoices:** all 21 show the computed status and next step, matching the rules. For example:
    - NC-1012 "On hold: reopened, needs review";
    - NC-1020 "Add a billing contact email";
    - NC-1010 "Paid: overpaid, needs review";
    - NC-1003 "Due today".
  - **Invoice page (NC-1006):** reason, next step, actions and history load; no sideways scroll at 375 px.
  - **Dashboard:** "Needs you today" shows 11 (8 ready to chase, 1 missing email, 1 bounced cheque, 1 overpaid), which is correct.

## Final Green-Gate Status
🟢 **MILESTONE VERIFIED: SAFE TO PROCEED**

**What passed (Prompt 2, section 20):**
- **Requirements:** FR-06 to FR-10 and FR-18 are implemented, and milestone AC1–AC5 pass. The rules match the reference on 20/20 fixtures.
- **Findings:** no P0. The P1 (V3-01) and every P2 are fixed with tests. V3-09 was decided by Razeen (D33).
- **Tests:** API 248/248, web 10/10, Python checks, type-checks and builds.
- **Security and data integrity:** hard stops enforced in code and in the database; tenant isolation with logged 404s; full audit trail.
- **Approvals:** D29–D33 approved by Razeen, so no unapproved assumption is left open.
- **Live:** deployed and verified. Test and demo databases are identical (0100–1100).

**Recorded follow-ups (not defects; none blocks Milestone 4):**

| Item | Note |
|---|---|
| I-3-05 unused column `businesses.payments_confirmed_at` | Drop in a later migration |
| The daily job for review dates | Milestone 6 (D30) |
| The send-time re-check calls the same gate | Milestone 5 |

## Permission to Proceed
🟢 **SAFE TO PROCEED TO MILESTONE 4.**
