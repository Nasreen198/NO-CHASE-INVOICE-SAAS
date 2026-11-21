# 02: Invoice Lifecycle and State Machine

- **Date:** 2026-11-19
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen Shaheed
- **Status:** Design draft for review. No product code yet. All examples use synthetic data.
- **Companion docs:** [02-safety-and-acceptance-cases.md](02-safety-and-acceptance-cases.md) · fixtures: `fixtures/sample-invoices.csv`

```callout
**In short.**
- An invoice has **one stored lifecycle status**: `draft`, `open`, `paid` or `void`.
- Everything else is **worked out by code** from dates and money: *sent / not yet due*, *due today*, *overdue*, *partially paid*.
- **Holds sit on top of the status:** disputed, promised, claimed paid, manual hold and opted-out contact. Each hold has a reason and, where relevant, an end date.
- **A reminder is allowed only when every rule in the "chase gate" (section 7) passes.** The same gate runs when drafting, when approving and just before sending.
```

## 1. Why a layered model (design choice)

A single status field cannot hold "overdue **and** partially paid **and** disputed" at the same time. Storing derived states also lets them go stale: an invoice stored as `overdue` stays "overdue" after the client pays. So the model has three layers:

| Layer | Stored or computed? | Values | Changed by |
|---|---|---|---|
| **1. Lifecycle status** | Stored | `draft`, `open`, `paid`, `void` | Explicit events only (issue, payment, credit, void, reversal) |
| **2. Date and payment position** | **Computed** every time from the record and today's date | `not_due`, `due_today`, `overdue` (+ days late), `partially_paid` | Never written by hand |
| **3. Holds and flags** | Stored, each with reason, who set it, when, and end date | `disputed`, `promised`, `broken_promise` (computed), `claimed_paid`, `manual_hold`, contact `opted_out` | Explicit user events; promise and hold expiry checked by code |

**Display status** shown to the user is computed from all three layers (section 6). The brief's states map like this:

| Brief state | How it is represented |
|---|---|
| Draft | Lifecycle `draft` |
| Sent | Lifecycle `open` + position `not_due` (issued, not yet due). The send itself is the `issue` event |
| Open | Any lifecycle `open` invoice (umbrella for sent, overdue and partially paid) |
| Overdue | Lifecycle `open` + position `overdue` |
| Partially paid | Lifecycle `open` + paid amount > 0 + balance > 0 (can also be overdue) |
| Paid | Lifecycle `paid` (balance = 0) |
| Disputed | Hold `disputed` on an `open` invoice |
| Void | Lifecycle `void` (terminal) |

## 2. Lifecycle state diagram (stored status)

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> open : issue / send
    draft --> void : discard
    open --> paid : balance reaches 0
    paid --> open : payment reversed
    open --> void : void (no payments)
    void --> [*]
```

Part payments and credit notes that leave a balance keep the invoice `open` (shown as *partially paid*); see the table.

| From | Event | Guard (must be true) | To | Side effects |
|---|---|---|---|---|
| `draft` | Issue / send | Customer, currency, total > 0, issue date, due date ≥ issue date, valid contact | `open` | `issued_at` set; audit event |
| `draft` | Discard | No payments | `void` | Audit event |
| `open` | Payment recorded | Same currency; amount > 0 | `open` or `paid` | Balance recomputed; **pending reminder drafts withdrawn and re-checked**; claimed-paid hold confirmed if balance = 0 |
| `open` | Credit note applied | Same currency; credit ≤ total | `open` or `paid` | Same as payment |
| `open` | Void | No payments and no credits recorded | `void` | All drafts cancelled; holds closed |
| `paid` | Payment reversed / refunded | Reversal matches a recorded payment | `open` | Balance > 0 again; flagged "reopened, needs review"; no automatic reminder |
| `void` | Any | — | **Rejected** | Error "Invoice is void" |
| any | Edit amount/currency after issue | — | **Rejected** | Changes need a credit note or a new invoice (keeps history honest) |

**Overpayment:** if payments + credits > total, the invoice becomes `paid` with a **negative balance flagged "overpaid: needs human"**. The tool never refunds or moves money.

## 3. Money rules

- **Currency:** each invoice has one currency (ISO 4217, e.g. `USD`, `GBP`, `EUR`, `AUD`, `INR`). Payments and credits must use the **same currency**. A mismatch is rejected with an error. **No FX conversion in the MVP.**
- **Amounts in minor units** (integer cents/pence/paise). No floating point, so `$2,500.00` is stored as `250000`.
- **Balance** = total − sum(payments) − sum(credits) + sum(reversals).
- **Partially paid** = payments + credits > 0 and balance > 0.
- **Reminder amount** always comes from the computed balance at send time, never from the draft text.
- **No fees or interest are ever added by the tool** (see safety doc policy P2).

## 4. Due-date rules

| Rule | Decision | Why |
|---|---|---|
| Due date | Stored on the invoice; if only terms are given, `due_date = issue_date + terms_days` | Matches how agencies invoice ("Net 14/30") |
| Time zone | Dates are evaluated in the **business account's time zone** | Avoids "overdue" flipping at midnight UTC for an Australian agency |
| Due today | Not overdue. Overdue starts the **day after** the due date | `days_late = today − due_date`; overdue when > 0 |
| Weekends / holidays | Due date is **not** moved; reminders are only scheduled on business days (configurable) | Whether a due date shifts is a contract question, not ours |
| Days late | Shown in whole days | Used by priority and reminder schedule |
| Changing due date after issue | Allowed only with a reason (e.g. agreed extension); old value kept in audit | Extensions are common; history must stay visible |

## 5. Holds and flags (layer 3)

| Hold | Set by | Stops reminders? | Ends when | Then |
|---|---|---|---|---|
| `disputed` | User marks dispute (reason required: scope, rate, PO, wrong amount, other) | **Yes, always** | User resolves: *upheld* (credit note or void) or *rejected* (with note) | Re-evaluated; if still overdue and nothing else blocks, ready to chase |
| `promised` | User records promise: date, amount, who, channel | Yes, until promise date + **grace (default 3 days)** | Payment covers promised amount (kept) or date + grace passes (broken) | Kept: closes. Broken: flag `broken_promise`, back to chase **with flag**, owner alerted once |
| `claimed_paid` | User confirms a client reply "already paid" (date, reference) | **Yes** | Payment found in a later import (confirmed) **or** check date passes (default 5 business days) | Not found: back to user: "Payment not found. Ask client?" (never auto-chased) |
| `manual_hold` | User, with reason + **end date (required)** | Yes | End date reached or user releases | "Hold ended: chase or hold again?" |
| Contact `opted_out` | Client asks to stop reminders | **Yes, for that contact** | User picks another contact or handles personally | Hard stop, like a dispute |
| `missing_po`, `awaiting_client_approval`, `wrong_contact` | User (reason codes) | Yes | User clears the reason | Next step suggested (ask for PO, check later, update contact) |

**Precedence when several holds exist:** disputed > opted out > claimed paid > manual hold > promised > other reasons. Every active hold is shown; the top one sets the display status.

## 6. Display status (computed, in order of precedence)

1. `Void`
2. `Draft`
3. `Paid` (or `Paid: overpaid, needs review`)
4. `Disputed`
5. `On hold: <reason>` (opted out, claimed paid, manual hold, missing PO, awaiting approval, wrong contact)
6. `Promised: <amount> by <date>`
7. `Broken promise`, `Partially paid: overdue`, `Overdue (N days)`
8. `Partially paid`, `Due today`, `Sent: due <date>`

## 7. The chase gate (when a reminder may be drafted or sent)

A reminder is allowed **only if all** of these are true:

| # | Check | Fails → |
|---|---|---|
| G1 | Lifecycle is `open` | Block: "Not open (draft / paid / void)" |
| G2 | Balance > 0 in the invoice currency | Block: "Nothing owed" |
| G3 | Position is `overdue` (or a before-due reminder rule the user enabled) | Not yet: "Not due" |
| G4 | No open dispute | Block: "Disputed" |
| G5 | No active manual hold, missing-PO / awaiting-approval / wrong-contact reason | Block with that reason |
| G6 | No active promise before date + grace | Wait: "Promised" |
| G7 | No `claimed_paid` hold | Block: "Client says paid: checking" |
| G8 | Contact exists, has a valid email, and is not opted out | Block: "Contact problem: no email" or "Contact opted out" |
| G9 | Payment data imported within the freshness limit (default 3 days) | Warn at approval; **block at send** until re-imported or user confirms |
| G10 | No reminder sent to this customer in the minimum gap (default 7 days) | Wait: "Reminded recently" |
| G11 | Invoice belongs to the current tenant | Block and log a security event |

G11 (tenant) is checked **first** in code, before anything else is read. The others are checked in order G1 → G10, and the first failure is the reason shown.

The gate is run **three times**: when the draft is made, when it is approved, and immediately before sending (workflow W4 from Task 1). If anything changed, the draft goes back to the approval queue with the reason.

## 8. Invariants (must always hold; tested)

1. `void` is terminal: no event changes it.
2. A `draft` has no payments, credits or reminders.
3. Balance is never stored by hand; it is recomputed from payments, credits and reversals.
4. Payments and credits always match the invoice currency.
5. No reminder exists for an invoice that fails the chase gate at send time.
6. Every state change and hold change writes an audit event: who, when, what, why.
7. One tenant can never read or change another tenant's invoices.

## 9. Open questions

- Should **before-due** reminders exist in the MVP, or only overdue ones? (Proposed: off by default.)
- Default grace (3 days), claimed-paid check (5 business days) and minimum reminder gap (7 days) are **assumptions**. Test them in interviews.
- Void with payments recorded: block (proposed) or allow with a credit note? This is an accounting question.
- Should a broken promise alert the owner by email, or only show in "Needs you today"?
