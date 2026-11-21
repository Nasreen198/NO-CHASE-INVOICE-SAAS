# Milestone 6: Replies, scheduling, audit and dashboard (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M6-T01 | FR-17 | Record a promise from a reply | Sent reminder | Record 'promise 25 Nov, half' | Promise created; invoice held to date + grace | — | NOT RUN | — | — |
| M6-T02 | FR-19 | Job drafts only | Ready invoices | Run job | Drafts created; 0 deliveries | — | NOT RUN | — | — |
| M6-T03 | FR-19 | Job idempotent | Job already ran today | Run again | No new drafts or alerts | — | NOT RUN | — | — |
| M6-T04 | FR-19 | Escalation after 3 | 3 sent, no reply | Run job | followup_task created; no 4th draft | — | NOT RUN | — | — |
| M6-T05 | REQ-OPS-002 | Run daily job now | Admin; Member | Press button | Admin: job runs, summary shown; Member: 403 | — | NOT RUN | — | — |
| M6-T06 | FR-20 | Audit completeness | Run S1–S4 | Read audit | Every step present, in order, append-only | — | NOT RUN | — | — |
| M6-T07 | FR-20 | Audit immutability | Authenticated user | UPDATE/DELETE audit_events | Denied | — | NOT RUN | — | — |
| M6-T08 | FR-21 | Dashboard totals | INR + USD invoices | Open dashboard | Totals per currency only | — | NOT RUN | — | — |
| M6-T09 | NFR-PERF | Dashboard speed | 1,000 invoices, warm | Load | ≤ 2 s | — | NOT RUN | — | — |
| M6-T10 | FR-21 | Empty state | New business | Open dashboard | Onboarding prompt | — | NOT RUN | — | — |
| M6-T11 | NFR-LOG | Job summary | Job run | Read logs/dashboard | evaluated / drafted / blocked / failed counts | — | NOT RUN | — | — |
| M6-T12 | E2E | Worked example | Fixtures | Playwright S1–S4 | All steps pass at 1440 px and 375 px | — | NOT RUN | — | — |
| M6-T13 | Regression | M1–M5 suites + Python checks | — | Run all | All pass | — | NOT RUN | — | — |
