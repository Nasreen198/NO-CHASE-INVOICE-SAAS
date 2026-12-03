# Milestone 10b tests

Written 2026-12-04 from `milestone.md`, `validation-report.md` and `apps/api/test/m10b.test.ts`. M10b was built and audited without a separate test plan; this file records what ran. Automated tests use a stand-in Composio provider on the **test** project.

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M10b-T01 | REQ-MAIL-002, REQ-MAIL-003 | Helpers: read Outlook messages, search hits and alerts; build the quoted, checked search | As described | PASS (`m10b.test.ts` "helpers") |
| M10b-T02 | REQ-MAIL-006 | An Admin connects Outlook; Gmail and Outlook are both offered; only one mailbox at a time; a sign-in of the other type isn't saved as a pending reconnect (V10b-1) | As described | PASS (`m10b.test.ts`, stand-in) |
| M10b-T03 | REQ-MAIL-002 (Outlook) | A client's emails come from an Outlook search (sender or recipient, 90 days, up to 25) | As described | PASS (`m10b.test.ts`, stand-in) |
| M10b-T04 | REQ-MAIL-003 (Outlook) | Id-only alert: the sender is read from Outlook; a marker is kept only for a client contact, once; date limits as for Gmail (V10b-2); only passing failures answer 502 (V10b-3) | As described | PASS (`m10b.test.ts`, stand-in) |
| M10b-T05 | REQ-MAIL-006 | Disconnecting revokes the Outlook access (V10b-5, V10b-6) | As described | PASS (`m10b.test.ts`, stand-in) |
| M10b-T06 | Gmail unchanged | M10 suite still passes with Outlook beside Gmail | m10 12/12 | PASS |
| M10b-T07 | D72 #5, D72 services, D74 | New client needs company, client name, contact number and a valid email; services list; business contact number | As described | PASS (`d72.test.ts` 3/3 at the audit; the D74 contact-number test was added 2026-12-01) |
| M10b-T08 | UI | Fixed title bar, Your company, audit log cards, invoice form at 375, 768 and 1440 px: no sideways scrolling | Pass | PASS (browser check at the audit) |
| M10b-T09 | regression | Every API file on its own, web, Python, `deno check` | All pass | PASS (27/27 API files, web 37/37, Python 253/253, `deno check` clean) |
| M10b-T10 | live | A real Outlook mailbox through Composio on the test project: connect, client emails (personal outlook.com search fallback, V10b-7), a moved message (V10b-8) | As described | NOT RUN: needs Nasreen's test Outlook mailbox and `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID` |

Audit (2026-11-30): gate 🟡, see `validation-report.md`. Still to do: M10b-T10 and narrowing the Microsoft scopes to read-only in the Composio auth config.
