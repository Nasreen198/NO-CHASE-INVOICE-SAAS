# Milestone 5: Approval, final re-check and email sending (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M5-T01 | FR-14 | Approve stores hash | Draft with no warnings | Approve | Approval row with content hash and expiry | — | NOT RUN | — | — |
| M5-T02 | FR-14 | Edit invalidates | Approved draft | PATCH text | Approval invalidated; status draft | — | NOT RUN | — | — |
| M5-T03 | FR-15 | Payment after approval | Approved; then full payment imported | Send | 0 emails; Blocked 'Settled' | — | NOT RUN | — | — |
| M5-T04 | FR-15 | Dispute after approval | Approved; dispute opened | Send | 0 emails; Blocked 'Disputed' | — | NOT RUN | — | — |
| M5-T05 | FR-15 | Balance changed | Approved; partial payment | Send | Draft regenerated; re-approval required | — | NOT RUN | — | — |
| M5-T06 | FR-16 | Happy path (fake provider) | Approved; kill switch on | Send | 1 delivery row; status Sent | — | NOT RUN | — | — |
| M5-T07 | FR-16 | Replay | Same request twice | Send twice | Provider called once | — | NOT RUN | — | — |
| M5-T08 | REQ-SAFE-001 | Allowlist | Recipient ap@realclient.in | Send | Blocked 'Live sending not enabled' (AT-F9-02) | — | NOT RUN | — | — |
| M5-T09 | FR-22 | Kill switch off | Approved | Send | 0 sends; stays queued | — | NOT RUN | — | — |
| M5-T10 | FR-16 | Daily limit | Counter at 100 | Send | 'Waiting for quota' | — | NOT RUN | — | — |
| M5-T11 | FR-16 | Provider error / timeout | Fake returns 500 / hangs 10 s | Send | failed; no auto-retry; retry re-runs re-check | — | NOT RUN | — | — |
| M5-T12 | FR-16 | Real smoke test | Resend key; account inbox | Send one approved reminder | Exactly 1 email received (evidence: inbox screenshot) | — | NOT RUN | — | — |
| M5-T13 | FR-14 | Concurrent approval | Two users approve at once | Approve twice | One active approval | — | NOT RUN | — | — |
| M5-T14 | Regression | M1–M4 suites + Python checks | — | Run all | All pass | — | NOT RUN | — | — |
