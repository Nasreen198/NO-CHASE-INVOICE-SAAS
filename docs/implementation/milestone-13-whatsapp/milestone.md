# Milestone 13: WhatsApp reminders and customer replies (Meta Cloud API)

Branch `milestone-13-whatsapp`. Source: D79 / CHG-22 (Nasreen, 2026-12-09/10: "build whatsapp"), D81, D82, CR-09 §2.2, PRD FR-16 / FR-27 (written for Twilio, now Meta Cloud API directly), integration.md.
Depends on M12 (gate 🟡, live since 2026-12-10). **Test number and test phones only; the fake provider is used for every test; nothing real is sent and the kill switch is not touched.**

## Goal
A business can remind a client **by WhatsApp** as well as by email, through the same approval, fact-check and final re-check. The client can answer with a tap. **Every answer is a proposal for a person**: nothing a client taps or writes confirms a promise, confirms a hold, or marks an invoice paid. Email stays the default and the fallback. WhatsApp needs a recorded opt-in, and STOP switches WhatsApp off at once.

## The client's journey
**1. The reminder.** A clear, polite message with the business name, the invoice number(s), the outstanding amount and currency, the due date or overdue status, and a short reminder:

> Hello, this is a friendly payment reminder from {{1}}. {{2}} has an outstanding balance of {{3}}, {{4}}. If you have already paid or need anything else, please choose an option below. Thank you.

Example: *Hello, this is a friendly payment reminder from Orbit Digital. Invoice INV-007 has an outstanding balance of USD 3,000.00, due on 31 Oct 2026 and now 14 days overdue. If you have already paid or need anything else, please choose an option below. Thank you.*
Several invoices: "Invoices A and B ... USD 150.00 in total, the earliest due on ...". Amounts are per currency, never added across currencies.

**2. The options (as WhatsApp supports them, nothing assumed):**

| Where | How it is sent | Options |
|---|---|---|
| Inside the 24-hour window (the client wrote to us in the last 24 h) | **Interactive list** (up to 10 rows; we use 4) | 1. I will pay · 2. Need more time · 3. I have a query · 4. More options |
| Outside the window | The **approved utility template** (Meta must approve it) with quick-reply buttons | the same four, as quick replies whose payloads carry the reminder |
| After "More options" (always inside the window: the client just wrote) | **Reply buttons** (at most 3; we use 2) | Already paid · Stop WhatsApp |

Template to submit to Meta (category *Utility*, language English): the body above, with `{{1}}` business name, `{{2}}` invoice(s), `{{3}}` amount(s) with currency, `{{4}}` due or overdue phrase, and four quick-reply buttons with the titles above. **Whether Meta shows all four buttons or collapses them behind "See all options" is Meta's choice, and approval is Meta's decision: until it is approved only clients who wrote in the last 24 hours can be reached.**

**3. What each choice does.** The questions we send back are fixed wording (see D82), only inside the 24-hour window the client just opened.

| Client taps | NoChase asks | Becomes | Takes effect | Then |
|---|---|---|---|---|
| **I will pay** | "On what date will you pay?" | a *proposed promise* in Replies | only when a person approves (same code as the reply form) | reminders pause until the date plus grace; if still unpaid the daily check saves the promise as broken and prepares a **fresh draft for approval** (never sent) |
| **Need more time** | "By what date do you need? You can add a reason." | a *hold request* in Replies | only when a person accepts (a dated manual hold) | when the hold ends and it is unpaid, a fresh draft is prepared; rejecting creates nothing |
| **I have a query** | "Please write your question" | a *query*, saved against the invoice(s), flagged in Replies | **reminders pause at once** (new hold type `customer_query`) | a person resolves it **and explicitly resumes** follow-up (two choices: resolve and resume, or resolve and keep the pause; Resume is a separate action) |
| **Already paid** | "What date did you pay? Add a reference if you have one." | *Payment reported: verification required* | **reminders pause at once** (the existing "client says paid" hold) | the invoice is **never** marked paid by this. "Verified" is accepted only once the payment is recorded (or synced). If it can't be verified, follow-up resumes on or after the check date, with a note (the existing no-override rule) |
| **Stop WhatsApp** (or the word STOP) | a confirmation | WhatsApp opt-out for that contact | **immediately**: evidence kept (when, which message), approved WhatsApp reminders are withdrawn, drafts are rebuilt as email | email is a separate channel: not touched |

**4. Safe handling.** Dates are read only when clear ("20 December", "Dec 20 2026", "2026-12-20", "tomorrow"); "5/12" or "next week" is **never guessed**: the client is asked once more, then the words go to a person as they are. A reply that can't be tied to a reminder with confidence (a button from another message, an unknown code, free words with no open question) goes to **manual review** with no invoice attached, and the person chooses. Repeated, delayed and malformed webhooks change nothing twice.

## What already existed (reused, not rebuilt)
`channel` enum, `contacts.phone_e164` / `preferred_channel` / opt-in columns, `reminders.channel` / `template_vars`, the email send path (`prepareSend`, `completeSend`, allowlist, kill switch `businesses.sending_enabled`, idempotency, "unknown" outcomes), `recordPromise`, `addHold`, the "client says paid" claim and its check date, `customer_responses`, the daily check and its batches, the audit trail, the Replies page, the Settings integration cards.

## Newly built
- **Database** (new migrations, applied to the TEST project only):
  - `20261214000100_m13_whatsapp.sql`: `customer_query` hold type; `meta` as a delivery provider; opt-in wording / by, opt-out source and message id on contacts; `whatsapp_messages` (inbound markers, no text: the 24-hour window and duplicate protection); `whatsapp_reply_items` (the proposals); `whatsapp_outbound` (our fixed replies); `private.whatsapp_health`; functions `whatsapp_window_open`, `messages_sent_today` (**one daily limit for email and WhatsApp**), `whatsapp_route`, `whatsapp_delivery_status`, a channel-aware `complete_delivery`. Row-level security on every new table.
  - `20261214000200_m13_route_fallback.sql`: a contact who agreed to WhatsApp but was never messaged can still write STOP.
- **API:** `whatsapp.ts` (Meta provider, fake, signature, payload reader, STOP words, button codes, date reader), `whatsapp-flow.ts` (the conversation and the review actions), `routes-whatsapp.ts` (signed webhook, review actions, contact controls, status). Changed: `templates.ts`, `reminders.ts` (channel in drafts), `sending.ts` (WhatsApp send branch, shared limit), `routes-m3.ts` (`releaseHold` extracted), `rules.ts` (the new hold), `routes-m4/m5/m7.ts`, `app.ts`, `server.ts`, the Supabase function entry.
- **Web:** `components/WhatsApp.tsx` (replies, contact card, Settings tile, draft preview), wired into Replies, the client page, Drafts/Approvals, Settings → Integrations, the dashboard Replies tile and the bell. **No new page.**

## Requirements
| ID | What |
|---|---|
| REQ-WA-001 | `WhatsAppProvider` with `MetaCloudWhatsApp` (real, off without credentials) and `FakeWhatsApp` (tests) |
| REQ-WA-002 | Backend safety, in order: kill switch (default off) → test-phone allowlist → ONE daily limit → a delivery row before the call. Meta has no duplicate protection, so an unclear outcome is never retried |
| REQ-WA-003 | Opt-in record: who, when, source, the wording. Without it no WhatsApp reminder. After a STOP a person cannot switch it back on |
| REQ-WA-004 | "Remind by" Email (default) / WhatsApp per contact; falls back to email whenever the contact is not eligible |
| REQ-WA-005 | Same fact-check, approval bound to the content (now with the channel and the phone), 48-hour expiry and final re-check as email. WhatsApp wording is fixed (no editing, no AI rewording) |
| REQ-WA-006 | One reminder per client per cycle across both channels (the 7-day gap reads every delivery) |
| REQ-WA-007 | Window rule: interactive list inside, approved template outside; no template set = waits with a plain reason |
| REQ-WA-008 | Webhook: Meta's handshake and a signed POST (X-Hub-Signature-256), 401 otherwise; delivery statuses sent → delivered → read, never backwards |
| REQ-WA-009 | Client replies are proposals; approval runs the same code as the reply form; nothing marks an invoice paid |
| REQ-WA-010 | STOP is immediate and WhatsApp-only, with evidence |
| REQ-WA-011 | 131026 (not on WhatsApp): the contact moves to email and the undeliverable reminder is cancelled. 131031 (account locked) and any other failure: shown to the team, never retried automatically, and the reminder window is given back |
| REQ-WA-012 | Settings tile: Not set up / Ready / Needs attention (Meta's error). No secret is ever returned |
| REQ-WA-013 | Everything is in the activity trail (reply received, proposed, approved, rejected, resolved, resumed, opt-in, opt-out, our fixed replies) |
| REQ-WA-014 | Email behaviour unchanged (all earlier tests pass) |

## Safety (the non-negotiables)
- A reply never marks an invoice paid and never confirms a promise or a hold. Business approval is required.
- STOP takes effect at once. The kill switch, the allowlist and the one daily limit apply to our fixed replies too.
- Never to a number outside the allowlist; never while the kill switch is off; with no credentials there is no real provider at all.
- No WhatsApp reminder goes out while the webhook app secret is missing: every incoming call from Meta would be refused, so a client's STOP could not be heard (V13-05, added after the audit). The reminder waits, still approved.
- A contact who has switched WhatsApp off (their own STOP, or a person withdrew it) gets no automatic reply to a later tap or message, except the confirmation of the STOP itself (V13-06, added after the audit).
- The existing approval and final re-check run again right before every send (invoice open, balance, holds, disputes, opt-outs).
- Meta's template approval and account restrictions are not worked around.

## Decisions
- **D79** WhatsApp through Meta's Cloud API (Nasreen's go-ahead recorded; **Meta only, confirmed by Razeen 2026-12-15**, relayed by Nasreen). **D80** Promises in the menu. **D81** developer defaults. **D82** (below).
- **D82, for Razeen:** the fixed-wording replies in the table above (a question for a date, a thank-you, a stop confirmation) are sent **automatically** when a client taps, inside the window the client opened. This is an exception to "every message needs approval of its exact content" (PRD rule 2), asked for in Nasreen's approved workflow. They contain no invoice facts, no links and no threats, are counted in the daily limit, and are skipped (with the reason recorded) whenever the kill switch is off, the phone is not allowed, the window is closed or the limit is reached. **There was no off-switch until 2026-12-16** (corrected 2026-12-14, audit V13-01: an earlier version of this paragraph said they could be switched off with no other change, which was wrong). If Razeen does not approve, a switch has to be built (a code change); until then the replies go out whenever the kill switch is on, the phone is on the allowlist, the window is open and the limit is not reached. A contact who has switched WhatsApp off gets none except the confirmation of that STOP. **Update 2026-12-16: Razeen approved this as recommended (relayed by Nasreen), on four conditions** (the eight texts as listed, a per-business off-switch, the other safeguards kept, the STOP confirmation always sent). **The off-switch is built (2026-12-16):** Settings, Sending, "Automatic WhatsApp replies" (Admins change it; default on; audited). With it off, a client's tap sends no reply and becomes a visible note for a person (any pause is kept); the STOP confirmation still goes. See D82 in `decisions.md`.
- D81 #4 changed: the **client's own words are kept on the reply item** (that is the record the plan asks for); the raw message marker keeps no text.

## Not built / blocked
- **Live use is blocked** by the Meta account lock (error 131031) and by Meta's approval of the template. Nothing here was sent to Meta.
- Not built: real numbers per business, Embedded Signup, business verification, per-message billing, SMS, calls, a "START" re-opt-in, replying to a client's free text (a person answers in WhatsApp or email).
- Needs Razeen: nothing open from the 2026-12-16 answers (D82 to D86 are approved as recommended); the **subscription price is deferred** ("can be fixed later"). **Fees answered 2026-12-15 (Razeen, relayed by Nasreen):** NoChase pays Meta for the one shared number and recovers the cost through the subscription (amends D79 point 3). Still to set: the subscription price and per-business limits (not built), and Meta's written confirmation that one account may serve many businesses.

## Needs from Nasreen
1. Clear what Meta's Health Status API reports (read-only GET, run 2026-12-15): the **WABA is BLOCKED by a payment-method error (141006)**, the **business is LIMITED (not verified, 141010)** and the **app is not subscribed to the message webhook**; the phone number itself is available. Add a payment method to the WABA (it carries NoChase's costs: per Razeen, relayed 2026-12-15, NoChase pays Meta), then run the same check again. If error 131031 remains with the WABA available, open a Business Support ticket with the WABA ID, the phone number ID and the `fbtrace_id`. Business verification can run in parallel (it is slow and is needed for production).
2. When unlocked: a permanent system-user token, the app secret, a verify token you choose, set as function secrets on the **test** project first (then demo): `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ALLOWLIST` (your test phones), `WHATSAPP_TEMPLATE_REMINDER` once Meta approves it. Then, in the Meta app, the webhook address `…/functions/v1/api/webhooks/whatsapp` with the `messages` field.
3. Apply the two migrations to the **demo** project after the tests pass (they are applied to test only).

## Simulation mode (added 2026-12-16)
**Why:** Meta blocks all delivery (131031) while it reviews the business, and there is no registered company behind NoChase, so approval is uncertain. Nasreen asked for a simulator so a demo does not depend on Meta. Razeen should be told; it changes no rule he approved.

- **Switch:** Settings > Sending, per business, Admin only, audited, **off by default** (`businesses.whatsapp_simulation`).
- **On-screen phone:** `/whatsapp-simulator`. It shows the reminder with its buttons; a person presses them or writes as the client, and the WhatsApp replies list beside it reacts. It is opened from Settings, Integrations, Replies and a WhatsApp reminder. The word "Simulation" is always visible.
- **Same logic:** drafts, approval, the facts re-check, the 7-day gap, the reply flow, pauses and STOP are the real code.
- **What does not apply, because nothing leaves NoChase:** the sending kill switch, the test-phone list, Meta's set-up, the template and the daily limit. All of them are unchanged for real messages.
- **Nothing reaches Meta while it is on,** not even an answer to a real message. A real message is still recorded and a real STOP still works, but its confirmation is not sent. That is an exception to D82 condition 4, only while the mode is on.
- **Know before a demo:** a simulated reminder is marked as sent and counts for the 7-day gap; a simulated STOP opts the contact out for good, as a real one does, so use a spare client for it; emails are not simulated. A simulated first reminder does not need Meta's approved template, but a real one does.

## Risks
Meta lock and approval timing; the template path and Meta's real payload shapes are tested against the fake and Meta's documentation, not live; Meta policy on "debt collection" (our reading, not Meta's); free test limits (about 5 recipients); the shared test project makes long test runs slow (see issues.md).
