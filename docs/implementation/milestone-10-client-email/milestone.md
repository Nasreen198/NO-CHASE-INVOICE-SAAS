# Milestone 10: client email inside NoChase (Composio)

Branch `milestone-10-client-email`. Source: Razeen's list (D54 #5, Composio approved by Razeen), decision D67 (Nasreen's answers).
Depends on M9 (live). WhatsApp stays on hold (D55). Reminders keep being **sent by NoChase through Resend** (D67 #2).

## Goal
A business connects its mailbox once. NoChase then shows each client's email conversation on the client page and
lists new client emails for a person to confirm, so nobody has to switch to Gmail to see what a client said.

## Scope and requirements
| ID | What | Source |
|---|---|---|
| REQ-MAIL-001 | Settings → Integrations: an Admin connects **one business mailbox** (Gmail first) through Composio's sign-in; shows the connected address and status; disconnect. Members and Viewers see the status only | D67 #3 |
| REQ-MAIL-002 | Client page → **Emails**: the conversation with that client's contact emails (last 90 days, newest first, up to 25), fetched **live** from the mailbox each time; nothing stored except small markers | D67 #1 |
| REQ-MAIL-003 | New client emails arrive by Composio's signed webhook (≈1–2 minutes after they land). Only senders that match a client contact are kept. Each becomes an item under **Replies**: "New email from <client>", with subject, date and a short preview fetched live | D67 #4 |
| REQ-MAIL-004 | From that item, a person records the reply with the existing reply form (promise, dispute, paid, opt-out...). The AI suggests the type when the AI key is set (FR-17 rules: redacted text only, never preselecting opt-out). Nothing changes until the person saves | D67 #4, FR-17 |
| REQ-MAIL-005 | Reminders: unchanged. Sent by NoChase through Resend with all safety checks; reply-to is the business mailbox, so replies reach the connected mailbox | D67 #2 |
| REQ-MAIL-006 | Outlook: the same through Microsoft sign-in, after Gmail works (same milestone if time allows, otherwise M10b) | D54 #5 |

## Database (new migration)
- `public.mail_connections`:
  - columns: `business_id` (unique: one per business), `provider` (gmail / outlook), `connected_account_id` (Composio's id), `mailbox_email`, `status` (pending / connected / failed / disconnected), `connected_by`, `connected_at`, `last_event_at`;
  - RLS by business; written only by the API.
- `public.mail_messages` (markers only, no email content):
  - columns: `business_id`, `customer_id`, `provider_message_id` (unique per business), `thread_id`, `from_email`, `received_at`, `status` (new / recorded / dismissed), `response_id` (the recorded reply, if any), `handled_by`, `handled_at`;
  - RLS by business; no subject or body is stored.
- Webhook events are deduplicated by `provider_message_id` (a repeated delivery changes nothing).

## API
- `POST /mail/connect` (Admin): asks Composio for a sign-in link and returns it. `GET /mail/connect/callback`: confirms the connection and stores the address.
- `DELETE /mail/connection` (Admin): disconnects at Composio and here.
- `GET /mail/connection`: shows the status to every role.
- `GET /clients/:id/emails`: fetches the conversation live with the client's contact emails (Gmail search), returning from, to, subject, date and a cleaned text preview. Never stored. Time limit; clear errors when the mailbox needs reconnecting.
- `GET /mail/new` and `POST /mail/messages/:id/dismiss`: the "New email" items. Recording a reply reuses `POST /responses` and links the marker.
- `POST /webhooks/composio`: checks the signature (HMAC, 5-minute tolerance), matches the connected account to its business, keeps only senders that are client contacts, stores a marker and runs nothing else. Unsigned or unknown requests get 401.
- Composio is called over its REST API from the Edge Function; a stand-in provider is used in tests.
- Secrets (Nasreen sets them as function secrets): `COMPOSIO_API_KEY`, `COMPOSIO_WEBHOOK_SECRET`. Composio's "Don't store data" setting is switched on.

## Web
- **Settings → Integrations:** "Connect Gmail" (Admin), the connected address, status and Disconnect.
- **Client page:** an Emails section with the live conversation, an "Open in Gmail" link per message, and a clear empty or reconnect state.
- **Replies:** "New emails from clients" at the top. Each item opens the reply form pre-filled with the email's text for the AI suggestion; a person confirms, or dismisses the item.

## Safety and privacy
- **Synthetic data only;** the mailbox is a test mailbox Nasreen controls.
- No email content is stored in NoChase. Text sent to the AI is redacted first (M7 rules).
- Email content passes through Composio, a US company with SOC 2 Type II; the "Don't store data" setting is on. Recorded in `integration.md`.
- **Nothing is sent from the mailbox.** M10 only reads.
- Who can connect: Admin only. Tokens stay at Composio; NoChase stores only Composio's connection id.

## Acceptance
- An Admin connects a test Gmail. Settings shows the address. A Member sees the status but no Connect button.
- The client page lists that client's recent emails, live. The NoChase database holds no subject or body.
- A test email from a client contact appears under Replies within about 2 minutes. Recording it as a promise creates the promise. Dismissing it removes the item.
- An email from an unknown sender isn't listed. A repeated webhook creates nothing new. An unsigned webhook gets 401.
- Disconnecting stops new items, and the client page shows "connect a mailbox".
- All earlier tests pass; accessibility checks and no sideways scrolling at 375 px.

## Needs from Nasreen
1. Create a **Composio account** (free plan; check the live limits) and switch on "Don't store data".
2. A **test Gmail mailbox** for the demo, set as the business reply-to.
3. Set the function secrets `COMPOSIO_API_KEY` and `COMPOSIO_WEBHOOK_SECRET` on the test project (then demo), and the webhook address in Composio.
4. Later, for Outlook: a test Microsoft mailbox.

## Risks
- **Composio's free limits or API change:** errors are shown plainly and the rest of NoChase works without mail.
- **New mail isn't instant** (about 1 to 2 minutes; polling).
- **Composio's name on the Google consent screen:** our own Google app needs Google's review later, before real customers.
- **A mailbox signed out or revoked:** the status shows "Reconnect", and Composio's connection-expiry events are watched.
