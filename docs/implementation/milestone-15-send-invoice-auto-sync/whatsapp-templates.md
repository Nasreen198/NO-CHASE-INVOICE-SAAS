# WhatsApp templates to submit to Meta (M15, D89)

Meta must approve each template before NoChase can use it outside the 24-hour window. Meta is locked for NoChase until business
verification passes, so **nothing is submitted yet**. Nasreen submits them in Meta's WhatsApp Manager when verification is done
(agents never sign in to Meta).

## 1. Payment reminder (replaces the D86 wording)
- Category: Utility. Language: English (`en`). Name: a new one, for example `payment_reminder_v2` (Meta doesn't allow editing an approved template's variables). Set `WHATSAPP_TEMPLATE_REMINDER` to the new name.
- Body (must match `WHATSAPP_TEMPLATE_BODY` in `apps/api/src/templates.ts` exactly):
  > Hello {{1}}, a reminder from {{2}}: invoice {{3}} for {{4}} was due on {{5}}. Please choose an option below.
- Sample values: {{1}} Tom Baker · {{2}} Orbit Digital · {{3}} NC-1004 · {{4}} USD 2,500.00 · {{5}} 13 Nov 2026
- Quick-reply buttons, in this order (the reply handling expects these four): **I will pay** · **Need more time** · **I have a query** · **More options**. "Already paid" is under More options, as now.

## 2. Invoice with the PDF (new)
- Category: Utility. Language: English (`en`). Name: `invoice_ready`. Header: **Document**. Set `WHATSAPP_TEMPLATE_INVOICE=invoice_ready`.
- Body (must match `WHATSAPP_INVOICE_TEMPLATE_BODY`):
  > Hello {{1}}, {{2}} has sent you invoice {{3}} for {{4}}, due on {{5}}. The PDF is attached. If you have a question, reply here. Thank you.
- Sample values as above; sample document: any one-page PDF.
- No buttons.

## Until then
- Kapso's sandbox (tests and demo): the PDF goes as a document message only inside the 24-hour window after the tester writes.
- Simulation mode: the PDF shows on the on-screen phone; nothing leaves NoChase.
