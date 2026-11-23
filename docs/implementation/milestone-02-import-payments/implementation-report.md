# Milestone 2: Import and payments (implementation-report.md)

- **Date:** 2026-11-23 · **Branch:** `milestone-02-import-payments`
- **Built by:** Claude (AI pair) with Nasreen Banu A · **Approver:** Razeen Shaheed
- **Started after:** Milestone 1 Green Gate 🟢 (2026-11-23)

## What was implemented
| Area | Result |
|---|---|
| Database | Migration `20261123000800_import_payments.sql`: a draft may have no due date (D22), all other invoices still need one; import batches keep a stored preview with a `previewed → committed` status; payments only on issued invoices (not draft or void), still in the invoice's currency and business; payments are a ledger (the API role can't edit or delete them, D26); two lookup indexes. Applied to the **test** project only so far |
| Money | `apps/api/src/money.ts`: decimal text → `bigint` minor units by the ISO exponent; no floats anywhere. Messages follow the PRD (`Invalid currency code`, `Currency not supported`, `Use digits and a dot, e.g. 150000.00`, `JPY has no decimal places`). Amounts travel as exact strings, so values beyond 2^53 stay exact |
| CSV | `apps/api/src/csv.ts`: strict RFC 4180 reader (quotes, embedded commas and new lines, BOM, CRLF, blank rows skipped), 5,000-row limit, and an export escaper that neutralises formulas (`=`, `+`, `-`, `@`, tab, CR) |
| Import (FR-02, FR-03) | `POST /imports/invoices` previews: new invoices, new clients, changes (field by field), unchanged rows, errors by row and column, and notes. `POST /imports/:id/commit` re-checks everything inside one transaction and writes customers, billing contacts, invoices and one audit event per invoice. **Commit is refused while any error exists (D8)**. A changed existing invoice needs a reason, which goes into the audit trail. Paid invoices are locked, and currency can't change. A batch commits once only |
| Payments (FR-04) | `POST /imports/payments` (preview, then the same commit) and `POST /invoices/:id/payments` (manual, records who entered it). Kinds: payment, credit note, reversal. Rejected: currency mismatch, unknown invoice, draft or void invoice, future date (in the business's time zone), duplicate (invoice + kind + amount + date + reference, D24), credit note above the balance, reversal above the payments recorded. Overpayment is accepted with a "needs review" note |
| Balances (FR-05) | Balance = total − payments − credits + reversals (database view). After every payment the invoice is **settled** at balance ≤ 0 and **open** otherwise. A settled invoice reopened by a reversal gets a "reopened, needs review" hold. The due date never changes |
| Invoice list | `GET /invoices` (search, status filter, paging; exact balances), `GET /invoices/:id` (now with balance and payments), `GET /invoices/export.csv` (formula-safe) |
| Web | **Invoices** page: table with total, received and balance, each in the invoice's own currency and decimals (never summed across currencies), status as text, "Overpaid: needs review", a record-payment form, and CSV export. **Import** page: invoices and payments tabs, template downloads, drag-and-drop, preview tabs (New / Changes / Errors / Notes), a reason box per change, and Commit disabled while errors exist or reasons are missing. "Invoices", "Payments" and "Import CSV" are now live in the menu; Viewers are sent to the invoice list |
| Tests | API: 20 unit tests (no database, now also in CI) and 35 database tests on the test project. Web: 4 new tests (money display; axe on the Invoices and Import pages) |

## Deviations from the plan (and why)
| Plan | What happened | Why | Approval |
|---|---|---|---|
| Dinero.js for money | Plain `bigint` arithmetic | Fewer dependencies; integers-only is simpler and fully tested | D25, Razeen to confirm |
| (no CSV library named) | Small hand-written RFC 4180 reader | Avoids a new dependency needing approval | D25, Razeen to confirm |
| Import columns as in FR-02 | Plus an optional `status` column (open, draft or void) | Needed so the 20 fixtures (one draft, one void) import as they are | D22, Razeen to confirm |
| D8 "Proposed" | Applied as the PRD states (commit only with 0 errors) | FR-03 and its AC5 already say so | D8, Razeen to confirm |

## Test results
| Test | Result | Evidence |
|---|---|---|
| M2-T01 / AC1: 20 fixtures | PASS: 19 invoices for t-01 and 1 for t-02, each tenant sees only its own, and every balance equals the reference rule | `m2.test.ts` "all 20 fixtures" |
| M2-T02 / FR-03 AC5 | PASS: row 3, column `invoice_number`; commit 409, and nothing is imported, not even the valid row | `m2.test.ts` |
| M2-T03 / AC3 | PASS: `1,00,000`, `₹500`, `-5` and `1,50,000` give "Use digits and a dot…"; `US$` gives "Invalid currency code"; `XAU` gives "Currency not supported" | unit + `m2.test.ts` |
| M2-T04 / AC3 | PASS: USD 10.005, USD 1.234, JPY 10.5 and KWD 1.2345 rejected; KWD 1.234 and JPY 1500 accepted and round-trip exactly | unit + `m2.test.ts` |
| M2-T05 | PASS: `=HYPERLINK(…)` is stored as text and exported as `'=HYPERLINK(…)` | `m2.test.ts` |
| M2-T06 / FR-03 AC4 | PASS: due before issue, and due ≠ issue + terms | unit + `m2.test.ts` |
| M2-T07 / AC4 | PASS: EUR on an INR invoice rejected (manual and CSV) | `m2.test.ts` |
| M2-T08 | PASS: inv-007 balance 300000 | `m2.test.ts` |
| M2-T09 | PASS: credit note above the balance rejected; reversal reopens the invoice with a review hold; balance matches | `m2.test.ts` |
| M2-T10 | PASS: IRR 100000000000000.00 gives `"10000000000000000"`; USD 2^53+1 is exact through the API and in the browser display | unit + `m2.test.ts` + `money.test.ts` |
| M2-T11 / AC5 | PASS: 1,000 rows (200 clients) previewed and committed in **7.0 s**, measured from the developer PC in India to the database in Ireland. Most of that is network round trips; the live API in Frankfurt is much closer | `m2.test.ts` |
| M2-T12 | PASS: the whole M1 suite still passes (one M1 test updated: the import route is now built, so a Member with an empty upload gets 400 instead of 501) | Full suite below |
| FR-02 AC1–AC3 | PASS: a 10-row file shows 10 rows and 0 errors; `150000.00` is stored as 15000000; 1 batch and 19 audit events for 19 invoices | `m2.test.ts` |
| FR-04 AC1–AC3 | PASS: currency mismatch; duplicate in the file and against recorded payments; manual payment records `recorded_by` and an audit event | `m2.test.ts` |
| FR-05 AC1–AC3 | PASS: $1,000 − $400 = $600; a further $600 settles it; the due date is unchanged | `m2.test.ts` |

**Full suite (2026-11-23):** API **157/157** (8 files: M1, audit, currency, D17, auth, db, M2 unit and M2 database) against the test project through the restricted login; web **9/9**; type-checks; production builds; Python checks (6 groups) and the currency drift check.

## Not done in this milestone (by plan)
- Status engine, holds rules, drafts and reminders (Milestone 3 onwards). "Overpaid: needs review" is shown in the list; acting on it is Milestone 3.
- Dashboard totals are still empty states (Milestone 6 per the plan).

## Remaining issues
- Migration 0800 is on the **test** project only. It goes to the demo project after the audit, before merging.
- Decisions D8 and D22–D26 are built as recommended and wait for Razeen's confirmation.
- I couldn't check the new pages in the local browser while signed in (reading the test login was blocked). The pages are covered by component and accessibility tests. A signed-in visual check is still open for the audit or for you.
