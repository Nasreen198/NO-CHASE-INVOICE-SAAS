# Milestone 10 tests

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M10-T01 | REQ-MAIL-001 | Admin connects (stand-in provider): link returned, callback stores the address; Member/Viewer 403 on connect/disconnect, can read status | As described | NOT RUN |
| M10-T02 | REQ-MAIL-001 | One mailbox per business; reconnect replaces; disconnect clears and stops events | As described | NOT RUN |
| M10-T03 | REQ-MAIL-002 | Client emails fetched live for the client's contact emails; nothing stored; mailbox not connected → clear empty state; provider error/timeout → plain error | As described | NOT RUN |
| M10-T04 | REQ-MAIL-003 | Webhook: valid signature + known client sender → one marker; repeated delivery → no new row; unknown sender → nothing; bad/old signature → 401; unknown connected account → ignored | As described | NOT RUN |
| M10-T05 | REQ-MAIL-004 | Record a reply from a new email: promise created, marker linked and marked recorded; dismiss → dismissed; another business can't see or handle it (404 logged) | As described | NOT RUN |
| M10-T06 | REQ-MAIL-004 | AI suggestion on an email: redacted text only; opt-out never preselected (M7 rules) | As described | NOT RUN |
| M10-T07 | privacy | No subject or body columns exist; markers only; logs contain no email text | As described | NOT RUN |
| M10-T08 | REQ-MAIL-005 | Reminders still sent by Resend with every safety check (regression of M5) | Pass | NOT RUN |
| M10-T09 | UI | Settings Integrations, client Emails, Replies new-email list: accessibility checks; 375 px | Pass | NOT RUN |
| M10-T10 | live | With Nasreen's test mailbox on the test project: connect, see a real test email on the client page, receive a new one under Replies | As described | NOT RUN |
| M10-T11 | regression | Full API, web, browser and Python checks | All pass | NOT RUN |
