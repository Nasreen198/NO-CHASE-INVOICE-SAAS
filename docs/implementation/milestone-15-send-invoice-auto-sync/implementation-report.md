# Milestone 15 implementation report: send invoices from NoChase, the WhatsApp invoice PDF, and the 15-minute sync

Branch `milestone-15-send-invoice-auto-sync`. Built 2026-12-17. Plan: `../proposals/send-invoice-whatsapp-auto-sync.md`. Decision: **D89**
(approved in chat by Nasreen on 2026-12-17; Razeen's confirmation to be relayed before the live release).

**State.**
- The migration is applied to the **test** project only. Nothing is deployed: neither server has this code yet.
- All tests use stand-ins (FakeEmail, FakeWhatsApp, FakeBooks): nothing reached Resend, Meta, Kapso or Xero.
- Not tried with the real services yet: an email with the PDF to a test inbox, and the PDF to a joined test phone through Kapso. Both need a deploy to the test server first.

## What a user sees
1. On an issued invoice made in NoChase, a new card **Send to the client**, with **By email**, **On WhatsApp** and **View the PDF**.
2. Choosing a channel shows exactly what goes: to whom, the subject, the message and the attached `Invoice <number>.pdf`. If something stops it (sending switched off, not a test inbox, no WhatsApp agreement, the 24-hour window), the reason is shown and **Send** stays disabled.
3. Pressing **Send** approves that exact content. The result is shown (sent, not sent, or not sure), and the invoice's history gains a line.
4. Sent before? The card says when and to whom, and asks for **Send it again** to be ticked first.
5. The Xero pages say the books sync **every hour**, every morning and on Sync now. Automatic runs are labelled "Automatic sync (every hour)".
6. The invoice page's WhatsApp reminder wording is the new, shorter one (see below).

## The email (wording drafted for D89)
- Subject: `Invoice <number> from <business>`
- Text: `Hello <contact name>,` / `Please find attached invoice <number> for <amount with currency code>, due on <date>.` / `If you have any questions, just reply to this email.` / `Thank you,` / `<business>`. A paid invoice says "(paid, thank you)" instead of the due date.
- From "<business> via NoChase", replies go to the business's accounts email (required).

## What was built

### Database: `20261218000100_m15_send_invoice_auto_sync.sql` (applied to TEST only)
- `invoice_sends`: one row per attempt (channel, provider, recipient, the exact words, content hash, unique key, result `pending / sent / failed / unknown`, who). Row-level security: members read their own business's rows; Admins and Members add rows as themselves; only the sender completes their own row.
- `private.messages_sent_today()` also counts invoice sends: **one daily limit** for reminders, WhatsApp replies and invoices.
- `sync_runs.trigger` may be `auto`. `private.enqueue_auto_sync()` queues a light sync for each connected business with no run in the last 55 minutes, and removes quiet automatic runs older than 2 days (the latest good run is always kept, because the next run reads "changes since" it). pg_cron job `nochase-books-sync`, `7 * * * *` (hourly; migration `20261218000300` moved it from every 15 minutes to stay inside Composio's free plan of about 10,000 calls a month: one sync is about 3 calls, so about 2,200 a month per project. The TEST project's schedule uses calls too.)

### Server
- `invoice-pdf.ts`: the PDF, made on the server with `pdf-lib` (MIT, plain JavaScript, also on the Supabase runtime). Same content as the approved browser PDF (D63 to D65; no bank details). The built-in font covers Western European letters only, so amounts use the currency code (`INR 1,000.00`) and any other character prints as `?` instead of failing. More lines run onto more pages, with the column names repeated.
- `invoice-send.ts`: preview, then phase 1 (every check again, for exactly the confirmed content, then the `pending` row), phase 2 (the PDF and the provider call, outside the transaction), phase 3 (the outcome). Gates in order: made in NoChase and issued (not draft or void), a billing contact who hasn't opted out, the allowlist (test inboxes or test phones), the accounts email, the kill switch, the provider, WhatsApp agreement, the 24-hour window or an approved invoice template, a send in progress or of unknown outcome, "send again" confirmed, the daily limit. Sending an invoice is not a reminder: it does not touch the 7-day gap.
- `routes-m15.ts`: `GET /invoices/:id/send-preview`, `POST /invoices/:id/send` (10 a minute), `GET /invoices/:id/pdf` (any role of the business, 20 a minute).
- `email.ts`: attachments for Resend.
- `whatsapp.ts`: a `document` message, `upload()` to Meta's `/media` (and Kapso's copy of it), a document header on a template, and `WHATSAPP_TEMPLATE_INVOICE`. Kapso still sends no templates.
- `templates.ts`: the new reminder wording (five variables: client, business, invoice numbers, amount, due date) and the invoice template's wording. Variables never hold line breaks.
- `accounting-sync.ts`: trigger `auto`; a quiet automatic run writes no audit entry; an unreachable service on an automatic run isn't retried by the queue.
- `invoice-push.ts`: after a push job sent something to Xero, a light sync is queued a minute later (once).
- `routes-m3.ts`: history lines for the sends.

### Screens
- `SendInvoice.tsx` on the invoice page (Admin and Member; issued invoices made in NoChase). Viewers see nothing new except the PDF route.
- `Xero.tsx`, `Accounting.tsx`: the 15-minute wording and the "Automatic sync" label.

### WhatsApp templates
`whatsapp-templates.md` lists both texts, sample values and buttons for submission to Meta. **Not submitted**: Meta is locked until business verification passes. The reminder template keeps its four buttons, because the reply handling depends on them (the proposal mentioned three; changing the buttons is a separate change to the WhatsApp reply flow).

## Tests (test project)
- `test/m15.test.ts`, 18 tests: the PDF (valid file, characters the font lacks, many pages, the route and another business), email (roles, every gate, the attachment, once only, send again, changed content, failed and unknown, drafts/void/imported/opted out, the daily limit), WhatsApp (agreement, test phones, window closed, the approved template with the uploaded PDF, a failed upload, simulation mode), the hourly sync (queued once per 55 minutes in a rolled-back transaction, quiet run without audit, a failure not retried).
- Updated: `test/m13.test.ts` (the new reminder wording and five template variables).
- Web: type check and build. The Send card checked in light and dark with made-up data.

## Known limits
- Names in non-Latin scripts print as `?` in the PDF (the browser PDF still shows them). A Unicode font would add about 300 KB to the server.
- Kapso's media upload is written like Meta's `/media`; it has not been tried against Kapso yet.
- The invoice template works only after Meta approves it, and only with Meta.
- On TEST, the 15-minute job now runs for TEST's connected Xero organisation (read only).
