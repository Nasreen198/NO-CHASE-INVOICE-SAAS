# Milestone 9: create invoices

Branch `milestone-09-create-invoices`. Source: Razeen's list (D54 #1), change CHG-21, decisions D63 (Nasreen's answers) and D64 (to confirm).
Depends on M8 (live). WhatsApp stays on hold (D55).

## Goal
A business can make an invoice inside NoChase, with lines and tax, and download it as a PDF. Once issued, it is
chased exactly like an imported invoice.

## Scope and requirements
| ID | What | Source |
|---|---|---|
| REQ-INV-001 | New-invoice form: client (existing, or new with a billing email), currency, issue date, due date or payment terms, PO number, lines (description, quantity, unit price), one tax rate, notes; live subtotal, tax and total | D63 #1 |
| REQ-INV-002 | Numbering: business prefix + running number (e.g. INV-0001); the next free number, skipping numbers already used (also by imports); can be changed while a draft; unique per business | D63 #2 |
| REQ-INV-003 | Draft → **Issue**: drafts are editable and never chased; issuing locks the invoice and puts it under the normal rules (balance, status, priority, reminders) | D64 #1 |
| REQ-INV-004 | After issuing: **void** (with a reason) and optionally re-issue as a new invoice; both audited. Payments are recorded as today | D64 #2 |
| REQ-INV-005 | PDF download: business name, address, tax number, billing email; client name, address and contact; invoice number, dates, PO; lines, subtotal, tax, total in the invoice's currency; notes; "Payment details: please contact us" (no bank, card or UPI details) | D63 #3, #4 |
| REQ-INV-006 | Settings > Business gains optional address, tax number and billing email, plus invoice prefix; Clients gain an optional address | D63 #4 |
| REQ-INV-007 | Admins and Accounts team create, edit drafts, issue and void; Viewers read and download | D64 #3 |

## Database (new migration)
- `public.invoice_lines (id, business_id, invoice_id, position, description, quantity numeric(12,3) > 0, unit_price_minor bigint >= 0, line_total_minor bigint)`, with RLS by business and links tied to the same business.
- `public.invoices` gains:
  - `source` (`import` / `created`);
  - `subtotal_minor`, `tax_rate` numeric(5,2) between 0 and 100, `tax_minor`;
  - `notes`, `issued_at`, `voided_reason`.

  For created invoices, `total_minor` = subtotal + tax (checked in the database).
- `public.businesses` gains `address`, `tax_number`, `billing_email`, `invoice_prefix` (default `INV-`) and `next_invoice_number`.
- `public.customers` gains `address`.
- Number allocation in one locked step, so two people can't get the same number.
- Money stays bigint minor units with the currency's exponent.
- Line total = round half-up(quantity × unit price); tax = round half-up(subtotal × rate / 100). Both are computed by the API and checked.

## API
- `POST /invoices`: create a draft.
- `PATCH /invoices/:id`: edit a draft only.
- `DELETE /invoices/:id`: discard a draft.
- `POST /invoices/:id/issue`: number confirmed, lines locked, lifecycle `open`, audited.
- `POST /invoices/:id/void`: reason required; refused if payments exist unless they are reversed first.
- `GET /invoices/:id` returns lines for created invoices; `GET /invoices/next-number`.
- Draft invoices are excluded from balances, priority, reminders and the dashboard. They show in the Invoices list as "Draft".
- Roles checked before the body; a foreign id gets 404 and a security audit event (as today).

## Web
- **Invoices:** a "New invoice" button and form (one column on phones).
- **Invoice page for a draft:** Edit, Issue, Discard. For an issued invoice: Download PDF, Void.
- **PDF in the browser** with `pdf-lib` (open source, MIT; fonts that cover ₹ € £ ¥ and other currency signs).
- **Settings > Business:** the new fields.
- **Client page:** address.

## Acceptance
- An Admin creates an invoice for a new client with two lines and 18% tax. The total matches subtotal + tax to the minor unit, in INR, JPY (0 decimals) and KWD (3 decimals).
- The draft isn't chased. After **Issue** it appears in Priority when overdue, and a reminder can be drafted from it like any imported invoice.
- Two people creating invoices at the same moment get different numbers. A number used by an import is skipped.
- The PDF opens, shows every field, and contains no bank, card or UPI details. Long names and many lines flow onto a second page.
- A Viewer can't create, edit, issue or void (403), but can download.
- No sideways scrolling at 375 px; accessibility checks pass; all earlier tests pass.

## Assets
- **Invoice layout:** Nasreen approves a picture of the PDF layout before the PDF is built.
- **Fonts for the PDF:** an open-licence font (e.g. Inter or Noto Sans, OFL) bundled with the app.

## Risks
- Tax rules differ by country (GST, VAT, sales tax). M9 shows one rate and its amount only. It doesn't claim tax compliance or produce a GST/VAT-format invoice.
- PDF fonts and non-Latin client names: a font that covers the scripts in the sample data is needed. Checked with Hindi and Tamil names.
- Created invoices overlap with accounting tools (CHG-21). Kept simple on purpose.

## Open questions
- D64 (flow, roles, PDF library, download only) to confirm.
- Invoice layout picture to approve.
