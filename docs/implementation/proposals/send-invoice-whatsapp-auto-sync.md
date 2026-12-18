# Proposal: send invoices from NoChase, a WhatsApp invoice message, and automatic sync

Asked for by Nasreen on 2026-12-17. The invoice delivery work was built in M15; see its implementation report. The sync proposal below is superseded by the update recorded here.
(Done on branch `improve/website-speed-and-contact`, same day: faster loading, skeleton loaders, contact number on the invoice page.)

**Sync direction update (2026-12-18, Nasreen):** the hourly/after-change sync proposal below is superseded. Keep one automatic sync every morning before the daily check, including invoices and payments; keep manual Sync now; do not sync hourly or after pushes/other events.

## 1. Send the invoice to the client from NoChase (email with the PDF attached)

**Today:** the PDF is made by the browser ("Save as PDF"), and the person sends it themselves. The server can't make a PDF, and NoChase's emails have no attachments.

**Proposed:**
- The server makes the PDF with `pdf-lib` (plain JavaScript; works in the Supabase Edge Function), using the same layout as the approved invoice (D63 to D65, no bank details).
- A **Send to client** button on an issued invoice. It opens a preview: who it goes to, the subject, the message and the PDF. Pressing **Send** is the human approval.
- The email goes through Resend with the PDF attached. It passes the same gates as reminders: the kill switch (`sending_enabled`, off by default), the email allowlist (test inboxes only), the daily limit, one idempotency key per send, and an audit entry. A timeout counts as "unknown", never "not sent" (CHG-17).
- The timeline shows "Invoice sent to … on …". Sending again needs a new click and shows a warning that it was already sent.

**Needs Razeen's approval:** (a) the email wording; (b) whether a Member may send, or Admins only; (c) whether sending counts against the reminders' 7-day gap.

## 2. WhatsApp: the invoice PDF and a better reminder template

**Rules that limit this (not NoChase's choice):**
- The first message to a client on WhatsApp must be a template that Meta approved. Meta is locked for NoChase until business verification passes (no registered company; review pending since 2026-12-16).
- Kapso's sandbox (D88, tests and the demo only) **cannot send templates**. It can send a PDF only as a reply within 24 hours of the tester's own message, and only to phones that joined with Kapso's code.

**Proposed:**
- **Now (sandbox):** a "Send invoice PDF on WhatsApp" action that sends a document message (the PDF from part 1) inside the 24-hour window, with every NoChase gate (approval, kill switch, test-phone list, STOP). The button says why when the window is closed.
- **Later (Meta, after verification):** a new utility template `invoice_ready` with the PDF as its header:
  "Hello {{1}}, {{2}} has sent you invoice {{3}} for {{4}}, due on {{5}}. The PDF is attached. If you have a question, reply here. Thank you."
- **The reminder template, shorter and clearer** (it is the approved D86 wording, so any change needs Razeen):
  "Hello {{1}}, a reminder from {{2}}: invoice {{3}} for {{4}} was due on {{5}}. Please choose an option below." with the buttons Paid already / I have a query / Pay by a date. The client's name and the invoice number come first, so the message is clear in the notification preview.

**Needs Razeen's approval:** both template texts, and adding the PDF to the reminder template.

## 3. Automatic sync (invoices and payments) when something changes

**Today:** the books sync once a day (07:00 IST) or when someone presses Sync. Payments are already part of the sync.

**Proposed, in two steps:**
1. **Every 15 minutes, light sync.** The existing job queue asks Xero only for what changed since the last run (`If-Modified-Since`), so a quiet run is one or two calls. Only for businesses with a connected tool. A sync also runs right after NoChase pushes a payment or an invoice to Xero. The daily sync stays as a safety net.
2. **Instant (webhooks), later.** Xero can call NoChase when an invoice changes. This needs a webhook key on the Xero app, which Composio owns and which TEST and live share, so it needs setting up with Nasreen first.

**Limits to check:** Xero allows 60 calls a minute and 5,000 a day per organisation (96 light runs a day is far below that). Composio's free plan has a monthly limit on tool calls: about 96 runs × 2 to 3 calls × 30 days ≈ 6,000 to 9,000 a month per business. Check the plan before switching it on for live.

**Needs a decision:** the interval (15 minutes proposed), and the Composio limit checked by Nasreen.

**Decided 2026-12-17:** every **hour**, to stay inside Composio's free plan (Nasreen: "use only free plan").
