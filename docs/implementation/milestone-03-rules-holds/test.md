# Milestone 3: Rules engine and holds (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M3-T01 | REQ-DATA-001 | Fixture parity | 20 fixtures imported | Evaluate all as of 2026-11-20 | 20/20 match expected_display_status and block reason | 20/20 match display status, chase result and block reason | PASS | m3-rules.test.ts M3-T01 | — |
| M3-T02 | FR-06 | Due-date boundary | inv-003 | Evaluate on due date and due + 1 | Not overdue, then overdue | Due today on the due date; Overdue (1 day) the day after | PASS | m3-rules.test.ts | — |
| M3-T03 | FR-09 | Promise grace boundary | inv-004 with a promise for 2026-11-25 (FR-09 AC1 dates; inv-015 checked in M3-T01) | Evaluate on promise + 3 and + 4 | Held, then broken promise | Held through promise + 3; Broken promise on + 4 | PASS | m3-rules.test.ts | — |
| M3-T04 | FR-18 | Dispute hard stop | Open dispute | Run gate | Blocked 'Disputed'; no override route exists | Blocked 'Disputed'; no API or browser path changes a dispute except resolve | PASS | m3.test.ts M3-T04 | — |
| M3-T05 | FR-18 | Opt-out hard stop | Contact opted out | Run gate | Blocked; requires billing contact change by Admin | Blocked; opt-out can't be undone (API 400, database trigger); Admin assigns another contact | PASS | m3.test.ts M3-T05 | — |
| M3-T06 | FR-10 | Claimed paid hold | Claim recorded | Run gate before check date | Blocked 'Client says paid' | Blocked 'Client says paid: checking'; release refused before check date | PASS | m3.test.ts | — |
| M3-T07 | FR-10 | Claim verified by payment | Claim + full payment imported | Evaluate | Settled; claim closed as verified (AT-F1-01) | Settled; claim released 'Verified: payment recorded' | PASS | m3.test.ts M3-T07 | — |
| M3-T08 | FR-06 | Stale payment data | Last payments import 4 days ago | Run gate | Blocked 'Payment data stale' (AC-06) | Blocked 'Payment data stale' (no data / older than 3 days) | PASS | m3-rules + m3.test.ts | — |
| M3-T09 | FR-06 | Tenant check first | t-01 user, t-02 invoice | Run gate | 'Wrong tenant' before any other rule | 'Wrong tenant' first, even on a disputed invoice; API gives 404 + security event | PASS | m3-rules + m3.test.ts | — |
| M3-T10 | FR-07 | Reason text | Each fixture | Read reason | Non-empty plain-language reason and next step | Non-empty reason and next step for all 20; 'No reason recorded' when nothing is recorded | PASS | m3-rules.test.ts | — |
| M3-T11 | FR-06 | Time zone 'today' | Business in UTC+10 vs UTC−5 | Evaluate near midnight | Today follows the business time zone | Pacific/Kiritimati date > Pacific/Pago_Pago date at the same moment | PASS | m3.test.ts M3-T11 | — |
| M3-T12 | Regression | M1–M2 suites + Python checks | — | Run all | All pass | API 235/235, web 10/10, checks pass | PASS | full vitest run 2026-11-23 | — |
