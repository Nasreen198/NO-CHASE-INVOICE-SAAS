# Payments MVP PRD v1: Payment Follow-Up Assistant (not a debt collector)

- **Version:** v1 (draft)
- **Date:** 2026-11-19
- **Developer / author:** Nasreen Banu A
- **Reviewer / approver:** Razeen Shaheed
- **Status:** Draft for founder sign-off. **Not approved for build** until the questions in section 21 are answered.
- **Builds on:** Task 1 research (docs/research/01-*), Task 2 state machine and safety cases (docs/research/02-*), core product and features (docs/product/core-product-and-features.md)
- **Companion:** [payments-acceptance-criteria.md](payments-acceptance-criteria.md) (15 user stories, edge cases, acceptance tests)

```callout
**One sentence:** a follow-up assistant that helps small agencies keep track of unpaid invoices and send polite, accurate reminders that a person approves. It **never** collects money, adds fees, threatens, or sends anything on its own.
- **Code decides, AI writes.** Statuses, amounts, dates and holds are exact rules; AI only helps with wording.
- **Nothing is sent without approval**, and every send is re-checked first.
- **Disputes and opt-outs are hard stops.**
- **All MVP data is synthetic. Reminders go to test inboxes only.**
```

## 1. Problem

Small B2B agencies and consultancies (3–30 people, no credit controller) chase late invoices by hand, using their accounting tool, email and memory. Task 1 and 2 research (desk research, no interviews yet) points to three problems:
1. **Wrong reminders:** a client who has paid, promised or disputed still gets chased. Reminders stop only once a payment is *recorded*.
2. **No reason on the invoice:** a sheet says "overdue" but not *why* (promise, dispute, missing PO).
3. **Forgotten follow-ups:** pauses with no end date, and promises nobody checks.

**Not a debt collector:** the product helps a business follow up with its own clients, politely and accurately. It does not collect, escalate legally, add charges or contact anyone without a person's approval.

## 2. Goals and non-goals

| ID | Goal | Measured by (section 18) |
|---|---|---|
| G1 | Never send a reminder that contradicts the invoice record (paid, disputed, promised, held, opted out) | S1, S2 |
| G2 | Every open invoice has a clear status, reason and next action | S4 |
| G3 | Reminders are accurate: amounts, dates and invoice numbers come from data | S3 |
| G4 | A person approves every message; nothing auto-sends | S2 |
| G5 | Weekly follow-up takes less effort than the current spreadsheet-and-email routine | S7 (pilot) |
| G6 | Tenants' data is fully isolated | S5 |

**Non-goals (never in this product):**
- collecting or holding money
- legal escalation
- adding fees or interest
- automatic chasing
- replacing accounting software

See section 19 for the precise MVP exclusions.

## 3. Users and roles

| Persona | Who | Main jobs |
|---|---|---|
| **Owner / operator (primary)** | Founder, MD or ops manager of a 3–30 person agency; often the only person doing follow-up | Import invoices, see what needs attention, approve reminders, record promises and disputes |
| **Bookkeeper (secondary)** | In-house or outsourced, part-time | Import payments, keep balances current, prepare drafts |
| **Client contact (recipient, not a user)** | Accounts-payable contact at the agency's client | Receives approved reminders; replies by email (outside the product) |

| Role | Permissions |
|---|---|
| **Admin** | Everything in their tenant: users, settings, import, approve, send, holds, kill switch, audit log |
| **Member** | Import, draft, approve and send, record promises, disputes and holds; cannot manage users or settings |
| **Viewer** | Read-only (dashboard, invoices, audit log) |

A single-person business has one Admin who can draft and approve their own reminders (founder question Q3).

## 4. MVP feature list

| ID | Feature | Top-10 link |
|---|---|---|
| F1 | Business account (tenant), users and roles | — |
| F2 | Customers and contacts (billing contact, opt-out flag) | #9 recipient check |
| F3 | Invoice entry and CSV import (invoices, payments) with validation | — |
| F4 | Status engine: lifecycle, overdue, partial, holds, reason and next step | #2, #5, #10 |
| F5 | Promise-to-pay recording with grace and broken-promise flag | — |
| F6 | "Client says paid" hold | #1 |
| F7 | Paste-a-reply: AI suggests a status, user confirms | #6 |
| F8 | Reminder drafts: templates first, AI when personalised, fact-checked, one per customer | #3, #8 |
| F9 | Approval queue with priority and reasons | #3, #7 |
| F10 | Pre-send re-check and no-send safeguards | #4 |
| F11 | Dispute and opt-out holds | — |
| F12 | Reminder schedule (next action date, minimum gap, escalation task) | #5 |
| F13 | Audit log | — |
| F14 | Dashboard summaries and "Needs you today" | #5, #7 |

## 5. Workflow (end to end)

1. **Import.** The user uploads an invoices CSV (and later payments CSVs). Rows are validated; errors are shown per row; nothing is saved until the user confirms the preview.
2. **Evaluate.** The status engine computes each invoice's position, balance, holds, reason and next step (section 7).
3. **Needs you today.** The dashboard lists ready-to-chase invoices (ranked, with reasons), ended holds, broken promises, unconfirmed "client says paid" holds and import warnings.
4. **Draft.** For ready invoices, the system groups by customer and creates **one draft per customer**: a template by default, AI only for personalised cases. Every draft is fact-checked against the record.
5. **Approve.** The user reviews each draft (facts, reason, recipient) and approves, edits, or chooses "Don't send now" (which sets a dated hold).
6. **Re-check and send.** Just before sending, the chase gate runs again. If anything changed, the draft returns to the queue with the reason. Otherwise it is sent (MVP: test inbox only) and logged.
7. **Schedule.** A next action date is set (default: 7 days, the minimum gap). After 3 unanswered reminders, an escalation task is created for the owner instead of a 4th reminder.
8. **Client replies (any time).** The user pastes the reply. AI suggests *claims paid / promise / dispute / missing PO / opt-out / question* and quotes the sentence it used. The user confirms, and the status engine updates.
9. **Payments arrive.** A payments CSV import updates balances, closes paid invoices, confirms "client says paid" holds and marks promises kept.

The visual version of this flow is in docs/design/core-flow-optimised.png. It is not reproduced here.

## 6. Data models

All records carry `tenant_id`. Every query is scoped to the current tenant. Money is stored as **integer minor units** with an ISO 4217 currency code. Timestamps are UTC; dates are evaluated in the tenant's time zone.

### 6.1 Business (tenant)
| Field | Type | Rules |
|---|---|---|
| tenant_id | id | Primary key |
| name | text | Required |
| time_zone | IANA tz | Required (e.g. Australia/Sydney); used for all date logic |
| default_currency | ISO 4217 | From the supported list (section 8.3) |
| sending_enabled | bool | Default **false**; global kill switch |
| settings | object | grace_days (3), min_gap_days (7), freshness_days (3), claimed_paid_check_days (5 business days), max_reminders_before_escalation (3) |

### 6.2 User
| Field | Type | Rules |
|---|---|---|
| user_id, tenant_id | id | A user belongs to exactly one tenant in the MVP |
| email, name | text | Required |
| role | enum | admin, member, viewer |

### 6.3 Customer and contact
| Field | Type | Rules |
|---|---|---|
| customer_id, tenant_id | id | — |
| name | text | Required; unique per tenant (case-insensitive) |
| contacts[] | list | Each: name, email (valid format), is_billing (exactly one billing contact required to send), opted_out (bool), opted_out_at, opted_out_reason |

### 6.4 Invoice
| Field | Type | Rules |
|---|---|---|
| invoice_id, tenant_id, customer_id | id | — |
| invoice_number | text | Required; unique per tenant |
| currency | ISO 4217 | Required; supported list; **cannot change after issue** |
| issue_date | date | Required for `open` |
| due_date | date | Required for `open`; ≥ issue_date; or derived from terms_days |
| terms_days | int ≥ 0 | Optional |
| total_minor | int > 0 | Required |
| lifecycle_status | enum | draft, open, paid, void (stored) |
| po_number | text | Optional |
| last_reminder_at | timestamp | Set on send |
| reminder_count | int | Sent reminders for this invoice |

**Computed, never stored:**
- balance_minor
- position: not_due / due_today / overdue
- days_late
- partially_paid
- display_status
- reason
- next_step
- chase_allowed

### 6.5 Payment and credit
| Field | Type | Rules |
|---|---|---|
| payment_id, tenant_id, invoice_id | id | Payment must reference one invoice (no auto-allocation in MVP) |
| amount_minor | int > 0 | — |
| currency | ISO 4217 | **Must equal invoice currency**, else rejected |
| paid_on | date | Required; not in the future |
| reference | text | Optional; with invoice_id, used for duplicate detection |
| kind | enum | payment, credit_note, reversal |
| source | enum | csv_import, manual |

### 6.6 Promise, dispute, hold
| Record | Fields | Rules |
|---|---|---|
| Promise | invoice_id, amount_minor, promised_date, channel (email/call/other), noted_by, status (open/kept/broken/cancelled) | promised_date ≥ today when recorded; one open promise per invoice |
| Dispute | invoice_id, reason (scope/rate/PO/wrong_amount/other), note, status (open/resolved_upheld/resolved_rejected), opened_by, resolved_by | Reason required; resolution note required |
| Hold | invoice_id, type (manual/missing_po/awaiting_client_approval/wrong_contact/claimed_paid/reopened_needs_review), reason, until (date), created_by, released_at | Manual hold requires `until`; claimed_paid until = claim date + 5 business days |

### 6.7 Communication (reminder)
| Field | Type | Rules |
|---|---|---|
| reminder_id, tenant_id, customer_id | id | — |
| invoice_ids[] | list | All belong to the customer and tenant (one reminder per customer) |
| recipient | email | Billing contact at draft time; re-checked at send |
| body, subject | text | — |
| source | enum | template, ai, ai_fallback_template |
| facts_snapshot | object | Invoice numbers, balances, currency, due dates used |
| content_hash | text | Hash of subject + body + recipient + facts |
| status | enum | draft, blocked, approved, sending, sent, failed, cancelled |
| approved_by, approved_at, approved_hash | — | Approval binds to content_hash |
| block_reason | text | From the chase gate or policy check |

### 6.8 Audit event
| Field | Type | Rules |
|---|---|---|
| event_id, tenant_id | id | — |
| at | timestamp (UTC) | — |
| actor | user_id or "system" | — |
| entity, entity_id | — | invoice, payment, reminder, hold, dispute, promise, contact, import, settings |
| action | text | e.g. invoice.imported, reminder.approved, reminder.blocked, hold.created, contact.opted_out |
| before, after | object | Changed fields |
| reason | text | Required for holds, disputes, overrides |

Append-only. No user can edit or delete audit events.

### 6.9 Import batch
- **Fields:** batch_id, tenant_id, type (invoices / payments), file_name, uploaded_by, row_count, accepted, rejected, errors[] (row, column, message), committed_at.
- **Freshness:** the latest committed payments batch sets `payments_imported_at`.

## 7. Invoice statuses and transitions

Full detail: docs/research/02-invoice-state-machine.md. Summary of the rules this PRD adopts:

| Stored lifecycle | Meaning | Allowed transitions |
|---|---|---|
| `draft` | Not issued | → open (issue), → void (discard) |
| `open` | Issued, balance may be > 0 | → paid (balance reaches 0), → void (only if no payments/credits) |
| `paid` | Balance ≤ 0 | → open (payment reversal) |
| `void` | Cancelled | Terminal: all changes rejected |

**Display status** is computed in this order of precedence:
1. Void
2. Draft
3. Paid (or *Paid: overpaid, needs review*)
4. Disputed
5. On hold: <reason>
6. Promised
7. Broken promise / Partially paid: overdue / Overdue (N days)
8. Partially paid / Due today / Sent: due <date>

**Safe follow-up rule (the chase gate).** A reminder may be drafted, approved or sent **only if all** of these pass:

| # | Check | If it fails |
|---|---|---|
| G11 | Invoice belongs to the current tenant (checked first) | Block and log a security event |
| G1 | Lifecycle is `open` | Block: "Not open (…)" |
| G2 | Balance > 0 | Block: "Nothing owed" |
| G3 | Overdue (today > due date in tenant time zone) | Wait: "Not due" |
| G4 | No open dispute | Block: "Disputed" |
| G5 | No active hold of any type except claimed paid | Block with hold reason |
| G6 | No open promise with today ≤ promised_date + grace | Wait: "Promised" |
| G7 | No claimed-paid hold | Block: "Client says paid: checking" |
| G8 | Billing contact exists, has a valid email, and is not opted out | Block: "Contact opted out" / "Contact problem" |
| G9 | Payments imported within freshness_days | Warn at approval; block at send |
| G10 | No reminder to this customer within min_gap_days | Wait: "Reminded recently" |

## 8. CSV import

### 8.1 Invoices CSV

| Column | Required | Format / rule |
|---|---|---|
| invoice_number | Yes | Unique per tenant; existing number → update (see 8.4) |
| customer_name | Yes | Matched case-insensitively; new name creates a customer (shown in preview) |
| contact_email | Yes for sending | Valid email; becomes billing contact if none exists |
| currency | Yes | ISO 4217, case-insensitive, trimmed, stored uppercase; must be in the supported list |
| total | Yes | Decimal with `.` and up to 2 decimals (e.g. `2500.00`); no thousands separators, no currency symbols |
| issue_date | Yes | `YYYY-MM-DD` only |
| due_date or terms_days | One of them | `YYYY-MM-DD`; or integer ≥ 0 (due = issue + terms); if both, they must agree |
| status | No | `draft` or `open` (default `open`); `paid` and `void` come from events, not import |
| po_number | No | Text |

### 8.2 Payments CSV

| Column | Required | Rule |
|---|---|---|
| invoice_number | Yes | Must exist in tenant |
| amount | Yes | As `total`; > 0 |
| currency | Yes | Must equal the invoice currency |
| paid_on | Yes | `YYYY-MM-DD`, not in the future |
| reference | No | Used with invoice_number + amount + date to detect duplicates |
| kind | No | payment (default), credit_note, reversal |

### 8.3 Validation and errors
- **Encoding and size:** UTF-8 (BOM allowed), comma-separated, header row required. Maximum 5,000 rows or 5 MB per file.
- **Supported currencies (MVP):** USD, GBP, EUR, AUD, NZD, CAD, SGD, INR. All use 2 decimal places.
- **Rejected codes:** codes that are not valid ISO 4217 (e.g. `US$`, `DOLLAR`, `XYZ`) are rejected with "Invalid currency code". Valid but unsupported codes (e.g. `JPY`, which uses 0 decimals) are rejected with "Currency not supported in MVP".
- **Row-level errors:** each error names the row, column and problem (for example "Row 7, due_date: before issue_date"). Valid rows are shown in a preview, and nothing is written until the user commits.
- **Commit rule:** the user can commit only if there are **0 errors**. Fix the file and re-upload. Partial commits are excluded to avoid half-imported data (founder question Q8).
- **Duplicate invoice numbers within one file** are rejected.
- **Formula injection:** text values starting with `=`, `+`, `-` or `@` are stored as plain text and escaped on export.
- **Audit:** every committed import creates an import batch and audit events.

### 8.4 Updating existing invoices
- **Changes require a reason:** an existing invoice_number with a different total or due date is shown as a **change** in the preview and requires a reason. Currency changes are rejected.
- **Paid or void invoices are locked:** updates are rejected (use a credit note or a new invoice).

## 9. Overdue calculation

- **today** is the current date in the **tenant's time zone**.
- **Positions:** `not_due` if today < due_date; `due_today` if today = due_date; `overdue` if today > due_date.
- **days_late** = today − due_date (whole days), shown only when > 0.
- **Due dates are not moved for weekends or holidays.** Sends are scheduled on business days only (Mon–Fri, configurable).
- **Recomputed on every read.** Nothing stores "overdue".
- **Due-date changes** after issue need a reason and are audited; overdue is recomputed immediately.

## 10. Partial payment handling

- **balance** = total − payments − credit notes + reversals. Partially paid = something paid/credited and balance > 0.
- **A late partial payment does not change the due date or days_late.** The invoice stays overdue if the balance is > 0.
- **On any payment or credit:**
  - pending drafts for that invoice are **withdrawn and regenerated**
  - approved-but-unsent reminders are **blocked at re-check**
  - the schedule keeps the minimum gap from the last reminder
- **Reminder wording** for a partially paid invoice thanks the client for the amount received and asks only for the **balance**.
- **Overpayment** (balance < 0): invoice becomes paid and flagged "overpaid: needs review". No refund action exists.
- **Unallocated or unknown-invoice payments are rejected in import** (no auto-allocation in the MVP).
- **Reversal** of a payment reopens a paid invoice with hold `reopened_needs_review` (no automatic reminder).

## 11. Promise-to-pay recording

- **Recorded fields:** amount (≤ balance), promised date (≥ today), channel, and who recorded it. One open promise per invoice. A new promise replaces the old one, and the old one is marked cancelled in the audit log.
- **While open:** reminders wait until promised_date + grace_days (default 3). Display: "Promised: <amount> by <date>".
- **Kept:** payments since recording cover the promised amount → promise kept.
- **Broken:** today > promised_date + grace and the promise is not kept. The invoice becomes chase-eligible with a "Broken promise" flag, and the owner gets **one** alert.
- **A part-payment below the promised amount** does not keep the promise. It stays open until the date and is then broken for the remainder.

## 12. Reminder draft generation

- **One draft per customer** covering all their chase-eligible invoices, with each invoice's number, balance, currency and due date. Different currencies are listed separately and never summed.
- **Templates first.** Built-in polite templates (first reminder, follow-up, partial payment, broken promise, PO request). AI is used only when the user asks to personalise, or for paste-a-reply classification.
- **Grounding:** the AI receives only the facts snapshot (invoice numbers, balances, dates, customer name, the user's note) and is told not to add amounts, fees, dates or claims.
- **Fact-check (always, including templates):**
  - every number and date in the draft must match the facts snapshot
  - every invoice in the snapshot must be mentioned
  - failure blocks approval and offers the template version
- **Policy check:** a forbidden-phrase list (threats, legal terms, collectors, fees, interest, penalties, "final demand") blocks approval and names the phrase.
- **AI failure or timeout:** the template draft is used (`source = ai_fallback_template`).
- **Cost control:** every AI call is logged (tenant, purpose, tokens, cost estimate). There is a monthly AI allowance per tenant; when it is reached, only templates are used.

## 13. Approval gates

- **Who approves:** only Admin or Member roles can approve. Viewers cannot.
- **What approval binds to:** the draft's **content_hash** (subject, body, recipient, facts). Any edit after approval, or any change to the facts, **invalidates the approval**.
- **Approval screen:** shows the facts used, why now, recipient, block or warning reasons, and the source (template or AI).
- **Bulk approve** is allowed only for drafts with no warnings. Each draft still gets its own approval record.
- **"Don't send now"** requires a hold reason and end date.
- **Approvals expire** after 48 hours if not sent (founder question Q4).
- **Re-check at send:** an approved reminder is not a promise to send. The chase gate decides at send time.

## 14. No-send safeguards

1. **No auto-send.** There is no code path that sends a reminder without an approval record matching the current content_hash.
2. **Tenant kill switch.** `sending_enabled` defaults to false; Admin only; changes are audited.
3. **MVP sink.** In the MVP, sending goes only to an allowlisted test inbox domain (e.g. `*.example.com`). Any other recipient is blocked ("Live sending not enabled").
4. **Chase gate at send.** G1–G11 re-run just before sending.
5. **One send per approval.** Idempotency key = reminder_id + approved_hash, so retries cannot double-send.
6. **Send failure.** Status becomes `failed` with the error. There is **no automatic retry**; the user sees "Send failed: retry?" and retrying re-runs the gate.
7. **Rate limits:** maximum 1 reminder per customer per min_gap_days, maximum 50 sends per tenant per day (MVP).
8. **No money actions anywhere.** No payment links, no bank details input, no card data.

## 15. Dispute and opt-out holds

| Event | Immediate effect | Who can end it | After it ends |
|---|---|---|---|
| **Dispute opened** (reason required) | All drafts for the invoice cancelled; approved reminders blocked; invoice shows "Disputed"; no new drafts | Admin/Member: resolve as *upheld* (then credit note or void) or *rejected* (note required) | Upheld: balance changes via credit note. Rejected: normal evaluation resumes; no reminder until the gate passes |
| **Contact opts out** (recorded by user, e.g. from a pasted reply) | Contact flagged opted out; all drafts to that contact cancelled; approved reminders blocked; owner task "Choose another billing contact or handle personally" | Admin/Member only: pick another contact as billing contact (audited). The opted-out contact cannot be un-opted except by the user with a recorded reason (founder question Q6) | Drafts are re-made for the new contact and need fresh approval |
| **Dispute and opt-out together** | Both apply; display shows Disputed (higher precedence); both must be cleared | — | — |

There is no "override and send anyway" button for disputes or opt-outs.

## 16. Audit log

- **Events recorded:**
  - imports
  - invoice create/update/void
  - payments, credits and reversals
  - promise create/kept/broken/cancelled
  - dispute open/resolve
  - hold create/release/expire
  - contact opt-out and billing-contact change
  - draft created/blocked/edited
  - approval and invalidation
  - send attempt/sent/failed
  - AI call
  - settings and kill-switch changes
  - security events (cross-tenant access attempts)
- **Fields:** see 6.8. Append-only, tenant-scoped, filterable by invoice, customer, user and date. Exportable as CSV by Admin.
- **Retention period:** to be decided (founder question Q9; legal question from Task 2).

## 17. Dashboard summaries

- **Totals:** open, overdue, partially paid and on-hold counts, with **totals per currency** (never summed across currencies).
- **Needs you today:**
  - drafts to approve
  - holds ended
  - broken promises
  - unconfirmed claimed-paid holds
  - opted-out contacts needing a new contact
  - stale payment data warning
- **Priority list:** ready invoices ranked by rule (amount × days late, broken promise first). Each row shows its reason.

## 18. Success criteria (measurable)

**MVP quality gates (must pass before any pilot):**

| ID | Criterion | Target | How measured |
|---|---|---|---|
| S1 | Reminders sent that fail the chase gate at send time | **0** across the full acceptance suite | Automated tests (acceptance criteria doc) |
| S2 | Messages sent without a matching approval | **0** | Automated test + audit-log check |
| S3 | Drafts reaching approval with a fact mismatch or forbidden phrase | **0** in the suite; fact-check catches 100% of seeded errors | Seeded-error tests (AT-FC) |
| S4 | Open invoices without a computed reason and next step | **0** | Test over all fixtures |
| S5 | Cross-tenant reads or writes that succeed | **0**; every attempt audited | AT-XT tests |
| S6 | Acceptance tests passing | **100%** of AT and US tests in the acceptance doc | Test run output |
| S8 | CSV import of 1,000 invoice rows | Validated and previewed in ≤ 10 s on a developer laptop | Timed test |

**Pilot metrics (after founder approval; baseline 2 weeks, pilot 6 weeks; small sample, signals only):**

| ID | Metric | Target signal |
|---|---|---|
| S7 | Self-reported weekly follow-up time | Lower than baseline for most pilot users |
| S9 | Incorrect-reminder rate (reminders later found contradicting the record) | 0 reported incidents |
| S10 | Share of overdue invoices with a reason and next action at weekly snapshot | ≥ 95% |
| S11 | Approval queue cleared within 2 working days | ≥ 80% of drafts |
| S12 | Would-pay signal at end of pilot | ≥ 3 of 5 pilot users say they would pay |

## 19. MVP exclusions (precise)

**Excluded from the MVP:**
1. Payment processing of any kind: payment links, portals, card or bank payments, autopay.
2. Custody of funds, refunds, money transfers, currency conversion (FX).
3. Bank account integrations, bank feeds, Open Banking, and any bank or card credential input.
4. Collections-agency behaviour: debt-collection referral, demand letters, legal or pre-action letters, credit reporting, credit checks, skip tracing.
5. Late fees, interest, penalties, early-payment discounts, or any amount not already on the invoice record.
6. Automatic or scheduled sending without per-message approval; "send anyway" overrides for disputes or opt-outs.
7. Live sending to real client inboxes (test inbox allowlist only until founder and legal approval).
8. SMS, WhatsApp, phone or AI voice calls; postal letters.
9. Reading users' mailboxes (Gmail/Outlook OAuth inbox access). Paste-a-reply only.
10. Live Xero / QuickBooks / ERP sync (CSV only). PDF invoice extraction.
11. Creating, editing or sending invoices as an accounting system: tax calculation, line-item accounting, ledgers.
12. Payment allocation across multiple invoices; partial imports with errors.
13. Multi-entity groups, users in multiple tenants, SSO, custom roles.
14. Forecasting, risk scores, credit limits, ML predictions.
15. Customer-facing portal or client logins.
16. Referral, loyalty or billing/subscription features for our own product.
17. Real customer data of any kind during development (synthetic only).
18. Zero-decimal and three-decimal currencies (e.g. JPY, KWD).

## 20. Assumptions, dependencies, risks

| Type | Item |
|---|---|
| Assumption | Default numbers (grace 3, gap 7, freshness 3, claimed-paid 5 business days, escalation after 3) are reasonable. To be tested in interviews |
| Assumption | Users will paste client replies (no inbox access) |
| Dependency | An email-sending provider with a test/sandbox mode; an AI API with a usage log |
| Risk | CSV data goes stale → mitigated by freshness warning and send block (G9) |
| Risk | AI adds content → mitigated by fact-check, policy check and template fallback |
| Risk | Legal questions unresolved (Task 2, Q1–Q12) → no live sending until answered |
| Risk | Close competitors (Solido, DueKind) → focus on claimed-paid holds, reasons and accuracy |

## 21. Founder sign-off questions (before build)

| # | Question | Proposed default |
|---|---|---|
| Q1 | Build window: 7 or 10 working days? | 10 (project plan) |
| Q2 | May the MVP ever send to real inboxes, and when? | Test inbox allowlist only until legal review |
| Q3 | Can a single Admin approve their own drafts (one-person business)? | Yes |
| Q4 | Approval expiry time | 48 hours |
| Q5 | Before-due reminders in MVP? | Off |
| Q6 | Can an opted-out contact be re-enabled, and by whom? | Admin only, with reason, audited |
| Q7 | Defaults: grace 3 days, min gap 7, freshness 3, claimed-paid check 5 business days, escalation after 3 reminders | Approve as defaults, editable per tenant |
| Q8 | CSV import: block whole file on any error, or allow committing valid rows only? | Block whole file |
| Q9 | Audit log retention period | Pending legal/accounting advice |
| Q10 | Supported currency list | USD, GBP, EUR, AUD, NZD, CAD, SGD, INR |
| Q11 | AI provider and monthly AI allowance per tenant | To decide; templates work without AI |
| Q12 | Founder approval for interviews and competitor trials (synthetic data) | Needed before pilot |

## 22. Traceability

| Requirement area | PRD section | Acceptance tests / stories |
|---|---|---|
| Statuses and chase gate | 7 | US-01, US-02, AT-DD, AT-DS |
| CSV import and currencies | 8 | US-03, US-04, AT-CU, EC-03 |
| Overdue calculation | 9 | AT-DD-01…06 |
| Partial payments | 10 | US-06, AT-LP-01…05 |
| Promises | 11 | US-07, US-08 |
| Drafts | 12 | US-09, US-10, AT-FC |
| Approval | 13 | US-11, US-12 |
| No-send safeguards | 14 | US-13, EC-05, EC-06 |
| Dispute / opt-out | 15 | US-14, US-15, AT-DS |
| Audit log | 16 | All AT checks "audit event written" |
| Tenant isolation | 6, 7 (G11) | AT-XT-01…04 |
