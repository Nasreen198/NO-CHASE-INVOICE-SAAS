# Milestone 6: Replies, scheduling, audit and dashboard (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M6-T01 | FR-17 | Record a promise from a reply | Sent reminder | Record 'promise 25 Nov, half' | Promise created; invoice held to date + grace | Promise recorded (date + amount); hold/dispute/opt-out/task for the other kinds | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T02 | FR-19 | Job drafts only | Ready invoices | Run job | Drafts created; 0 deliveries | Drafts for every ready client except the escalated one; 0 provider calls, 0 deliveries | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T03 | FR-19 | Job idempotent | Job already ran today | Run again | No new drafts or alerts | Second run: 0 drafted, 0 escalated; reminder and task counts unchanged | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T04 | FR-19 | Escalation after 3 | 3 sent, no reply | Run job | followup_task created; no 4th draft | needs_person task created; 0 open reminders for that client | PASS | `apps/api/test/m6.test.ts` (threshold also follows Settings) | — |
| M6-T05 | REQ-OPS-002 | Run daily job now | Admin; Member | Press button | Admin: job runs, summary shown; Member: 403 | Admin 200 with summary; Member 403; Viewer 403 | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T06 | FR-20 | Audit completeness | Run S1–S4 | Read audit | Every step present, in order, append-only | Events newest first, actor shown, filters work (API). Full S1–S4 walk-through not run | PASS (API) | `apps/api/test/m6.test.ts` | — |
| M6-T07 | FR-20 | Audit immutability | Authenticated user | UPDATE/DELETE audit_events | Denied | UPDATE/DELETE on audit_events: permission denied | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T08 | FR-21 | Dashboard totals | INR + USD invoices | Open dashboard | Totals per currency only | USD and INR returned as separate rows; INR total exact | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T09 | NFR-PERF | Dashboard speed | 1,000 invoices, warm | Load | ≤ 2 s | Deployed test function, 1,000 invoices: 0.25–0.65 s per dashboard request | PASS | `test-edge/load.ts`; local guard `m6-perf.test.ts` | — |
| M6-T10 | FR-21 | Empty state | New business | Open dashboard | Onboarding prompt | New business: activity all 0, no tasks, no daily run, 0 invoices; dashboard shows the import prompt | PASS | `apps/api/test/m6.test.ts`; `a11y.test.tsx` | — |
| M6-T11 | NFR-LOG | Job summary | Job run | Read logs/dashboard | evaluated / drafted / blocked / failed counts | job_runs row with evaluated/drafted/escalated/skipped/failed; shown on the dashboard | PASS | `apps/api/test/m6.test.ts` | — |
| M6-T12 | E2E | Worked example | Fixtures | Playwright S1–S4 | All steps pass at 1440 px and 375 px | Built and run in Milestone 7 as M7-T18: `apps/web/e2e/s1-s4.spec.ts` in Microsoft Edge, 2/2 at 1440 px and 375 px; re-run in the M8–M10 audits (browser 2/2) | PASS | M7 `validation-report.md` (M6-T12 / M7-T18); M8–M10 `validation-report.md` | Not run at the M6 gate (no Playwright suite then; screens checked by eye). Record updated 2026-12-04 |
| M6-T13 | Regression | M1–M5 suites + Python checks | — | Run all | All pass | API 410/410, web 13/13, Python 272/272 | PASS | validation-report.md | — |
