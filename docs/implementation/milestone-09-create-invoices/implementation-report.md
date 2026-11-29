# Milestone 9: implementation report

Branch `milestone-09-create-invoices`. Scope: `milestone.md`, decisions D63, D64 and D65, change CHG-21.

## What was built
**Database (migration `20261129002600_m9_create_invoices.sql`, on the test project only)**
- `public.invoices` gains:
  - `source` (import / created);
  - `subtotal_minor`, `tax_rate`, `tax_minor`, `notes`, `issued_at`, `voided_reason`.

  A check makes a created invoice always add up: total = subtotal + tax.
- `public.invoice_lines`:
  - tied to an invoice of the same business;
  - RLS like every business table;
  - lines can only be removed while the invoice is a draft.
- `public.businesses` gains `address`, `tax_number`, `billing_email`, `invoice_prefix` (default `INV-`) and `next_invoice_number`. `public.customers` gains `address`.
- `private.invoice_number(take)`: the next free number (prefix + 4 digits), skipping numbers already used, also by imports. Taking one locks the business row, so two people get different numbers. A discarded draft's number isn't reused.
- `private.discard_draft`: removes a draft made in NoChase only if it was never issued and has no payments or reminders.

**API (`routes-m9.ts`, `invoice-math.ts`)**
- Routes:
  - `GET /invoices/next-number`;
  - `POST /invoices` (draft);
  - `PATCH /invoices/:id` (drafts only);
  - `DELETE /invoices/:id` (discard a draft);
  - `POST /invoices/:id/issue`;
  - `POST /invoices/:id/void` (reason required; refused while payments count);
  - `PATCH /clients/:id/address`.
- Exact maths: quantities in thousandths, tax in hundredths of a percent, half-up rounding to the currency's minor unit (0, 2 or 3 decimals).
- A new client can be added from the form, with a billing contact.
- Roles are checked before the body (Admins and Accounts team write; Viewers read). Another business's id answers 404 and is logged.
- Issuing and voiding re-check the client's open reminder draft, as imports do.
- **Imports can't change an invoice made in NoChase.** The row is refused with a clear message.
- Settings accepts address, tax number, billing email and invoice prefix. The invoice detail returns lines and the new fields; the client page returns the address.

**Website**
- **Invoices:** a "New invoice" button.
- **New-invoice form:**
  - client (existing or new);
  - invoice number (next free one, editable while a draft);
  - currency, issue date, due "in N days" or "on a date", PO;
  - lines (description, quantity, unit price) with add and remove;
  - tax rate and notes;
  - live subtotal, tax and total.

  Each line's quantity and price have their own screen-reader names.
- **Invoice page for a created invoice:**
  - lines and totals;
  - Download PDF (or draft PDF);
  - Edit, Issue and Discard for drafts;
  - Void with a reason for issued invoices;
  - a voided invoice shows its reason.
- **PDF (D65):** the browser's "Save as PDF", in the approved layout:
  - business details, INVOICE and number, Bill to, dates, lines, subtotal / tax / total, notes;
  - "Payment details: please contact …";
  - DRAFT or VOID marks.

  All text is escaped. Hindi and Tamil text render correctly.
- **Settings → Business:** address, tax number, billing email, invoice number prefix.
- **Client page:** an address you can add or change.

## Tests
- API `test/m9.test.ts`: 20/20. Covers:
  - maths (half-up, 0/2/3 decimals, tiny tax);
  - draft, edit, issue, void (with and without payments), discard;
  - drafts not counted or chased;
  - numbering (skips imported numbers, two at once, discarded numbers not reused);
  - imports refused;
  - Viewer 403 on every write;
  - another business 404 and logged;
  - draft-only line removal;
  - validation;
  - KWD and JPY;
  - an issued created invoice gets a reminder draft that passes the fact check.
- Web: 32/32. Includes the form's accessibility check (M9-T12) and the printable page (M9-T09: approved parts, escaping, no payment details, DRAFT and VOID marks).
- Checked by hand, locally against the test project with a synthetic user:
  - made INV-0001 with the approved example (₹75,000 + GST 18% ₹13,500 = ₹88,500; live totals matched);
  - saved it as a draft, then issued it (status "Sent: due 2026-12-29", lines locked);
  - checked the PDF page;
  - Tamil and Hindi text, and a `<script>` tag shown as text;
  - no sideways scrolling at 375 px on the form, the invoice page, Invoices and Settings.

## Deviations and decisions
- **D65:** PDF through the browser's Save as PDF instead of pdf-lib (Nasreen, 2026-11-29).
- A discarded draft's number isn't reused, which leaves a gap in the sequence. That is common practice, and the audit log shows the discard.

## Remaining
- The M9 audit, then the rollout: migration 2600 to demo, function deploy, merge.
- M10 (Composio mail) and M11 (accounting sync) follow, each after its gate.
