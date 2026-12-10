# Milestone 13: WhatsApp reminders and replies (Meta Cloud API)

Branch `milestone-13-whatsapp`. Source: D79 / CHG-22 (Nasreen, 2026-12-09: "build whatsapp"; Razeen's OK to be relayed), CR-09 §2.2, PRD FR-16 / FR-27 (written for Twilio, now Meta Cloud API directly), integration.md.
Depends on M12 (gate 🟡, live since 2026-12-10). **Test number and test phones only; no real client is ever messaged.**

## Goal
A business can remind a client **by WhatsApp** as well as by email, through the same approval, fact-check and final re-check, and see the client's WhatsApp replies under Replies. Email stays the default. Nothing is sent without a recorded opt-in, and "STOP" is a hard stop for the channel.

## What already exists (do not rebuild)
- Database: `channel` enum (`email`, `whatsapp`), `contacts.phone_e164`, `preferred_channel`, `whatsapp_opt_in_at`, `whatsapp_opt_in_source`, `whatsapp_opted_out_at`; `reminders.channel` and `template_vars`; `deliveries.channel`; `customer_responses`.
- The send path for email (`prepareSend`, `completeSend`, `EmailProvider`, `FakeEmail`, allowlist, daily limit, kill switch `businesses.sending_enabled`, idempotency, "unknown" outcomes).
- Settings → Integrations shows WhatsApp as "Coming soon".

## Scope and requirements
| ID | What | Source |
|---|---|---|
| REQ-WA-001 | A `WhatsAppProvider` interface with `MetaCloudWhatsApp` (real) and `FakeWhatsApp` (tests; can fail, hang, lose the reply). Tests can never reach Meta | D79, integration.md |
| REQ-WA-002 | Backend safety, in this order: kill switch (`sending_enabled`, default off) → **allowlist of test phones** (`WHATSAPP_ALLOWLIST`; none = nothing sent) → daily limit (`WHATSAPP_DAILY_LIMIT`) → idempotency key. Never by the browser | CLAUDE.md, REQ-SAFE-001 |
| REQ-WA-003 | **Opt-in record** on a contact: who recorded it, when, source and the wording shown. Only Admin and Member. Without it, no WhatsApp reminder can be drafted or sent ("No WhatsApp opt-in") | CR-09 §2.2, FR-16 AC3 |
| REQ-WA-004 | **Remind by** (per billing contact): Email (default) or WhatsApp. WhatsApp is offered only with a phone number and an opt-in, and falls back to email whenever the contact is not eligible | CR-09 §2.2 #1 |
| REQ-WA-005 | A WhatsApp draft goes through the **same** fact-check, approval bound to the content hash (now including the channel and phone), 48 h expiry and **final re-check** as email | PRD §2 rules 2-3 |
| REQ-WA-006 | **One reminder per client per cycle across both channels:** the 7-day minimum gap counts email and WhatsApp together | CR-09 §2.2 #2, PRD §9.7 |
| REQ-WA-007 | Message form: **free text inside the 24-hour window** (the contact wrote to us in the last 24 h), an **approved utility template** otherwise. Templates are configured by name and language; wording stays factual (no pay links, fees, threats) | Meta rules, CR-09 §2.2 #3 |
| REQ-WA-008 | **Webhook** `GET` (Meta's verify handshake) and `POST` (signed with the app secret, `X-Hub-Signature-256`; 401 if wrong or missing). Delivery statuses update the delivery; failures keep Meta's code | integration.md |
| REQ-WA-009 | Inbound messages become items under **Replies** ("New WhatsApp message from <client>"). A person records the reply with the existing reply form. **Nothing changes status by itself.** "I've paid" still goes to the hold-and-verify | CR-09 §2.2 #6, FR-17 |
| REQ-WA-010 | **STOP** (and its keywords) from a contact turns off WhatsApp for that contact at once (`whatsapp_opted_out_at`), audited. Email can continue | CR-09 §2.2 #5 |
| REQ-WA-011 | Delivery failure "not on WhatsApp" (131026) marks the channel unusable for that contact and the next reminder is prepared by email. Account problems (for example 131031 "Business Account locked") are shown to an Admin in Settings and never retried automatically | CR-09 §2.2 #7, Meta error codes |
| REQ-WA-012 | Settings → Integrations → WhatsApp shows the real state: Not set up / Ready (test number) / Needs attention (last error). No secret is ever returned to the browser | D79 |
| REQ-WA-013 | Audit events for opt-in, opt-out, send, block, status changes and inbound handling. Append-only | PRD NFR audit |
| REQ-WA-014 | Email behaviour, tests and screens are unchanged | regression |

## Database (new migration, test project first)
- `deliveries.provider`: allow `meta` (keep `resend`, `twilio`, `fake`).
- `contacts`: `whatsapp_opt_in_wording text`, `whatsapp_opt_in_by uuid` (who recorded it).
- `public.whatsapp_messages` (inbound): `business_id`, `contact_id` / `customer_id` (nullable: a stranger's number is stored nowhere but counted), `from_phone`, `provider_message_id` (unique per business: a repeated webhook changes nothing), `received_at`, `kind` (text / stop / other), `text` (cleared once handled), `status` (new / recorded / dismissed), `response_id`, `handled_by`, `handled_at`. RLS by business; written only by the API.
- `private.whatsapp_sent_today()` for the daily limit (like `emails_sent_today`).
- Views `security_invoker = true`; grants like `mail_messages`.

## API
- `PATCH /contacts/:id/whatsapp` (Admin, Member): record or withdraw an opt-in (source, wording); set "Remind by".
- `GET /webhooks/whatsapp` (verify token) and `POST /webhooks/whatsapp` (signature check).
- `GET /whatsapp/new` and `POST /whatsapp/messages/:id/dismiss`: the "New WhatsApp message" items. Recording a reply reuses `POST /responses` and links the item.
- `GET /whatsapp/status` (Admin): configured or not, test number display, last error code. **Never** returns a token or secret.
- Existing routes change: draft generation picks the channel; `POST /reminders/:id/send` calls the WhatsApp path when the draft's channel is `whatsapp`.
- Secrets (Nasreen sets them as function secrets): `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`; settings `WHATSAPP_ALLOWLIST`, `WHATSAPP_DAILY_LIMIT`, `WHATSAPP_TEMPLATE_*`. All empty = WhatsApp off, like the other integrations.

## Web
- **Client page, contact card:** "WhatsApp": phone, opt-in status, *Record opt-in* (source + wording), *Withdraw*, and *Remind by* Email / WhatsApp.
- **Drafts and Approvals:** a channel pill; a WhatsApp draft has no subject.
- **Replies:** "New WhatsApp messages" at the top, same pattern as "New emails".
- **Settings → Integrations:** the WhatsApp tile shows the real state (REQ-WA-012).
- No new top-level page or menu entry.

## Safety and privacy
- Synthetic data; test phones only (allowlist). Kill switch off by default. No automatic sending.
- Inbound text is kept only until a person handles the item, then cleared. Text sent to the AI is redacted first (M7 rules).
- Message text passes through Meta; the sub-processor list is updated (Kapso/Twilio entries stay as "not used").
- Tokens live only in function secrets and the git-ignored `.env`; never in the browser or git.

## Acceptance
- With the fake provider: an opted-in contact set to WhatsApp gets a WhatsApp draft; approval and re-check work as for email; one approved reminder sends exactly one message; a replay sends none.
- No opt-in, a phone outside the allowlist, kill switch off, daily limit reached: nothing is sent, with a plain reason.
- A STOP message turns WhatsApp off for that contact; the next draft is an email.
- A repeated webhook creates nothing new; an unsigned or wrongly signed webhook gets 401.
- Inbound text appears under Replies; recording it changes only what the person confirms.
- A WhatsApp reminder and an email inside 7 days: the second is blocked "Reminded recently".
- All earlier tests pass (36 files); accessibility checks; no sideways scrolling at 375 px.

## Needs from Nasreen
1. **Unlock the Meta business account** (error `131031`): Business Support Home → ticket with the WABA ID, phone number ID and the error code. Until then only the fake provider can be tested.
2. When unlocked: a **permanent system-user token**, the **app secret**, a **verify token** you choose, set as function secrets on the **test** project (then demo).
3. In the Meta app: the webhook address `…/functions/v1/api/webhooks/whatsapp` and the `messages` subscription.
4. A few **test phones** (your own) added as recipients and put in `WHATSAPP_ALLOWLIST`.
5. Meta must **approve the utility templates** before they can start a conversation outside the 24 h window (until then only free text inside the window can be tested live).

## To confirm (built with my recommendation until you or Razeen say otherwise: D81)
1. **Remind by** lives on the billing contact (`preferred_channel`); email is the default and the fallback.
2. **Opt-in capture** records source (free choice: "form", "email", "verbal, noted", "other") and the wording shown; no automatic opt-in from a first WhatsApp message.
3. **STOP keywords:** STOP, UNSUBSCRIBE, CANCEL, END, QUIT (whole message, any case) turn off WhatsApp only; it does not stop email.
4. **Inbound text is stored only until handled,** then cleared.
5. **Daily limit** default 20 messages (Meta's test limits are small); allowlist required.
6. **Templates:** five utility templates (first reminder, follow-up, partial payment, broken promise, PO request) as in CR-09; names and language set by configuration. Wording to be approved by Razeen before submitting to Meta.
7. **Not built:** real numbers per business, Embedded Signup, business verification, per-message billing, SMS, calls.

## Risks
- **Meta account lock (131031)** and the slow business verification: the build works with the fake; live tests wait for the unlock.
- **Templates not approved yet:** the template path is built and tested with the fake, not live.
- **Meta policy on "debt collection"** (our reading, not Meta's): wording stays factual; a legal check is needed before real clients.
- **Free test limits** (about 5 recipients): documented; the allowlist matches.
- **Webhook retries and duplicates:** dedupe by message id; always answer 200 quickly after a valid signature.
- **Touching shared draft code** (recipient, hash, re-check): guarded by the existing email tests plus new WhatsApp ones.

## Build steps (each ends with tests, a commit and a push)
1. Migration and database tests.
2. `whatsapp.ts`: provider, fake, config, signature check (unit tests).
3. Draft generation with a channel (email unchanged).
4. Send path for WhatsApp (safety order, window or template, outcomes).
5. Webhook: verify, signed POST, statuses, inbound, STOP.
6. API for opt-in, "Remind by", new messages, status.
7. Web screens.
8. Docs (integration, architecture, traceability, risks, env example), regression run, audit (separate step).
