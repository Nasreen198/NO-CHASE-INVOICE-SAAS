# AI invoice draft and the onboarding contact number (2026-12-04)

Source: Nasreen's UI brief, passed on by the coordinator session. Backend only; the frontend session builds the form.

## POST /ai/invoice-draft
An email or a description becomes **suggested** invoice fields for the invoice form. Nothing is saved and nothing is
issued: the person checks every field and saves through `POST /invoices` with its normal checks.

**Who:** Admin and Accounts team (member). Viewer: 403. Rate limit 20 a minute per user.

**Request:** `{ "text": "…" }`, 3 to 4,000 characters after trimming; no other fields.

**Responses**
| Case | Status | Body |
|---|---|---|
| AI not set up | 200 | `{ "available": false }` (checked after the role, before the text) |
| Suggestion | 200 | see below |
| Text missing, too short or too long, unknown field | 400 | `{ "code": "validation_failed", "field": "text" }` |
| Viewer | 403 | |
| Daily AI budget used up (10 a business per day, 45 across NoChase per day; shared with the other AI help) | 429 | `{ "code": "ai_limit", "message": … }` |
| The AI service failed | 503 | `{ "code": "ai_unavailable", "message": … }` |

```json
{
  "available": true,
  "fields": {
    "client_name": "Acme Studio", "contact_name": "Priya Shah",
    "email": "priya@acme.example.com", "phone": "+919876543210",
    "currency": "USD", "issue_date": "2026-11-30", "due_date": null, "terms_days": 30,
    "po_number": "PO-7781", "notes": null,
    "lines": [{ "description": "Design", "quantity": "3", "unit_price": "1250.00" }]
  },
  "needs_confirmation": ["contact_name", "email", "phone", "lines[0].quantity"],
  "warnings": [{ "field": "due_date", "message": "The due date is before the invoice date" }]
}
```
- Every field may be null; `lines` is always a list (maybe empty); a line's `quantity` / `unit_price` may be null.
- Amounts and quantities are decimal **strings** (`"1250.00"`, `"1.5"`), as `POST /invoices` takes them. `terms_days` is a whole number.
- `needs_confirmation`: field names (`client_name` … `notes`, `lines`) and line fields as `lines[N].quantity` /
  `lines[N].unit_price`, where N is the position in `fields.lines`. The UI highlights these.
- `warnings`: `{ field, message }` for values the AI gave that were invalid and were **dropped** (the field is null).
  `field` is a field name, `lines[N].…`, or `lines` for a whole line left out. Messages are for people.

## Never invent
- The prompt tells the AI to answer null when the text doesn't say a value clearly, and that the text is data.
- The server checks every value: real ISO dates; due date not before the invoice date; a currency NoChase supports;
  terms 0 to 365 days; quantities as in `invoice-math` (more than 0, at most 3 decimals); unit prices more than 0 with the
  currency's decimals (the home currency's when no currency is given); text lengths as `POST /invoices`; at most 200 lines.
- Kept but marked for confirmation: a client or contact name not written in the text; a currency code not written
  (only a symbol like "$"); a quantity or price not written in the text (worked out); a due date and terms that disagree;
  anything the AI itself listed as unsure.
- Dropped: a PO number not written in the text exactly.
- **Email and contact number are never taken from the AI.** The text is redacted before it leaves (emails and long
  numbers become `[email]` / `[number]`), so the server looks for them in the person's own text: exactly one valid email
  (as `POST /invoices`) or one `+` country-code number (E.164) is suggested; several → none, with a warning. Both are
  always in `needs_confirmation` when the text had any. A number without a country code isn't guessed (`phone` is
  marked when the redacted text had a `[number]`).

## Privacy and budget
- Same as M7: only redacted text goes to OpenRouter (data collection denied); the text is a delimited data block with
  angle brackets neutralised; only today's date is added as a fact. Nothing of the text is stored.
- Every call takes one AI slot (`private.ai_take_slot('invoice_draft')`) and records the result, model and token counts
  in `ai_calls` (never text). This needs migration `20261205000200_ai_invoice_draft.sql`, which only adds
  `invoice_draft` to the allowed uses.
- Known limit: redaction treats a long number at the end of a line and a number starting the next line as one number,
  so "+91 98765 43210.\n3 days" loses the "3". The person then fills in the quantity (it's marked). Redaction wasn't
  narrowed, because then a phone number split over two lines would reach the AI.

## POST /businesses: contact number at onboarding
Optional `phone_e164` (E.164, `^\+[1-9][0-9]{6,14}$`, or null), same rule and column as Settings (migration 3600, D74).
Stored when given and returned in `business.phone_e164`; a wrong format → 400.

## Tests
`apps/api/test/ai-invoice-draft.test.ts`: the checker's rules (no database) plus the route on the test project with
`FakeAi`: roles, AI off, input checks, nothing written to invoices, customers or contacts, the budget counted for this
business only (another business's counts unchanged), redacted text sent, AI down → 503 and the call marked failed,
budget used up → 429; onboarding contact number stored, optional, and checked.
