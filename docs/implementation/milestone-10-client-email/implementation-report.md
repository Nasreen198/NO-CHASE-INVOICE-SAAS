# Milestone 10: implementation report

Branch `milestone-10-client-email`. Scope: `milestone.md`, decision D67. Gmail is built; Outlook follows (REQ-MAIL-006).

## What was built
**Database (migrations `20261130002900_m10_client_email.sql` and `20261130003000_m10_owner_lookup.sql`, on the test project only)**
- `public.mail_connections`:
  - one per business: provider, Composio's connection id, mailbox address, status, who connected it and when;
  - RLS by business; only Admins write.
- `public.mail_messages`:
  - markers only: message id, thread id, sender, time, client, status (new / recorded / dismissed), linked reply;
  - **no subject or body columns**;
  - unique per business and message, so a repeated webhook changes nothing.
- `private.mail_event` (called only by the worker login): finds the business by the connection id and keeps the email only if the sender is one of that business's client contacts.
- `private.mail_message_business`: the owner lookup, so foreign ids are 404 and logged.

**API (`mail.ts`, `routes-m10.ts`)**
- A `MailProvider` adapter:
  - `ComposioMail` uses REST v3.1;
  - `FakeMail` stands in for tests;
  - the webhook signature check (HMAC-SHA256, 5-minute tolerance) and the event reader.
- Routes:
  - `GET /mail/connection` (every role);
  - `POST /mail/connect` and `POST /mail/connection/confirm` (Admin);
  - `DELETE /mail/connection` (Admin);
  - `GET /clients/:id/emails` (live; nothing stored);
  - `GET /mail/new`;
  - `GET /mail/messages/:id` (live);
  - `POST /mail/messages/:id/handled` (recorded with the saved reply, or dismissed);
  - `POST /webhooks/composio` (its own raw-body scope; unsigned → 401).
- Settings come from `COMPOSIO_API_KEY`, `COMPOSIO_GMAIL_AUTH_CONFIG_ID`, `COMPOSIO_WEBHOOK_SECRET` and `WEB_APP_URL`. Without them, email is off and everything else works.
- Nothing is ever sent from the mailbox; reminders stay on Resend.

**Website (`components/Mailbox.tsx`)**
- **Settings → Integrations:** the Gmail card.
  - The Admin connects through Composio's sign-in and comes back; the connection is then confirmed.
  - It shows the connected address and the last new email.
  - Disconnect asks first.
  - Others see the status only.
- **Client page:** an **Emails** section, live from the mailbox (last 90 days), with "Open in Gmail" per message and clear states (not set up, not connected, no email, none found, error with "Try again").
- **Replies:** "New emails from clients (n)" at the top. You can read each email live, record a reply (the reply form opens with the email's text in the AI box), or dismiss it.
- The reply form now returns the saved reply's id.

## Tests
- API `test/m10.test.ts`: 8/8 with the stand-in. Covers:
  - helpers (address reading, preview cleaning, signatures including too-old and tampered, event reading);
  - connect, confirm, status and disconnect by role;
  - email off without settings;
  - live client emails with the exact Gmail query;
  - no content columns;
  - mailbox failure, and another business's client 404;
  - webhook kept once (repeats, strangers, bad signatures, unknown connections not kept);
  - list, read, record (linked reply), no double handling, other business 404 and logged;
  - after disconnect, nothing kept and the client page asks to connect.
- Web: 36/36. Includes accessibility checks on the mailbox card, client emails and the new-email list.
- Checked by hand: the Integrations card shows "Not set up yet" locally (no Composio keys).

## Still to do
- **The live test with Nasreen's Composio account and a test Gmail (M10-T10).** It confirms the real Gmail field names and the tool-execute body, which the adapter reads tolerantly. Set-up steps are in `milestone.md` ("Needs from Nasreen").
- Outlook (REQ-MAIL-006).
- The M10 audit, then the rollout.

## Live test and fixes (2026-11-30)
- **Passed end to end:**
  - connect;
  - alerts on;
  - client emails live;
  - signed alert in about 30 s;
  - listed under Replies;
  - read live;
  - dismissed.
- **Fixes found by the live test:**
  - Composio's own reason is shown when connecting fails;
  - NoChase switches on the new-email trigger itself (Composio's dashboard has no button for it);
  - `user_id` is sent with the trigger;
  - the return address is tidied;
  - "Check the connection" for Admins.
- **Confirmed against the real service:**
  - the REST paths for link, account status, tool execute (`GMAIL_GET_PROFILE`, `GMAIL_FETCH_EMAILS`, `GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID`) and `trigger_instances/{slug}/upsert`;
  - the webhook signature format;
  - the Gmail field names the adapter reads.
- **For the audit:**
  1. Composio's default Gmail sign-in asks Google for full mail access plus contacts and profile details. NoChase only reads mail, so narrow it to read-only before real customers (a custom auth config or scopes).
  2. On a draft, the Money panel's "Issued" label should say "Issue date".
  3. Recording a reply the general way for a client with a waiting email could offer to link them.
