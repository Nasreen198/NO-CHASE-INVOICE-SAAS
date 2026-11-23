# Milestone 4: Priority and drafts (milestone.md)

- **Status:** Built and audited 2026-11-23: 🟢 VERIFIED (see validation-report.md). Merged to `main` and live-verified 2026-11-23.

## Goal
A ranked priority list that explains itself, and one combined, fact-checked reminder draft per client from your approved templates, with the right recipient.

## Requirements
FR-11 (F7), FR-12 (F8, F3 templates), FR-13 (F9)

## Dependencies
M3 🟢; AS-07 template wording.

## Scope
- **In:** Rule-based priority score with reason sentence; draft generation per customer (all ready invoices, totals per currency); facts snapshot; fact-check and policy check; recipient check; draft editing.
- **Out:** AI wording (M7); approval and sending (M5).

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Priority list (matches dashboard card); 'Prepare reminder'; draft review page with invoice table, text, source, fact-check results, warnings. |
| Backend | GET /priority; POST /reminders/generate; PATCH /reminders/:id; fact-check (every amount, date and invoice number matches the snapshot; no fees, threats, links); recipient check. |
| Database | reminders, reminder_invoices, facts_snapshot (json), content_hash. |
| Integrations | None (AI is M7). |
| Security | Drafts never include other customers' data; policy words list. |

## API routes
GET /priority; POST /reminders/generate; PATCH /reminders/:id

## Assets required
AS-07 (see `../assets.md`)

## Acceptance criteria
1. One draft per customer covering all ready invoices; totals per currency, never summed (AT-F8-01/02).
2. Seeded fact errors are caught 100 % (AT-FC group, US-10, AC-13).
3. Missing PO → a PO-request draft, not a payment reminder (AC-12).
4. Recipient changes after drafting are detected (AT-F9-01).
5. Each priority row shows a reason sentence (AT-F7).

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-19 (wrong recipient). (see `../risk-register.md`)

## Open questions
Template wording (AS-07). Tie-break rules beyond PRD (earlier due date first).

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
