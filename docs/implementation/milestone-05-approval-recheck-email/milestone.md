# Milestone 5: Approval, final re-check and email sending (milestone.md)

- **Status:** Planned, not started. Starts only after the previous Green Gate is 🟢 (or 🟡) and the dependencies below are met.

## Goal
A person approves the exact content; the final re-check runs just before sending; one approval sends exactly one email to the test inbox, and every failed check sends nothing.

## Requirements
FR-14, FR-15 (F4), FR-16 (email), NFR-DELIV, REQ-SAFE-001, REQ-SEC-002 (Resend events)

## Dependencies
M4 🟢; D1 sign-off, D2, D4, D10; AS-08, AS-12.

## Scope
- **In:** Approval queue (Approve / Revise / Not now), content hash, expiry, invalidation; final re-check (gate + balance + recipient + kill switch + allowlist + daily limit); Resend provider with idempotency key; deliveries table; failure handling; bulk approve for no-warning drafts.
- **Out:** WhatsApp (on hold, CHG-11); inbound email (removed, CHG-02).

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Approval screen (To:, facts used, why now, warnings); status chips Sent / Blocked / Failed / Waiting for quota. |
| Backend | POST /reminders/:id/approve; POST /reminders/:id/send; EmailProvider (Resend + fake); allowlist; daily-limit counter. |
| Database | approvals (unique active per reminder), deliveries (unique idempotency_key). |
| Integrations | Resend (account inbox + simulation addresses only). |
| Security | Allowlist enforced in backend; kill switch; idempotency; webhook signature verification for delivery events (if enabled). |

## API routes
POST /reminders/:id/approve; POST /reminders/:id/send

## Assets required
AS-08, AS-12 (see `../assets.md`)

## Acceptance criteria
1. One approval → exactly one email in the test inbox (US-11, AC-01, AT-SND-01).
2. Any edit invalidates the approval (US-12).
3. Payment / dispute / opt-out after approval → 0 emails, status Blocked with reason (US-13, AC-04, AC-05, AC-10).
4. Replaying the send → no second email (AT-SND-01).
5. Kill switch off or recipient outside the allowlist → 0 sends.
6. Daily limit reached → 'Waiting for quota' (AT-SND-03).

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-02, R-04, R-06, R-18. (see `../risk-register.md`)

## Open questions
D10 (test recipients). D4 (expiry).

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
