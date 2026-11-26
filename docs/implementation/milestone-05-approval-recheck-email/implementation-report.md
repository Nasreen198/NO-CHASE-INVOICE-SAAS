# Milestone 5: implementation report

**Branch:** `milestone-05-approval-recheck-email`. **Builder:** Claude (AI pair) with Nasreen. **Dates:** 2026-11-26/27.
**Decisions used:**
- **D1:** Resend.
- **D2:** any Admin/Member approves; an Admin-only setting.
- **D4:** approvals expire after 48 h.
- **D10:** no domain; test inbox only.
- **D45:** jobs, region.
- **R-M4b-1:** sending must be idempotent.

## Built
| Area | What | Files |
|---|---|---|
| Database (migration 1700, **test project only**) | Delivery state `pending` (written *before* the provider call); `recipient` and `content_hash` on deliveries; `approvals.invalidated_reason`; `reminders.sent_at`; `private.emails_sent_today()` (account-wide count for the daily limit; returns a number only) | `supabase/migrations/20261126001700_m5_sending.sql` |
| Email provider | Resend: `Idempotency-Key` header, 10 s timeout, sender **"<Business> via NoChase" <onboarding@resend.dev>**, `reply_to` = the business's reply-to email. A fake provider for tests (it can't send) | `apps/api/src/email.ts` |
| Approval (FR-14) | Approve: role check; **Admin-only setting** → member 403; only a draft whose checks passed; a **confirmation is required** when the recipient is shared with another client; staleness check; content hash; **48 h** expiry; one active approval (concurrent → 409). **Bulk approve** only drafts with no warnings. **Not now:** manual holds with a reason and an end date on each invoice, and the draft is cancelled. **An edit after approval** goes back to draft (the approval is voided) | `apps/api/src/sending.ts`, `routes-m5.ts`, `routes-m4.ts` |
| Final re-check and send (FR-15, FR-16, FR-22) | **Phase 1** (one transaction) checks, in order: <br>1. an active, unexpired approval for exactly this content <br>2. every invoice still chaseable: "Settled", "Disputed", "On hold: …" or the rule's reason <br>3. the facts unchanged (a part payment rebuilds the draft and asks for approval again) <br>4. **allowlist** (test inboxes only) <br>5. **kill switch** (queued) <br>6. the existing delivery (a replay sends nothing) <br>7. **daily limit** (queued "Waiting for quota") <br>Then a `pending` delivery row is written. **Phase 2:** the provider call, outside any transaction. **Phase 3:** sent or failed, recorded. On success: `reminder_count` + 1, `last_reminder_at`, and the approval marked used. **No automatic retry**; a person's retry re-runs every check and reuses the same idempotency key | `sending.ts`, `routes-m5.ts` |
| Rules | Sent deliveries already drive the minimum-gap rule (G10). After a send, the same client can't be reminded for 7 days (tested) | `status.ts` (unchanged) |
| Web | The approval queue shows statuses in words: Ready to approve, Approved, Waiting, Sent, Failed, Blocked. "Approve all N without warnings". The review page adds an approve panel (recipient confirmation), **Send now / Try sending again**, the approval's expiry time, "Not now", and the sent time | `apps/web/src/pages/Drafts.tsx`, `lib/api.ts` |
| Settings | The sending switch confirms **on the page**: `window.confirm` is blocked in embedded browsers, which was found during the real test | `apps/web/src/pages/Settings.tsx` |
| Edge Function | Email settings from the function's secrets: `RESEND_API_KEY`, `EMAIL_ALLOWLIST`, `EMAIL_FROM_ADDRESS`, `DAILY_EMAIL_LIMIT` | `supabase/functions/api/index.ts`, `server.ts` |

## Found and fixed while building
1. **The fact check rejected valid drafts when a client's name is part of its invoice numbers** (client "Acme", invoice "ACME-001"). The name was removed first and broke the invoice number. Invoice numbers are now matched before names. A regression test was added in `m4-unit.test.ts`.
2. **Throwing inside the send transaction would undo the regenerated draft** (and the reset of an expired approval). Those cases now return a result, and the route reports 409 after the transaction has committed.
3. **The send and bulk-approve routes validated their input before the role**, so a viewer got 400 instead of 403. The role is now checked first, as in every route.
4. **The sending switch did nothing in the app's browser pane** (`window.confirm` is blocked there). It now confirms on the page.

## Tests (test project, synthetic data; fake provider unless stated)
- **`m5.test.ts`: 18/18:**
  - **Approval:** T01, plus viewer and Admin-only cases; T02 (edit voids the approval); T13 (concurrent approvals).
  - **Sending:** T06 (one email); T07 (replay sends nothing); the minimum gap after sending.
  - **Final re-check:** T03 (payment → Settled); T04 (dispute → Disputed); T05 (part payment → new draft); hash tampering → blocked.
  - **Safety switches:** T08 (allowlist); T09 (kill switch, then sent); T10 (daily limit); T11 (provider failure, then a person's retry).
  - **Other:** approval expiry, "Not now", a viewer can't send, nothing is sent without approval.
- **`m4-unit.test.ts`:** 66/66, plus the new "Acme / ACME-001" regression test.
- **Live on the deployed TEST function** (2026-11-26/27, Nasreen's session):
  - **T08 live:** a reminder still addressed to the client's own contact was **blocked**, with 0 emails.
  - **T12 live:** after the billing contact was changed to the test inbox, the old drafts were cancelled ("Recipient changed") and a new one was made, approved and sent. **Exactly one email arrived in Nasreen's Gmail Inbox** from "Webverse Arena via NoChase", subject "Payment reminder: NC-1006 (Webverse Arena)", €9,800.00 due 14 Aug 2026. Resend's message id is recorded on the delivery.
- **Web:** 12/12.
- **Full API suite:** see `validation-report.md`. An earlier run was disrupted by the free test database resetting connections; the affected files re-ran clean except finding 3 above, which is now fixed.

## Not done in Milestone 5 (by design)
- **Queued reminders aren't sent automatically** when the switch is turned on or the quota resets. A person presses Send. The daily job in **Milestone 6** will pick up queued items.
- **Resend delivery webhooks** (delivered, bounced) aren't wired. Deliveries record "sent", which means the provider accepted the email. That's optional for the demo (M5 security note).
- **The demo project:** migration 1700, the function update and the Resend settings come after the audit and Nasreen's go.

## Choices made while building (to confirm)
1. **The From name is the business name plus "via NoChase"** (PRD FR-16 wording). Without a domain, the address is `onboarding@resend.dev`.
2. **"Not now"** puts a manual hold, with the given reason and end date, on every invoice in the reminder, and cancels the draft.
3. **A failed send** keeps the same idempotency key on retry, so if the "failure" was a timeout after Resend had in fact sent it, Resend won't send it twice.
4. **"Queued" covers three waits:** sending switched off, the daily limit, and "sending now". The reason is shown.
