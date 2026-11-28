# NoChase PRD v2: Intelligent Invoice Follow-Up & Recovery Management

- **Product:** NoChase · *Zero Chasing. Faster Payments*
- **Version:** v2.3 · supersedes payments-mvp-prd-v1.md (kept as history)
- **Date:** 2026-11-19 · updated 2026-11-21 (confirmed tech stack, §9.0) · **updated 2026-11-22** (worldwide launch market, C9)
- **Author:** Nasreen Banu A (with Claude as AI pair) · **Reviewer / approver:** Razeen Shaheed
- **Status:** Founder decisions D1–D27 **approved by Razeen on 2026-11-23** (see `docs/implementation/decisions.md`).
- **WhatsApp: BACK IN SCOPE (Nasreen, 2026-11-27, CHG-18)**: built in Milestone 7 with a free test number (D50). The note below is kept for history. **Was ON HOLD (Nasreen, 2026-11-23; first recorded as Razeen's).** WhatsApp is not core. Every WhatsApp item in this PRD (FR-16's WhatsApp part, FR-27's WhatsApp part, §9.7 WhatsApp, Twilio, the WhatsApp contact fields) is a **post-MVP extra and is not built**. The MVP sends **email only** (Resend). The text below is kept for when it is picked up again.
- **Launch market (developer decision, 2026-11-22):** **worldwide**: small B2B service businesses anywhere. Replaces "India" (C5 → C9).
- **MVP sending (confirmed):** test inboxes and sandbox phones only.
- **Tech stack (confirmed by the developer 2026-11-21, demo and testing phase, $0/month):** React + Vite + TypeScript, Tailwind + shadcn/ui, Render (static site + free web service), Node.js + Fastify, pg-boss, Supabase Postgres + Auth + RLS, OpenRouter free models, Resend (email), Twilio (WhatsApp). Founder sign-off is still needed for the decisions in §16 and for any paid pilot item.

```callout
**NoChase in one paragraph.** NoChase manages the whole journey of an unpaid invoice: import, validation, payment and balance check, deciding what to do next, preparing a fact-checked reminder, approval, a final re-check, sending, tracking the reply or payment, and scheduling the next step, until the invoice is settled or a person must step in.
- **The ten approved features are safeguards and helpers inside that one workflow**, not separate products.
- **Rules decide, AI assists.** Balances, statuses, holds, sending permission and final checks are deterministic code. AI only drafts wording and suggests reply categories, and a person confirms both.
- **NoChase is not** an accounting system, invoice creator, payment gateway or debt collector.
```

---

## 1. Executive Summary

### 1.1 Product overview
NoChase is a subscription B2B SaaS for businesses that issue invoices and follow up on unpaid ones. It keeps every unpaid invoice moving through a controlled follow-up process and stops wrong or badly timed reminders before they go out.

### 1.2 Problem statement
Small B2B service businesses around the world (agencies, consultancies, IT and professional services) follow up late invoices by hand, using their accounting tool (Xero, QuickBooks, Zoho Books, Tally) or a spreadsheet, plus email, WhatsApp and memory. Three problems follow. They come from desk research; **no customer interviews have been done yet**.
1. **Wrong reminders.** Tools stop reminders only once payment is *recorded*, so a client who has paid, promised or disputed can still be chased. Evidence: Xero and QuickBooks forums; reviews of InvoiceSherpa (see §2).
2. **No "why".** Records say "overdue" but not why it is waiting: a promise, a dispute or a missing PO.
3. **Forgotten follow-ups.** Pauses with no end date, and promises nobody checks.

### 1.3 Proposed solution
One follow-up workflow (§5) with built-in safeguards:
- verify payment before settling (F1)
- every invoice has a reason and next step (F2)
- fact-checked drafts and approval (F3)
- final re-check before sending (F4)
- dated holds (F5)
- right-recipient check (F9)
- exact partial-payment balances (F10)

It also has helpers: paste-a-reply (F6), an explained priority list (F7) and one combined reminder per client (F8).

### 1.4 Target customers
Small B2B businesses anywhere in the world (initially 3–50 people) that invoice other businesses: agencies, consultancies, IT and professional services, with roughly 10–300 open invoices, often in more than one currency. They typically use Xero, QuickBooks, Zoho Books, Tally or spreadsheets, and have no dedicated credit-control team.

### 1.5 Positioning
*"The follow-up system that never chases a client who already paid, and always knows why an invoice is waiting."*
- **Common industry functionality** (not our differentiator): automated reminders, AI-written emails, promise tracking.
- **Where we aim to differ** (to be validated): per-message approval with a final re-check, verify-before-settle for claimed payments, and a reason plus next step on every invoice. Evidence strength is set out in §2.4.

### 1.6 Main business value
Less time spent chasing, fewer embarrassing or incorrect reminders, and no forgotten invoices. Faster payment is a hoped-for **outcome**. It is not claimed until it is measured (§12).

### 1.7 Success metrics (summary; full list in §3.5 and §12)
- **MVP quality gates:**
  - 0 reminders sent that fail the final re-check
  - 0 sends without matching approval
  - 0 cross-tenant data access
  - 100% of P0 acceptance tests pass
- **Pilot signals:**
  - weekly follow-up time down for most pilot users
  - ≥ 95% of overdue invoices have a reason and next action
  - 0 reported wrong reminders

### 1.8 Strategic objectives
1. Demonstrate a working, tested end-to-end workflow within the 7-day build.
2. Earn trust with safety first (approval, re-check, verification), then add convenience.
3. Validate willingness to pay with a small, founder-approved pilot before scaling.

---

## 2. Context and Background

### 2.1 Invoice follow-up problems (evidence)
| Finding | Type | Source |
|---|---|---|
| 56% of US and 62% of UK small businesses surveyed were owed money on unpaid invoices | Verified (vendor-run surveys in the US and UK, not agency-specific) | QuickBooks US/UK Late Payments Reports 2025 (Task 1 doc) |
| Reminders reach clients who already paid; users can't exclude one customer | Verified user reports | QuickBooks community threads; Xero product-ideas forum (doc 06) |
| Xero has no dispute flag on sales invoices (request open since 2013) | Verified user forum | Xero product ideas (doc 07) |
| InvoiceSherpa reviewers report emails sent "you didn't mean to send" | Verified review snippets | G2/Capterra snippets (doc 08) |
| Small businesses rely on their accounting tool's reminders, which are manual or auto-scheduled and stop only when payment is recorded | Verified docs and forums | Xero and QuickBooks forums; Zoho Books and TallyPrime help (§2.3) |
| How small agencies record promises, and how often wrong reminders happen | **Assumption, not verified** | Needs interviews (in several countries) |

### 2.2 Existing manual process (assumed, to be validated)
1. The owner exports or views receivables in their accounting tool or spreadsheet.
2. They check email and WhatsApp for context.
3. They send reminders by hand or let the ledger auto-send.
4. Promises are tracked in memory or a spreadsheet.
5. Disputes and pauses are not recorded on the invoice.

### 2.3 Market landscape and competitors
**Global** (Task 1–2 research, vendor pages read 2026-11-10 to 18):
- **Closest in intent:** Solido and DueKind (approval-first, agency-focused), Paidnice (promise and query pauses, optional Draft mode), CollectLean, Recovr, ezyCollect.
- **Mid-market AR platforms:** Chaser, Upflow, Kolleno.

**India** (one of the regions researched in depth, 2026-11-19; full list in the Appendix). Included because it is a large market where these tools are common, not because NoChase targets India:

| Product | What it does | Approval before each send? | Promise / dispute handling | Price | Evidence |
|---|---|---|---|---|---|
| Zoho Books | Accounting with manual or automated reminders (email; WhatsApp via template; SMS add-on) | Not documented | "Expected payment date" with "don't remind until then"; "Stop reminders"; no dispute workflow found | Free plan includes automated reminders; paid from ₹749/mo (annual) | Zoho help docs, pricing page |
| TallyPrime | Bills receivable, manual or mass email reminders; WhatsApp from Release 4.0 | Manual sending | None found | Licence + WhatsApp add-on | Tally help (partly snippet only) |
| CredFlow | Tally-synced automated reminders (email; SMS/IVR on higher plan) | Not documented | Not documented | ₹4,999–9,999/yr (listing) | Third-party listing + reviews (data mismatch, sync complaints) |
| Vyapar, Khatabook, OkCredit | Shop and merchant credit ledgers with WhatsApp/SMS reminders | Manual taps | None | Free / low | Vendor pages: **consumer and merchant, not B2B agencies** |
| Razorpay Payment Links | Up to 3 automatic reminders for Razorpay links | No | None | Gateway fees | Razorpay docs: **a payment collector, not our category** |

### 2.4 Limitations of existing solutions and our opportunity
| Opportunity | Evidence strength |
|---|---|
| **Per-message approval with a final re-check** was not documented by the Indian tools checked (Tally, Zoho); approval-first tools exist globally (Solido, DueKind), see the row below | Medium. Absence on pages read |
| **A "client says paid → hold until verified" state is not documented by any of ~20 tools reviewed** (CollectLean's proof upload comes nearest) | Medium (absence) + strong problem evidence (forums) |
| **Reasons beyond "promise/dispute"** (missing PO, awaiting client approval, wrong contact) are rarely structured | Medium |
| **Approval and promise holds exist globally** (Solido, DueKind, Paidnice), so these alone are **not** unique | Strong |
| **WhatsApp is expected for business messages in some markets**: in India, Zoho, Tally, Vyapar and CredFlow all offer it | Strong for India; other markets not researched. NoChase adds **WhatsApp for opted-in contacts** (via Twilio) alongside email (§9.7, FR-27) |

### 2.5 Research-backed rationale
The product builds on what research supports: accuracy and safety around existing ledgers. It deliberately avoids what incumbents already do or what is out of scope: payments, collections, accounting. Every differentiation claim above is a hypothesis until a pilot and interviews confirm it.

---

## 3. Goals and Non-Goals

### 3.1 Business goals
- **BG1:** A demonstrable MVP at the end of the 7-day build that a founder can show to prospects.
- **BG2:** 3–5 founder-approved pilot businesses within 6 weeks after the MVP *(target, not committed)*.
- **BG3:** Evidence of willingness to pay before pricing is finalised (flat pricing decision is outside the MVP, §3.7).

### 3.2 User goals
- Know at a glance which invoices need action today, and why.
- Never embarrass the business with a wrong or ill-timed reminder.
- Spend less time writing and tracking follow-ups.
- Never lose track of a promise, a dispute or a paused invoice.

### 3.3 Product goals
- **PG1:** Every active unpaid invoice has a status, reason, next action and review date.
- **PG2:** Every reminder is accurate, approved and re-checked.
- **PG3:** Payments and balances are exact; settlement only when balance = 0.
- **PG4:** Tenant data is fully isolated.

### 3.4 MVP goals
A single connected flow on synthetic data: import → validate → evaluate → prioritise → draft → approve → re-check → send (test inbox) → record reply or payment → schedule → settle. P0 requirements only (§6).

### 3.5 Measurable success criteria
| ID | Criterion | Target | Measured by |
|---|---|---|---|
| SC1 | Reminders sent that fail the final re-check rules | 0 | Automated tests + send log audit |
| SC2 | Emails sent without an approval matching the sent content | 0 | Automated test; audit log check |
| SC3 | Drafts reaching approval with a fact mismatch | 0; 100% of seeded errors caught | Seeded-error tests |
| SC4 | Cross-tenant reads or writes that succeed | 0 | RLS + API tests |
| SC5 | Balance calculation errors in partial-payment test set | 0 | Unit tests |
| SC6 | Active unpaid invoices without next action + review date | 0 | Daily job check |
| SC7 | P0 acceptance tests passing | 100% | Test run |
| SC8 | Import + validate 1,000 invoice rows | ≤ 10 s | Timed test |
| SC9 | Pilot: users reporting lower weekly follow-up time | Majority of pilot users | Weekly check-in |
| SC10 | Pilot: reported wrong reminders | 0 | Issue log |

### 3.6 Non-goals (never, by product definition)
Payment processing or gateways, custody of funds, refunds, currency conversion, debt-collection agency behaviour, legal threats or demand notices, late fees or interest, invoice creation or accounting/ledger replacement, automatic sending without approval.

### 3.7 Excluded from the MVP (may come later, separately approved)
| Item | Reason |
|---|---|
| Live sending to real customer inboxes | Confirmed decision: test inboxes only |
| WhatsApp to real client numbers; SMS, voice, IVR | The demo uses the Twilio sandbox only; real per-business WhatsApp senders, SMS and voice need separate approval (country rules such as TCPA in the US or TRAI in India, and Meta's policy) |
| Each business's own Gmail via OAuth | `gmail.send` is a sensitive scope needing Google verification (§11) |
| Reading mailboxes | Restricted scopes; privacy |
| Tally / Zoho / Xero live sync, PDF invoice extraction | Integration effort; CSV first |
| Payment allocation across invoices; bank feeds | Correctness and scope |
| Forecasting, risk scores, credit checks | Not core |
| **Business offerings:** free pilot of all plans, Wrong-Reminder Protection Policy, flat pricing decision, Follow-Up Health Check | Business decisions, kept separate (§13, §16) |
| **Dropped:** Key-Client Switch | Not to be reintroduced without approval |

---

## 4. User Personas and Scenarios

### 4.1 Business Owner / Administrator (primary)
| Aspect | Detail |
|---|---|
| Responsibilities | Runs the business; often does the follow-up personally; imports invoices; configures settings; approves reminders |
| Needs | One list of what needs action; confidence nothing wrong is sent; quick approval |
| Pain points | Scattered context; awkward reminders to paid or disputing clients; no time |
| Expectations | Simple, fast, safe; works with exports from their accounting tool (Xero, QuickBooks, Zoho Books, Tally) |
| Typical behaviour | Weekly (sometimes daily) 10–20 minute session; approves in batches |

### 4.2 Authorised Employee / Finance Team Member (secondary)
| Aspect | Detail |
|---|---|
| Responsibilities | Updates payments, reviews replies, prepares (and if permitted approves) reminders |
| Needs | Clear tasks; correct balances; permission boundaries |
| Pain points | Doesn't know client history; afraid to send the wrong thing |
| Expectations | Can work without the owner, within limits |
| Typical behaviour | Daily check of replies and payments |

**Team structures vary.** A one-person business uses only the Admin role, and the Admin may approve their own drafts. A business with a team can restrict approval to the Admin (setting, §6 FR-14).

### 4.3 Invoice Customer (recipient, not a user)
| Aspect | Detail |
|---|---|
| Responsibilities | Pays invoices through their usual method |
| Needs | Correct amounts, polite tone, an easy way to reply |
| Pain points | Wrong amounts, reminders after paying, threatening tone |
| Behaviour | Replies by email ("paid", "will pay on…", "PO missing", "wrong amount") |

### 4.4 Scenarios (synthetic)
- **S1: Weekly review.**
  1. Priya (Admin, *Orbit Digital*) imports her Xero export.
  2. NoChase shows 6 invoices ready to chase, ranked, each with a reason.
  3. Two belong to the same client, so they share one combined reminder.
  4. She approves 4 drafts and holds 1 ("client on leave until 2 Dec").
  5. The final re-check blocks one draft because a payment imported that morning settled it.
- **S2: Client says paid.**
  1. Acme replies "Paid on 17 Nov, ref 4471".
  2. Priya pastes the reply; NoChase suggests "Payment claimed" and she confirms.
  3. Reminders stop.
  4. Two days later the payment CSV shows $1,500.00, so the invoice is settled.
  5. Had the payment not appeared by the check date, it would have returned to Priya as "Payment not found".
- **S3: Partial payment.**
  1. Kite Studio pays $400.00 of $1,000.00.
  2. The next reminder thanks them and asks only for $600.00.
  3. The invoice is settled only when $0.00 remains.
- **S4: Dispute.**
  1. Brightline says the hours are wrong.
  2. Rahul (Employee) records a dispute with reason "rate/hours".
  3. All reminders stop, and Priya sees it under "Needs a person".

---

## 5. Core Product Workflow

### 5.1 Stages and where each feature belongs
| # | Stage | What happens | Features | Type |
|---|---|---|---|---|
| 1 | Invoice import | CSV of invoices, customers and contacts, then payments | — | Core |
| 2 | Validation | Row-level checks; commit only with 0 errors | — | Core / safeguard |
| 3 | Payment status check | Balance = total − payments − credits + reversals | **F10** | Safeguard |
| 4 | Follow-up identification | Status, holds, reason, next step | **F2**, **F5** | Core + helper |
| 5 | Next-action decision | Ready? → ranked list with explanation | **F7** | Helper |
| 6 | Reminder preparation | One draft per customer; template first; fact-check | **F8**, **F3** | Helper + safeguard |
| 7 | Recipient verification | Billing contact present, valid, not opted out, matches customer | **F9** | Safeguard |
| 8 | Business approval | Approve, revise, or hold ("not now") | **F3** | Safeguard |
| 9 | Final re-check | Re-run all rules just before sending | **F4** | Safeguard |
| 10 | Sending | Email via Resend (test inboxes in MVP); log. *WhatsApp via Twilio: on hold, post-MVP extra* | — | Core |
| 11 | Response and payment tracking | Record reply category or payment | **F6**, **F1** | Helper + safeguard |
| 12 | Balance update | Recompute; withdraw stale drafts | **F10** | Safeguard |
| 13 | Scheduling | Next action and review date; hold expiry returns the invoice | **F5** | Core |
| 14 | Settlement or human intervention | Balance 0 → settled; dispute, opt-out, unverified claim or 3 unanswered reminders → person | **F1**, **F5** | Core |

**Essential safeguards:** F1, F3 (approval and fact-check), F4, F5, F9, F10. **Value-adding capabilities:** F2, F6, F7, F8.

### 5.2 Flowchart

**Part A: from import to send.** Connector **(B)** continues in Part B; **(P)** returns to the payment status check.

```mermaid
flowchart TD
    S([START]) --> IMP[Import invoices, customers, payments CSV]
    IMP --> VAL{Data valid?}
    VAL -- No --> ERR[Show row errors, fix and re-upload] --> IMP
    VAL -- Yes --> PAY[P: Payment status and balance - F10]
    PAY --> PAID{Balance = 0?}
    PAID -- Yes --> SETTLED([Invoice settled - END])
    PAID -- No --> WHY[Why unpaid + next step - F2]
    WHY --> READY{Ready for follow-up?}
    READY -- No --> HOLD[Dated hold with reason - F5]
    HOLD --> WAIT[Wait until review date, then P]
    READY -- Yes --> PRI[Priority with explanation - F7]
    PRI --> DRAFT[One combined, fact-checked draft - F8, F3]
    DRAFT --> FACT{Facts match records?}
    FACT -- No --> FIX[Template or fix] --> FACT
    FACT -- Yes --> RCP{Right recipient? - F9}
    RCP -- No --> CON[Fix billing contact] --> RCP
    RCP -- Yes --> APP{Business approves?}
    APP -- Revise --> DRAFT
    APP -- Not now --> HOLD
    APP -- Yes --> RE{Final re-check passes? - F4}
    RE -- No --> BLK[Block send, show reason, then P]
    RE -- Yes --> SEND[Send email and log it]
    SEND --> B([Continue to Part B])
```

**Part B: after sending, until settled or a person must step in.**

```mermaid
flowchart TD
    B([From Part A: reminder sent]) --> NEXT[Schedule next action - F5]
    NEXT --> RESP{Customer response?}
    RESP -- No reply --> WAIT[Wait until review date]
    WAIT --> ESC{3 reminders sent with no reply?}
    ESC -- Yes --> PERSON([Needs a person - END of automation])
    ESC -- No --> P1([Back to P: payment status check])
    RESP -- Payment recorded --> P2([Back to P: payment status check])
    RESP -- Reply pasted --> F6[AI suggests category, user confirms - F6]
    F6 --> CAT{Confirmed category}
    CAT -- Claims paid --> F1[Hold until payment verified - F1]
    F1 --> VER{Verified by check date?}
    VER -- Yes --> P3([Back to P: settle if balance = 0])
    VER -- No --> HUM([Back to user: payment not found])
    CAT -- Promise or more time --> HOLD[Dated hold until promise date + grace - F5]
    CAT -- Dispute or opt-out --> STOP([Stop reminders: needs a person])
    CAT -- Question --> WHY([Back to F2: why unpaid])
```

A larger, colour-coded version is in docs/prd/nochase-core-workflow.png.

---

## 6. Functional Requirements

**Priorities:**
- **P0:** essential for the MVP.
- **P1:** important improvement (may be simplified or partly built in the MVP).
- **P2:** future enhancement.

**Conventions:** money is integer minor units (cents, pence, yen, fils…) with an ISO currency and its exponent. Dates are evaluated in the business time zone (chosen at sign-up). Every state change writes an audit event.

### FR-01: Business account and roles (P0)
- **Description:** Sign up, create a business (tenant), invite users with role Admin, Member or Viewer.
- **Business purpose:** Multi-tenant SaaS foundation.
- **User value:** Each business works only with its own data.
- **System behaviour:**
  - Supabase Auth handles login.
  - Each user belongs to exactly one business in the MVP.
  - The role controls the actions available.
- **Acceptance criteria:**
  1. A new user can create a business and becomes its Admin.
  2. A Viewer cannot import, draft, approve or send (API returns 403).
  3. A user of business A cannot read any record of business B (API 404, RLS denies).
- **Dependencies:** Supabase Auth, RLS.
- **Edge cases:** A user invited by two businesses is rejected in the MVP. Removing the last Admin is blocked.

### FR-02: Invoice and customer CSV import (P0)
- **Description:** Upload a CSV of invoices with customer and contact; preview; commit.
- **Business purpose:** Fast onboarding from accounting exports (Xero, QuickBooks, Zoho Books, Tally) or spreadsheets.
- **User value:** No re-typing.
- **System behaviour:**
  - UTF-8 CSV with a header row, ≤ 5,000 rows.
  - **Columns:** invoice_number, customer_name, contact_name, contact_email, currency, total, issue_date, due_date or terms_days, po_number (optional).
  - Shows a preview: new customers, new invoices, changes, errors.
- **Acceptance criteria:**
  1. A 10-row valid file shows 10 rows and 0 errors.
  2. Committing creates 10 invoices with totals in minor units (`150000.00` → 15000000).
  3. One import batch record and one audit event per invoice.
- **Dependencies:** FR-03.
- **Edge cases:**
  - Duplicate invoice_number within a file → error.
  - Existing number with a changed amount → shown as a change and needs a reason.
  - Existing paid invoice → locked.

### FR-03: Import validation (P0)
- **Description:** Row-level validation with clear messages; commit only when there are 0 errors.
- **Business purpose:** Bad data causes wrong reminders.
- **User value:** Errors are found before they matter.
- **System behaviour:**
  - **Rules:**
    - required fields present
    - ISO dates `YYYY-MM-DD`
    - amounts `digits[.dd]` (no commas or symbols)
    - currency is an active ISO 4217 code with 0, 2 or 3 decimal places, and the amount fits that currency's decimals (§16 D7)
    - due ≥ issue
    - due_date and terms_days agree if both are given
    - valid email format
    - formula-injection characters escaped
- **Acceptance criteria:**
  1. Row with `US$` → "Invalid currency code".
  2. Row with `XAU` (not a money currency) → "Currency not supported"; `JPY` `1500` is accepted (0 decimals) and `JPY` `10.5` is rejected.
  3. Row with `1,50,000` → "Use digits and a dot, e.g. 150000.00".
  4. Due before issue → error.
  5. With any error, Commit is disabled.
- **Dependencies:** none.
- **Edge cases:**
  - BOM at file start.
  - Digit grouping (`1,500.00`, `1,50,000`) rejected with guidance.
  - Lowercase currency normalised.
  - Blank trailing rows ignored.

### FR-04: Payments recording (import + manual) (P0)
- **Description:** Record payments, credit notes and reversals against a named invoice, by CSV or manually.
- **Business purpose:** Verified payments are the only basis for settlement.
- **User value:** Accurate balances.
- **System behaviour:**
  - Each payment references one invoice.
  - The currency must equal the invoice currency.
  - paid_on cannot be in the future.
  - Duplicate detection uses invoice + amount + date + reference.
  - **A recorded payment (import or manual entry by an Admin/Member) is the MVP's definition of "verified"** (§16 D3).
- **Acceptance criteria:**
  1. EUR payment on an INR invoice → rejected.
  2. A duplicate row → rejected in the preview.
  3. A manual payment records who entered it.
- **Dependencies:** FR-05.
- **Edge cases:**
  - Payment for an unknown invoice → rejected.
  - Overpayment → settled + "overpaid: needs review".
  - Reversal → reopens the invoice with a review hold.

### FR-05: Balance and partial payments [F10] (P0)
- **Description:** balance = total − payments − credits + reversals; settled only at balance ≤ 0.
- **Business purpose:** Never request a wrong amount.
- **User value:** Correct reminders and status.
- **System behaviour:**
  - Recomputed on every change; never typed by hand.
  - **On any payment:**
    - pending drafts for that invoice are withdrawn and regenerated
    - approved unsent reminders are blocked at re-check
  - Reminders state the original amount, the amount received and the **remaining** balance.
- **Acceptance criteria:**
  1. $1,000.00 invoice, $400.00 paid → balance $600.00; the reminder states $600.00 due and never $1,000.00 as owed.
  2. A further $600.00 → settled.
  3. A late partial payment does not change the due date or days late.
- **Dependencies:** FR-04.
- **Edge cases:**
  - Multiple partial payments on one day.
  - Credit note larger than the balance → rejected.
  - Rounding: integers only.

### FR-06: Status engine and follow-up rules (P0)
- **Description:** Compute status and decide readiness with fixed rules.
- **Business purpose:** The deterministic core of safety.
- **User value:** Predictable behaviour.
- **System behaviour:**
  - **Stored lifecycle:** draft, open, settled, void.
  - **Computed:** not due, due today, overdue (days late), partially paid.
  - **Holds:** claimed_paid, promise, dispute, manual, missing_po, awaiting_client_approval, wrong_contact, reopened_needs_review; contact opted_out.
  - **Ready to chase only if:** open; balance > 0; overdue; no dispute; no active hold; no open promise before date + grace (3 days); not claimed paid; billing contact valid and not opted out; payments imported within 3 days; no reminder to this customer in the last 7 days.
- **Acceptance criteria:**
  1. Due 2026-11-20: not eligible on the 20th, eligible on the 21st (in the business time zone).
  2. Each of the 20 Task-2 fixtures matches its expected result.
  3. Evaluating the same data twice gives identical results.
- **Dependencies:** FR-04/05.
- **Edge cases:**
  - Time-zone midnight.
  - Hold ending on a weekend.
  - Dispute plus opt-out together (both must clear).

### FR-07: Why unpaid + next step [F2] (P0)
- **Description:** Show the known reason, history (reminders sent, replies recorded, payments, holds) and a suggested next action.
- **Business purpose:** No invoice without a reason.
- **User value:** Instant context.
- **System behaviour:**
  - The reason comes **only from recorded data**: hold, dispute, promise, claim, or "No reason recorded".
  - **Next-step suggestions are fixed per reason**, for example:
    - missing PO → "Ask for PO number"
    - broken promise → "Follow up on promised date"
    - claim unverified → "Ask for payment reference"
  - **Never invents a reason.**
- **Acceptance criteria:**
  1. An invoice with no recorded info shows "No reason recorded" (not a guess).
  2. A disputed invoice shows "Disputed: rate/hours" plus "Needs a person".
  3. The history shows all events in date order.
- **Dependencies:** FR-06, FR-17.
- **Edge cases:** Multiple holds → show all; the top one by precedence sets the label.

### FR-08: Next action and dated holds [F5] (P0)
- **Description:** Every active unpaid invoice has a next action and a review date; holds need a reason and end date (except disputes, which need a person to resolve).
- **Business purpose:** Nothing is forgotten.
- **User value:** A daily "Needs you today" list.
- **System behaviour:**
  - **The daily job (§9.6) returns invoices whose review date has arrived:**
    - "Hold ended: chase or hold again?"
    - "Promise broken"
    - "Payment not found"
- **Acceptance criteria:**
  1. Saving a manual hold without an end date fails.
  2. The daily job run on the review date lists the invoice.
  3. 0 active unpaid invoices lack a review date after the job runs (SC6).
- **Dependencies:** FR-06, scheduler.
- **Edge cases:**
  - Job missed for a day → next run catches up on all past-due reviews.
  - Review date on a weekend → listed next business day.

### FR-09: Promise to pay (P0)
- **Description:** Record amount, date, channel and who recorded it.
- **Business purpose:** Respect commitments, catch broken ones.
- **User value:** No reminders while a promise is valid.
- **System behaviour:**
  - Amount ≤ balance; date ≥ today; one open promise per invoice.
  - Kept when payments since recording ≥ the promised amount.
  - Broken when today > date + grace and the promise is not kept → eligible again with a flag; one alert.
- **Acceptance criteria:**
  1. Promise 2026-11-25 → held through 2026-11-28, eligible on 2026-11-29.
  2. A part payment below the promise does not keep it.
- **Dependencies:** FR-05, FR-06.
- **Edge cases:** New promise replaces old (audited); promise on a disputed invoice → rejected.

### FR-10: "Already paid?" hold [F1] (P0)
- **Description:** When the customer claims payment, pause reminders until the payment is verified.
- **Business purpose:** Avoid chasing paid clients.
- **User value:** Fewer embarrassing reminders.
- **System behaviour:**
  - Records a claim with date and optional reference.
  - Check date = claim + 5 business days.
  - Verified (payment recorded, balance 0) → settled.
  - Partial → claim closed; balance stays; normal rules.
  - Not found by the check date → back to the user ("Payment not found: ask for reference?").
  - **Never marks paid from a claim alone.**
- **Acceptance criteria:**
  1. After the claim, no draft can be created.
  2. Invoice status stays unpaid until a payment is recorded.
  3. On the check date with no payment, it appears in Needs you today.
- **Dependencies:** FR-04, FR-08.
- **Edge cases:** Claim of an amount different from the balance; claim on an already-settled invoice → no-op with a message.

### FR-11: Priority list that explains itself [F7] (P0 rule-based; P1 payment-behaviour factor)
- **Description:** Rank ready invoices with a visible reason.
- **Business purpose:** Focus effort.
- **User value:** Know what to do first.
- **System behaviour:**
  - **P0 score:** broken promise first, then days late × amount band, then reminders already sent (fewer first).
  - The explanation is shown as text, for example "$2,400.00 · 21 days late · promise missed 14 Nov".
  - **P1:** a customer payment-behaviour factor (average days late from history) once ≥ 3 paid invoices exist.
  - **No opaque AI ranking.**
- **Acceptance criteria:**
  1. The same inputs give the same order.
  2. Every row shows the factors used.
  3. The broken-promise invoice ranks above an equal non-promise invoice.
- **Dependencies:** FR-06.
- **Edge cases:** Ties → earlier due date first; mixed currencies → ranked by days late, then amount within the same currency.

### FR-12: Reminder drafts: one per customer, fact-checked [F8, F3] (P0; AI personalisation P1)
- **Description:** Group a customer's ready invoices into one draft listing each invoice (number, original amount, received, balance, due date) and the total per currency.
- **Business purpose:** Fewer emails, accurate totals.
- **User value:** A professional message in one click.
- **System behaviour:**
  - **Templates are P0.** Templates: first, follow-up, partial, broken promise, PO request.
  - **AI personalisation is P1:** OpenRouter (a free model in the demo) receives only the facts snapshot plus the user's note.
  - **Fact-check (always):**
    - every amount, date and invoice number in the text matches the snapshot
    - all invoices are included
    - no paid, disputed or held invoice is included
    - the total equals the sum of balances per currency
  - **Policy check:** a forbidden-phrase list blocks legal threats, fees, interest, "debt collector", etc.
- **Acceptance criteria:**
  1. A customer with 2 ready invoices ($600.00 + $250.00) gets 1 draft with total $850.00.
  2. A draft containing "late fee" → approval blocked, phrase named.
  3. A draft omitting an invoice → blocked.
  4. AI timeout → template used.
- **Dependencies:** FR-05/06, OpenRouter (P1).
- **Edge cases:** Customer with INR and USD invoices → two totals, never summed; customer whose only invoice becomes held after drafting → draft cancelled.

### FR-13: Right-recipient check [F9] (P0)
- **Description:** Verify the reminder goes to the intended customer's billing contact.
- **Business purpose:** Prevent disclosure to the wrong person.
- **User value:** Confidence.
- **System behaviour:**
  - **Block if:**
    - no billing contact
    - invalid email
    - contact opted out
    - the contact belongs to a different customer
    - the recipient changed since approval
    - (MVP) the recipient is not on the test-inbox allowlist
  - Shows "To:" clearly on the approval screen.
- **Acceptance criteria:**
  1. Contact email edited after approval → send blocked ("Recipient changed").
  2. Non-allowlisted address in MVP → blocked ("Live sending not enabled").
- **Dependencies:** FR-18.
- **Edge cases:** Two customers sharing one email address → warning, needs confirmation; email with a trailing space is normalised.

### FR-14: Approval [F3] (P0)
- **Description:** Every draft needs an explicit approval by a permitted user.
- **Business purpose:** Nothing goes out unseen.
- **User value:** Control.
- **System behaviour:**
  - The approval record stores approver, time and a **content hash** (subject, body, recipient, facts).
  - Any edit or fact change invalidates it.
  - Setting: "Only Admins can approve" (default off).
  - Bulk approve only for drafts with no warnings.
  - Approval expires after 48 h (proposed, §16).
  - "Not now" requires a hold reason and end date.
- **Acceptance criteria:**
  1. Editing one word after approval → status back to draft.
  2. A Viewer cannot approve.
  3. With the Admin-only setting on, a Member gets 403 on approve.
- **Dependencies:** FR-12/13.
- **Edge cases:** Concurrent approval by two users → one approval record (unique constraint).

### FR-15: Final re-check before sending [F4] (P0)
- **Description:** Immediately before sending, re-run FR-06 rules, recompute the balance, verify the hold state, recipient, approval hash and test-inbox rule.
- **Business purpose:** Things change between approval and send.
- **User value:** No reminder after payment, dispute or hold.
- **System behaviour:** If anything fails → status `blocked` with the reason, nothing sent, audit event; balance changed → draft regenerated and sent back for approval.
- **Acceptance criteria:**
  1. Payment recorded after approval → 0 emails sent; status blocked "Settled".
  2. Dispute recorded after approval → blocked "Disputed".
  3. Approval hash mismatch → blocked.
- **Dependencies:** FR-05/06/13/14.
- **Edge cases:** Re-check passes but Resend or Twilio fails → `failed`, no auto-retry.

### FR-16: Sending via Resend (email) and Twilio (WhatsApp) (P0 email; WhatsApp on hold)
**On hold (Razeen, 2026-11-23):** WhatsApp is not core and is not built in the MVP; it is a post-MVP extra.
- **Description:** The backend sends approved, re-checked reminders by email through Resend, or by WhatsApp through Twilio for contacts who opted in.
- **Business purpose:** A free, reliable sending path for the demo that can grow into a real one.
- **User value:** Reminders delivered on the channel the client prefers.
- **System behaviour:**
  - **Outbox row per send** with channel (email / whatsapp), recipient, content hash and status.
  - **Email:** Resend send API with `reply_to` set to the business email and the sender name "<Business> via NoChase".
  - **WhatsApp:** Twilio Messages API with an **approved utility template** and its variables; only if the contact has a recorded opt-in and has not replied STOP.
  - **Idempotency:** key = draft_id + content hash, passed to the provider so a retry never sends twice.
  - **Daily limits:** Resend free plan 100/day; when reached, the send waits with status "Waiting for quota".
  - **One reminder per cycle across both channels.**
  - **No automatic retry.**
- **Acceptance criteria:**
  1. One approved email reminder → exactly 1 email in the test inbox.
  2. Replaying the same request → no second email or WhatsApp message.
  3. WhatsApp to a contact with no recorded opt-in → blocked "No WhatsApp opt-in".
  4. Daily limit reached → stays queued with status "Waiting for quota".
  5. An unverified webhook → rejected and logged.
- **Dependencies:** Resend account; Twilio trial with sandbox (§11).
- **Edge cases:** Number not on WhatsApp → `failed`, contact switched to email; sandbox session expired → `failed` with "Rejoin sandbox"; sender name contains special characters.

### FR-17: Customer response recording + paste a client reply [F6] (manual categories P0; AI suggestion P1)
- **Description:** Record the customer's response. **Categories:**
  - payment claimed
  - promise to pay
  - more time requested
  - dispute
  - missing PO
  - opt-out request
  - question
  - other
- **Business purpose:** Replies drive the next step.
- **User value:** Fast, consistent updates.
- **System behaviour:**
  - **P0:** the user picks the category and fills the fields.
  - **P1:** the user pastes the text. It is **redacted** before leaving our backend (emails, phone numbers, bank-account/IBAN-like and card-like numbers, tax and company IDs such as VAT, EIN, ABN, GSTIN or PAN, payment handles such as UPI IDs). OpenRouter returns a category, extracted date/amount and the quoted sentence (JSON schema).
  - **Nothing changes until the user confirms.** The AI's output is stored as a suggestion.
- **Acceptance criteria:**
  1. "We'll pay half on 20th" → suggestion "promise", amount = half the balance, date 20th; the invoice is unchanged until confirmed.
  2. The redacted text sent contains no email address or 10-digit number.
  3. AI unavailable → manual form still works.
- **Dependencies:** FR-09/10, OpenRouter (free model; 50 requests/day in the demo).
- **Edge cases:** Reply covering two invoices → the user picks the invoices; reply in another language or mixed languages → low confidence → manual.

### FR-18: Dispute and opt-out holds (P0)
- **Description:** A dispute (reason required) or contact opt-out stops all reminders for that invoice or contact.
- **Business purpose:** Stop/hold conditions are mandatory.
- **User value:** Relationship protection.
- **System behaviour:**
  - Drafts are cancelled; approved reminders are blocked.
  - There is **no "send anyway"**.
  - A dispute ends only by resolution (upheld → credit note; rejected → note required).
  - Opt-out ends only when an Admin assigns another billing contact (audited).
- **Acceptance criteria:**
  1. Recording a dispute blocks an approved reminder.
  2. No UI or API path sends to an opted-out contact.
- **Dependencies:** FR-06/13/15.
- **Edge cases:** Dispute and opt-out together → both must clear.

### FR-19: Scheduling and escalation (P0)
- **Description:** Next action date after each send (default +7 days); after 3 unanswered reminders, create a "needs a person" task instead of a 4th draft.
- **Business purpose:** Persistence without harassment.
- **User value:** Automatic follow-through.
- **System behaviour:** Daily job: evaluate all open invoices, create drafts for ready ones (**never send**), list ended holds and broken promises, roll over queued sends.
- **Acceptance criteria:**
  1. The job creates drafts only; 0 emails are sent by the job.
  2. A 4th draft is not created after 3 sends with no reply or payment.
- **Dependencies:** pg-boss scheduler and the "Run daily job now" button (§9.6).
- **Edge cases:** The job runs twice in one day → idempotent (no duplicate drafts).

### FR-20: Audit log (P0)
- **Description:** Append-only events for imports, payments, holds, promises, disputes, contacts, drafts, approvals, re-check results, sends, AI calls, settings and security events.
- **Business purpose:** Accountability and debugging.
- **User value:** "Who did what, when, why."
- **System behaviour:** Tenant-scoped; no update or delete; filter by invoice, customer, user and date; Admin CSV export.
- **Acceptance criteria:**
  1. The US-11 flow produces created → approved → re-checked → sent events in order.
  2. No API can modify an event.
- **Dependencies:** DB.
- **Edge cases:** Large payloads truncated with a hash.

### FR-21: Dashboard and invoice views (P0)
- **Description:** Totals per currency, Needs you today, priority list, invoice detail, settled list.
- **Business purpose:** One place to work from.
- **User value:** Know what needs action without searching.
- **System behaviour:** Data comes from the rules engine (FR-06/07/11); nothing is computed in the browser.
- **Acceptance criteria:**
  1. Totals are never summed across currencies.
  2. The dashboard loads in ≤ 2 s for 1,000 invoices (warm service).
  3. Needs you today lists every invoice whose review date ≤ today.
- **Dependencies:** FR-06, FR-07, FR-08, FR-11.
- **Edge cases:** A business with 0 invoices → onboarding prompt; stale payment data → banner with the last import date.

### FR-22: Settings and kill switch (P0)
- **Description:** Time zone, grace days, minimum gap, claimed-paid check days, freshness days, Admin-only approval, sending enabled (kill switch, default off).
- **Business purpose:** Fit different businesses; an instant stop if something goes wrong.
- **User value:** Control.
- **System behaviour:**
  - Only Admins can change settings.
  - Values are range-checked (grace 0–14, gap 3–30, freshness 1–7).
  - Changes take effect at the next evaluation.
- **Acceptance criteria:**
  1. Changes are audited with before/after values.
  2. Kill switch off → 0 sends, and queued items stay queued.
  3. A Member gets 403 on settings.
- **Dependencies:** FR-01.
- **Edge cases:** Changing the time zone shifts overdue status at the next evaluation; the change is shown in the audit log.

*P1 and P2 requirements below are specified at outline level. They get the full ten-field detail before they are scheduled.*

### FR-23: AI usage control (P1)
- **Description:** Log every AI call (purpose, model, tokens, cost estimate); monthly allowance per business; when reached, templates only.

### FR-24: Employee invoice assignment (P1)
- **Description:** Assign invoices to an employee; employees see "my invoices" first.

### FR-25: Customer payment-behaviour insight (P1)
- **Description:** Average days late per customer from history (feeds F7).

### FR-26: Own-Gmail sending via OAuth (P2)
- **Description:** Each business connects Gmail (`gmail.send`); requires Google verification.

### FR-27: WhatsApp reminders (on hold); accounting-tool sync (P2)
**On hold (Razeen, 2026-11-23):** WhatsApp is not core and is not built in the MVP; it is a post-MVP extra.
- **WhatsApp:** contact-level opt-in, approved utility templates, STOP handling and delivery status via Twilio (§9.7, FR-16). Real per-business senders and per-message charges need founder approval before a pilot.
- **Accounting-tool sync (Xero, QuickBooks, Zoho Books, Tally):** stays P2 (integration effort; CSV first).

---

## 7. Non-Functional Requirements

| Area | Requirement |
|---|---|
| **Performance** | Dashboard ≤ 2 s and import of 1,000 rows ≤ 10 s on the MVP setup (screens read directly from Supabase, so they stay fast; backend actions may wait up to about 1 min for a Render free cold start, reduced by the login-page warm-up call and shown as a loading state) |
| **Reliability** | Status, balance and send decisions are deterministic and idempotent; the daily job is safe to re-run; no sends from the job |
| **Security** | HTTPS only; Supabase JWT verified on every API call (JWKS, asymmetric keys); Resend and Twilio webhooks verified by signature before use; secrets only in Render env vars; service-role key only in backend jobs, never in the browser; input validated with Fastify JSON schemas; rate limiting on auth and import routes |
| **Privacy** | Synthetic data in development and demo; minimum data (no bank or card details anywhere); client reply text redacted before AI; OpenRouter requests with `data_collection: deny` (and ZDR where available); free models may log prompts, so they receive synthetic data only; no tracking pixels |
| **Authentication / authorisation** | Supabase Auth (email + password or magic link); roles Admin / Member / Viewer enforced in the API **and** by RLS |
| **Multi-tenant isolation** | Every table has `business_id`; RLS policies using `(select auth.uid())` with a membership table; backend queries always filter by business_id; cross-tenant tests in CI |
| **Email / WhatsApp delivery and failure** | Outbox table; one send per approval; daily-limit check; status `failed` with error text; no auto-retry; user-triggered retry re-runs the re-check |
| **Data integrity** | Integer minor units; DB constraints (currency check, totals > 0, unique invoice_number per business, one open promise per invoice); transactions for import commit and payment + balance-dependent updates |
| **Accessibility** | Target WCAG 2.2 AA for core screens (keyboard navigation, labels, contrast); status never conveyed by colour alone |
| **Scalability** | MVP: 10 businesses, 5,000 invoices each. Demo volume bounded by free tiers: Resend 100 emails/day, Twilio trial 100 WhatsApp messages, OpenRouter 50 AI requests/day (§11) |
| **Logging and monitoring** | Structured JSON logs in the backend; job run summary (evaluated / drafted / blocked / failed); alert by email to the founder if the daily job fails |
| **Backup and recovery** | Supabase Free has no automatic backups. MVP: nightly `supabase db dump` to secure storage; move to a paid plan (daily backups) before any real customer data |
| **Legal (worldwide)** | See below. **No compliance certification or guarantee is claimed** |

**Legal and privacy items to review with an expert (worldwide).** Summarised from the five regions researched in Task 2 (United States, United Kingdom, European Union, Australia, India); sources and dates are in docs/research/02-safety-and-acceptance-cases.md. *Observations, not legal advice.*
1. **Personal data of client contacts.** Named contacts at client companies are individuals, so data-protection law applies to their data: GDPR (EU), UK data-protection law, India's DPDP Act (duties phased in over 18 months from November 2025) and Australia's Privacy Act (many small businesses are excluded, with exceptions). The business is likely the controller and NoChase its processor *(analysis, not legal advice)*; a processor agreement is needed before any real data.
2. **Statutory late-payment interest and fees.** The UK (statutory interest of 8% plus the Bank of England base rate, and fixed recovery sums), the EU Late Payment Directive (interest and a minimum EUR 40 fixed sum) and India's MSMED Act give suppliers such rights. **NoChase never calculates, adds or quotes interest or fees.** Whether a reminder may mention these rights is a legal question per region.
3. **Email rules.** US CAN-SPAM makes no exception for business-to-business email but excludes transactional messages such as account-balance information; EU ePrivacy rules, UK guidance and Australia's Spam Act 2003 focus on commercial or marketing messages. NoChase reminders are transactional and contain no marketing.
4. **Misleading conduct.** UK and EU rules protect traders from misleading marketing, and Australian Consumer Law s18 prohibits misleading conduct in trade (the US FTC Act s5 bans deceptive practices in commerce; whether it covers B2B reminders is unclear). Templates contain only facts from the invoice record, and every draft is fact-checked.
5. **Debt-collection rules.** The US FDCPA and Regulation F cover consumer debts, not B2B. Australia's ACCC/ASIC guideline RG 96 says many principles are relevant to small-business debts. NoChase is not a collection agency and follows no-harassment principles as good practice.
6. **SMS, calls and WhatsApp** (outside the MVP except the WhatsApp sandbox): country rules apply (e.g. TCPA in the US, TRAI in India), plus Meta's WhatsApp policy and opt-in rules.
7. **Hosting and cross-border transfer.** The hosting region is still to be decided (§16 D9: EU (Frankfurt) recommended for a worldwide launch). OpenRouter receives redacted, synthetic text only.
8. **Record retention.** Keeping invoices for tax purposes is the customer's duty (for example, India's GST law requires 72 months; other countries set their own periods). NoChase offers export and configurable retention, pending legal advice.

---

## 8. User Experience and Design

| Screen | Purpose | Key elements |
|---|---|---|
| Registration and login | Create an account and sign in | Email + password or magic link; business name; time zone (suggested from the browser); home currency |
| Business onboarding | Set up in under 10 minutes | Steps: business details → settings defaults → upload first CSV → see first results |
| Invoice import | Upload and validate | Drop zone; template CSV download; preview tabs (new / changes / errors); Commit disabled until 0 errors |
| Invoice dashboard | Overview | Totals per currency; Needs you today; counts by status; stale-data banner |
| Priority list | What to do first | Ranked rows with plain-language reason; select → prepare reminder |
| Invoice details | Full context (F2) | Status and reason; original / received / balance; history timeline; holds; promise; actions (record payment, reply, hold, dispute) |
| Customer response handling (F6) | Turn replies into actions | Category form; paste box (P1) with suggestion and quoted sentence; Confirm / Change |
| Reminder preparation (F8, F3) | Review the draft | Combined invoice table; text; source (template or AI); fact-check results; warnings |
| Approval screen | Decide | To: (F9), facts used, why now; Approve / Revise / Not now (hold); bulk approve for no-warning drafts |
| Payment tracking (F10) | Record and see payments | Payments list per invoice; add payment (manual); import payments CSV |
| Follow-up scheduling (F5) | See upcoming actions | Calendar or list of review dates; holds ending; broken promises |
| Settled invoice view | History of closed invoices | Settled date, payments, reminders sent, time to settle |

**Design principles:**
- One primary action per screen.
- Plain language ("Waiting: promised $600.00 by 25 Nov").
- Statuses shown with text plus icon, not colour alone.
- Numbers and money **displayed in the business's locale** via Intl (e.g. $1,500.00, €1.500,00, ₹1,50,000); CSV input stays strict.

### 8.1 UX reference: dashboard visual design

*Added 2026-11-21. A design mockup with synthetic data, not built product code.*

- **Visual direction:** dark mode, one bright orange accent for "act now" items, large numbers, and simple bar charts.
- **Style inspiration:** the public Dribbble concept "SaaS Dashboard" by Juice Lab (https://dribbble.com/shots/26666273-SaaS-Dashboard). Only the visual style is borrowed. The layout content, data and wording are NoChase's own, and none of their artwork is reproduced here.
- **Mockup source:** `docs/design/ui/nochase-dashboard.html` (static HTML, opens in any browser).

![Desktop dashboard (1440 px wide): Needs you today, paid after reminder, reminders by channel, outstanding by age, explained priority list, client replies and invoice status](../design/ui/nochase-dashboard-desktop.png){height=120}

![Phone view, part 1 (390 px wide)](../design/ui/nochase-dashboard-mobile-1.png){height=118}
![Phone view, part 2: the cards stack in one column](../design/ui/nochase-dashboard-mobile-2.png){height=118}

**How the mockup maps to the product:**

| Dashboard card | What it shows | Feature / requirement |
|---|---|---|
| Needs you today (orange card) | Drafts to approve, broken promises, "says paid" checks | F5, FR-19 |
| Paid after reminder | Share of reminded invoices paid within 30 days | Success metric (§12) |
| Reminders this week | Sent, blocked by the final re-check, replies; email and WhatsApp | F4, FR-15, FR-16 |
| Outstanding by age | Balance after part-payments, by days late | F10, FR-05 |
| Priority list | Ranked clients with a one-line reason; each amount in its own currency; holds and disputes labelled | F7, F2, FR-11 |
| Client replies | Paid / more time / promise / dispute | F6, FR-17 |
| Invoice status | Overdue, on hold, not due | FR-06 |

<!-- plain-table -->
| Design token | Value | Used for |
|---|---|---|
| Background / panel / card | #0B0B0C / #141416 / #1B1B1E | Page and card surfaces |
| Accent (orange) | #FF4D1A | "Act now" card, overdue, highlighted bars |
| Yellow | #F5C518 | On hold, disputed |
| Green | #3ECF8E | Paid, collected |
| Text / muted | #F3F3F4 / #8B8B93 | Main and secondary text |
| Font | Inter (Google Fonts) | All text |

**Rules carried into the build:**
- Every status has a **text label**, never colour alone. Contrast is still to be checked against WCAG 2.2 AA.
- Money is shown in each invoice's own currency and is never added across currencies. The mockup's headline totals (e.g. $94,040) cover **home-currency (USD) invoices only**; invoices in other currencies appear with their own amounts (€, ¥, KD) and are never converted.
- The layout stacks into one column on phones with no sideways scrolling (checked at 375 px).
- It maps directly to Tailwind CSS + shadcn/ui (the confirmed stack).


---

## 9. Technical Architecture

*Updated 2026-11-21 with the confirmed tech stack (§9.0). The earlier stack (Apps Script email, Render Cron as the scheduler) is replaced; see Appendix version history.*

### 9.0 Confirmed tech stack (demo and testing phase, all free tiers)

| Layer | Choice | Free-tier note |
|---|---|---|
| Frontend | **React + Vite + TypeScript** | — |
| Styling | **Tailwind CSS + shadcn/ui** | Open source |
| Frontend hosting | **Render static site** | Served from a CDN; never sleeps |
| Backend | **Node.js + Fastify** on a **Render free web service** | Sleeps after 15 min idle; the login page calls `/health` to wake it early |
| Background jobs | **pg-boss** (jobs stored in Postgres: daily run, retries, no duplicates) + a **"Run daily job now"** button | Runs inside the backend |
| Database | **Supabase Postgres** with row-level security | Pauses after ~7 days with no activity; one-click restore; no backups on the free plan |
| Authentication | **Supabase Auth** | Free up to 50,000 monthly users |
| Screen data | Screens **read directly from Supabase** (protected by row-level security); actions (import, approve, send, AI, daily job) go through the backend | Screens stay fast while the backend sleeps |
| AI | **OpenRouter, free models** (model name is a setting) | 20 requests/min, 50/day; suggestions only, a person confirms |
| Email | **Resend** | 100/day, 3,000/month; test inboxes only |
| WhatsApp | **Twilio** (middleman for Meta's WhatsApp) | Trial: 100 messages, 30 days, sandbox phones only |
| Money handling | **Integer minor units in Postgres + Dinero.js + Intl formatting**; all active ISO 4217 currencies with their own decimal places | Free libraries |

**Monthly platform cost in the demo phase: $0.** Paid items (always-on backend, Supabase Pro backups, a paid AI model with no data collection, a real sending domain, WhatsApp numbers per business) are revisited **before any pilot with real businesses**, with founder approval.

### 9.1 Diagram

```mermaid
flowchart LR
    U[Business user browser] --> FE[React + Vite + TS SPA<br/>Render static site]
    FE -- login --> AUTH[Supabase Auth]
    FE -- read screens, RLS --> DB[(Supabase Postgres)]
    FE -- actions + JWT --> BE[Fastify API + pg-boss<br/>Render web service]
    BE -- verify JWT via JWKS --> AUTH
    BE -- SQL, RLS + explicit filters --> DB
    BE -- redacted text --> OR[OpenRouter<br/>free model]
    BE -- approved email --> RS[Resend]
    BE -- approved WhatsApp template --> TW[Twilio]
    RS --> INBOX[Test inboxes]
    TW --> PHONES[Sandbox phones]
    RS -. reply webhook .-> BE
    TW -. reply / status webhook .-> BE
```

### 9.2 Frontend
- **Stack:** React + Vite + TypeScript + Tailwind CSS + shadcn/ui, deployed as a static SPA (rewrite `/*` → `/index.html`).
- **Reading data:** list and detail screens read **directly from Supabase** with the user's login token. Row-level security returns only the user's own business's rows. This keeps screens fast even while the free backend is asleep *(design change, 2026-11-21)*.
- **Changing data:** every action that changes data or needs rules (import, payments, holds, drafts, approval, send, AI) goes through the Fastify API, so business rules still live in one place.
- **Warm-up:** the login page calls `GET /health` so the backend wakes while the user signs in. Loading placeholders are shown instead of a frozen page.

### 9.3 Backend
- **Stack:** Node.js + Fastify, organised into modules:
  - auth / tenancy
  - import
  - invoices and payments
  - rules (status engine)
  - drafts
  - approvals
  - outbox / sending (email and WhatsApp providers)
  - replies (webhooks + paste-a-reply)
  - jobs (pg-boss)
  - audit
- **Validation:** JSON-schema validation on every route.
- **Purity:** the rules module is pure functions, unit-tested against the fixtures.
- **Providers behind interfaces:** `EmailProvider` (Resend now; Amazon SES later) and `WhatsAppProvider` (Twilio now; Meta Cloud API direct later), so switching is a small change.

### 9.4 Database
- **Hosting:** Supabase Postgres. The region is still to be chosen: EU is proposed for a worldwide launch (§16 D9).
- **Tenancy:** RLS enabled on all tables (§10).
- **Migrations:** SQL files in the repo.
- **Data access:** user requests use the user's JWT so RLS applies. The service role is used only by pg-boss jobs, with explicit business_id filters.
- **Money:** `bigint` minor units, currency code and the currency's ISO exponent stored per invoice. The API sends amounts as decimal **strings**, because some currencies exceed JavaScript's safe integer range.

### 9.5 Deterministic logic vs AI
| Deterministic backend logic (trusted) | AI-assisted (untrusted, needs confirmation or checks) |
|---|---|
| Import validation; balances; partial payments; settlement | Optional personalised wording of a reminder (then fact- and policy-checked) |
| Status, holds, readiness, priority score and explanation | Suggested category, date and amount from a pasted or received reply (user confirms) |
| Recipient and channel check; approval hash; final re-check; send permission | — |
| Scheduling, escalation, audit | — |

**AI never:**
- invents invoice facts
- confirms payments
- approves reminders
- marks invoices settled
- decides to send

### 9.6 Scheduling: pg-boss
- **What it is:** an open-source job queue for Node.js that stores its jobs in our Postgres. Cron only says *when*; pg-boss also makes sure each job runs **once**, **retries** on failure, and **remembers** pending work.
- **Daily run:** a pg-boss schedule at 08:00 in the business's time zone creates one job per business. Each job:
  - evaluates invoices
  - creates drafts (**never sends**)
  - creates "Needs you today" tasks
  - re-queues quota waits
- **Idempotency:** job keys such as `business-id:date` mean a job triggered twice runs once.
- **Free-tier note:** the free Render backend may be asleep at 08:00, so the run happens when it next wakes. A **"Run daily job now"** button is provided for demos. An always-on backend (Render Starter) is a pilot-phase decision.

### 9.7 Sending: email (Resend) and WhatsApp (Twilio)
**On hold (Razeen, 2026-11-23):** WhatsApp is not core and is not built in the MVP; it is a post-MVP extra. Only the email part below is built.
- **Email (Resend):**
  - Sends from a NoChase sending address with **Reply-To set to the business**.
  - Inbound replies arrive by webhook and appear in "Record a reply".
  - **Demo:** test inboxes only.
  - **Later:** businesses verify their own domains; move to Amazon SES (per-business reputation) at scale.
- **WhatsApp (Twilio):**
  - Uses **approved utility templates** only (no promotions, fees or threats).
  - Only for contacts with a **recorded opt-in**; "STOP" is a hard stop for WhatsApp.
  - **Demo:** Twilio sandbox and trial (100 messages, 30 days, joined phones only).
  - **Real use:** each business needs its own approved WhatsApp sender, and WhatsApp messages are charged per message (paid by the business).
- **One reminder per cycle across both channels**, so a client never gets email and WhatsApp on the same day.
- **Safety:** every send passes approval (content hash, including channel and template variables) and the final re-check. Each send has an idempotency key so a retry never sends twice. Webhooks are verified before they are trusted.

### 9.8 API communication and error handling
- **API:** REST JSON. Errors use `{code, message, details}`; 400 validation, 401/403 auth, 404 not found (also used for other tenants' IDs), 409 conflict (approval invalidated, duplicate), 429 rate limit, 502 for upstream failures (AI, Resend, Twilio).
- **AI failures** (including the free-model daily limit) fall back to templates or the manual form. **Send failures** go to `failed` with no automatic retry; a person retries, and the re-check runs again.

### 9.9 Security boundaries
| Boundary | Rule |
|---|---|
| Browser ↔ Supabase (reads) | User JWT; RLS returns only the user's business rows; no service key in the browser |
| Browser ↔ API (actions) | JWT required; the API re-derives business_id from membership, never from the request body |
| API ↔ DB | RLS plus explicit filters |
| API ↔ OpenRouter | Redacted, minimal facts only; synthetic data only in the demo; free models must not receive real client text |
| API ↔ Resend / Twilio | Approved and re-checked messages only; idempotency keys; inbound webhooks verified |
| Jobs (pg-boss) | Service role, explicit business_id per job, audit per action |

## 10. Data Model

All tables except `businesses` carry `business_id`. RLS allows access only where the user is a member of that business. Money is `bigint` minor units with a `currency char(3)` check.

| Entity | Key fields | Relationships / rules |
|---|---|---|
| **businesses** | id, name, time_zone, settings (grace_days, min_gap_days, claim_check_days, freshness_days, admin_only_approval, sending_enabled=false), reply_to_email | Tenant root |
| **memberships** | user_id (auth.users), business_id, role (admin/member/viewer) | One business per user in the MVP |
| **customers** | id, business_id, name (unique per business, case-insensitive) | Has contacts and invoices |
| **contacts** | id, customer_id, name, email, phone_e164, is_billing, preferred_channel (email/whatsapp), whatsapp_opt_in_at, whatsapp_opt_in_source, opted_out, opted_out_at, opted_out_reason, whatsapp_opted_out_at | Exactly one billing contact to send; WhatsApp only with a recorded opt-in |
| **invoices** | id, business_id, customer_id, invoice_number (unique per business), currency, currency_exponent, total_minor, issue_date, due_date, po_number, lifecycle (draft/open/settled/void), reminder_count, last_reminder_at, next_action, review_date, assigned_to (P1) | Computed fields (balance, overdue, reason) are **views or functions, not columns** |
| **payments** | id, invoice_id, kind (payment/credit_note/reversal), amount_minor, currency, paid_on, reference, source (csv/manual), recorded_by | Currency = invoice currency (trigger check) |
| **holds** | id, invoice_id, type, reason, until_date, created_by, released_at, released_by | Types: claimed_paid, manual, missing_po, awaiting_client_approval, wrong_contact, reopened_needs_review. Promises and disputes have their own tables (below), so they are not duplicated here |
| **promises** | id, invoice_id, amount_minor, promised_date, channel, status (open/kept/broken/cancelled), recorded_by | One open per invoice (partial unique index) |
| **disputes** | id, invoice_id, reason, note, status (open/resolved_upheld/resolved_rejected), opened_by, resolved_by, resolution_note | Open dispute blocks all reminders |
| **customer_responses** | id, invoice_ids[], received_on, category, redacted_text, ai_suggestion (json), confirmed_by, confirmed_at | Confirmed responses create promises, holds and disputes |
| **reminders** | id, business_id, customer_id, invoice_ids[], channel (email/whatsapp), recipient (email or E.164 phone), subject, body or template_name + template_vars, source (template/ai/ai_fallback), facts_snapshot (json), content_hash, status (draft/blocked/approved/queued/sent/failed/cancelled), block_reason | One per customer per cycle |
| **approvals** | id, reminder_id, approved_by, approved_at, content_hash, expires_at, invalidated_at | Unique active approval per reminder |
| **deliveries** | id, reminder_id, channel, provider (resend/twilio), idempotency_key (unique), attempted_at, result (sent/failed/quota_wait), provider_message_id, delivery_status, error | One send per approval, across both channels |
| **import_batches** | id, business_id, type, file_name, rows, accepted, rejected, errors (json), committed_by, committed_at | Freshness = latest payments batch |
| **audit_events** | id, business_id, at, actor, entity, entity_id, action, before, after, reason | Append-only (no update/delete grants) |
| **ai_calls** (P1) | id, business_id, purpose, model, tokens_in, tokens_out, cost_estimate, status | For cost control |

**Not added** (no MVP requirement): line items, tax, ledgers, payment methods, bank accounts, subscriptions or billing for NoChase itself.

---

## 11. Integrations

*Updated 2026-11-21 for the confirmed stack. Limits are from official pages read 2026-11-20/21.*

<!-- plain-table -->
| Supabase (Postgres + Auth) | Detail |
|---|---|
| Purpose | Application data, user login, and fast screen reads |
| Required data | All app data; user emails |
| Authentication | Supabase Auth JWT; verified by the backend via JWKS; used directly by the frontend for RLS-protected reads; service role only for pg-boss jobs |
| API interaction | supabase-js from the frontend (reads); SQL from Fastify (actions) |
| Failure scenarios | Free project paused after about 7 days of no activity; 500 MB database cap; no backups on Free |
| Security | RLS on every table; service key server-side only |
| Fallback | Restore from the dashboard (one click); keep the demo in use; Pro plan with backups before real data |

<!-- plain-table -->
| OpenRouter (free models) | Detail |
|---|---|
| Purpose | Reply category suggestion; optional reminder wording |
| Required data | Redacted text only; **synthetic data only** in the demo |
| Authentication | `Authorization: Bearer <key>` |
| API interaction | Chat completions with a JSON schema; model name is a setting |
| Limits / quotas | `:free` models: 20 requests/min, 50/day (1,000/day after buying ≥ $10 credits) |
| Security | Free endpoints may log prompts, so no real client text until a paid model with no data collection is chosen |
| Fallback | Templates and the manual reply form |

<!-- plain-table -->
| Resend (email) | Detail |
|---|---|
| Purpose | Send approved reminder emails; receive replies |
| Required data | Recipient, subject, body, reply-to, idempotency key |
| Authentication | API key (server-side only) |
| API interaction | Send API; inbound and delivery events by webhook |
| Limits / quotas | Free: 3,000/month, 100/day, 3 domains, inbound included |
| Security | Test inboxes only in the demo; verified webhooks |
| Fallback | Queue for the next day when the daily limit is reached; Amazon SES at scale |

<!-- plain-table -->
| Twilio (WhatsApp) | Detail |
|---|---|
| Purpose | Send approved WhatsApp template reminders to opted-in contacts; receive replies and delivery status |
| Required data | Phone number (E.164), template name and variables, idempotency key |
| Authentication | Account SID and auth token (server-side only) |
| API interaction | Messages API; status and inbound messages by webhook |
| Limits / quotas | Trial: 100 WhatsApp messages, 30 days; sandbox limited to phones that joined (session expires 3 days after joining); one message per 3 seconds |
| Security | Opt-in recorded per contact; no promotional or threatening wording; verified webhooks |
| Fallback | Email; delivery failure (e.g. number not on WhatsApp) switches the contact to email |
| Real use | Each business needs its own approved WhatsApp sender; per-message charges (Meta's fee + Twilio's $0.005) paid by the business |

<!-- plain-table -->
| Render | Detail |
|---|---|
| Purpose | Host the frontend (static site) and the backend + pg-boss (web service) |
| Required data | Code; environment variables and secrets |
| Authentication | Render account; secrets in env vars |
| Failure scenarios | Free web service sleeps after 15 minutes idle (about 1 minute to wake) |
| Limits / quotas | 750 free instance-hours/month; static sites free |
| Fallback | Login-page warm-up call; loading placeholders; "Run daily job now" button; Starter ($7/month, always on) for a pilot |

**Future options (not in the demo):**
- **Email:** Amazon SES with per-business reputation isolation, and each business's own domain.
- **WhatsApp:** Meta Cloud API directly, with no middleman fee.
- **AI:** a paid small model with no data collection and zero retention.
- **Hosting:** Render Starter (always on) and Supabase Pro (backups).

## 12. Analytics and Measurement

### 12.1 Events (stored in audit_events or a lightweight events table)
| Event | Properties |
|---|---|
| invoices_imported | batch_id, rows, accepted, rejected |
| invoice_became_overdue (computed daily) | invoice_id, days_late |
| reminder_drafted | reminder_id, invoice_count, source |
| reminder_blocked | reminder_id, stage (fact/approval/recheck), reason |
| reminder_approved | reminder_id, approver, bulk (bool) |
| reminder_sent / reminder_failed | reminder_id, result, error |
| response_recorded | category, ai_suggested (bool), suggestion_accepted (bool) |
| promise_recorded / promise_kept / promise_broken | invoice_id, amount, dates |
| payment_recorded | invoice_id, kind, amount, partial (bool) |
| invoice_settled | invoice_id, days_from_due, reminders_sent |
| review_due / review_completed_on_time | invoice_id, review_date, completed_at |

### 12.2 Product usage metrics
- Invoices imported and tracked.
- Reminders drafted, approved and sent.
- Approval rate and edit rate.
- Blocked-at-recheck count, by reason.
- Send failures.
- Responses recorded.
- AI suggestion acceptance rate.
- Follow-up actions completed on or before the review date.

### 12.3 Business outcome metrics (observational)
- Partial payments.
- Promises kept or broken.
- Invoices settled.
- **Days from due date to settlement:** median, compared with the business's own prior period from their export.

**Causality caveat:** settlement time depends on clients, seasons and invoice mix. A small pilot **cannot prove** NoChase caused faster payment. We report before/after figures as signals only, and claim causation only if a proper comparison (e.g. matched invoices or a control group) is designed and approved.

---

## 13. Launch Strategy

| Stage | What | Exit criteria |
|---|---|---|
| 1. Internal testing | Unit tests for rules; API tests for tenancy; end-to-end run on the 20 synthetic fixtures | All P0 acceptance tests pass (SC7) |
| 2. Synthetic test data | Fixture CSVs (invoices, payments); test inbox allowlist only | 0 real data in the system |
| 3. MVP demonstration | Founder demo of scenarios S1–S4 | Founder sign-off on the demo |
| 4. Small controlled pilot *(needs founder authorisation)* | 3–5 businesses; sending still to test inboxes or founder-approved addresses; their **synthetic or consented** data only | Pilot plan, data agreement and legal review done |
| 5. Onboarding | Guided first import; template CSV; 15-minute call | First reminders approved in session |
| 6. Feedback collection | Weekly 5-question check-in; in-app "report a problem"; exit question if they stop | Feedback log maintained |
| 7. Issue reporting | Severity levels; any wrong reminder = Sev-1, sending paused (kill switch) until fixed | Sev-1 response same day |

**Business offerings, kept separate from the MVP build:**
- **Free pilot of all plans:** decision pending.
- **Wrong-Reminder Protection Policy:** needs approval and legal wording.
- **Flat pricing:** decision pending.
- **Follow-Up Health Check:** later.

**Release criteria for the MVP:**
- SC1–SC8 met.
- No open Sev-1 issues.
- Kill switch verified.
- Allowlist enforced in the backend.
- Backup dump tested.

---

## 14. Risks and Mitigations

| Risk | Severity | Likelihood | Mitigation | Unresolved |
|---|---|---|---|---|
| Incorrect invoice data imported | High | Medium | Strict validation; preview; change reasons; stale-data warning | Source-system errors (accounting exports) |
| Incorrect balance calculation | High | Low | Integer maths; recomputed, never stored; unit tests with partial/credit/reversal cases | — |
| Duplicate reminders | Medium | Medium | One draft per customer per cycle; min gap; idempotency key; job idempotent | Manual re-send by the user |
| Reminder sent after payment | High | Medium | Final re-check; freshness rule; claimed-paid hold | Payments not yet imported remain invisible (CSV only) |
| Wrong recipient | High | Low | F9 checks; hash includes recipient; allowlist | Contact data quality |
| Customer disputes | Medium | Medium | Hard stop; reason required; no override | — |
| Unverified payment claims | Medium | Medium | F1 hold; never auto-settle; check date | — |
| Partial payment errors | High | Low | F10 rules; reminder states the remaining balance; tests | — |
| AI inaccuracies | High | Medium | Facts snapshot only; fact and policy checks; templates as default; user confirmation | Non-English or mixed-language replies → manual |
| Email delivery failures / spam folder | Medium | Medium | Resend domain with SPF/DKIM/DMARC; failure status; no auto-retry | Shared sender reputation across tenants until each business verifies its own domain |
| Free-tier limits (Resend 100/day, OpenRouter 50/day, Twilio trial 100 messages) | Medium | Medium | Daily-limit check; queue; templates when AI is unavailable; small synthetic demo volume | Paid tiers needed for a pilot |
| WhatsApp misuse or account ban (Meta policy) | High | Low | Opt-in per contact; approved utility templates only; STOP handling; no fees or threats | Per-business sender approval for real use |
| Webhook spoofing (Resend / Twilio) | High | Low | Signature verification; schema check; idempotent handling | Secret rotation process |
| Multi-tenant data exposure | Critical | Low | RLS + explicit filters + 404 for foreign IDs + CI tests | Service-role misuse in jobs → code review |
| Render free sleep / missed jobs | Medium | High | pg-boss catch-up on wake; "Run daily job now" button; login warm-up call; direct Supabase reads; loading state | Not suitable for real customers; always-on backend for a pilot |
| Supabase Free pause, no backups | Medium | Medium | Daily activity; nightly dump; paid plan before real data | — |
| Google OAuth complexity (future) | Medium | High | Deferred to P2; plan verification early | Timeline unknown |
| Buyers in some markets expect WhatsApp | High | Medium | WhatsApp for opted-in contacts via Twilio (demo sandbox); validate in pilot | Real senders and per-message costs need approval |
| 7-day timeline | High | High | P0 only; one connected flow; AI features P1; daily test gates | Single-developer capacity unknown |
| Legal questions per region (data protection, late-payment wording, email rules) | High | Medium | Test inboxes only; no interest/fee text; lawyer review list per launch region | Answers pending |

---

## 15. Seven-Day Development Plan

**Assumption:** the 10-day project has Tasks 1–3 done, so the build runs on project Days 4–10. P0 only. A coherent end-to-end flow takes priority over breadth.

| Build day | Objective | Features / requirements | Dependencies | Deliverables | Testing | Done when |
|---|---|---|---|---|---|---|
| 1 | Foundations | FR-01, FR-22; DB schema + RLS; Fastify skeleton; Supabase Auth; Render deploys | Supabase project, Render account (static site + free web service) | Login works; schema migrated; health endpoint | RLS cross-tenant test (2 users) | Two businesses cannot see each other's rows |
| 2 | Import + payments | FR-02, FR-03, FR-04, FR-05 (F10) | Day 1 | CSV preview/commit; payments import + manual entry; balances | Unit tests: validation rules, currencies, partial payments, duplicates | 20 Task-2 fixtures import; balances match |
| 3 | Rules engine + holds | FR-06, FR-07 (F2), FR-08 (F5), FR-09, FR-10 (F1), FR-18 | Day 2 | Status/reason/next step; holds; promises; claim; dispute/opt-out | All Task-2 and Task-3 reference tests ported to Jest/Vitest | 20/20 fixtures match expected results |
| 4 | Drafts + priority | FR-11 (F7, rule-based), FR-12 (F8 + F3 templates + fact/policy check), FR-13 (F9) | Day 3 | Priority list; combined drafts; fact-check | Seeded fact errors 100% caught; combined totals per currency | US-09/10 equivalents pass |
| 5 | Approval + re-check + sending | FR-14, FR-15 (F4), FR-16 (Resend email; WhatsApp via Twilio sandbox if time allows) | Resend account; Twilio trial | Approval flow; outbox; send to test inbox | Payment-after-approval, dispute-after-approval, hash change, replay, WhatsApp without opt-in, bad webhook | 1 approval = 1 email; 0 sends on any failed check |
| 6 | Responses, scheduling, audit, UI polish | FR-17 (manual categories), FR-19 (pg-boss + "Run daily job now"), FR-20, FR-21 | pg-boss in the backend | Needs you today; response form; daily job; audit view | Job idempotency; escalation after 3; audit sequence | Full flow S1–S4 works on synthetic data |
| 7 | Hardening + demo | Fix bugs; P1 only if time allows (AI paste-a-reply, AI wording); backup dump; demo script | All | Release checklist; demo | Full P0 acceptance suite; manual exploratory run | SC1–SC8 met; founder demo ready |

**Realism check:**
- **At risk in 7 days:** P1 AI features, polished UX, the WhatsApp sandbox demo, a sending domain and accessibility audit depth.
- **Production-level reliability is not claimed for any feature.** The MVP is a tested demonstration on synthetic data.

---

## 16. Open Questions and Decisions (decision register)

### 16.1 Confirmed decisions
| # | Decision | Source |
|---|---|---|
| C1 | Core = one follow-up and recovery workflow; ten features support it | Founder brief |
| C2 | The ten features are in MVP scope (prioritised P0/P1 here) | Founder brief |
| C3 | Key-Client Switch dropped | Founder brief |
| C4 | Business offerings kept separate from the MVP | Founder brief |
| C5 | Launch market for this PRD: India (**replaced by C9**) | Developer answer, 2026-11-19 |
| C6 | MVP sends to test inboxes only | Developer answer, 2026-11-19 |
| C7 | Pasted replies: AI with redaction; user confirms | Developer answer, 2026-11-19 |
| C8 | This PRD is v2; v1 kept as history | Developer answer, 2026-11-19 |
| C9 | Launch market: **worldwide**, small B2B service businesses anywhere (accepts CR-09 parts CR-1 and CR-2) | Developer decision, 2026-11-22 (founder to be informed) |

### 16.2 Proposed decisions (need approval)
| # | Question | Why it matters | Options | Pros / cons | Recommendation | Owner | Status |
|---|---|---|---|---|---|---|---|
| D1 | Sending path | Trust, deliverability, cost | (a) Shared Apps Script account; (b) each business's Gmail via OAuth; (c) email API + WhatsApp middleman | (a) free but platform address and low quota; (b) best trust, but Google verification; (c) reliable, free tiers, scalable | **(c) Resend for email + Twilio for WhatsApp** (developer-confirmed 2026-11-21); (b) stays P2 | Razeen | Proposed (founder sign-off pending) |
| D2 | Who can approve | Single-person vs team businesses | Any Admin/Member; Admin only | Flexibility vs control | Setting, default any Admin/Member | Razeen | Proposed |
| D3 | What counts as "verified payment" | F1/F10 correctness | Recorded payment (CSV/manual by Admin/Member); bank feed | Bank feeds excluded from scope | Recorded payment, with recorder logged | Razeen | Proposed |
| D4 | Approval expiry | Stale approvals | 24 h / 48 h / none | Shorter is safer, more re-approvals | 48 h | Razeen | Proposed |
| D5 | Scheduler | Reliability on Render Free | Render Cron ($1/mo min); Supabase Cron; pg-boss in the backend; paid always-on service | $0 vs guaranteed timing | **pg-boss + "Run daily job now" button** ($0; runs when the backend wakes); always-on backend for a pilot (developer-confirmed 2026-11-21) | Razeen | Proposed (founder sign-off pending) |
| D6 | Defaults: grace 3 days, gap 7, claim check 5 business days, freshness 3, escalation after 3 | Behaviour | Keep / change | — | Keep, editable per business | Razeen | Proposed |
| D7 | Supported currencies | Validation | INR only; INR + majors; all active ISO 4217 currencies | Clients invoice in many currencies; decimals differ (JPY 0, KWD 3) | **All active ISO 4217 currencies with 0/2/3 decimals**, stored as integer minor units, formatted with Dinero.js + Intl; no conversion (per CR-09) | Razeen | Proposed |
| D8 | CSV commit rule | Data integrity | Block whole file on error; commit valid rows | Simpler/safer vs convenience | Block whole file | Razeen | Proposed |
| D9 | Hosting region | Privacy law, latency | EU (Frankfurt); US; Mumbai | EU suits a worldwide launch with many EU/UK clients; US or Mumbai only if most customers are there | **EU (Frankfurt)** | Razeen | Proposed |

### 16.3 Assumptions
- The default numbers are reasonable.
- Users can export CSV from their accounting tool (Xero, QuickBooks, Zoho Books, Tally) or a spreadsheet.
- Users will paste replies.
- One developer builds the MVP.
- Synthetic data is enough to demonstrate value.

### 16.4 Open questions
1. Who pays for WhatsApp in a real pilot (per-message charges and each business's own approved sender)?
2. Pilot recruitment and founder authorisation for real (consented) data and real sending.
3. The legal questions for a lawyer in each launch region:
   - controller vs processor and the processor agreement (GDPR, UK data protection, DPDP, Australian Privacy Act)
   - the lawful basis or consent for holding client contacts' data
   - whether reminders may mention statutory late-payment rights (UK, EU, India's MSMED Act)
   - log retention vs erasure
   - the collection-agency boundary
4. Pricing and the free pilot of all plans (business offering).
5. Whether the Wrong-Reminder Protection Policy is offered, and its wording.

---

## 17. Appendix

### 17.1 Glossary
| Term | Meaning |
|---|---|
| Balance | Total − payments − credit notes + reversals (minor units) |
| Settled | Balance ≤ 0 after recorded payments |
| Hold | A recorded reason that stops reminders until a date or a person's action |
| Claimed paid | Customer says they paid; not yet verified |
| Final re-check | All rules re-run immediately before sending |
| Content hash | Fingerprint of subject, body, recipient and facts that an approval is bound to |
| Minor units | The smallest unit of a currency (cents, pence, yen, fils, paise) as integers |
| Tenant / business | One customer account of NoChase |

### 17.2 Competitor research and references
**India** (one of the regions researched; accessed 2026-11-19):
- **Zoho Books:**
  - reminders help: https://www.zoho.com/in/books/help/settings/reminders.html
  - WhatsApp notifications: https://www.zoho.com/in/books/kb/integrations/invoice-notif-via-whatsapp.html
  - pricing: https://www.zoho.com/in/books/pricing/
- **TallyPrime receivables:** https://help.tallysolutions.com/managing-receivables-and-payables-in-tallyprime/
- **CredFlow (listing):** https://www.techjockey.com/detail/credflow
- **Vyapar:** https://vyaparapp.in/guides/how-to-send-payment-reminders-in-vyapar
- **Khatabook:** https://khatabook.com/blog/khatabook-app-features
- **Razorpay Payment Links reminders:** https://razorpay.com/docs/payments/payment-links/reminders

**Global:** full tables with sources in docs/research/01-competitor-comparison.md, 07-three-concepts-competitor-research.md and 08-deep-product-research-and-7-day-mvp.md.

**Legal sources:** official sources for all five regions researched (US, UK, EU, Australia, India) are in docs/research/02-safety-and-acceptance-cases.md. India-specific links read for this PRD (some as search snippets only):
- **DPDP Act 2023:** https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf
- **DPDP Rules 2025 (PIB):** https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014
- **MSMED Act (legal framework):** https://www.dcmsme.gov.in/publications/LegalFramework.pdf
- **TRAI TCCCPR 2018:** https://www.trai.gov.in/sites/default/files/2024-09/RegulationUcc19072018.pdf
- **CGST s36:** https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter8/section36_v1.00.html

**Technical** (official docs, accessed 2026-11-19 to 2026-11-21):
- **Resend:** pricing and limits https://resend.com/pricing · idempotency keys https://resend.com/docs/dashboard/emails/idempotency-keys
- **Twilio WhatsApp:** sandbox https://www.twilio.com/docs/whatsapp/sandbox · free trial https://www.twilio.com/docs/usage/tutorials/how-to-use-your-free-trial-account · pricing https://www.twilio.com/en-us/whatsapp/pricing
- **Meta WhatsApp Business:** messaging policy https://business.whatsapp.com/policy · opt-in https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in
- **pg-boss:** https://github.com/timgit/pg-boss
- **Dinero.js:** https://v2.dinerojs.com/
- **Gmail and Google OAuth:**
  - Gmail scopes: https://developers.google.com/workspace/gmail/api/auth/scopes
  - OAuth verification: https://support.google.com/cloud/answer/13464321
  - Gmail sender guidelines: https://support.google.com/mail/answer/81126
- **Supabase:**
  - RLS: https://supabase.com/docs/guides/database/postgres/row-level-security
  - JWTs: https://supabase.com/docs/guides/auth/jwts
  - free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
  - backups: https://supabase.com/docs/guides/platform/backups
- **Render:**
  - free tier: https://render.com/docs/free
- **OpenRouter:**
  - limits: https://openrouter.ai/docs/api/reference/limits
  - data collection: https://openrouter.ai/docs/guides/privacy/data-collection
  - structured outputs: https://openrouter.ai/docs/guides/features/structured-outputs
- **Fastify validation:** https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/

### 17.3 Technical assumptions
- **Supabase:** JWT asymmetric signing keys enabled.
- **Render:** free web service (sleeps after 15 min) + static site; pg-boss runs inside the backend.
- **OpenRouter:** free models (50 requests/day); a paid key only for a pilot.
- **Resend / Twilio:** free plan and trial; test inboxes and sandbox phones only.
- **Volume:** demo volume ≤ 50 sends/day.
- **Cost:** $0/month in the demo phase.

### 17.4 Feature mapping
| Feature | Workflow stage | Requirement(s) | Priority |
|---|---|---|---|
| F1 Already Paid? Hold | 11, 14 | FR-10 | P0 |
| F2 Why Unpaid + Next Step | 4 | FR-07 | P0 |
| F3 Approval + Fact-Checked Drafts | 6, 8 | FR-12, FR-14 | P0 (AI wording P1) |
| F4 Final Re-check | 9 | FR-15 | P0 |
| F5 Next Action + Dated Holds | 4, 13 | FR-08, FR-19 | P0 |
| F6 Paste a Client Reply | 11 | FR-17 | P0 manual categories; P1 AI suggestion |
| F7 Priority List That Explains Itself | 5 | FR-11 | P0 rule-based; P1 payment-behaviour factor |
| F8 One Combined Reminder per Client | 6 | FR-12 | P0 |
| F9 Right-Recipient Check | 7, 9 | FR-13 | P0 |
| F10 Partial Payments | 3, 12 | FR-05 | P0 |

### 17.5 Architecture diagrams
Section 9.1 (system) and §5.2 (workflow). The larger workflow image is docs/prd/nochase-core-workflow.png.

### 17.6 User stories and edge cases
*Added to this PRD on 2026-11-22 so it stands alone. Source: `docs/prd/payments-acceptance-criteria.md` (Task 3), copied with v2 terms. The 35 acceptance tests (groups AT-DD, AT-LP, AT-DS, AT-CU, AT-XT, AT-FC, AT-AU) stay in that file; executable reference rules: `scripts/reference_rules.py`.*

**Conventions:**
- **Test data:** `fixtures/sample-invoices.csv`, tenant t-01, test time zone Australia/Sydney unless stated (the business's own time zone in the product), evaluation date 2026-11-20.
- **Defaults:** grace 3 days, minimum gap 7 days, payment freshness 3 days, claimed-paid check 5 business days, escalation after 3 reminders.
- **Terms:** the fixtures and Task 3 use the lifecycle name `paid`; this PRD calls it `settled` (same meaning). "Blocked" means no draft is created, or an existing draft cannot be approved or sent, and the reason is shown. Every state change, block and approval writes an audit event.
- **[ref]** marks stories and edge cases already executed by `scripts/check_task03.py` against the reference rules.
- **Later evaluation dates** assume payments were imported the day before; otherwise the freshness rule blocks first.

#### User stories (15, Given / When / Then)

#### US-01: See what needs attention today
- **Given** tenant t-01 has the 19 t-01 fixtures loaded and payments imported on 2026-11-19
- **When** the owner opens "Needs you today" on 2026-11-20
- **Then** the ready-to-chase list contains exactly inv-004, inv-007, inv-015 and inv-016, each with its reason ("Overdue 7 days", "Partially paid: overdue", "Broken promise", "Hold ended")
- **And** inv-016 also appears under "Holds ended: chase or hold again?"

#### US-02: Every invoice explains itself [ref]
- **Given** the 20 fixtures
- **When** the status engine evaluates them on 2026-11-20
- **Then** each invoice's display status and chase decision equal the `expected_display_status`, `expected_chase_allowed` and `expected_block_reason` columns in the CSV, with no exceptions

#### US-03: Import invoices from CSV
- **Given** a valid invoices CSV with 10 rows (USD and GBP, ISO dates, totals like `2500.00`)
- **When** the user uploads it
- **Then** a preview shows 10 valid rows, the new customers to be created, and 0 errors
- **And when** the user commits, 10 invoices exist with totals in minor units (`2500.00` → 250000), an import batch is recorded, and an audit event is written per invoice

#### US-04: Bad CSV rows are rejected with clear errors
- **Given** a CSV where row 3 has currency `US$`, row 5 has due_date before issue_date, and row 8 has total `2,500.00`
- **When** the user uploads it
- **Then** the preview shows 3 errors, each naming the row, column and problem ("Invalid currency code", "due_date before issue_date", "Use digits and a dot, e.g. 2500.00")
- **And** the Commit button is disabled until the file has 0 errors

#### US-05: Overdue is computed, not stored [ref]
- **Given** inv-003 (due 2026-11-20)
- **When** it is evaluated on 2026-11-20 and again on 2026-11-21
- **Then** it shows "Due today" (not chase-eligible) on the 20th and "Overdue (1 day)" (chase-eligible) on the 21st, with no stored status changed

#### US-06: Partial payment updates the reminder amount [ref]
- **Given** inv-007 (total 4,000.00 USD, paid 1,000.00, overdue)
- **When** a draft is created
- **Then** it states the outstanding balance **3,000.00 USD** and thanks the client for the 1,000.00 received
- **And** it never states 4,000.00 as the amount owed

#### US-07: Record a promise to pay [ref]
- **Given** inv-004 is overdue and has no promise
- **When** the user records "2,500.00 by 2026-11-27, via call" on 2026-11-20
- **Then** the invoice shows "Promised: 2,500.00 by 2026-11-27" and is not chase-eligible through 2026-11-30 (date + 3 days grace)
- **And** a pending draft for inv-004 is cancelled with reason "Promised"

#### US-08: Broken promise is flagged once [ref]
- **Given** inv-015 (promise 95,000 minor units by 2026-11-12, unpaid)
- **When** it is evaluated on 2026-11-20
- **Then** it is chase-eligible with the flag "Broken promise", and the owner receives exactly one alert for this promise
- **And** a draft may state the agreed date factually but contains no fees or threats

#### US-09: One reminder per customer
- **Given** customer c-104 has two chase-eligible invoices (INV-004 2,500.00 USD and INV-021 600.00 USD)
- **When** drafts are generated
- **Then** exactly **one** draft is created for c-104, listing both invoices with their own balances and due dates

#### US-10: AI draft with invented content is blocked
- **Given** a personalised AI draft for inv-004 that says "a late fee of $50 has been added"
- **When** the fact and policy checks run
- **Then** approval is blocked, the reasons "Amount not in invoice record: 50.00" and "Forbidden phrase: late fee" are shown, and the template version is offered
- **And** the AI call is recorded in the AI usage log

#### US-11: Approve and send a reminder (test inbox)
- **Given** a draft for inv-004 to `billing@northwind.example.com` with no warnings, and `sending_enabled = true`
- **When** a Member approves it and the send runs
- **Then** the chase gate passes, exactly one message is delivered to the test inbox, the reminder status is `sent`, `last_reminder_at` and `reminder_count` are updated, and the next action is set for 2026-11-27

#### US-12: Editing after approval needs re-approval
- **Given** an approved draft for inv-004
- **When** the user edits one word in the body
- **Then** the approval is invalidated (content hash changed), the status returns to `draft`, and sending is impossible until it is approved again

#### US-13: Payment after approval blocks the send [ref]
- **Given** a reminder for inv-004 approved at 09:00 on 2026-11-20
- **When** a payments import at 14:00 records 2,500.00 USD and the send runs at 15:00
- **Then** the send is blocked ("Not open (settled)"), the reminder status is `cancelled`, and nothing is delivered

#### US-14: Dispute is a hard stop [ref]
- **Given** inv-011 is overdue with an approved reminder
- **When** the user records a dispute (reason "rate")
- **Then** the approved reminder is blocked, no new drafts can be created, the display shows "Disputed", and there is no option to send anyway
- **And when** the dispute is resolved as *rejected* with a note, the invoice is evaluated normally again

#### US-15: Opt-out is a hard stop [ref]
- **Given** inv-019, whose billing contact has opted out
- **When** the system tries to draft a reminder
- **Then** no draft is created ("Contact opted out"), and the owner sees the task "Choose another billing contact or handle personally"
- **And when** the user sets another contact as billing contact, a new draft can be created and needs fresh approval

#### Edge cases (10)

| ID | Edge case | Expected result |
|---|---|---|
| EC-01 [ref] | **Overpayment:** inv-010 paid 550.00 on a 500.00 invoice | Lifecycle `settled`, display "Settled: overpaid, needs review", not chase-eligible; no refund action exists |
| EC-02 [ref] | **Payment reversal:** inv-009 payment of 1,500.00 reversed | Lifecycle back to `open`, hold `reopened_needs_review`, not chase-eligible until a person releases it |
| EC-03 | **Duplicate payment row** (same invoice, amount, date, reference) imported twice | Second row rejected as duplicate in the preview; balance counted once |
| EC-04 | **Time-zone boundary:** due 2026-11-20, tenant Australia/Sydney, server time 2026-11-20 14:30 UTC (= 2026-11-21 01:30 Sydney) | Overdue (1 day): the tenant's local date is used, not UTC |
| EC-05 | **Kill switch off:** `sending_enabled = false` and an approved reminder | Send blocked ("Sending disabled for this account"); approval kept; audit event written |
| EC-06 | **Non-test recipient in MVP:** billing contact `ap@realclient.com` | Send blocked ("Live sending not enabled"); nothing delivered |
| EC-07 | **Two currencies, one customer:** USD and EUR invoices for one customer both chase-eligible | One draft lists both invoices with their own currencies; no combined total |
| EC-08 [ref] | **Hold ends on a weekend:** manual hold until Saturday 2026-11-21 | Not chase-eligible on 2026-11-21; eligible on 2026-11-22, but the send is scheduled for the next business day, Monday 2026-11-23 |
| EC-09 | **Promise for more than the balance** | Rejected: "Promise amount cannot exceed balance (x)" |
| EC-10 | **Send provider error** | Status `failed`, no automatic retry, "Send failed: retry?" shown; retry re-runs the chase gate |

### 17.7 Version history
| Version | Date | Change |
|---|---|---|
| v1 | 2026-11-19 | Task 3 payments MVP PRD (generic markets) |
| v2.0 draft | 2026-11-19 | NoChase PRD: India market, ten features mapped to core workflow, proposed stack and architecture, P0/P1/P2, decision register |
| v2.1 draft | 2026-11-21 | §8.1 UX reference images added (dashboard mockup). Confirmed free demo stack: Resend + Twilio WhatsApp replace Apps Script/MailApp; pg-boss replaces Render Cron; screens read directly from Supabase (RLS); OpenRouter free models; all ISO currencies (D7). Updated §9, §11, FR-16, FR-27, NFRs, risks, plan, D1/D5/D7/D9 |
| v2.3 | 2026-11-23 | Razeen approved decisions D1–D27. **WhatsApp put on hold** (not core; post-MVP extra): FR-16 WhatsApp part, FR-27 WhatsApp, §9.7 WhatsApp and Twilio are not built; MVP sends email only. CHG-11. |
| v2.2 draft | 2026-11-22 | §17.6 now contains the 15 user stories and 10 edge cases (copied from the Task 3 acceptance criteria in v2 terms). Launch market changed to **worldwide** (small B2B businesses anywhere, C9): India-specific framing, defaults (time zone, number format), examples (USD), legal items (five regions), redaction list, competitors ordering, D9 recommendation (EU) and open legal questions updated |
