# 09: Product Flowchart (MVP)

- **Date:** 2026-11-18
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen
- **Status:** Draft design for review. Based on the locked top 10 and business promises in [08](../research/08-deep-product-research-and-7-day-mvp.md).
- **MVP limits:** CSV import, synthetic data only, reminders sent to **test inboxes only**. No auto-send, no inbox reading, no voice, no payments.

## 1. Main flow

```mermaid
flowchart TD
    A[Import invoices<br/>CSV: invoices, payments, billing contact] --> B[Status and reason engine<br/>code only, partial payments]
    B --> C{Ready to chase?}
    C -- No --> H[Waiting or held<br/>shows reason + end date]
    H -- Date reached --> B
    C -- Yes --> P[Priority list<br/>explained: amount, days late, broken promise]
    P --> D[Draft one reminder per client<br/>template first, AI only if personalised]
    D --> F{Fact-check<br/>amounts, dates, invoice nos match?}
    F -- No --> D2[Use template / fix draft] --> F
    F -- Yes --> Q[Approval queue<br/>why now + facts + recipient shown]
    Q -- Edit / hold --> B
    Q -- Approve --> R{Final re-check<br/>paid? partial? held? claimed paid?<br/>opted out? recipient? data age?}
    R -- Changed --> B
    R -- OK --> S[Send to test inbox<br/>+ audit log]
    S --> N[Set next action date] --> B
```

**Ready to chase = No when any of these is true:**
- paid
- claimed paid (checking)
- disputed
- missing PO
- waiting for client approval
- wrong contact
- promised and before date + grace
- on hold before its end date
- opted out

**Ready to chase = Yes when:** overdue, open balance > 0, none of the above, and the next action date is today or earlier.

## 2. Client reply flow

```mermaid
flowchart TD
    A[Paste client reply] --> B[AI suggests status<br/>quotes the sentence used]
    B --> C{You confirm or change}
    C --> P1[Claimed paid → hold, check by date]
    C --> P2[Promise → amount + date, wait until date + grace]
    C --> P3[Dispute / missing PO / wrong contact → hold for a person]
    C --> P4[Question → note, you reply]
    P1 & P2 & P3 & P4 --> E[Status and reason engine]
    E --> I[Next payment import]
    I -- Payment found --> Z[Paid, closed]
    I -- Not found by check date --> U[Back to you: 'Payment not found. Ask client?']
    I -- Promise date + grace passed, unpaid --> BP[Broken promise → ready to chase, flagged]
```

## 3. Daily owner view

```mermaid
flowchart LR
    A[Open app] --> B{Payment data older than X days?}
    B -- Yes --> C[Warning: import payments first]
    B -- No --> D[Needs you today]
    C --> D
    D --> E[Drafts to approve]
    D --> F[Holds ended: chase or hold again?]
    D --> G[Claimed paid not confirmed]
    D --> H[Broken promises]
```

## 4. Business promises layer

```mermaid
flowchart TD
    A[Reminder sent] --> B{Did it break a rule our app should enforce?<br/>e.g. paid, held, disputed, claimed paid in our app}
    B -- No --> Z[Normal]
    B -- Yes --> C[Incident logged: what, which rule failed]
    C --> D[Business notified + correction draft offered]
    D --> E[Service credit per policy<br/>manual in MVP, needs Razeen approval]
```

**Other business promises (policy, not code):**
- Flat pricing: no commission, no per-email overage. The price itself is Razeen's decision.
- Free health check on your own CSV, then a full-feature trial.
- Data export any time.

## 5. Where each top-10 point sits

| # | Selling point | In flow |
|---|---|---|
| 1 | Already-paid hold | Reply flow: Claimed paid; main flow: re-check |
| 2 | Why unpaid + next step | Engine → Waiting/held reasons |
| 3 | Approval + fact-check | Fact-check → Approval queue |
| 4 | Final re-check | Final re-check |
| 5 | Next action + dated holds | Waiting/held → date reached; daily view |
| 6 | Paste a reply | Reply flow |
| 7 | Explained priority | Priority list |
| 8 | One reminder per client | Draft step |
| 9 | Right recipient | Import (billing contact) + re-check |
| 10 | Partial payments | Engine + draft wording |
