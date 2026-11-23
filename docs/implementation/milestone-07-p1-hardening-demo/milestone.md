# Milestone 7: P1 extras, hardening and demo (milestone.md)

- **Status:** Planned, not started. Starts only after the previous Green Gate is 🟢 (or 🟡) and the dependencies below are met.

## Goal
Only if M1–M6 are green: AI reply suggestions and AI wording with caps and redaction; then full regression and a demo checklist.

## Requirements
**WhatsApp removed from this milestone (Razeen, 2026-11-23, CHG-11):** it is on hold as a post-MVP extra. Its tasks below are kept only for reference and are **not** part of M7.

FR-17 (AI), FR-12 (AI wording), FR-23, REQ-SEC-002, NFR-BACKUP

## Dependencies
M6 🟢; D11, D15; AS-09, AS-10, AS-11; **acceptance criteria for FR-23 and FR-27 approved before work starts**.

## Scope
- **In:** WhatsAppProvider (Twilio sandbox, free-form inside the 24 h window, opt-in recorded, STOP, status/reply webhooks with signature check, one reminder per cycle across channels); redaction + OpenRouter suggestion with JSON schema; per-business AI cap; demo checklist; manual backup.
- **Out:** Registered WhatsApp sender, templates, paid AI, real recipients.

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | Contact WhatsApp opt-in fields; channel shown on approval; paste-a-reply box with suggestion + quoted sentence; demo banner. |
| Backend | POST /webhooks/twilio; PATCH /contacts/:id/whatsapp-opt-in; POST /responses/suggest; AI cap counters. |
| Database | contacts WhatsApp fields; deliveries.channel; ai_calls. |
| Integrations | Twilio sandbox; OpenRouter free model. |
| Security | Webhook signatures; redaction; prompt-injection handling (pasted text is data). |

## API routes
POST /webhooks/twilio; PATCH /contacts/:id/whatsapp-opt-in; POST /responses/suggest

## Assets required
AS-09, AS-10, AS-11 (see `../assets.md`)

## Acceptance criteria
1. WhatsApp to a contact without opt-in → blocked (AT-SND-04).
2. Email and WhatsApp in the same cycle → blocked (AT-SND-05).
3. Outside the 24 h window or not joined → clear failure, no retry loop.
4. Redacted text sent to AI contains no email or 10-digit number; AI never changes data until a person confirms.
5. AI cap reached or AI down → manual form works.
6. Full regression green; demo checklist complete (Supabase active, payments fresh, kill switch state, allowlist).

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-05, R-07, R-13, R-18. (see `../risk-register.md`)

## Open questions
D11, D15; FR-23 and FR-27 acceptance criteria (to be drafted and approved).

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
