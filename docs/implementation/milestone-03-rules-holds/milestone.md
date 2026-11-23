# Milestone 3: Rules engine and holds (milestone.md)

- **Status:** Built and audited 2026-11-23: 🟢 VERIFIED (see validation-report.md). Merged to `main` and live-verified 2026-11-23.

## Goal
Every invoice gets a computed status, a plain-language reason and a next step; promises, disputes, opt-outs, 'client says paid' and dated holds work; the chase gate G1–G11 matches the reference rules exactly.

## Requirements
**Added (Razeen approved D27, 2026-11-23; audit V2-04):** a credit note can be reversed (audited), so a credit note entered by mistake can be corrected (CHG-12).

FR-06, FR-07 (F2), FR-08 (F5), FR-09, FR-10 (F1), FR-18, REQ-DATA-001

## Dependencies
M2 🟢; D3, D6.

## Scope
- **In:** Pure TypeScript rules module (position, overdue, holds, gate G1–G11, reason and next step), views exposing status to the screens, promise/hold/dispute/opt-out/claim endpoints, invoice detail page.
- **Out:** Priority, drafts, sending.

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Invoice detail: status label + reason + next step, money panel, timeline, actions (promise, hold, dispute, claim paid, opt-out). |
| Backend | rules module (no I/O), port of reference_rules.py; POST /invoices/:id/holds, /promises, /disputes, /disputes/:id/resolve; contact opt-out; claim-paid hold with check date. |
| Database | holds, promises (one open per invoice), disputes, contacts.opted_out; status views (security_invoker). |
| Integrations | None. |
| Security | Hard stops have no override route; all changes audited. |

## API routes
POST /invoices/:id/holds; POST /invoices/:id/promises; POST /invoices/:id/disputes; POST /disputes/:id/resolve; PATCH /contacts/:id

## Assets required
— (see `../assets.md`)

## Acceptance criteria
1. The rules module returns the expected status and block reason for all 20 fixtures, identical to reference_rules.py (REQ-DATA-001).
2. Overdue starts the day after the due date; a promise holds through promise date + grace (3 days).
3. Dispute, opt-out and claimed-paid each block reminders; no API path overrides them.
4. A claimed-paid hold is released only by a recorded payment or a person after the check date.
5. Every invoice shows a reason and next step (FR-07).

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-02 (wrong reminder). (see `../risk-register.md`)

## Open questions
D6 default numbers confirmation.

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
