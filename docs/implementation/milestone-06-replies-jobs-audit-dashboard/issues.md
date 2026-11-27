# Milestone 6: Replies, scheduling, audit and dashboard (issues.md)

Full list and fixes: `validation-report.md` ("Issues Identified"). Open items only:

| ID | Type | Item | Severity | Status |
|---|---|---|---|---|
| I-6-01 | Decision | D12 (reply capture): replies go to the business mailbox, are read there ("Open in Gmail", D43) and recorded in NoChase | — | Built as decided |
| I-6-02 | Risk | R-11 (sleep mid-job): a daily check that stops is retried by the queue (3 attempts), then recorded in job_failures and shown on the staff screen | — | Mitigated |
| D48 | Decision | Team invites: "keep both options" (direct add + invite to accept). Invite not built; reading to confirm | P3 | Open |
| V6-08-R | Defect (found at rollout) | Daily check hit the Edge CPU limit (546) at 1,000 invoices | P2 | **Fixed:** batches of 10 clients (migration 2100); verified on the deployed test function |
| M6-T12 | Test | End-to-end browser test (Playwright) S1–S4 not built | P3 | Open (M7) |
| W6-17 | Accessibility | Focus doesn't return to the opening button when a form closes | P4 | Open |
| W6-23 | UX | "Open in Gmail" opens the first Google account signed in (u/0) | P4 | Open |
| W6-33 | Compatibility | Safari parsing of timestamps with 6 decimal places not checked | P4 | Open |
| PRE-1 | Code | `Promise.all` on one connection in M3 code (pg deprecation warning) | P4 | Open (before a pg upgrade) |
