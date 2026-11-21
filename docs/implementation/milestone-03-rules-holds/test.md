# Milestone 3: Rules engine and holds (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M3-T01 | REQ-DATA-001 | Fixture parity | 20 fixtures imported | Evaluate all as of 2026-11-20 | 20/20 match expected_display_status and block reason | — | NOT RUN | — | — |
| M3-T02 | FR-06 | Due-date boundary | inv-003 | Evaluate on due date and due + 1 | Not overdue, then overdue | — | NOT RUN | — | — |
| M3-T03 | FR-09 | Promise grace boundary | inv-015 | Evaluate on promise + 3 and + 4 | Held, then broken promise | — | NOT RUN | — | — |
| M3-T04 | FR-18 | Dispute hard stop | Open dispute | Run gate | Blocked 'Disputed'; no override route exists | — | NOT RUN | — | — |
| M3-T05 | FR-18 | Opt-out hard stop | Contact opted out | Run gate | Blocked; requires billing contact change by Admin | — | NOT RUN | — | — |
| M3-T06 | FR-10 | Claimed paid hold | Claim recorded | Run gate before check date | Blocked 'Client says paid' | — | NOT RUN | — | — |
| M3-T07 | FR-10 | Claim verified by payment | Claim + full payment imported | Evaluate | Settled; claim closed as verified (AT-F1-01) | — | NOT RUN | — | — |
| M3-T08 | FR-06 | Stale payment data | Last payments import 4 days ago | Run gate | Blocked 'Payment data stale' (AC-06) | — | NOT RUN | — | — |
| M3-T09 | FR-06 | Tenant check first | t-01 user, t-02 invoice | Run gate | 'Wrong tenant' before any other rule | — | NOT RUN | — | — |
| M3-T10 | FR-07 | Reason text | Each fixture | Read reason | Non-empty plain-language reason and next step | — | NOT RUN | — | — |
| M3-T11 | FR-06 | Time zone 'today' | Business in UTC+10 vs UTC−5 | Evaluate near midnight | Today follows the business time zone | — | NOT RUN | — | — |
| M3-T12 | Regression | M1–M2 suites + Python checks | — | Run all | All pass | — | NOT RUN | — | — |
