# Milestone 13 test plan: WhatsApp

All tests run on the **test** Supabase project with `FakeWhatsApp`; nothing reaches Meta. Synthetic data only. Run one file per process and keep the computer awake (see the M12 validation report). File: `apps/api/test/m13.test.ts` (database + API) and `apps/api/test/m13-unit.test.ts` (no database).

| ID | Requirement | Test | Expected |
|---|---|---|---|
| M13-U01 | REQ-WA-001 | `FakeWhatsApp` modes (ok / fail / hang / lost reply) and idempotency | Same key never sends twice; lost reply is "uncertain" |
| M13-U02 | REQ-WA-008 | Signature check | Correct HMAC passes; wrong, missing, tampered body, wrong prefix all fail; constant-time compare |
| M13-U03 | REQ-WA-008 | Payload reader | Reads statuses and text messages; ignores unknown shapes without throwing |
| M13-U04 | REQ-WA-010 | STOP keywords | STOP / stop / " Stop " match; "please don't stop" and "stop paying" do not |
| M13-U05 | REQ-WA-007 | Window rule | Inside 24 h = text; outside or never = template |
| M13-T01 | REQ-WA-003 | Record an opt-in | Needs phone; stores who, when, source, wording; audited; Viewer 403 |
| M13-T02 | REQ-WA-003/010 | Withdraw an opt-in | `whatsapp_opted_out_at` set; audited |
| M13-T03 | REQ-WA-004 | "Remind by" WhatsApp without opt-in or phone | Refused with a plain reason |
| M13-T04 | REQ-WA-004 | Draft for a WhatsApp contact | Channel `whatsapp`, recipient = E.164, no subject |
| M13-T05 | REQ-WA-004 | Not eligible (opted out, no phone) | Falls back to an email draft |
| M13-T06 | REQ-WA-005 | Approval binds channel + phone | Editing the phone or channel voids the approval |
| M13-T07 | REQ-WA-005 | Final re-check on WhatsApp | Payment / dispute / opt-out after approval blocks the send |
| M13-T08 | REQ-WA-002 | Phone not on the allowlist | Blocked "Live sending not enabled"; nothing sent |
| M13-T09 | REQ-WA-002 | Kill switch off | Stays queued; sends after it is switched on |
| M13-T10 | REQ-WA-002 | Daily limit | "Waiting for quota"; nothing sent |
| M13-T11 | REQ-WA-002/005 | One approval, replayed | Exactly one message; replay sends none |
| M13-T12 | REQ-WA-005 | Provider failure / lost reply | failed / unknown; no second message inside 23 h |
| M13-T13 | REQ-WA-006 | WhatsApp then email within 7 days (and the reverse) | Second is blocked "Reminded recently" |
| M13-T14 | REQ-WA-007 | Window and template | Inside 24 h free text; outside, the template with variables; no template configured = blocked with a plain reason |
| M13-T15 | REQ-WA-008 | Webhook verify | Right token returns the challenge; wrong token 403 |
| M13-T16 | REQ-WA-008 | Unsigned or wrongly signed POST | 401; nothing stored |
| M13-T17 | REQ-WA-008 | Delivery statuses | sent / delivered / read update the delivery; unknown ids ignored; repeats change nothing |
| M13-T18 | REQ-WA-011 | Failure 131026 | Channel unusable for that contact; next draft is an email |
| M13-T19 | REQ-WA-011 | Failure 131031 | Delivery failed with the code; shown to an Admin; not retried |
| M13-T20 | REQ-WA-009 | Inbound text from a client contact | Item under Replies; text stored; repeat webhook adds nothing |
| M13-T21 | REQ-WA-009 | Inbound from an unknown number | Not listed; nothing stored |
| M13-T22 | REQ-WA-009 | Record or dismiss | Reply saved only by a person; text cleared after handling |
| M13-T23 | REQ-WA-010 | STOP from a client | WhatsApp off for that contact, audited; email draft next; email not stopped |
| M13-T24 | REQ-WA-012 | `GET /whatsapp/status` | Admin only; never contains a token or secret |
| M13-T25 | Tenant isolation | Another business's contact, message, delivery | 404, logged; RLS blocks direct reads |
| M13-T26 | REQ-WA-014 | Existing email tests (m4, m5, m12, task06-08) | All unchanged and passing |
| M13-W01 | REQ-WA-003/004 | Client page card (web test) | Opt-in form, withdraw, Remind by; accessible |
| M13-W02 | REQ-WA-009 | Replies "New WhatsApp messages" | Lists items; record and dismiss |
| M13-W03 | REQ-WA-012 | Settings tile | Shows the three states; no secret in the page |

**Regression:** every earlier API test file (38) and the web tests, type-checks, build, edge bundle and the Python reference checks.
