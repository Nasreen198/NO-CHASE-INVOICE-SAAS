# Milestone 2: Import and payments (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M2-T01 | FR-02 | Import the 20 fixtures | Business t-01 and t-02 users | Upload CSV; commit | 20 invoices across both tenants (each user sees only their own) | 19 (t-01) + 1 (t-02); isolated; balances = reference | PASS | m2.test.ts M2-T01 (D22: optional status column) | — |
| M2-T02 | FR-03 | Missing required field | CSV with empty invoice_number | Preview | Error row/column; Commit disabled | row 3 / invoice_number; commit 409; nothing imported | PASS | m2.test.ts M2-T02 | — |
| M2-T03 | FR-03 | Bad amount formats | `1,00,000`, `₹500`, `-5`, `US$` | Preview | Each rejected with a clear message | All rejected with the PRD messages | PASS | m2-unit + m2.test.ts M2-T03 | — |
| M2-T04 | FR-03, D7 | Exponent rules | USD 10.005; JPY 10.5; KWD 1.2345 | Preview | All three rejected; KWD 1.234 accepted | Rejected as expected; KWD 1.234 and JPY 1500 accepted | PASS | m2-unit + m2.test.ts M2-T04 | — |
| M2-T05 | FR-03 | Formula injection | Cell `=HYPERLINK(...)` | Import and export | Stored as text; escaped on export | Stored as text; exported as '=HYPERLINK(…) | PASS | m2-unit + m2.test.ts M2-T05 | — |
| M2-T06 | FR-03 | due ≥ issue; due vs terms | due < issue; due ≠ issue + terms | Preview | Rejected | Both rejected | PASS | m2-unit + m2.test.ts M2-T06 | — |
| M2-T07 | FR-04 | Currency mismatch | INR invoice | Record EUR payment | Rejected | Rejected (manual 400, CSV row error) | PASS | m2.test.ts M2-T07 | — |
| M2-T08 | FR-05 | Partial payment balance | inv-007 | Import payments | Balance 300000 minor units | 300000 | PASS | m2.test.ts M2-T08 | — |
| M2-T09 | FR-05 | Credit and reversal | Invoice with credit and reversal rows | Compute balance | Matches reference_rules.balance | Over-limit credit/reversal rejected; reversal reopens with review hold | PASS | m2.test.ts M2-T09 | — |
| M2-T10 | NFR-INTEG | Large amount | Amount beyond 2^53 minor units | Import; read via API | Exact decimal string returned | "10000000000000000" and 2^53+1 exact (API and browser) | PASS | m2-unit, m2.test.ts, money.test.ts | — |
| M2-T11 | NFR-PERF | Import speed | 1,000-row synthetic CSV | Preview + commit | ≤ 10 s | 7.0 s (India → Ireland) | PASS | m2.test.ts M2-T11 | — |
| M2-T12 | Regression | M1 suite + Python checks | — | Run all | All pass | API 157/157, web 9/9, checks pass | PASS | full vitest run 2026-11-23 | — |
