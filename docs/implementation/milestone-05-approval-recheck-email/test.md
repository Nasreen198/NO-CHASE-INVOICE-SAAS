# Milestone 5: Approval, final re-check and email sending (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M5-T01 | FR-14 | Approve stores hash | Draft with no warnings | Approve | Approval row with content hash and expiry | Approval row, hash and 48 h expiry; viewer 403; Admin-only setting: member 403 | PASS | m5.test.ts | — |
| M5-T02 | FR-14 | Edit invalidates | Approved draft | PATCH text | Approval invalidated; status draft | Edit after approval → draft; approval voided ('Edited after approval') | PASS | m5.test.ts | — |
| M5-T03 | FR-15 | Payment after approval | Approved; then full payment imported | Send | 0 emails; Blocked 'Settled' | Blocked 'Settled (SETTLED-1)'; 0 emails | PASS | m5.test.ts | — |
| M5-T04 | FR-15 | Dispute after approval | Approved; dispute opened | Send | 0 emails; Blocked 'Disputed' | Blocked 'Disputed (DISPUTE-1)'; 0 emails | PASS | m5.test.ts | — |
| M5-T05 | FR-15 | Balance changed | Approved; partial payment | Send | Draft regenerated; re-approval required | 409 facts_changed; old cancelled; new draft with 93.00; 0 emails | PASS | m5.test.ts | — |
| M5-T06 | FR-16 | Happy path (fake provider) | Approved; kill switch on | Send | 1 delivery row; status Sent | 1 email (fake), delivery 'sent', reminder_count 1, sent_at set | PASS | m5.test.ts | — |
| M5-T07 | FR-16 | Replay | Same request twice | Send twice | Provider called once | Two parallel replays: both 'sent', provider not called again, 1 delivery row | PASS | m5.test.ts | — |
| M5-T08 | REQ-SAFE-001 | Allowlist | Recipient ap@realclient.in | Send | Blocked 'Live sending not enabled' (AT-F9-02) | Blocked 'Live sending not enabled'; also live on the test project (recipient not the test inbox → blocked, 0 emails) | PASS | m5.test.ts; live 2026-11-26 19:26 UTC | — |
| M5-T09 | FR-22 | Kill switch off | Approved | Send | 0 sends; stays queued | Queued 'Sending is switched off'; 0 sends; switched on → sent | PASS | m5.test.ts | — |
| M5-T10 | FR-16 | Daily limit | Counter at 100 | Send | 'Waiting for quota' | Queued 'Waiting for quota'; 0 sends | PASS | m5.test.ts | — |
| M5-T11 | FR-16 | Provider error / timeout | Fake returns 500 / hangs 10 s | Send | failed; no auto-retry; retry re-runs re-check | Failed (500), no retry; a person's retry re-checks and sends once; same delivery row and key | PASS | m5.test.ts | — |
| M5-T12 | FR-16 | Real smoke test | Resend key; account inbox | Send one approved reminder | Exactly 1 email received (evidence: inbox screenshot) | Exactly 1 email in Nasreen's Gmail Inbox: 'Webverse Arena via NoChase <onboarding@resend.dev>', 'Payment reminder: NC-1006 (Webverse Arena)', €9,800.00 due 14 Aug 2026; Resend delivery id recorded | PASS | Deployed TEST function, 2026-11-26 19:29 UTC (00:59 IST); inbox screenshot shown by Nasreen 2026-11-27 | — |
| M5-T13 | FR-14 | Concurrent approval | Two users approve at once | Approve twice | One active approval | One active approval; the other request 409 | PASS | m5.test.ts | — |
| M5-T14 | Regression | M1–M4 suites + Python checks | — | Run all | All pass | API 378/378 (15 files), web 12/12, Python 272/272 | PASS | `validation-report.md` (Regression Testing, final run after all fixes) | Record updated 2026-12-04; an earlier run hit `ECONNRESET` from the free test database and the affected files re-ran clean |
