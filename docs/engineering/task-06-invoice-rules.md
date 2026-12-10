# Task 6: invoice intake, statuses and payment ledger

- **Developer:** Nasreen Banu A · **Approver:** Razeen Shaheed
- **Phase:** Build (Task 6 of 10)
- **Written:** 2026-12-08

## How to read this document

Invoice intake, statuses and the payment ledger were built earlier:
- **Milestone 2:** CSV import with preview, and payments.
- **Milestone 3:** the rules engine (statuses, holds, the chase gate).
- **Milestone 9:** invoice entry and void.

This document maps each Task 6 requirement to the code that meets it, sets out the rules, and records the checks run **today, 2026-12-08**. It changes no product code and no approved decision. Today's additions are new files only:
- `fixtures/task-06/01-invoices-26-rows-with-errors.csv`: 20 good invoices plus 6 bad rows;
- `fixtures/task-06/02-invoices-20-fixed.csv`: the same 20 invoices with the bad rows removed;
- `apps/api/test/task06.test.ts`: 36 financial-domain tests;
- this document.

## 1. Scope map

| Task 6 requirement | Where it is | Status |
|---|---|---|
| CSV import with preview | `POST /imports/invoices` (preview), `POST /imports/:id/commit`; **Import** page (`apps/web/src/pages/Import.tsx`) | Built (M2) |
| Validations | `planInvoiceImport` in `apps/api/src/imports.ts`: required columns, currency, amount, dates, terms, email, status | Built (M2) |
| Duplicates | A repeated number in one file is an error; a number already in NoChase is "unchanged" or a "change", never a second invoice; a repeated payment (same amount, date and reference) is refused | Built (M2) |
| Detailed status report | The preview lists every new invoice, change, new client, error (row, column, reason) and warning, with totals | Built (M2) |
| Invoices with issue and due dates, currency, amount, outstanding balance | `invoices` + the `invoice_balances` view; **Invoices** list, **Invoice detail**, **New invoice** pages | Built (M1, M9) |
| Manual payment registration, partial payments | `POST /invoices/:id/payments` (payment, credit note, reversal); the payment form on **Invoice detail** | Built (M2) |
| Paid / overdue / disputed / void states | Lifecycle `draft / open / settled / void` in the database; the shown status comes from `evaluate()` in `apps/api/src/rules.ts` | Built (M2, M3) |
| Overdue computed from balance and due date | `position()` and `evaluate()` in `rules.ts`; nobody types "overdue" | Built (M3) |
| Block or warn on overpayments | Warned, and a review task is created (§5.3) | Built (M2) |
| Block changes to void invoices | Payments on a void invoice are refused; a void invoice made in NoChase can't be edited (§6) | Built (M2, M9) |
| Archive instead of deleting audited records | An issued invoice can't be deleted; it is voided and kept. Payments are corrected by a reversal entry, never deleted. See §6 and open item 1 | Built (see note) |
| At least 15 tests (state transitions, dates, money) | `apps/api/test/task06.test.ts`: 36 tests (**new today**) | Done |
| Paid / disputed / void excluded from reminder candidates | The chase gate G1 (not open) and G4 (disputed); `GET /priority` lists only invoices that pass it | Built (M3, M4) |

## 2. CSV import: preview, validation, duplicates

**Flow.**
1. Upload a file. The API reads it and makes a preview. **Nothing is saved to the invoices yet.**
2. The preview shows the counts (new invoices, changes, unchanged, new clients, errors, rejected rows, warnings) and lists each error by **row, column and reason**.
3. **Commit** is allowed only when there are **no errors** (decision D8, all or nothing). The commit checks everything again inside one transaction, so data that changed since the preview can't slip through.
4. A preview expires after 24 hours.

**Checks on each row:**
- `invoice_number`, `customer_name`, `currency` and `total` are required.
- The currency must be a supported ISO 4217 code.
- The amount is a plain number with at most the currency's decimals: 2 for USD, 0 for JPY, 3 for KWD. Symbols (₹), digit grouping ("1,00,000") and negative amounts are refused.
- Dates must be `YYYY-MM-DD`, and the due date can't be before the issue date.
- `terms_days` is 0 to 365. If both a due date and terms are given, they must agree.
- An issued invoice needs a due date, or an issue date with terms.
- The status may be `open`, `draft` or `void`. "Paid" is never typed: payments settle an invoice.
- The email must be valid, and one client must have one contact email in the file.

**Duplicates:**
- the same number twice in one file is an error on the second row;
- an invoice number already in NoChase is shown as "unchanged" or as a "change" with the fields that differ. It never becomes a second invoice.

**Why all or nothing (D8):** half an import leaves the books in a state nobody chose. The user fixes the file and previews it again.

## 3. Invoices, balance and statuses

- **Stored:** issue date and due date (`date`), currency and its decimals (`currency_exponent`), and the total in minor units (`bigint`).
- **Outstanding balance**, from the `invoice_balances` view, always computed and never typed:
  `balance = total − payments + reversals − credit notes + credit reversals`
- **Lifecycle (stored):** `draft`, `open`, `settled`, `void`.
  - An issued invoice becomes `settled` exactly when its balance is ≤ 0, and `open` again if a reversal brings money back.
  - A reopened invoice gets a "reopened, needs review" hold.
- **Shown status (computed by `evaluate()`), in this order:**
  1. void
  2. draft
  3. paid / overpaid
  4. disputed
  5. on hold
  6. promised
  7. broken promise
  8. partially paid: overdue
  9. overdue (N days)
  10. partially paid
  11. due today
  12. sent: due on a date

## 4. Dates: overdue is computed

- **"Today"** is the business's own date in its time zone (`businessContext`), not the server's UTC date.
- **Position:** before the due date it is *not due*; on the due date it is *due today*, which is not yet overdue; after the due date it is *overdue*, with days late = today − due date in calendar days.
- **Overdue needs both** a past due date **and** money still owed. A paid invoice with a past due date is *paid*, not overdue. There is no "overdue" field anyone can set.
- **Terms:** due date = issue date + terms days, worked out in whole days across month and year ends.

## 5. Payments ledger

### 5.1 Recording a payment
`POST /invoices/:id/payments` with `amount`, `currency`, `paid_on`, and optionally `kind` and `reference`. Admin and member only; a viewer gets 403. The kind is `payment`, `credit_note`, `reversal` or `credit_reversal`.

It is refused when:
- the currency is not the invoice's;
- the amount has too many decimals or isn't a plain positive number;
- the invoice is a draft or void;
- the same amount, date and reference is already recorded (a duplicate);
- a reversal is larger than the money received.

### 5.2 Partial and full payments
Each payment is a new row. The balance is recomputed from all rows, so a partial payment lowers it, and the last payment brings it to exactly 0 and settles the invoice. A payment is never edited: a mistake is corrected with a reversal entry, so the history stays.

### 5.3 Overpayments: warned, not blocked
An overpayment is accepted with the warning "*N* will be overpaid by *amount*: needs review". The invoice is settled with a negative balance, shown as **"Paid: overpaid, needs review"**, and an `overpaid_review` task is created.

Why warn and not block: the money really arrived, and refusing to record it would make the books wrong. A person decides whether to refund it or keep it as a credit.

## 6. Void invoices and audited records

- **Void invoices** take no payments. A void invoice made in NoChase can't be edited (a database trigger keeps its content). Voiding is refused while payments or credit notes are recorded on the invoice.
- **No delete for issued invoices.** `DELETE /invoices/:id` only discards a **draft** made in NoChase. An issued invoice is voided and kept, with its history.
- **Payments have no edit or delete route;** a correction is a reversal.
- **The audit log is append-only:** the API can insert but not update or delete (tested in M1).

## 7. Reminder candidates

The reminder candidate list is `GET /priority` (the **Priority** page). It lists only invoices that pass the chase gate in `rules.ts`, in this order (the first failure is the reason shown):

| Gate | Excludes |
|---|---|
| G11 | another business's invoice |
| **G1** | anything not `open`: **paid** (settled, including overpaid), **void**, draft |
| G2 | nothing owed |
| G3 | not overdue yet |
| **G4** | **disputed** |
| G5 to G10 | holds, promises, "client says paid", no contact email or opted out, stale payment data, a reminder sent too recently |

The same gate is used again when a draft is made and again right before sending, so a payment or dispute that arrives in between still stops the reminder.

## 8. Money precision

- **Storage:** amounts are whole minor units (`bigint`). Typed amounts are parsed as text into integers (`parseAmount`), so floating point is never used.
- **Line totals:** quantity in thousandths × unit price, rounded half-up once per line. Tax is rounded once, on the subtotal.
- **Currencies are never mixed:** a payment must be in the invoice's currency, and totals are kept per currency.

## 9. How to try it in the app (test project)

1. **Import** page → upload `fixtures/task-06/01-invoices-26-rows-with-errors.csv`. The preview shows 20 new invoices, 19 new clients and 6 rejected rows, each with its reason. **Commit** is disabled.
2. Upload `fixtures/task-06/02-invoices-20-fixed.csv` → **Commit**. 20 invoices are created.
3. Open **T6-002**, add a payment of 1000.00 USD. The balance goes from 4,000.00 to 3,000.00, and the status is "Partially paid: overdue".
4. Open **T6-001**, add 500.00, then 700.00. The balance is 0.00, and the status is Paid.
5. Mark **T6-003** disputed, then open **Priority**. T6-001, T6-003 and T6-004 are not listed.

## 10. Verification run today (2026-12-08)

All runs used the **test** project. Caveat: this checkout also holds uncommitted Phase A changes from another work session, including `imports.ts` and `routes-m2.ts`, and the tests ran with them in place.

### 10.1 Task 6 tests

```
cd apps/api
npx vitest run test/task06.test.ts --reporter=verbose
```

**Result:** `Tests  36 passed (36)`, Duration 116.12s.
- **20 pure tests** (T6-U01 to U20): dates, state transitions and money precision.
- **16 tests through the API** (T6-A01 to A16): import, payments, void and delete protection, and reminder candidates.

The 6 rows flagged in the 26-row file (from the test output):

```
7 invoice_number: Duplicate invoice_number in this file (also on row 6)
13 total: USD allows at most 2 decimal places, e.g. 150000.00
14 due_date: due_date is before issue_date
20 currency: Currency not supported
21 issue_date: Use a date like 2026-11-23 (YYYY-MM-DD)
22 total: Use digits and a dot, e.g. 150000.00
```

The reminder candidates after the payments and the dispute:

```
T6-002, T6-005, T6-008, T6-009, T6-010, T6-012, T6-013, T6-016, T6-017, T6-018, T6-019, T6-020
```

These leave out T6-001 and T6-015 (paid), T6-006 (overpaid), T6-003 (disputed), T6-004 (void), T6-011 (draft), and T6-007 and T6-014 (not due).

### 10.2 Existing import, payment, rules and invoice tests

```
cd apps/api
npx vitest run test/m2-unit.test.ts test/m3-rules.test.ts test/demo-fixtures.test.ts test/m2.test.ts test/m9.test.ts
```

**Result:** `Test Files  5 passed (5)`, `Tests  135 passed (135)`, Duration 426.01s.

## 11. Open items

1. **There is no invoice "archive" state.** An issued invoice is voided and kept, never deleted. Archiving a client is planned in the gap report (Phase C). Whether invoices also need an archive flag, separate from void, is a product decision for the founder.
2. **Overpayments are warned, not blocked** (§5.3). Confirm with the founder that this stays.
3. **Partial imports are not allowed** (D8, all or nothing). Importing only the valid rows would need a founder decision.
