# 17. Scope, Non-Scope and the Sending Decision

## 17.1 Scope and non-scope table

| Area | In MVP | Not in MVP |
|---|---|---|
| Accounts | One business per user; roles Admin, Member, Viewer | SSO; users in several businesses; bookkeeper multi-client access |
| Data in | CSV import of invoices, customers, contacts, payments; manual payment entry | Xero/QuickBooks/Zoho Books/Tally live sync; PDF extraction; bank feeds |
| Money | Balances, partial payments, credit notes, reversals | Payments, payment links, refunds, FX |
| Rules | Status engine, holds, promises, claimed-paid, disputes, opt-outs, chase gate | Credit scores, risk prediction |
| Drafts | Templates + fact-check + policy check; one per customer | AI personalisation (P1); A/B tests; sequences |
| Approval | Per-message approval bound to content hash; bulk approve for no-warning drafts | Auto-approve |
| Sending | Resend email to **test inboxes only**; Twilio WhatsApp to **sandbox phones only** (opted-in) | Live sending; WhatsApp to real numbers; SMS, calls; own-Gmail OAuth |
| Replies | Manual category recording (P0); AI suggestion with redaction (P1) | Reading mailboxes |
| Scheduling | Daily job creates drafts and lists reviews; never sends | Autonomous chasing |
| Logs | Audit log; job summaries | External SIEM |
| Business offerings | — | Free pilot of all plans; Wrong-Reminder Protection Policy; flat pricing; Follow-Up Health Check |
| Dropped | — | Key-Client Switch (not to be reintroduced without approval) |

## 17.2 How the sending decision evolved

The question "may the product send real emails?" changed across the project. Recording the history prevents anyone thinking a decision was changed silently.

| When | What happened | Document |
|---|---|---|
| Task 1 | Brief excludes "unrestricted auto-send"; research assumes approval before every send | Task 1 docs |
| Follow-up research | 7-day MVP plan: send to **test inboxes only** until founder and legal approval | doc 08 |
| Task 2 | Legal questions flagged; "synthetic data only, test inboxes only" | 02-safety doc |
| Task 3 | PRD v1: kill switch default off; allowlist; no auto-send code path | PRD v1 §14 |
| NoChase brief | Stack proposes Apps Script + MailApp, shared platform identity, provisional | Founder brief |
| PRD v2 | Developer confirms: MVP sends to test inboxes only (C6) | PRD v2 §16 |
| PRD v2.1 (2026-11-21) | Free demo stack confirmed by the developer: Resend for email, Twilio for WhatsApp (opt-in only, sandbox) | PRD v2 §9.0 |

## 17.3 The resolution used in this PRD

- **Sending works end to end in the MVP,** but only to allowlisted test addresses. The allowlist (test inboxes and sandbox phones) is enforced in the backend before every send.
- **Real sending** needs three things:
  1. founder authorisation
  2. legal review (Chapter 16)
  3. a verified sending domain with SPF/DKIM/DMARC (and, for WhatsApp, each business's own approved sender)

## 17.4 Deferred items and when to revisit

| Item | Revisit when |
|---|---|
| Live sending | After pilot plan approval + legal review |
| WhatsApp | After pilot shows email-only is a blocker; research on country rules (e.g. TCPA in the US, TRAI in India) and Meta rules |
| Own-Gmail OAuth | When Google verification can be scheduled (weeks) |
| Accounting-tool sync (Xero, QuickBooks, Zoho Books, Tally) | After CSV flow is proven |
| AI personalisation and reply suggestion | P1, after P0 is stable |

## 17.5 Acceptance-condition impact

Tests that involve sending use the test inbox. Every "sent" assertion checks **exactly one** email in the test mailbox, and **zero** for any blocked case.

# 18. Roles and Permissions

## 18.1 Roles

| Role | Who | Summary |
|---|---|---|
| Admin | Owner, founder | Everything in their business: users, settings, kill switch, approvals |
| Member | Finance executive, bookkeeper | Day-to-day work: import, payments, replies, drafts, approvals (unless Admin-only approval is on) |
| Viewer | Partner, accountant reading only | Read-only |

## 18.2 Permission matrix

| Action | Admin | Member | Viewer |
|---|---|---|---|
| Create business, invite users, change roles | Yes | No | No |
| Change settings (time zone, defaults) | Yes | No | No |
| Kill switch (sending enabled) | Yes | No | No |
| Import invoices / payments | Yes | Yes | No |
| Record payment, credit, reversal | Yes | Yes | No |
| Record reply, promise, claim, dispute, hold | Yes | Yes | No |
| Resolve dispute | Yes | Yes | No |
| Change billing contact after opt-out | Yes | No | No |
| Create / edit drafts | Yes | Yes | No |
| Approve reminders | Yes | Yes, unless "Admin-only approval" is on | No |
| Retry a failed send | Yes | Yes | No |
| View dashboard, invoices, audit log | Yes | Yes | Yes |
| Export audit log | Yes | No | No |

## 18.3 Single-person businesses

Many target businesses have one person. That person is the Admin and may draft and approve their own reminders *(design choice, D2)*. Safety then comes from the fact-check, the policy check and the final re-check, not from a second person.

## 18.4 Why separate approval from drafting at all

Even when one person does both, approval is a **separate, recorded act bound to the exact content**. It creates a moment to read the facts and recipient. It also makes "who approved what" visible in the audit log.

# 19. End-to-End Workflow

## 19.1 The workflow at a glance

NoChase's core is **one workflow** that runs for every unpaid invoice until it is settled or a person must step in. The ten features sit inside it.

The flowchart is shown in three parts so it can be read on a page. The full single chart is in section 19.18.

**Part 1: from import to the follow-up decision**

```mermaid
flowchart TD
    S([START]) --> IMP[1 Import invoices, customers, payments]
    IMP --> VAL{2 Data valid?}
    VAL -- No --> ERR[Show row errors, fix and re-upload] --> IMP
    VAL -- Yes --> PAY[3 Payment status and balance - F10]
    PAY --> PAID{Balance = 0?}
    PAID -- Yes --> SET([Settled - END])
    PAID -- No --> WHY[4 Why unpaid + next step - F2]
    WHY --> READY{5 Chase gate passes?}
    READY -- No --> HOLD[Dated hold or wait - F5]
    HOLD --> BACK([On review date: back to step 3])
    READY -- Yes --> TO2([Go to Part 2])
```

**Part 2: from preparing the reminder to sending it**

```mermaid
flowchart TD
    IN([From Part 1]) --> PRI[6 Priority with reason - F7]
    PRI --> DRAFT[7 One combined draft - F8, fact-check - F3]
    DRAFT --> FACT{Facts and policy OK?}
    FACT -- No --> FIX[Template or fix] --> FACT
    FACT -- Yes --> RCP{8 Right recipient? - F9}
    RCP -- No --> CON[Fix billing contact] --> RCP
    RCP -- Yes --> APP{9 Business approves? - F3}
    APP -- Revise --> DRAFT
    APP -- Not now --> HOLD([Dated hold - F5])
    APP -- Yes --> RE{10 Final re-check passes? - F4}
    RE -- No --> BLK([Blocked with reason: back to step 3])
    RE -- Yes --> SEND[11 Send and log] --> TO3([Go to Part 3])
```

**Part 3: after sending, until settled or a person steps in**

```mermaid
flowchart TD
    IN([From Part 2]) --> NEXT[12 Schedule next action - F5]
    NEXT --> RESP{13 What happened?}
    RESP -- Payment recorded --> PAY([Back to step 3 - F10])
    RESP -- No reply --> ESC{3 reminders with no reply?}
    ESC -- No --> WAIT([Wait to review date, back to step 3])
    ESC -- Yes --> PERSON([Needs a person])
    RESP -- Reply --> F6[Record or paste reply - F6, user confirms]
    F6 --> CAT{Category}
    CAT -- Claims paid --> F1[Hold until verified - F1]
    F1 --> VER{Payment recorded by check date?}
    VER -- Yes --> PAY2([Back to step 3: settle])
    VER -- No --> HUM([Back to user: payment not found])
    CAT -- Promise --> PH([Hold to date + grace - F5])
    CAT -- Dispute or opt-out --> STOP([Stop: needs a person])
    CAT -- Question --> Q([Back to step 4])
```

## 19.2 Two design principles behind the order

1. **Check money before words.** The payment status and balance are always checked before anything is drafted, so no draft is ever built on stale numbers.
2. **Check again at the last moment.** Approval is not the last check. The final re-check runs immediately before sending.

## 19.3 Stage 1: Invoice import

- **What happens:**
  - The user uploads an invoices CSV (with customer and contact) exported from Xero, QuickBooks, Zoho Books, Tally or spreadsheets.
  - Later, payments CSVs are uploaded.
  - Nothing is saved until the preview is confirmed.
- **Why it matters:** wrong data creates wrong reminders.
- **Output:** an import batch with accepted and rejected rows.
- **Requirements:** FR-02, FR-04.

## 19.4 Stage 2: Validation

- **What happens:**
  - Every row is checked: required fields, ISO dates, strict amounts, supported currency, due date after issue date, valid email, duplicates.
  - Errors name the row, column and problem.
  - **Commit is possible only with zero errors** (proposed D8).
- **Requirement:** FR-03.

## 19.5 Stage 3: Payment status check (F10)

- **What happens:** for each invoice, the balance is computed from recorded payments, credits and reversals. Balance = 0 → settled (end).
- **Why first:** a settled invoice must never get further.
- **Requirement:** FR-05.

## 19.6 Stage 4: Follow-up identification (F2, F5)

- **What happens:**
  - The rules engine computes the position (not due / due today / overdue), the holds, the reason and the suggested next step.
  - Invoices with nothing recorded show "No reason recorded". **NoChase never guesses a reason.**
- **Requirements:** FR-06, FR-07, FR-08.

## 19.7 Stage 5: Next-action decision (F7)

- **What happens:**
  - Ready invoices (the chase gate passes) are ranked: broken promises first, then days late × amount, then fewer previous reminders first.
  - Each row shows why, for example "$2,400.00 · 21 days late · promise missed 14 Nov".
  - Invoices that are not ready get a dated hold or wait until their review date.
- **Requirement:** FR-11.

## 19.8 Stage 6: Reminder preparation (F8, F3)

- **What happens:**
  - Ready invoices are grouped by customer, giving **one draft per customer**.
  - The draft uses a template (first reminder, follow-up, partial payment, broken promise, PO request).
  - The fact-check confirms every number, date and invoice in the text matches the records, that no settled, disputed or held invoice is included, and that totals per currency are correct.
  - The policy check blocks forbidden phrases.
- **Requirement:** FR-12.

## 19.9 Stage 7: Recipient verification (F9)

- **What happens:** the billing contact must exist, be valid, not be opted out, and belong to this customer. In the MVP it must also be on the test allowlist.
- **Requirement:** FR-13.

## 19.10 Stage 8: Business approval (F3)

- **What happens:**
  - The approver sees the facts, the reason ("why now"), the recipient and any warnings.
  - The approver chooses **Approve**, **Revise** or **Not now** (a dated hold).
  - The approval stores the content hash.
- **Requirement:** FR-14.

## 19.11 Stage 9: Final re-check (F4)

- **What happens:**
  - Just before sending, NoChase re-runs the chase gate, recomputes the balance, and checks the hold state, the recipient, the approval hash, the kill switch and the allowlist.
  - Any failure blocks the send with a reason. If the balance changed, the draft is regenerated and needs approval again.
- **Requirement:** FR-15.

## 19.12 Stage 10: Sending (email or WhatsApp)

- **What happens:**
  - Email: the backend calls Resend (sender name "<Business> via NoChase", Reply-To the business).
  - WhatsApp: only for opted-in contacts, the backend calls Twilio with an approved utility template.
  - One reminder per cycle across both channels.
  - The result is stored with an idempotency key. There is no automatic retry.
- **Requirement:** FR-16.

## 19.13 Stage 11: Customer response and payment tracking (F6, F1)

- **What happens:**
  - The user records the reply category (P0), or pastes the reply for an AI suggestion (P1) and confirms.
  - **Claims paid** → hold until verified (F1).
  - **Promise** → hold until date + grace.
  - **Dispute or opt-out** → stop.
  - **Question** → back to Stage 4.
  - A payments import → Stage 3.
- **Requirements:** FR-09, FR-10, FR-17, FR-18.

## 19.14 Stage 12: Outstanding balance update (F10)

- **What happens:** every payment recomputes the balance, withdraws stale drafts and blocks approved but unsent reminders.
- **Requirement:** FR-05.

## 19.15 Stage 13: Scheduling (F5)

- **What happens:**
  - After sending, the next action date is set (+7 days).
  - Every day the job:
    - evaluates all invoices
    - drafts reminders for ready ones (**never sends**)
    - lists ended holds, broken promises and unverified claims in "Needs you today"
- **Requirement:** FR-19.

## 19.16 Stage 14: Settlement or human intervention

- **Settled:** balance = 0 → `settled`; the settled view records the timeline.
- **Human intervention** for any of:
  - dispute
  - opt-out
  - claim not verified by the check date
  - 3 unanswered reminders
  - overpayment or reversal

## 19.17 Where each pain point is solved

| Pain | Stage(s) | Feature |
|---|---|---|
| P1 Paid client reminded | 3, 9, 11 | F1, F4, F10 |
| P2 Promises forgotten | 11, 13 | F5 |
| P3 No "why" | 4 | F2 |
| P4 Forgotten pauses | 13 | F5 |
| P5 Wrong amounts | 3, 6, 12 | F10, F3 |
| P6 Unintended sends | 8, 9 | F3, F4 |
| P7 Collection feel | 6 | F3 (policy check) |
| P10 Too many emails | 6 | F8 |

## 19.18 Full flowchart (overview)

The whole workflow in one chart, with the ten features colour-coded. Zoom in to read it. The original image is docs/prd/nochase-core-workflow.png.

{{image path="docs/prd/nochase-core-workflow.png" height="215"}}

# 20. Worked Example: One Invoice Through the Workflow

## 20.1 The setting

*Updated 2026-11-22 (developer decision: worldwide launch): amounts are shown in US dollars and the business uses its own time zone. Earlier versions used rupees and Asia/Kolkata.*

- **Business:** *Orbit Digital* (fictional), a 12-person agency. Priya is the Admin; Rahul is a Member.
- **Settings:** the business's own time zone (chosen at sign-up); default rules. All times below are in that time zone.
- **Client:** *Kite Studio* (fictional), billing contact `finance@kite.example.com` (test allowlist).
- **Invoices:**
  - **INV-104:** $1,000.00, issued 2026-10-01, terms 30, due 2026-10-31.
  - **INV-109:** $250.00, due 2026-11-05.

## 20.2 S1: Import (Monday 2026-11-16)

1. Rahul uploads the Zoho export.
2. The preview shows 42 rows. Row 17 has `1,000.00` as the amount, giving the error "Use digits and a dot, e.g. 1000.00".
3. He fixes the row, re-uploads, sees 0 errors, and commits.
4. Audit: one `invoice.imported` event per invoice.

## 20.3 S2: Payment check and identification

1. Payments imported the same day show **$400.00** paid on INV-104 on 2026-11-14 (late).
2. **INV-104:** balance $600.00; "Partially paid: overdue (16 days)"; reason "No reason recorded"; next step "Send reminder for remaining balance".
3. **INV-109:** overdue 11 days, no payment.

## 20.4 S3: Priority and draft (Friday 2026-11-20)

1. Priya opens Needs you today. Kite Studio is ranked 3rd, with the explanation "$850.00 across 2 invoices · 20 days late (oldest)".
2. NoChase creates **one** draft for Kite Studio. A shortened version:

```text
Subject: Payment reminder: INV-104, INV-109 (Orbit Digital)
Hi Kite Studio team,
Thank you for your payment of $400.00 towards INV-104.
The following amounts are still outstanding:
- INV-104: $1,000.00 invoiced, $400.00 received, $600.00 due (due 31 Oct 2026)
- INV-109: $250.00 due (due 05 Nov 2026)
Total outstanding: $850.00
Could you let us know when we can expect payment, or reply if anything needs checking?
Regards, Priya, Orbit Digital
```

3. **Fact-check passes:**
   - amounts match the records
   - both invoices are included
   - the total is $850.00
   - no forbidden phrases

## 20.5 S4: Recipient and approval

1. To: `finance@kite.example.com` (billing contact, on the allowlist).
2. Priya approves at 11:02. The approval stores the content hash.

## 20.6 S5: Final re-check and a change

1. At 11:30 Rahul imports payments: Kite Studio paid **$250.00** for INV-109 at 10:15.
2. The scheduled send runs at 11:35. The re-check finds INV-109 settled, so the draft no longer matches → **blocked: "Balance changed"**.
3. The draft is regenerated for INV-104 only ($600.00) and is back in the approval queue.
4. Audit trail: `reminder.blocked` (reason) → `reminder.draft_regenerated`.

## 20.7 S6: Approval, send and schedule

1. Priya approves the new draft.
2. The re-check passes, and Resend sends **one** email to the test inbox.
3. `reminder_count` = 1 and the next action is 2026-11-27.

## 20.8 S7: The client replies (Tuesday 2026-11-24)

1. Kite replies: *"We paid the balance on 23 Nov, ref REF4471."*
2. Rahul pastes it (P1). The suggested category is "Payment claimed" (quote: "We paid the balance on 23 Nov"). He confirms.
3. INV-104 becomes **On hold: client says paid**, with check date 2026-12-01. No reminders.

## 20.9 S8: Verification and settlement

1. On 2026-11-25 the payments CSV shows $600.00 on 2026-11-23.
2. The balance is $0.00, so INV-104 is **settled** and the claim is closed as verified.
3. The settled view shows 3 payments, 1 reminder sent, 1 blocked send, and 25 days from due date to settlement.

## 20.10 S9: What would have happened in other cases

| Variation | Result |
|---|---|
| No payment by 2026-12-01 | "Payment not found: ask for reference?" in Needs you today; no reminder |
| Kite replies "the hours on INV-104 are wrong" | Dispute recorded; all reminders stop; Priya decides |
| Kite replies "please stop emailing me" | Contact opted out; Admin must choose another contact |
| Payments CSV last imported 5 days ago | Send blocked: "Payment data stale" |
| Priya edits one word after approving | Approval invalidated; re-approval needed |

# 21. The Ten Approved Features in Detail

## 21.1 How to read this chapter

Each feature has the same structure: the problem it solves, where it sits in the workflow, its exact rules, its edge cases and how it is tested.

**Classification:**
- **Essential safeguards:** F1, F3, F4, F5, F9, F10.
- **Value-adding capabilities:** F2, F6, F7, F8.

## 21.2 F1: Already Paid? Hold

| Aspect | Detail |
|---|---|
| Problem | Clients who have paid still get reminders because payment is not yet recorded (P1) |
| Workflow stage | 11 (response), 14 (settlement) |
| Rules | A claim records date and optional reference → hold "client says paid"; check date = claim + 5 business days; **never settles from a claim**; settles only when recorded payments bring the balance to 0; partial payment closes the claim and the balance stays; not found by check date → back to the user |
| Edge cases | Claim on an already-settled invoice → message, no change; claimed amount ≠ balance → recorded as stated, balance decides; two claims → the latest replaces the earlier (audited) |
| Tests | US-02 (inv-018), AT for claim → payment → settle; claim → no payment → back to user |
| Priority | P0 |

## 21.3 F2: Why Unpaid + Next Step

| Aspect | Detail |
|---|---|
| Problem | Nobody knows why an invoice is waiting (P3) |
| Workflow stage | 4 |
| Rules | The reason comes **only** from recorded data (hold, dispute, promise, claim, reply) or "No reason recorded". The history shows reminders, replies, payments and holds in date order. The next step is a fixed suggestion per reason |
| Next-step table | Not chased → "Send first reminder"; broken promise → "Follow up on promised date"; missing PO → "Ask for PO number"; awaiting approval → "Check again on review date"; wrong contact → "Update billing contact"; claim unverified → "Ask for payment reference"; disputed → "Resolve dispute (needs a person)" |
| Edge cases | Several holds → all listed; the top one by precedence sets the label |
| Tests | US-01, US-02, FR-07 criteria |
| Priority | P0 |

## 21.4 F3: Approval + Fact-Checked Drafts

| Aspect | Detail |
|---|---|
| Problem | Wrong amounts, invented fees, unintended sends (P5, P6, P7) |
| Workflow stage | 6, 8 |
| Rules | Draft built from a facts snapshot. Fact-check: every amount, date and invoice number in the text matches the snapshot; all eligible invoices included; none settled, disputed or held; totals per currency correct; original amount, received and balance shown. Policy check: forbidden phrases. Approval required by an Admin or Member, bound to the content hash; any edit invalidates it |
| Edge cases | AI timeout → template; missing due date → approval blocked; concurrent approvals → one record |
| Tests | US-10, US-12, AT-FC-01..04 |
| Priority | P0 (AI wording P1) |

## 21.5 F4: Final Re-check Before Sending

| Aspect | Detail |
|---|---|
| Problem | Things change between approval and send (P1, P6) |
| Workflow stage | 9 |
| Rules | Immediately before sending: chase gate G1–G11, balance recompute, hold state, recipient unchanged, approval hash matches, kill switch on, allowlist (MVP). Any failure → `blocked` + reason; balance change → regenerate and re-approve |
| Edge cases | Re-check passes but sending fails → `failed`, no auto-retry |
| Tests | US-13, AT-DS-02, AT-LP-03 |
| Priority | P0 |

## 21.6 F5: Next Action + Dated Holds

| Aspect | Detail |
|---|---|
| Problem | Invoices forgotten; pauses never ended (P2, P4) |
| Workflow stage | 4, 13 |
| Rules | Every active unpaid invoice has `next_action` and `review_date`. Manual holds need an end date. Promises wait until date + grace. The daily job lists everything whose review date has arrived |
| Edge cases | Job missed → next run catches up; review on a weekend → next business day |
| Tests | EC-08, FR-08 criteria, SC6 |
| Priority | P0 |

## 21.7 F6: Paste a Client Reply

| Aspect | Detail |
|---|---|
| Problem | Replies sit in inboxes; manual logging is slow |
| Workflow stage | 11 |
| Rules | **P0:** the user picks a category (payment claimed, promise, more time, dispute, missing PO, opt-out, question, other) and fills fields. **P1:** paste text → redaction (emails, phone numbers, bank-account/IBAN-like numbers, card-like numbers, tax and company IDs such as VAT, EIN, ABN, GSTIN or PAN, payment handles such as UPI IDs) → OpenRouter JSON → suggestion with quoted sentence → **user confirms**; nothing changes before confirmation |
| Edge cases | Reply about several invoices → user selects; replies may be in any language; non-English or mixed-language reply with low confidence → manual |
| Tests | US-07, US-15; redaction test |
| Priority | P0 manual / P1 AI |

## 21.8 F7: Priority List That Explains Itself

| Aspect | Detail |
|---|---|
| Problem | Unclear what to do first; opaque scores in other tools |
| Workflow stage | 5 |
| Rules | Rule-based order: broken promise first → days late × amount band → fewer reminders sent first; ties → earlier due date. Each row shows the factors in words. P1 adds a customer payment-behaviour factor once ≥ 3 paid invoices exist |
| Edge cases | Mixed currencies → days late first, then amount within currency |
| Tests | Same inputs → same order; explanation present on every row |
| Priority | P0 rule-based; P1 behaviour factor |

## 21.9 F8: One Combined Reminder per Client

| Aspect | Detail |
|---|---|
| Problem | Several emails to one client on one day (P10) |
| Workflow stage | 6 |
| Rules | Group all ready invoices of a customer; list each (number, original, received, balance, due date); totals per currency; exclude settled, disputed and held invoices |
| Edge cases | INR + USD → two totals; an invoice becomes held after drafting → draft regenerated |
| Tests | US-09, EC-07 |
| Priority | P0 |

## 21.10 F9: Right-Recipient Check

| Aspect | Detail |
|---|---|
| Problem | Invoice details sent to the wrong person |
| Workflow stage | 7, 9 |
| Rules | Block if: no billing contact; invalid email; opted out; contact not of this customer; recipient changed since approval; not on the MVP allowlist. "To:" shown on the approval screen |
| Edge cases | Two customers share one email → warning, confirmation needed |
| Tests | EC-06, FR-13 criteria |
| Priority | P0 |

## 21.11 F10: Partial Payments Handled Correctly

| Aspect | Detail |
|---|---|
| Problem | Reminders ask for the full amount after a part-payment (P5) |
| Workflow stage | 3, 12 |
| Rules | Chapter 13: integer maths; balance recomputed; reminder states original, received, remaining; settled only at 0 |
| Edge cases | Multiple part payments the same day; credit larger than balance → rejected; reversal → reopen |
| Tests | US-06, AT-LP-01..05 |
| Priority | P0 |

## 21.12 Feature summary

| Feature | Type | Workflow stages | Requirements | Priority |
|---|---|---|---|---|
| F1 Already Paid? Hold | Safeguard | 11, 14 | FR-10 | P0 |
| F2 Why Unpaid + Next Step | Value | 4 | FR-07 | P0 |
| F3 Approval + Fact-Checked Drafts | Safeguard | 6, 8 | FR-12, FR-14 | P0 (AI P1) |
| F4 Final Re-check | Safeguard | 9 | FR-15 | P0 |
| F5 Next Action + Dated Holds | Safeguard | 4, 13 | FR-08, FR-19 | P0 |
| F6 Paste a Client Reply | Value | 11 | FR-17 | P0 manual / P1 AI |
| F7 Priority List That Explains Itself | Value | 5 | FR-11 | P0 / P1 |
| F8 One Combined Reminder per Client | Value | 6 | FR-12 | P0 |
| F9 Right-Recipient Check | Safeguard | 7, 9 | FR-13 | P0 |
| F10 Partial Payments | Safeguard | 3, 12 | FR-05 | P0 |
