# 22. Functional Requirements

## 22.1 How to read the requirements

**Priorities:**
- **P0:** essential for the MVP.
- **P1:** important improvement; it may be simplified or partly built.
- **P2:** future.

**Fields:** every P0 requirement lists its description, business purpose, user value, expected system behaviour, measurable acceptance criteria, dependencies and edge cases. P1 and P2 requirements are outlined and get full detail before they are scheduled.

**Conventions:** money is in integer minor units with an ISO currency; dates are evaluated in the business time zone; every state change writes an audit event.

## 22.2 Requirements FR-01 to FR-27

{{include path="docs/prd/nochase-prd-v2.md" from="### FR-01" to="## 7. Non-Functional Requirements"}}

## 22.3 Requirement summary

| ID | Requirement | Feature | Priority |
|---|---|---|---|
| FR-01 | Business account and roles | — | P0 |
| FR-02 | Invoice and customer CSV import | — | P0 |
| FR-03 | Import validation | — | P0 |
| FR-04 | Payments recording | F10 | P0 |
| FR-05 | Balance and partial payments | F10 | P0 |
| FR-06 | Status engine and follow-up rules | F5 | P0 |
| FR-07 | Why unpaid + next step | F2 | P0 |
| FR-08 | Next action and dated holds | F5 | P0 |
| FR-09 | Promise to pay | F5 | P0 |
| FR-10 | Already paid? hold | F1 | P0 |
| FR-11 | Priority list that explains itself | F7 | P0 / P1 |
| FR-12 | One fact-checked draft per customer | F8, F3 | P0 / P1 AI |
| FR-13 | Right-recipient check | F9 | P0 |
| FR-14 | Approval | F3 | P0 |
| FR-15 | Final re-check | F4 | P0 |
| FR-16 | Sending via Resend (email) and Twilio (WhatsApp) | — | P0 email; P1 WhatsApp |
| FR-17 | Response recording + paste a reply | F6 | P0 / P1 AI |
| FR-18 | Dispute and opt-out holds | — | P0 |
| FR-19 | Scheduling and escalation | F5 | P0 |
| FR-20 | Audit log | — | P0 |
| FR-21 | Dashboard and invoice views | F2, F7 | P0 |
| FR-22 | Settings and kill switch | — | P0 |
| FR-23 | AI usage control | — | P1 |
| FR-24 | Employee invoice assignment | — | P1 |
| FR-25 | Customer payment-behaviour insight | F7 | P1 |
| FR-26 | Own-Gmail sending via OAuth | — | P2 |
| FR-27 | WhatsApp (P1, sandbox demo); Xero/QuickBooks/Zoho Books/Tally sync | — | P1 / P2 |

# 23. Data Model and State Machines

## 23.1 Ownership and isolation

Every table except `businesses` carries `business_id`. Row-level security allows access only where the signed-in user has a membership in that business. The backend never trusts a `business_id` sent by the browser; it derives it from the membership.

## 23.2 Entities

{{include path="docs/prd/nochase-prd-v2.md" from="| Entity | Key fields" to="**Not added**"}}

## 23.3 Relationships in words

- **Business and people:** a **business** has many **memberships** (users with roles), **customers**, **import batches**, **reminders** and **audit events**.
- **Customers:** a **customer** has many **contacts** (exactly one billing contact to send) and many **invoices**.
- **Invoices:** an **invoice** has many **payments** (payments, credit notes, reversals), **holds**, **promises** (one open at a time) and **disputes** (one open at a time).
- **Reminders:** a **reminder** belongs to one customer and covers one or more invoices. It has at most one active **approval** and zero or more **email deliveries** (at most one successful).
- **Customer responses:** a **customer response** covers one or more invoices and, once confirmed, creates promises, holds or disputes.

## 23.4 Important database constraints

| Constraint | Why |
|---|---|
| `unique (business_id, invoice_number)` | No duplicate invoices |
| `check (currency in supported list)` and `check (total_minor > 0)` | Valid money |
| Payment currency = invoice currency (trigger) | No mixed-currency balances |
| Partial unique index: one open promise per invoice; one open dispute per invoice | Unambiguous state |
| `unique (idempotency_key)` on deliveries | One send per approval, across both channels |
| Unique active approval per reminder | No double approvals |
| Audit events: insert only (no update/delete grants) | Tamper-evident history |

## 23.5 Reminder state machine

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> blocked : fact/policy/gate fails
    blocked --> draft : regenerated
    draft --> approved : approve (hash stored)
    approved --> draft : edited or facts changed
    approved --> queued : send requested
    queued --> blocked : final re-check fails
    queued --> sent : provider OK
    queued --> failed : send error
    failed --> queued : user retries (gate re-runs)
    draft --> cancelled : dispute / opt-out / settled
    approved --> cancelled : approval expired (48 h)
    sent --> [*]
    cancelled --> [*]
```

## 23.6 Promise and claim state machines

| Record | States | Transitions |
|---|---|---|
| Promise | open → kept / broken / cancelled | kept: payments since recording ≥ amount; broken: today > date + grace and not kept; cancelled: replaced by a new promise or dispute opened |
| Claim (client says paid) | open → verified / partially verified / not found | verified: balance reaches 0; partial: some payment, balance > 0; not found: check date passes |
| Dispute | open → resolved_upheld / resolved_rejected | Person decides; note required |

## 23.7 Why explicit state machines matter

Explicit states make every situation testable. For example, "approved, then the balance changed" has exactly one defined result: back to `draft`. Without explicit states, edge cases become bugs.

# 24. CSV Import Specification

## 24.1 Why strict formats

Exports from Xero, QuickBooks, Zoho Books, Tally or spreadsheets often use digit grouping (`1,500.00`, or `1,50,000` in Indian-style grouping) and local date orders such as `DD/MM/YYYY` or `MM/DD/YYYY`. These are ambiguous across tools and countries. The MVP accepts **one exact format** and gives a clear error with an example. The user fixes the file once, and every later import is reliable *(design choice)*.

## 24.2 Invoices CSV

| Column | Required | Format / rule | Example |
|---|---|---|---|
| invoice_number | Yes | Unique per business | `INV-104` |
| customer_name | Yes | Matched case-insensitively; new name creates a customer (shown in preview) | `Kite Studio` |
| contact_name | No | Text | `Accounts team` |
| contact_email | Yes for sending | Valid email | `finance@kite.example.com` |
| currency | Yes | ISO code, case-insensitive, stored uppercase; supported list | `USD` |
| total | Yes | Digits with optional `.` and up to 2 decimals; no commas or symbols | `1000.00` |
| issue_date | Yes | `YYYY-MM-DD` | `2026-10-01` |
| due_date | One of these | `YYYY-MM-DD` | `2026-10-31` |
| terms_days | One of these | Integer ≥ 0; due = issue + terms | `30` |
| po_number | No | Text | `PO-7781` |
| status | No | `draft` or `open` (default `open`) | `open` |

## 24.3 Payments CSV

| Column | Required | Rule | Example |
|---|---|---|---|
| invoice_number | Yes | Must exist in this business | `INV-104` |
| amount | Yes | As `total`; > 0 | `400.00` |
| currency | Yes | Must equal the invoice currency | `USD` |
| paid_on | Yes | `YYYY-MM-DD`, not in the future | `2026-11-14` |
| reference | No | Used for duplicate detection | `REF4471` |
| kind | No | `payment` (default), `credit_note`, `reversal` | `payment` |

## 24.4 Validation errors (examples)

| Problem | Message shown |
|---|---|
| `US$` as currency | Row 3, currency: Invalid currency code |
| `XAU` (not a money currency) | Row 4, currency: Currency not supported |
| `10.5` on a JPY invoice | Row 5, total: JPY has no decimal places, e.g. 10 |
| `1,500.00` or `1,50,000` (any digit grouping) | Row 7, total: Use digits and a dot, e.g. 1500.00 |
| `31/10/2026` | Row 8, due_date: Use YYYY-MM-DD, e.g. 2026-10-31 |
| due before issue | Row 9, due_date: before issue_date |
| due and terms disagree | Row 10: due_date and terms_days disagree |
| duplicate invoice number in file | Row 12, invoice_number: duplicate of row 5 |
| payment for unknown invoice | Row 2, invoice_number: Invoice not found |
| payment currency differs | Row 3, currency: Payment currency must match invoice currency (USD) |
| duplicate payment | Row 6: Duplicate of an existing payment (same invoice, amount, date, reference) |

## 24.5 Preview and commit

1. **Upload:** parse the file and validate every row. Nothing is saved yet.
2. **Preview:** tabs for New, Changes (existing invoice with a different total or due date; a reason is required), and Errors.
3. **Commit:** possible only when there are **0 errors** (proposed D8). Everything is saved in one database transaction.
4. **Afterwards:** an import batch is recorded, audit events are written, and the freshness timestamp is updated (payments).

## 24.6 Safety details

- **Encoding and size:** UTF-8, with or without BOM; maximum 5,000 rows or 5 MB.
- **Formula injection:** values starting with `=`, `+`, `-` or `@` are stored as text and escaped on export.
- **Locked invoices:** settled or void invoices cannot be changed by import.

# 25. Reminder Drafting, Templates and Fact-Check

## 25.1 Templates first

Templates are predictable, free and easy to fact-check. AI wording is an optional P1 improvement and goes through the same checks.

| Template | Used when |
|---|---|
| First reminder | First reminder for these invoices |
| Follow-up | 2nd or 3rd reminder |
| Partial payment | Any invoice in the group has a payment |
| Broken promise | Promise date + grace passed |
| PO request | Hold reason "missing PO" (asks for a PO, not payment) |

## 25.2 What every draft must contain

- Business name and a human sign-off.
- For each invoice: number, original amount, amount received (if any), **balance due** and due date.
- The total due per currency.
- A clear request: a payment date, or a reply if something is wrong.
- **No** fees, interest, threats, legal terms, payment links or marketing.

## 25.3 The facts snapshot

The snapshot is a JSON object saved with the draft, holding the invoice numbers, amounts (minor units), currency, due dates, received amounts, the customer name, the recipient and the reminder number. Drafts are built **only** from the snapshot.

## 25.4 Fact-check algorithm

1. Extract every money amount, date and invoice number from the subject and body.
2. Each amount must equal an original, received, balance or total in the snapshot (same currency).
3. Each date must equal a due date or promise date in the snapshot.
4. Each invoice in the snapshot must appear. No other invoice number may appear.
5. No snapshot invoice may be settled, disputed or held at check time.
6. The totals per currency must equal the sum of balances.
7. Any failure blocks approval and names the problem.

## 25.5 Policy check

The forbidden-phrase list (Chapter 15) is matched case-insensitively, in subject and body. Any match blocks approval and names the phrase.

## 25.6 AI wording (P1)

- **What the model receives:** only the snapshot and the user's optional note ("mention our new project is on track").
- **Instructions:** do not add amounts, dates, fees, claims or links.
- **Checks:** the output goes through the same fact and policy checks.
- **Fallback:** a timeout or error means the template is used.
- **Logging:** every call is recorded in `ai_calls`.

# 26. Approval, Final Re-check and Sending

## 26.1 The approval record

| Field | Meaning |
|---|---|
| approved_by, approved_at | Who and when |
| content_hash | Hash of subject + body + recipient + facts snapshot |
| expires_at | approved_at + 48 h (proposed D4) |
| invalidated_at | Set on edit, facts change or expiry |

## 26.2 Approval rules

- Only Admin or Member can approve; Viewers cannot. With "Admin-only approval" on, only Admins can.
- **Bulk approve** only for drafts without warnings; each still gets its own record.
- **"Not now"** requires a hold reason and end date.
- **Editing after approval** invalidates the approval (back to `draft`).

## 26.3 The final re-check sequence

1. Load the reminder and its approval. Confirm the hash matches the current content.
2. For every invoice in the reminder: run the chase gate G11, G1–G10 with **today's** data.
3. Recompute balances. If any balance differs from the snapshot, regenerate the draft and require re-approval.
4. Check the recipient: billing contact unchanged, not opted out, on the allowlist (MVP); for WhatsApp, a recorded opt-in and no STOP.
5. Check the business: `sending_enabled` is true.
6. Check the daily limit (Resend free plan: 100/day). If it is reached, set status "waiting for quota".
7. Only then send.

## 26.4 Sending and idempotency

- **Key:** idempotency key = reminder_id + approval hash.
- **Before calling:** a `deliveries` row is written with status `sending`.
- **The call:** Resend or Twilio is called with the idempotency key.
- **The result** is stored as `sent` or `failed`.
- **Duplicates:** a repeated call with the same key returns the stored result and sends nothing.

## 26.5 Failure handling

| Failure | Status | User sees | Retry |
|---|---|---|---|
| Gate fails at re-check | `blocked` | Reason | After the cause is fixed: new approval if content changed |
| Quota reached | `queued` (quota wait) | "Waiting for quota" | Automatic next day (still re-checked) |
| Resend / Twilio error or timeout | `failed` | "Send failed: retry?" | Manual; re-check runs again |
| Number not on WhatsApp | `failed` | "Not on WhatsApp: send by email?" | Manual, by email |
| Provider rejects credentials | `failed` | "Configuration error" | Admin fixes the secret |

# 27. Security, Privacy and Non-Functional Requirements

## 27.1 Non-functional requirements

{{include path="docs/prd/nochase-prd-v2.md" from="| Area | Requirement |" to="**Legal and privacy items to review"}}

## 27.2 Security controls in detail

| Control | Implementation |
|---|---|
| Authentication | Supabase Auth; the backend verifies the JWT on every call against the project JWKS (asymmetric keys) |
| Authorisation | The role is checked in the API; RLS in the database as a second layer |
| Tenant isolation | `business_id` derived from membership; foreign IDs return 404; CI tests with two businesses |
| Secrets | Render environment variables; never in the frontend; the Supabase service key only in backend jobs |
| Provider webhooks | Resend and Twilio signatures verified; schema checks; idempotent handling |
| Direct screen reads | Browser uses the user's JWT with the public anon key; RLS on every table; no service key in the browser |
| Input validation | Fastify JSON schemas; CSV validation; response schemas to avoid leaking fields |
| Rate limits | Login, import and send endpoints |
| AI data | Redaction before sending; minimal facts; `data_collection: deny` |
| Audit | Append-only; security events for cross-tenant attempts |

## 27.3 Privacy

- **Synthetic data only** until founder and legal approval.
- **No bank account, card or payment-handle (e.g. UPI) credentials anywhere.**
- **Client contact data:** name, email, phone (for WhatsApp), opt-in and opt-out status only.
- **Hosting:** region (D9): EU (Frankfurt) recommended for a worldwide launch, pending Razeen.
- **Retention:** configurable once advised (Chapter 16).

## 27.4 Retention

- **Audit events and reminders:** kept while the business account is active (default), exportable by the Admin.
- **Deletion and retention rules:** await legal advice on record-retention and erasure rules in the five regions researched in Task 2 (US, UK, EU, Australia, India; Chapter 16). Not legal advice; no compliance is claimed.

## 27.5 Incident response (summary)

- **Any wrong reminder** is a Sev-1 incident:
  1. Admin uses the kill switch.
  2. Investigate using the audit log.
  3. Fix the rule.
  4. Add a regression test.
  5. Inform the affected business.
- **Any cross-tenant exposure** is also Sev-1, plus a legal review.
