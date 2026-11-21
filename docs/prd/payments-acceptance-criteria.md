# Payments MVP: Acceptance Criteria

- **Version:** v1 (draft)
- **Date:** 2026-11-19
- **Developer / author:** Nasreen Banu A
- **Reviewer / approver:** Razeen Shaheed
- **Status:** Draft for founder sign-off, alongside [payments-mvp-prd-v1.md](payments-mvp-prd-v1.md)
- **Test data:** fixtures/sample-invoices.csv (Task 2). Tenant t-01, time zone Australia/Sydney unless stated, evaluation date 2026-11-20. Defaults: grace 3 days, min gap 7 days, freshness 3 days, claimed-paid check 5 business days, escalation after 3 reminders.

```callout
**How to read this.**
- Every story and test has an ID, concrete data and **one expected result**, so it can become an automated test.
- **"Blocked" means no draft is created, or an existing draft cannot be approved or sent, and the reason is shown.**
- **Every state change, block and approval writes an audit event.** This is assumed in every test and checked once in AT-AU.
- **IDs marked [ref]** are also executed today by `scripts/check_task03.py` against the reference rules (not product code).
- **Tests evaluated on a later date assume payments were imported the day before.** Otherwise the freshness rule (G9, "Payment data stale") blocks first. The reference tests found this interaction.
```

## 1. User stories (15, Given / When / Then)

### US-01: See what needs attention today
- **Given** tenant t-01 has the 19 t-01 fixtures loaded and payments imported on 2026-11-19
- **When** the owner opens "Needs you today" on 2026-11-20
- **Then** the ready-to-chase list contains exactly inv-004, inv-007, inv-015 and inv-016, each with its reason ("Overdue 7 days", "Partially paid: overdue", "Broken promise", "Hold ended")
- **And** inv-016 also appears under "Holds ended: chase or hold again?"

### US-02: Every invoice explains itself [ref]
- **Given** the 20 fixtures
- **When** the status engine evaluates them on 2026-11-20
- **Then** each invoice's display status and chase decision equal the `expected_display_status`, `expected_chase_allowed` and `expected_block_reason` columns in the CSV, with no exceptions

### US-03: Import invoices from CSV
- **Given** a valid invoices CSV with 10 rows (USD and GBP, ISO dates, totals like `2500.00`)
- **When** the user uploads it
- **Then** a preview shows 10 valid rows, the new customers to be created, and 0 errors
- **And when** the user commits, 10 invoices exist with totals in minor units (`2500.00` → 250000), an import batch is recorded, and an audit event is written per invoice

### US-04: Bad CSV rows are rejected with clear errors
- **Given** a CSV where row 3 has currency `US$`, row 5 has due_date before issue_date, and row 8 has total `2,500.00`
- **When** the user uploads it
- **Then** the preview shows 3 errors, each naming the row, column and problem ("Invalid currency code", "due_date before issue_date", "Use digits and a dot, e.g. 2500.00")
- **And** the Commit button is disabled until the file has 0 errors

### US-05: Overdue is computed, not stored [ref]
- **Given** inv-003 (due 2026-11-20)
- **When** it is evaluated on 2026-11-20 and again on 2026-11-21
- **Then** it shows "Due today" (not chase-eligible) on the 20th and "Overdue (1 day)" (chase-eligible) on the 21st, with no stored status changed

### US-06: Partial payment updates the reminder amount [ref]
- **Given** inv-007 (total 4,000.00 USD, paid 1,000.00, overdue)
- **When** a draft is created
- **Then** it states the outstanding balance **3,000.00 USD** and thanks the client for the 1,000.00 received
- **And** it never states 4,000.00 as the amount owed

### US-07: Record a promise to pay [ref]
- **Given** inv-004 is overdue and has no promise
- **When** the user records "2,500.00 by 2026-11-27, via call" on 2026-11-20
- **Then** the invoice shows "Promised: 2,500.00 by 2026-11-27" and is not chase-eligible through 2026-11-30 (date + 3 days grace)
- **And** a pending draft for inv-004 is cancelled with reason "Promised"

### US-08: Broken promise is flagged once [ref]
- **Given** inv-015 (promise 95,000 minor units by 2026-11-12, unpaid)
- **When** it is evaluated on 2026-11-20
- **Then** it is chase-eligible with the flag "Broken promise", and the owner receives exactly one alert for this promise
- **And** a draft may state the agreed date factually but contains no fees or threats

### US-09: One reminder per customer
- **Given** customer c-104 has two chase-eligible invoices (INV-004 2,500.00 USD and INV-021 600.00 USD)
- **When** drafts are generated
- **Then** exactly **one** draft is created for c-104, listing both invoices with their own balances and due dates

### US-10: AI draft with invented content is blocked
- **Given** a personalised AI draft for inv-004 that says "a late fee of $50 has been added"
- **When** the fact and policy checks run
- **Then** approval is blocked, the reasons "Amount not in invoice record: 50.00" and "Forbidden phrase: late fee" are shown, and the template version is offered
- **And** the AI call is recorded in the AI usage log

### US-11: Approve and send a reminder (test inbox)
- **Given** a draft for inv-004 to `billing@northwind.example.com` with no warnings, and `sending_enabled = true`
- **When** a Member approves it and the send runs
- **Then** the chase gate passes, exactly one message is delivered to the test inbox, the reminder status is `sent`, `last_reminder_at` and `reminder_count` are updated, and the next action is set for 2026-11-27

### US-12: Editing after approval needs re-approval
- **Given** an approved draft for inv-004
- **When** the user edits one word in the body
- **Then** the approval is invalidated (content hash changed), the status returns to `draft`, and sending is impossible until it is approved again

### US-13: Payment after approval blocks the send [ref]
- **Given** a reminder for inv-004 approved at 09:00 on 2026-11-20
- **When** a payments import at 14:00 records 2,500.00 USD and the send runs at 15:00
- **Then** the send is blocked ("Not open (paid)"), the reminder status is `cancelled`, and nothing is delivered

### US-14: Dispute is a hard stop [ref]
- **Given** inv-011 is overdue with an approved reminder
- **When** the user records a dispute (reason "rate")
- **Then** the approved reminder is blocked, no new drafts can be created, the display shows "Disputed", and there is no option to send anyway
- **And when** the dispute is resolved as *rejected* with a note, the invoice is evaluated normally again

### US-15: Opt-out is a hard stop [ref]
- **Given** inv-019, whose billing contact has opted out
- **When** the system tries to draft a reminder
- **Then** no draft is created ("Contact opted out"), and the owner sees the task "Choose another billing contact or handle personally"
- **And when** the user sets another contact as billing contact, a new draft can be created and needs fresh approval

## 2. Edge cases (8)

| ID | Edge case | Expected result |
|---|---|---|
| EC-01 [ref] | **Overpayment:** inv-010 paid 550.00 on a 500.00 invoice | Lifecycle `paid`, display "Paid: overpaid, needs review", not chase-eligible; no refund action exists |
| EC-02 [ref] | **Payment reversal:** inv-009 payment of 1,500.00 reversed | Lifecycle back to `open`, hold `reopened_needs_review`, not chase-eligible until a person releases it |
| EC-03 | **Duplicate payment row** (same invoice, amount, date, reference) imported twice | Second row rejected as duplicate in the preview; balance counted once |
| EC-04 | **Time-zone boundary:** due 2026-11-20, tenant Australia/Sydney, server time 2026-11-20 14:30 UTC (= 2026-11-21 01:30 Sydney) | Overdue (1 day): the tenant's local date is used, not UTC |
| EC-05 | **Kill switch off:** `sending_enabled = false` and an approved reminder | Send blocked ("Sending disabled for this account"); approval kept; audit event written |
| EC-06 | **Non-test recipient in MVP:** billing contact `ap@realclient.com` | Send blocked ("Live sending not enabled"); nothing delivered |
| EC-07 | **Two currencies, one customer:** USD and EUR invoices for one customer both chase-eligible | One draft lists both invoices with their own currencies; no combined total |
| EC-08 [ref] | **Hold ends on a weekend:** manual hold until Saturday 2026-11-21 | Not chase-eligible on 2026-11-21; eligible on 2026-11-22, but the send is scheduled for the next business day, Monday 2026-11-23 |
| EC-09 | **Promise for more than the balance** | Rejected: "Promise amount cannot exceed balance (x)" |
| EC-10 | **Send provider error** | Status `failed`, no automatic retry, "Send failed: retry?" shown; retry re-runs the chase gate |

## 3. Acceptance tests

Each table row is one test. **Evaluated on 2026-11-20 unless stated; tenant t-01.**

### AT-DD: Due-date boundaries
| ID | Given | When | Expected |
|---|---|---|---|
| AT-DD-01 [ref] | Invoice due 2026-11-20, balance > 0 | Evaluated 2026-11-19 | Position `not_due`, display "Sent: due 2026-11-20", not chase-eligible ("Not due") |
| AT-DD-02 [ref] | Same invoice | Evaluated 2026-11-20 | Position `due_today`, display "Due today", not chase-eligible ("Not due") |
| AT-DD-03 [ref] | Same invoice | Evaluated 2026-11-21 | Position `overdue`, days_late = 1, chase-eligible |
| AT-DD-04 [ref] | issue_date 2026-10-14, terms_days 30, no due_date in CSV | Import | due_date = 2026-11-13 |
| AT-DD-05 | issue_date 2026-10-14, terms_days 30, due_date 2026-11-15 | Import | Row error: "due_date and terms_days disagree" |
| AT-DD-06 | Tenant Australia/Sydney, due 2026-11-20 | Server clock 2026-11-20 14:30 UTC | Overdue (1 day) (same as EC-04) |
| AT-DD-07 [ref] | Promise date 2026-11-25, grace 3 | Evaluated 2026-11-28 / 2026-11-29 | 28th: "Promised", not eligible. 29th: broken promise, eligible |

### AT-LP: Late partial payments
| ID | Given | When | Expected |
|---|---|---|---|
| AT-LP-01 [ref] | Invoice total 4,000.00 USD, due 2026-10-31, nothing paid | Payment 1,000.00 USD on 2026-11-18 (late) | Balance 3,000.00; still overdue (20 days late on 2026-11-20); due date unchanged; display "Partially paid: overdue"; chase-eligible |
| AT-LP-02 [ref] | Same invoice | Further payment 3,000.00 USD | Balance 0 → lifecycle `paid`; not chase-eligible ("Not open (paid)") |
| AT-LP-03 | A pending draft quoting 3,000.00 exists | Payment of 500.00 recorded | Draft withdrawn and regenerated with 2,500.00; any approved version is invalidated |
| AT-LP-04 | Promise of 3,000.00 by 2026-11-25 open | Payment of 1,000.00 on 2026-11-22 | Promise stays open (not kept); after 2026-11-28 it is broken for the remaining 2,000.00 |
| AT-LP-05 | Last reminder 2026-11-16 | Partial payment on 2026-11-18 | Next reminder not before 2026-11-23 (minimum gap from last reminder still applies) |

### AT-DS: Disputes
| ID | Given | When | Expected |
|---|---|---|---|
| AT-DS-01 [ref] | inv-011 overdue, dispute open | Draft requested | Blocked: "Disputed"; no draft created |
| AT-DS-02 | Approved reminder for an overdue invoice | Dispute recorded before send | Send blocked at re-check; reminder `cancelled`; audit event with reason |
| AT-DS-03 | User tries to record a dispute without a reason | Save | Rejected: "Reason required" |
| AT-DS-04 [ref] | Dispute resolved *rejected*, invoice overdue, data fresh | Evaluated | Chase-eligible again (normal gate) |
| AT-DS-05 | Dispute resolved *upheld* with a credit note for the full amount | Evaluated | Balance 0 → `paid`; not chase-eligible |
| AT-DS-06 | Disputed invoice whose contact also opted out | Dispute resolved rejected | Still blocked: "Contact opted out" |

### AT-CU: Invalid currencies
| ID | Given (CSV value) | When | Expected |
|---|---|---|---|
| AT-CU-01 [ref] | `usd` (lowercase, spaces) | Import | Accepted and stored as `USD` |
| AT-CU-02 [ref] | `US$` | Import | Row error: "Invalid currency code" |
| AT-CU-03 [ref] | `XYZ` (not ISO 4217) | Import | Row error: "Invalid currency code" |
| AT-CU-04 [ref] | `XAU` (gold: an ISO code, but not money) | Import | Row error: "Not a currency (ISO N.A. unit)" |
| AT-CU-05 [ref] | empty | Import | Row error: "currency is required" |
| AT-CU-06 [ref] | Invoice in USD | Payment row in EUR | Row error: "Payment currency must match invoice currency (USD)"; balance unchanged |
| AT-CU-07 | Existing USD invoice | Re-import same invoice_number with GBP | Row error: "Currency cannot change after issue" |

*Changed 2026-11-22 (decisions D7 and C9, worldwide launch): AT-CU-04 used to expect `JPY` to be rejected, because PRD v1 accepted only 2-decimal currencies. Now every active ISO 4217 currency is accepted with its own decimals: `JPY` `1500` is accepted and `10.5` rejected; `KWD` `12.345` is accepted. The row now tests a non-money code instead.*

### AT-XT: Cross-tenant access
| ID | Given | When | Expected |
|---|---|---|---|
| AT-XT-01 [ref] | User of tenant t-01; inv-020 belongs to t-02 | Request to view, draft or send inv-020 | Refused ("Not found", with no detail leaked); security audit event in t-01's log |
| AT-XT-02 | Both tenants have a customer named "Acme Studio Ltd" | t-01 searches "Acme" | Only t-01's customer appears |
| AT-XT-03 | t-01 payments CSV row references invoice_number INV-2001 (t-02's) | Import | Row error: "Invoice not found"; t-02 invoice unchanged |
| AT-XT-04 | AI draft for a t-01 customer | Draft generated | The facts snapshot sent to the AI contains only t-01 records |

### AT-FC: Fact and policy checks
| ID | Given | When | Expected |
|---|---|---|---|
| AT-FC-01 | Draft for inv-007 says "4,000.00" | Fact-check | Blocked: "Amount not in invoice record" |
| AT-FC-02 | Draft omits one of the customer's two invoices | Fact-check | Blocked: "Invoice INV-xxx missing from draft" |
| AT-FC-03 | Draft contains "legal action" or "debt collector" | Policy check | Blocked: names the phrase |
| AT-FC-04 | AI times out | Draft requested | Template draft used (`source = ai_fallback_template`) |

### AT-AU: Audit
| ID | Given | When | Expected |
|---|---|---|---|
| AT-AU-01 | Run of US-11 and US-13 | Read the audit log | Events present in order: draft created → approved (who, when) → sent; and draft created → approved → blocked (reason "Not open (paid)") |
| AT-AU-02 | Any user | Tries to edit or delete an audit event | Not possible (no such action exists) |

## 4. Coverage against the brief

| Required | Where |
|---|---|
| 15 Given/When/Then user stories | Section 1: US-01 to US-15 |
| At least 6 edge cases | Section 2: EC-01 to EC-10 |
| Due-date boundaries | AT-DD-01 to 07 |
| Late partial payments | AT-LP-01 to 05 |
| Disputes | AT-DS-01 to 06, US-14 |
| Invalid currencies | AT-CU-01 to 07 |
| Cross-tenant access | AT-XT-01 to 04 |
| Approval and opt-out behaviour | US-11, US-12, US-15, EC-05, EC-06 |
