# Milestone Validation Report

## Milestone
Milestone 10: client email inside NoChase, **Gmail** (branch `milestone-10-client-email`). Scope: `milestone.md`, decision D67. Outlook (REQ-MAIL-006) follows separately.

## Date
2026-11-30

## Auditor
Claude (Prompt 2), with two independent reviewers (API/database and website) who read the diff without the builder's conclusions, plus a **live test** with Nasreen's test Gmail on the test project.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED** for Gmail.
- No open P0 or P1. The reviewers' P1 (recording from a new email) and P2s are fixed and tested.
- Remaining items are non-blocking:
  - Outlook not built;
  - Google access wider than needed: Composio's default sign-in; narrow before real customers;
  - AI suggestion untested (no AI key).
- Not live yet: migrations 2900, 3000 and 3100 are on the **test** project only.

## Requirements Coverage
| ID | Requirement | Where | Test | Status |
|---|---|---|---|---|
| REQ-MAIL-001 | One business mailbox; Admin connects, confirms, checks and disconnects; others see status | `routes-m10.ts`, `MailboxCard` | M10-T01/T02; reconnect test; live test | **PASS** |
| REQ-MAIL-002 | A client's emails fetched live; nothing stored | `GET /clients/:id/emails`, `ClientEmails` | M10-T03/T07; live test | **PASS** |
| REQ-MAIL-003 | New client emails via the signed webhook; markers only; strangers and repeats ignored | `POST /webhooks/composio`, `private.mail_event` | M10-T04; live test (about 30 s) | **PASS** |
| REQ-MAIL-004 | Record a reply from a new email (AI box pre-filled) or dismiss; nothing changes on its own | `NewClientEmails`, `/mail/messages/:id/handled` | M10-T05; audit tests; live test (dismiss); web test | **PASS** (AI suggestion: no key yet, M10-T06 not run) |
| REQ-MAIL-005 | Reminders unchanged (Resend, every safety check) | unchanged code | M5 regression | **PASS** |
| REQ-MAIL-006 | Outlook | — | — | **NOT IMPLEMENTED** (next step, by plan) |

**5 of 6 verified; Outlook is a planned follow-up.**

## Functional Testing
- **API:** `m10.test.ts` 12/12 (stand-in for Composio). Covers:
  - helpers;
  - connect, confirm, status and disconnect by role;
  - Viewers refused (403) on client emails, new emails and reading an email;
  - email off without settings;
  - live search with quoted addresses;
  - no content columns;
  - failure and 404s;
  - webhook kept once (repeats, strangers, bad or old signatures, unknown connections not kept);
  - list, read, record and dismiss;
  - another business 404 and logged;
  - reconnect keeps the working mailbox until confirmed and revokes the old grant;
  - links only to the same client's reply;
  - dismissed emails keep no link;
  - search addresses can't widen the search;
  - event times (seconds, milliseconds, RFC 2822, invalid, future);
  - JSON elsewhere unaffected.
- **Web:** 36/36. Includes accessibility checks on the mailbox card, client emails and the new-email list.
- **Live test** (test project, Nasreen's test Gmail, a made-up Test Client):
  - connect;
  - NoChase switched the new-email trigger on itself;
  - the client page showed the email live;
  - the signed alert arrived about 30 s after the email;
  - "New emails from clients (1)" was listed, read live and dismissed.

  It found and fixed: Composio's reason shown on set-up errors; the trigger switched on by NoChase; `user_id` on the trigger; return-address tidying; "Check the connection".

## Implementation Testing
- Type checks clean, `deno check` clean, web build clean.
- No email content in any table or log. Composio's error text is shown only for set-up calls.

## Integration Testing
- **Composio REST v3.1:** connect link, account status, `GMAIL_GET_PROFILE`, `GMAIL_FETCH_EMAILS`, `GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID`, the trigger upsert and the signed webhook, all confirmed against the real service on the test project.
- Calls never hold a database connection (V10-A1).
- `integration.md` updated.

## Regression Testing
| Check | Result |
|---|---|
| API, every file run on its own | **503/504** across 25 files. The one failure is M2's speed test "1,000 invoices imported within 10 s" (10.3 s and 11.1 s from this PC to the test database in Ireland), the known environment issue V2-01; M10 doesn't touch imports |
| Web | 36/36 |
| Browser S1–S4 (1440 and 375) | 2/2 |
| Python reference checks | 272/272 |
| Deno check, web build | Clean |

## Database Validation
- **`mail_connections`:**
  - one per business; RLS; Admin-only writes;
  - `pending_account_id` for a reconnect awaiting confirmation;
  - unique Composio ids, so events can't map to another business.
- **`mail_messages`:**
  - markers only, with no subject or body columns;
  - unique per message;
  - client and reply links tied to the same business (migration 3100).
- **`private.mail_event`:**
  - security definer, `search_path=''`, worker login only;
  - keeps only senders who are that business's client contacts.
- **`private.mail_message_business`:** owner lookup for logged 404s.

## Migration Validation
New files only: 2900, 3000 and 3100. All on test; demo gets them at the rollout.

## Security Review
**Checked:**
- **Webhook:**
  - HMAC-SHA256 over id, timestamp and body, compared timing-safe;
  - 5-minute window and several signatures handled;
  - its own 64 KB body reader, unsigned → 401;
  - only Gmail's new-message trigger accepted.
- **Roles before the body** on every route, and tenant isolation (404, logged).
- **Gmail search** built only from checked, quoted addresses.
- **Untrusted text:** email text and senders render only as text.
- **Redirect:** limited to Composio's own domain.
- **Secrets:** function secrets only; no secrets in code, logs or the bundle.
- **No mail content stored or logged.**

**Not checked:** a penetration test; Composio's own handling of mail (SOC 2 Type II, "Don't store data" on; standard plans don't promise zero retention).

**Open, before real customers:** Composio's default Gmail sign-in asks Google for full mail access plus contacts and profile data. NoChase only reads mail. Narrow it to read-only (a custom auth config, Google's review).

## Performance Review
- **Client page:** one short database read, then one mailbox call (15 s limit).
- **New-email list:** one indexed query.
- **Webhook:** one function call.

## Responsive Validation
No sideways scrolling at 375, 768 and 1920 px on Settings → Integrations, Replies and the client page. Long senders, subjects and names wrap.

## UI/UX Comparison
- Follows the M8 design (titles, gold marker; the new-email box matches "Needs you today").
- Deviation: a "Check the connection" button and an alerts line were added, both from the live test.

## Forecasted Testing
- **Composio slow or down:** plain messages; the rest of NoChase is unaffected (no held connections).
- **Repeated or forged webhooks:** ignored or refused.
- **A client with many contacts:** the first 10 are searched (billing contact first).
- **Mailbox signed out:** "Needs reconnecting".
- **Polling delay:** about 30 s to 2 minutes.

## Code Quality Review
- The adapter (`mail.ts`) keeps Composio behind one interface.
- A stand-in is used for tests.
- No TODOs added.

## Documentation Review
Updated: `milestone.md`, `test.md`, `implementation-report.md` (with the live test), `integration.md`, `decisions.md` (D67, D68 to confirm), this report.

## Unauthorized Assumptions
To confirm as **D68**:
1. The client page searches the last **90 days** and shows up to **25** emails.
2. Up to **10** contact addresses per client are searched (billing contact first).
3. **"Check the connection"** also switches the new-email alerts on.
4. Recording an email from an **opted-out** contact is allowed (it's a person's choice what to record).
5. **Viewers don't see client emails**: only Admins and the Accounts team do; Viewers see the mailbox status (Nasreen, 2026-11-30). The API refuses Viewers (403) and the website hides both email sections.
6. **"Link to the reply you just saved"** offers to link a waiting email after a reply was recorded the general way.

## Issues Identified
| ID | Sev | Issue | Status |
|---|---|---|---|
| V10-W1 | P1 | Record a reply on a new email showed no form unless the page's own form had been opened | **Fixed:** the component loads the clients itself; loading/error/not-found states |
| V10-A1 | P2 | Composio calls held a database connection (pool exhaustion when slow) | **Fixed:** read, release, call, write |
| V10-W2 | P2 | A failed link after saving could lead to a second reply | **Fixed:** "Link the saved reply again"; `already_handled` treated as done |
| V10-W3 | P2 | The email text often didn't reach the AI box | **Fixed:** the form opens once the email is loaded; late text fills an empty box |
| V10-W4 | P2 | Replies didn't refresh after recording | **Fixed** |
| V10-A2 | P3 | A contact address could widen the Gmail search | **Fixed:** stricter check, quoted terms; test |
| V10-A3 | P3 | Reconnect lost the old grant and paused the mailbox; failed revokes were silent | **Fixed:** pending id until confirmed, old grant revoked, `revoke_failed` reported; test |
| V10-A4 | P3 | Unreadable event times dropped an email | **Fixed:** parsed safely; test |
| V10-W5..W12 | P3 | Double confirm in development; parameters left for non-Admins; stale alerts line; focus; hidden list errors; dates; duplicate form ids; record toggling the email | **Fixed** |
| V10-A6, A8..A11, W13..W17 | P4 | Link tenancy and dismissed links; address kept on re-check; body size; trigger slug; contact order; redirect host; busy label; long names; link size; spec wording | **Fixed** |
| V10-A5 | P4 | Signed-in users can read Composio's connection id through the browser role | **Open:** useless without the API key; accepted |
| V10-A7 | P4 | Forged "From" headers can create a marker | **Open:** a person confirms every email; accepted |
| V10-S1 | P3 | Composio's default Gmail sign-in asks for more access than needed | **Open:** before real customers (D69 to plan) |
| V10-T06 | — | AI suggestion on an email | **Not run:** no AI key |

## Issues Fixed
V10-W1 to W17 and V10-A1 to A4, A6 and A8 to A11, plus the live-test fixes.

## Remaining Issues
V10-A5, A7 (accepted), V10-S1 (before real customers), Outlook (next), M10-T06 (needs the AI key). D68 to confirm.

## Risk Assessment
- **Medium-low.** Client mail passes through an outside service (Composio), so the read-only scope reduction matters before real use.
- In the demo: test mailboxes only, nothing stored, every action needs a person.

## Requirement Traceability Status
`test.md` M10-T01..T11 → code → tests → this report.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED** for Gmail.
- No open P0 or P1.
- Remaining items are non-blocking.
- Outlook is the next step.

## Permission to Proceed
**YES**, with the documented non-blocking issues, after the rollout:
1. Back up demo.
2. Apply 2900, 3000 and 3100 to demo.
3. Nasreen sets the Composio secrets on the **demo** project, with `WEB_APP_URL` set to the live site and a webhook pointing at the demo function.
4. Deploy the function (test, then demo).
5. Merge.
6. Reconnect the test Gmail on the test project for the next demo.

## Rollout (2026-11-30)
Milestone 10 (Gmail) is live.
1. **D68 confirmed by Nasreen**, with #5 changed: Viewers don't see client emails (API 403, sections hidden); they see the mailbox status.
2. **Backup of demo** before any change: 667 rows; restore check PASS (40 links).
3. **Migrations 2900, 3000 and 3100 applied to demo.** Demo and test have identical migrations and 67/67 policies.
4. **Composio for demo:** a separate Composio project, so test and demo each have their own API key, Gmail auth config and signed webhook. Secrets set by Nasreen on the demo project; `WEB_APP_URL` is the live site.
5. **Function deployed by Nasreen:** test (version 26), then demo (version 13), both from the same rebuilt bundle that includes the Viewer change. The first demo deploy used a bundle built before the Viewer change; it was rebuilt and deployed again before email was switched on.
6. **Read-only checks:** health 200 on both; email routes ask for sign-in (401); unsigned webhook refused (401); the live site loads.
7. **Merged to `main`.**

8. **Live check on demo (Nasreen, test addresses only):** the demo test Gmail connected; Reply-to set to the same mailbox so client replies to reminders land there; an email from a test client contact showed on the client page and arrived as a signed alert in "New emails from clients" (database: one marker, no content, handled).

Still to do: reconnect the test Gmail on the test project (the test business was removed by the cleanup).
