# Milestone 15 implementation report: send invoices from NoChase, the WhatsApp invoice PDF, and the morning sync

## Current local sync follow-up (2026-12-18)

Read-only Supabase migration-history checks confirmed that TEST has `20261218000100` through `20261218000400` applied, and demo/live has its existing M13/M14 history through `20261217120000` but no M15 versions. TEST's recorded `00400` is the older SQL: it deletes selected old `sync_runs` and its duplicate guard checks only `read_ct = 0`. The local revised `00400` removes that deletion and checks all active queue messages. Do not reapply or rewrite TEST's applied migration.

No additional `00700` is needed: `00500` is the forward correction that replaces the old enqueue path with an inert function and installs the guarded morning enqueue. TEST needs `00500` then `00600`; demo/live needs local `00100` through `00600` in order. The old deletion, if it removed any TEST rows, cannot be reversed by a migration without a backup. No migration was applied and no database or deployment state was changed in this work session.

Local verification on the current dirty M15 snapshot: API and web typechecks passed; API production build passed; 8 targeted API test files passed (169 tests), including `m15-sync-schedule.test.ts` (4/4); 12 web test files passed (107 tests); web production build passed to a temporary output directory. The Edge Function check was attempted but blocked when Deno could not resolve `registry.npmjs.org`; it is not a pass. The database-backed M15 tests were not run because they write synthetic records. PostgreSQL execution and live queue behavior remain unverified.

Branch `milestone-15-send-invoice-auto-sync`. Built 2026-12-17. Plan: `../proposals/send-invoice-whatsapp-auto-sync.md`. Decision: **D89**
(approved in chat by Nasreen on 2026-12-17; Razeen's confirmation to be relayed before the live release).

**State.**
- M15 migrations `00100`–`00400` are recorded on TEST; `00500` and `00600` remain local. Demo/live has no M15 migrations. This does not establish the deployed Edge Function code version.
- All tests use stand-ins (FakeEmail, FakeWhatsApp, FakeBooks): nothing reached Resend, Meta, Kapso or Xero.
- Not tried with the real services yet: an email with the PDF to a test inbox, and the PDF to a joined test phone through Kapso. Both need a deploy to the test server first.

**Sync direction update (2026-12-18, Nasreen):** the hourly and after-push sync described in the original M15 implementation is superseded. The intended behavior is one morning sync of invoices and payments before the daily check, plus manual Sync now. Local `00500` removes old hourly/daily enqueuers and installs the guarded daily job; `00600` archives only eligible visible, unleased legacy automatic jobs. Both remain unapplied. The database integration test remains pending.

## What a user sees
1. On an issued invoice made in NoChase, a new card **Send to the client**, with **By email**, **On WhatsApp** and **View the PDF**.
2. Choosing a channel shows exactly what goes: to whom, the subject, the message and the attached `Invoice <number>.pdf`. If something stops it (sending switched off, not a test inbox, no WhatsApp agreement, the 24-hour window), the reason is shown and **Send** stays disabled.
3. Pressing **Send** approves that exact content. The result is shown (sent, not sent, or not sure), and the invoice's history gains a line.
4. Sent before? The card says when and to whom, and asks for **Send it again** to be ticked first.
5. The Xero pages say the books sync once each morning before the daily check, or when a person presses Sync now. Older hourly runs remain labelled as automatic sync in history.
6. The invoice page's WhatsApp reminder wording is the new, shorter one (see below).

## The email (wording drafted for D89)
- Subject: `Invoice <number> from <business>`
- Text: `Hello <contact name>,` / `Please find attached invoice <number> for <amount with currency code>, due on <date>.` / `If you have any questions, just reply to this email.` / `Thank you,` / `<business>`. A paid invoice says "(paid, thank you)" instead of the due date.
- From "<business> via NoChase", replies go to the business's accounts email (required).

## What was built

### Database: `20261218000100_m15_send_invoice_auto_sync.sql` (recorded on TEST)
- `invoice_sends`: one row per attempt (channel, provider, recipient, the exact words, content hash, unique key, result `pending / sent / failed / unknown`, who). Row-level security: members read their own business's rows; Admins and Members add rows as themselves; only the sender completes their own row.
- `private.messages_sent_today()` also counts invoice sends: **one daily limit** for reminders, WhatsApp replies and invoices.
- The original daily job (`nochase-daily`, 01:30 UTC) queues the accounting sync before the daily reminder check; the sync includes invoices and payments. `00500` is the forward correction for the older TEST `00400`; it prevents repeat jobs after queue completion, serializes concurrent enqueue calls, backs off recent failures and retires the legacy enqueuer. `00600` handles eligible queued legacy automatic messages.

### Server
- `invoice-pdf.ts`: the PDF, made on the server with `pdf-lib` (MIT, plain JavaScript, also on the Supabase runtime). Same content as the approved browser PDF (D63 to D65; no bank details). The built-in font covers Western European letters only, so amounts use the currency code (`INR 1,000.00`) and any other character prints as `?` instead of failing. More lines run onto more pages, with the column names repeated.
- `invoice-send.ts`: preview, then phase 1 (every check again, for exactly the confirmed content, then the `pending` row), phase 2 (the PDF and the provider call, outside the transaction), phase 3 (the outcome). Gates in order: made in NoChase and issued (not draft or void), a billing contact who hasn't opted out, the allowlist (test inboxes or test phones), the accounts email, the kill switch, the provider, WhatsApp agreement, the 24-hour window or an approved invoice template, a send in progress or of unknown outcome, "send again" confirmed, the daily limit. Sending an invoice is not a reminder: it does not touch the 7-day gap.
- `routes-m15.ts`: `GET /invoices/:id/send-preview`, `POST /invoices/:id/send` (10 a minute), `GET /invoices/:id/pdf` (any role of the business, 20 a minute).
- `email.ts`: attachments for Resend.
- `whatsapp.ts`: a `document` message, `upload()` to Meta's `/media` (and Kapso's copy of it), a document header on a template, and `WHATSAPP_TEMPLATE_INVOICE`. Kapso still sends no templates.
- `templates.ts`: the new reminder wording (five variables: client, business, invoice numbers, amount, due date) and the invoice template's wording. Variables never hold line breaks.
- `accounting-sync.ts`: old `auto` queue entries remain supported while they drain; the scheduled morning run is the only new automatic sync.
- `invoice-push.ts`: approved Xero pushes remain available; they no longer queue an accounting sync after a push.
- `routes-m3.ts`: history lines for the sends.

### Screens
- `SendInvoice.tsx` on the invoice page (Admin and Member; issued invoices made in NoChase). Viewers see nothing new except the PDF route.
- `Xero.tsx`, `Accounting.tsx`: the morning schedule and manual sync are described; historical automatic runs remain identifiable.

### WhatsApp templates
`whatsapp-templates.md` lists both texts, sample values and buttons for submission to Meta. **Not submitted**: Meta is locked until business verification passes. The reminder template keeps its four buttons, because the reply handling depends on them (the proposal mentioned three; changing the buttons is a separate change to the WhatsApp reply flow).

## Tests (test project)
- `test/m15.test.ts`: existing PDF, email, WhatsApp, and sync coverage is retained; DB-backed morning tests are not run in this local preparation because they write synthetic records. `test/m15-sync-schedule.test.ts` checks the schedule migrations and absence of post-push scheduling; it passed 4/4.
- Updated: `test/m13.test.ts` (the new reminder wording and five template variables).
- Web: type check and build. The Send card checked in light and dark with made-up data.

## Known limits
- Names in non-Latin scripts print as `?` in the PDF (the browser PDF still shows them). A Unicode font would add about 300 KB to the server.
- Kapso's media upload is written like Meta's `/media`; it has not been tried against Kapso yet.
- The invoice template works only after Meta approves it, and only with Meta.
- Current cron and queue contents were not queried; `00600` checks its cron prerequisites when applied.
