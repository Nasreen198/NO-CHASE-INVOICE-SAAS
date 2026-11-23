# Milestone 6: Replies, scheduling, audit and dashboard (milestone.md)

- **Status:** Planned, not started. Starts only after the previous Green Gate is 🟢 (or 🟡) and the dependencies below are met.

## Goal
Replies are recorded, the daily job keeps everything moving without ever sending, escalation happens after 3 unanswered reminders, every action is audited, and the dashboard matches the approved design.

## Requirements
(Added 2026-11-23, decision D18: FR-01 team management: Admin "Team" page to add dashboard-created users to the business and change roles; last Admin cannot be removed; one business per user.)

FR-17 (manual), FR-19, FR-20, FR-21, REQ-OPS-002, NFR-LOG, NFR-PERF (dashboard)

## Dependencies
M3 and M5 🟢; D12 (reply capture).

## Scope
- **In:** Reply categories form (paid, more time, promise, dispute, missing PO, opt-out, question, other); pg-boss daily schedule + 'Run daily job now'; next action +7 days; followup_tasks after 3 reminders; audit log view and export; dashboard cards from the mockup; Needs you today.
- **Out:** AI reply suggestion (M7); WhatsApp (on hold, CHG-11).

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Record a reply; Needs you today; dashboard (cards per §8.1 mapping); follow-up schedule list; audit log; settled view. |
| Backend | POST /responses; pg-boss daily job (per business, idempotent, drafts only); POST /jobs/daily/run (Admin); GET /audit (+ CSV export). |
| Database | customer_responses, followup_tasks, audit_events (append-only grants), job summaries. |
| Integrations | pg-boss (inside the API). |
| Security | Audit table has no update/delete grants; job uses service role with explicit business_id. |

## API routes
POST /responses; POST /jobs/daily/run; GET /audit; GET /priority

## Assets required
— (see `../assets.md`)

## Acceptance criteria
1. The daily job creates drafts only: 0 sends (AT-JOB-01); running twice creates no duplicates.
2. After 3 sent reminders with no reply or payment, a 'Needs a person' task is created, not a 4th draft (AT-ESC-01, AC-14).
3. Every action in flows S1–S4 appears in the audit log in order (AT-AU group).
4. Dashboard ≤ 2 s at 1,000 invoices (warm); totals never summed across currencies.
5. The dashboard matches the approved design at 1440 px and 375 px.

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-11 (sleep mid-job). (see `../risk-register.md`)

## Open questions
D12 confirmation.

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
