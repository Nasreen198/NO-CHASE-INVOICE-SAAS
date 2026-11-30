# Milestone 10b: Outlook as the business mailbox

Branch `milestone-10b-outlook`. Source: D54 #5 (Gmail, then Outlook), D70 (set aside), D72 #7 (Nasreen, 2026-11-30: build Outlook after the UI changes).
Same rules as M10 (D67, D68): one business mailbox, **Gmail or Outlook**; read only; nothing is sent from it; no email content stored; Admins and the Accounts team see client emails, Viewers see the status only.

## What changes
| ID | What |
|---|---|
| REQ-MAIL-006 | Settings → Integrations: an Admin chooses **Gmail or Outlook** and connects through Composio's sign-in (Microsoft's screen for Outlook). Only one at a time; switching means disconnecting first. |
| REQ-MAIL-002 (Outlook) | A client's emails are searched live in Outlook (`OUTLOOK_SEARCH_MESSAGES`, sender or recipient, last 90 days, up to 25). No "Open in Outlook" link (Outlook has no stable web link per message); the text is read in NoChase. |
| REQ-MAIL-003 (Outlook) | New client emails: Composio's `OUTLOOK_MESSAGE_TRIGGER` (inbox) alert carries only the message id. The signed webhook finds the business for the connection (`private.mail_account_business`, migration 3500), reads the sender from Outlook (no database connection held), then keeps the same small marker as for Gmail, only for a client contact, once. |
| REQ-MAIL-004 | Recording or dismissing works the same for both. |

## Composio (as documented on 2026-11-30)
- Tools: `OUTLOOK_GET_PROFILE` (address), `OUTLOOK_SEARCH_MESSAGES` (KQL), `OUTLOOK_GET_MESSAGE`.
- Trigger: `OUTLOOK_MESSAGE_TRIGGER`.
- Sign-in: Composio's managed Microsoft sign-in (OAuth2). Default scopes include sending and calendars; NoChase needs only `Mail.Read`, `User.Read` and `offline_access`. Narrow them in the auth config where Composio allows it.
- Secret: `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID`. Outlook is offered only when it's set.

## Needs from Nasreen
1. A **test Outlook mailbox** (a free outlook.com account, or a Microsoft 365 test user). No real client mail.
2. In the **"NoChase demo"** Composio project: **Auth Configs → Create → Outlook** (managed sign-in), with the scopes reduced to read-only if offered. Copy the `ac_…` id.
3. After the rollout, add `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID` on the demo Supabase project. The existing webhook already receives Outlook alerts.
