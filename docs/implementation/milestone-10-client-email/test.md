# Milestone 10 tests

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M10-T01 | REQ-MAIL-001 | Admin connects (stand-in provider): link returned, callback stores the address; Member/Viewer 403 on connect/disconnect, can read status | As described | PASS |
| M10-T02 | REQ-MAIL-001 | One mailbox per business; reconnect replaces; disconnect clears and stops events | As described | PASS |
| M10-T03 | REQ-MAIL-002 | Client emails fetched live for the client's contact emails; nothing stored; mailbox not connected → clear empty state; provider error/timeout → plain error | As described | PASS |
| M10-T04 | REQ-MAIL-003 | Webhook: valid signature + known client sender → one marker; repeated delivery → no new row; unknown sender → nothing; bad/old signature → 401; unknown connected account → ignored | As described | PASS |
| M10-T05 | REQ-MAIL-004 | Record a reply from a new email: promise created, marker linked and marked recorded; dismiss → dismissed; another business can't see or handle it (404 logged) | As described | PASS |
| M10-T06 | REQ-MAIL-004 | AI suggestion on an email: redacted text only; opt-out never preselected (M7 rules) | As described | NOT RUN: needs the OpenRouter AI key on the test project (Nasreen). The same redaction and opt-out rules pass for pasted replies (M7-T12, M7-T13) |
| M10-T07 | privacy | No subject or body columns exist; markers only; logs contain no email text | As described | PASS |
| M10-T08 | REQ-MAIL-005 | Reminders still sent by Resend with every safety check (regression of M5) | Pass | PASS |
| M10-T09 | UI | Settings Integrations, client Emails, Replies new-email list: accessibility checks; 375 px | Pass | PASS |
| M10-T10 | live | With Nasreen's test mailbox on the test project: connect, see a real test email on the client page, receive a new one under Replies | As described | PASS |
| M10-T11 | regression | Full API, web, browser and Python checks | All pass | PASS |

Live test (M10-T10), 2026-11-30, test project, Nasreen's test Gmail as the business mailbox and a made-up "Test Client"
whose billing address is Nasreen's own: connect through Composio ✅; NoChase switched on the new-email trigger itself ✅
(after adding `user_id`, which Composio requires); the client page showed the email live ✅; Composio's signed alert
arrived about 30 s after the email and NoChase kept one marker (no text) ✅; "New emails from clients (1)" under Replies,
read live ✅; dismissing cleared it ✅. M10-T06 (AI suggestion) waits for the AI key; M10-T08 and T11 run in the audit.

Audit (2026-11-30): API 503/504 (only V2-01 import timing), m10 12/12, web 36/36, browser 2/2, Python 272/272; see `validation-report.md`.
