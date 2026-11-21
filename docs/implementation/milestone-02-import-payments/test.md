# Milestone 2: Import and payments (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M2-T01 | FR-02 | Import the 20 fixtures | Business t-01 and t-02 users | Upload CSV; commit | 20 invoices across both tenants (each user sees only their own) | — | NOT RUN | — | — |
| M2-T02 | FR-03 | Missing required field | CSV with empty invoice_number | Preview | Error row/column; Commit disabled | — | NOT RUN | — | — |
| M2-T03 | FR-03 | Bad amount formats | `1,00,000`, `₹500`, `-5`, `US$` | Preview | Each rejected with a clear message | — | NOT RUN | — | — |
| M2-T04 | FR-03, D7 | Exponent rules | USD 10.005; JPY 10.5; KWD 1.2345 | Preview | All three rejected; KWD 1.234 accepted | — | NOT RUN | — | — |
| M2-T05 | FR-03 | Formula injection | Cell `=HYPERLINK(...)` | Import and export | Stored as text; escaped on export | — | NOT RUN | — | — |
| M2-T06 | FR-03 | due ≥ issue; due vs terms | due < issue; due ≠ issue + terms | Preview | Rejected | — | NOT RUN | — | — |
| M2-T07 | FR-04 | Currency mismatch | INR invoice | Record EUR payment | Rejected | — | NOT RUN | — | — |
| M2-T08 | FR-05 | Partial payment balance | inv-007 | Import payments | Balance 300000 minor units | — | NOT RUN | — | — |
| M2-T09 | FR-05 | Credit and reversal | Invoice with credit and reversal rows | Compute balance | Matches reference_rules.balance | — | NOT RUN | — | — |
| M2-T10 | NFR-INTEG | Large amount | Amount beyond 2^53 minor units | Import; read via API | Exact decimal string returned | — | NOT RUN | — | — |
| M2-T11 | NFR-PERF | Import speed | 1,000-row synthetic CSV | Preview + commit | ≤ 10 s | — | NOT RUN | — | — |
| M2-T12 | Regression | M1 suite + Python checks | — | Run all | All pass | — | NOT RUN | — | — |
