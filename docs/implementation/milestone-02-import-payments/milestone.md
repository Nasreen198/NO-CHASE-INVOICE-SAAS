# Milestone 2: Import and payments (milestone.md)

- **Status:** Built and audited 2026-11-23: 🟡 CONDITIONALLY VERIFIED (see validation-report.md). Merged to `main` and live-verified 2026-11-23.

## Goal
Invoices, customers, contacts and payments can be imported from CSV (and payments entered manually) with strict validation, and every invoice shows the exact balance in its own currency.

## Requirements
**Already in place (Milestone 1, V1-06):** `public.currencies` (ISO 4217, migration 0700) enforces invoice currency + exponent, payment currency and home currency. Import must read exponents from it (or the generated `currencies.ts`).

FR-02, FR-03, FR-04, FR-05 (F10), NFR-INTEG, NFR-PERF (import)

## Dependencies
M1 🟢; D7 (currencies), D8 (CSV commit rule).

## Scope
- **In:** CSV preview → commit (blocked while errors exist), template download, row/column error list, formula-injection escaping, payments CSV + manual payment/credit/reversal, balance calculation, currency exponent validation, import batches.
- **Out:** Status engine, holds, drafts (M3+). Tally/Zoho live sync (P2).

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Import page (drop zone, template, preview tabs New / Changes / Errors, Commit disabled with errors); payment form; invoice list with balance in its own currency (Intl). |
| Backend | POST /imports/invoices (preview), POST /imports/:id/commit, POST /imports/payments, POST /invoices/:id/payments; money parsing (decimal strings → bigint minor units by exponent) with Dinero.js; transactions for commit. |
| Database | import_batches; payments (kind payment/credit_note/reversal) with currency = invoice currency trigger; balance view (security_invoker). |
| Integrations | None. |
| Security | CSV content treated as data; size and row limits; formula-injection escaping on export. |

## API routes
POST /imports/invoices; POST /imports/:id/commit; POST /imports/payments; POST /invoices/:id/payments; GET /invoices

## Assets required
AS-06 (fixtures, existing) (see `../assets.md`)

## Acceptance criteria
1. All 20 fixtures import; balances equal total − payments − credits + reversals.
2. Every FR-03 rejection rule produces a row/column error and blocks the commit (D8).
3. JPY (0 decimals) and KWD (3 decimals) amounts round-trip exactly; `1.234` is rejected for USD; `1,00,000` and `₹500` are rejected.
4. A EUR payment on an INR invoice is rejected.
5. Import of 1,000 rows ≤ 10 s.

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-03 (balances). (see `../risk-register.md`)

## Open questions
D8 confirmation (block whole file).

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
