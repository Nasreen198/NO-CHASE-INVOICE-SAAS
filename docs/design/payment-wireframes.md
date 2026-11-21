# Payment Follow-Up: Wireframes (Task 4)

- **Date:** 2026-11-19
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen Shaheed
- **Status:** Design for review. **Low-fidelity wireframes only. No feature code is written until the founder approves** (see the architecture doc, §12).
- **Based on:** NoChase PRD v2 and the Complete PRD (Ch. 19, 21, 34). All names, amounts and emails are synthetic.
- **Updated 2026-11-22:** the launch market is worldwide (developer decision 2026-11-22, approving CR-09 parts CR-1 and CR-2). Example amounts are now in US dollars; there is no default country time zone.

```callout
**In short.**
- **12 wireframes:** 9 screens plus 3 important states.
  - **Screens:** onboarding, company settings, invoice list, invoice detail/timeline, CSV import validation, reminder composer, approval queue, promise-to-pay log, exceptions/holds.
  - **States:** empty, blocked at final re-check, and sending disabled.
- **The same rules on every screen:**
  - money shown per currency (never summed across currencies)
  - dates in the organisation's time zone
  - amounts formatted in the organisation's locale
  - every status is text plus a symbol, not colour alone
  - every action that changes data says what will happen
```

## How to read the wireframes

- **Notation:** boxes are drawn with plain characters.
  - `[ Button ]` is a button.
  - `( )` / `(x)` are radio buttons.
  - `[ ]` / `[x]` are checkboxes.
  - `▾` is a dropdown.
  - `…` is truncated text.
- **Status symbols:**
  - `●` ready to chase
  - `◐` partially paid
  - `‖` on hold
  - `✕` blocked or stopped
  - `✓` settled or passed
- **Layout:** desktop-first; each screen also has to work at phone width (single column, actions at the bottom).
- **Feature labels:** F1–F10 refer to the ten approved features.

---

## W1. Onboarding (first login, 3 steps)

**Purpose:** get a new organisation from sign-up to its first validated import in under 10 minutes.

```text
+--------------------------------------------------------------------------+
| NoChase                                      Step 1 of 3  ■□□            |
+--------------------------------------------------------------------------+
|  Set up your organisation                                                |
|                                                                          |
|  Organisation name   [ Orbit Digital                          ]          |
|  Time zone           [ Suggested from your browser          ▾ ]          |
|  Default currency    [ USD                                  ▾ ]          |
|  Reply-to email      [ accounts@orbit.example.com            ]           |
|    (Clients' replies go here. Reminders show "Orbit Digital via NoChase")|
|                                                                          |
|                                              [ Continue → ]              |
+--------------------------------------------------------------------------+
  Step 2: Follow-up rules (pre-filled defaults, editable later in Settings)
    Grace after promise date ......... 3 days
    Minimum gap between reminders .... 7 days
    "Client says paid" check ......... 5 business days
    Payment data freshness ........... 3 days
    Escalate to a person after ....... 3 reminders
  Step 3: Import your first invoices  → opens W5 (CSV import)
```

**Notes:**
- **Time zone matters** because "overdue" is calculated from the organisation's local date, not the server's. There is no country default: the business chooses its time zone at sign-up, and the browser's time zone is only a suggestion.
- **Money display** uses the organisation's locale (through `Intl`). CSV input stays strict and rejects any digit grouping (see W5).
- **Sending is off by default:** a banner in later screens says "Sending disabled" until an Admin turns it on (and, in the MVP, only test inboxes are allowed).

## W2. Company settings

**Purpose:** let the Admin change rules, users and the sending switch safely.

```text
+--------------------------------------------------------------------------+
| Settings                           Orbit Digital · Admin: Priya          |
+--------------------------------------------------------------------------+
| [General] [Follow-up rules] [Team] [Sending] [AI usage]                  |
|                                                                          |
| SENDING                                                                  |
|  Sending enabled        [ OFF ]   <- kill switch, Admin only             |
|  Mode                   Test inboxes only (MVP)          (locked)        |
|  Allowed test domains   *.example.com                    (locked)        |
|  Approvals              (x) Admin or Member   ( ) Admin only             |
|  Approval expires after [ 48 ] hours                                     |
|                                                                          |
| AI USAGE                                                                 |
|  AI suggestions         [ ON ]   Monthly budget  [ $ 5.00 ]              |
|  Used this month        $ 0.41 of $ 5.00   ▓▓░░░░░░░░  8%                |
|  When budget is reached: templates and manual forms only                 |
|                                                                          |
|  Every change is recorded in the audit log.         [ Save changes ]     |
+--------------------------------------------------------------------------+
```

**Validation:** grace 0–14 days, gap 3–30 days, freshness 1–7 days. A Member sees this page read-only.

## W3. Invoice list (dashboard)

**Purpose:** see what needs action today, with money shown per currency.

```text
+--------------------------------------------------------------------------+
| Invoices                           Payments imported: 19 Nov 2026, 10:15 |
+--------------------------------------------------------------------------+
| OUTSTANDING  USD $16,605.00   (one total per currency; never summed)     |
| Needs you today: 3 drafts to approve · 1 hold ended · 1 broken promise   |
|                  · 1 "client says paid" to verify                        |
+--------------------------------------------------------------------------+
| Filter: [All ▾] [Overdue] [On hold] [Promised] [Settled]  Search [     ] |
+-----+-----------+---------------+---------------+---------+--------------+
| St  | Invoice   | Customer      | Balance       | Due     | Reason       |
+-----+-----------+---------------+---------------+---------+--------------+
| ●   | INV-104   | Kite Studio   | $600.00       | 31 Oct  | 20 days late |
| ◐   |           |               | of $1,000.00  |         | part-paid    |
| ●   | INV-112   | Northwind     | $2,400.00     | 05 Nov  | Promise      |
|     |           |               |               |         | missed 14 Nov|
| ‖   | INV-118   | Oakline Media | $1,750.00     | 08 Nov  | Client says  |
|     |           |               |               |         | paid: check  |
| ✕   | INV-111   | Cedar Labs    | $2,600.00     | 05 Nov  | Disputed:    |
|     |           |               |               |         | rate/hours   |
| ✓   | INV-108   | Sable & Co    | $0.00         | 31 Oct  | Settled      |
+-----+-----------+---------------+---------------+---------+--------------+
|                                    [ Prepare reminders for ● (2) ]       |
+--------------------------------------------------------------------------+
```

**Rules shown:**
- **Balance** is the computed balance (F10).
- **Reason** comes only from recorded data (F2).
- **Sort order** is the explained priority (F7): broken promise first.

## W4. Invoice detail and timeline

**Purpose:** everything about one invoice: money, why it is waiting, the next step, and its history.

```text
+--------------------------------------------------------------------------+
| ← Invoices   INV-104 · Kite Studio                 ◐ Partially paid:     |
|                                                    overdue (20 days)     |
+--------------------------------------------------------------------------+
| MONEY (USD)                 | WHY UNPAID + NEXT STEP (F2)                |
|  Invoiced       $1,000.00   |  Reason: No reason recorded                |
|  Received         $400.00   |  Next step: Send reminder for remaining    |
|  Balance          $600.00   |             balance                        |
|  Due date      31 Oct 2026  |  Review date: 20 Nov 2026                  |
|  Terms         Net 30       |  Reminders sent: 0 of 3 before escalation  |
+-----------------------------+--------------------------------------------+
| ACTIONS: [Record payment] [Record reply] [Promise] [Hold] [Dispute]      |
+--------------------------------------------------------------------------+
| TIMELINE (newest first, times in the organisation's time zone)           |
|  19 Nov 10:15  Payment imported $400.00 (ref 4471)       Rahul (import)  |
|  19 Nov 10:15  Pending draft withdrawn: balance changed  system          |
|  16 Nov 09:40  Invoice imported from orbit-nov.csv       Rahul           |
|  01 Oct        Invoice issued (from CSV)                                 |
+--------------------------------------------------------------------------+
```

**Notes:**
- **Every timeline row** comes from `audit_logs`.
- **Actions open small forms.** "Hold" requires a reason and an end date; "Dispute" requires a reason.

## W5. CSV import: validation preview

**Purpose:** catch bad data before it creates wrong reminders. Commit is possible only with 0 errors.

```text
+--------------------------------------------------------------------------+
| Import invoices                     File: orbit-nov.csv (42 rows)        |
+--------------------------------------------------------------------------+
| [Download CSV template]                                                  |
|                                                                          |
| Result:  39 valid   ·   2 changes need a reason   ·   3 errors           |
| [ New (36) ] [ Changes (2) ] [ Errors (3) ]                              |
+------+--------------+----------------------------------------------------+
| Row  | Column       | Problem → how to fix                               |
+------+--------------+----------------------------------------------------+
| 7    | total        | "1,000.00" → no digit grouping; e.g. 1000.00       |
| 12   | due_date     | "31/10/2026" → use YYYY-MM-DD, e.g. 2026-10-31     |
| 19   | currency     | "US$" → invalid currency code; use USD             |
+------+--------------+----------------------------------------------------+
| Changes: INV-090 total 500.00 → 450.00   Reason [ Credit agreed  ]       |
|                                                                          |
|  [ Commit import ]  (disabled: fix 3 errors and re-upload)               |
+--------------------------------------------------------------------------+
```

**Notes:**
- **Nothing is saved** before commit.
- **The commit is all or nothing** (one transaction).
- **Re-uploading the same file** is detected by its file hash, with the warning "This file was already imported on 16 Nov".

## W6. Reminder composer (one draft per client)

**Purpose:** review and adjust one combined, fact-checked reminder (F8, F3, F9).

```text
+--------------------------------------------------------------------------+
| Reminder for Kite Studio                 Draft #1 · Template: Partial    |
+--------------------------------------------------------------------------+
| To: finance@kite.example.com  ✓ billing contact · on test allowlist (F9) |
| Reply-to: accounts@orbit.example.com                                     |
+--------------------------------------------------------------------------+
| INVOICES IN THIS REMINDER                                                |
|  INV-104  invoiced 1,000.00  received 400.00  due 600.00  31 Oct         |
|  INV-109  invoiced   250.00  received   0.00  due 250.00  05 Nov         |
|  Total due (USD): $850.00                                                |
+--------------------------------------------------------------------------+
| Subject [ Payment reminder: INV-104, INV-109 (Orbit Digital)           ] |
| Body    [ Hi Kite Studio team,                                         ] |
|         [ Thank you for your payment of $400.00 towards INV-104 ...    ] |
|                                                                          |
| [ Personalise with AI (P1) ]  note: [ mention project is on track      ] |
+--------------------------------------------------------------------------+
| CHECKS                                                                   |
|  ✓ Amounts, dates and invoice numbers match records (fact-check)         |
|  ✓ No forbidden phrases (no fees, threats, legal terms)                  |
|  ✓ No settled, disputed or held invoice included                         |
+--------------------------------------------------------------------------+
|                  [ Save draft ]   [ Send for approval → ]                |
+--------------------------------------------------------------------------+
```

**Failed-check example:** the line reads `✕ Amount "40.00" not in invoice records`, and **Send for approval** is disabled.

## W7. Approval queue

**Purpose:** approve, revise or hold drafts. Approval is bound to the exact content.

```text
+--------------------------------------------------------------------------+
| Approval queue (3)              Sending: ON (test inboxes only)          |
+--------------------------------------------------------------------------+
| [ ] Kite Studio   $850.00 (2 inv)     Why now: 20 days late, part-paid   |
|     To finance@kite.example.com · checks ✓ · Template                    |
|     [ View ]  [ Approve ]  [ Revise ]  [ Not now… ]                      |
| [ ] Northwind     $2,400.00 (1)       Why now: promise missed 14 Nov     |
|     To billing@northwind.example.com · checks ✓ · Template               |
|     [ View ]  [ Approve ]  [ Revise ]  [ Not now… ]                      |
| [ ] Lumen Labs    $1,200.00 (1)       ⚠ Payment data 4 days old          |
|     Bulk approve not available for drafts with warnings                  |
|     [ View ]  [ Approve ]  [ Revise ]  [ Not now… ]                      |
+--------------------------------------------------------------------------+
| [ Approve selected (no warnings only) ]                                  |
+--------------------------------------------------------------------------+
  "Not now…" asks for: reason [            ]  hold until [ YYYY-MM-DD ]
  After Approve: status "Approved by Priya 20 Nov 11:02" (organisation time) -> [ Send ]
  Editing an approved draft shows: "Approval removed: content changed"
```

## W8. Promise-to-pay log

**Purpose:** see every promise, whether it is open, kept or broken, and what happens next.

```text
+--------------------------------------------------------------------------+
| Promises to pay                     Filter: [Open ▾]  Grace: 3 days      |
+-----------+-------------+-------------+-----------+--------+-------------+
| Invoice   | Customer    | Promised    | By date   | Status | Next        |
+-----------+-------------+-------------+-----------+--------+-------------+
| INV-114   | Marlow Sys  | $2,100.00   | 25 Nov    | Open   | Held until  |
|           |             |             |           |        | 28 Nov      |
| INV-112   | Northwind   | $2,400.00   | 11 Nov    | Broken | Ready to    |
|           |             |             |           |        | chase (flag)|
| INV-101   | Acme Studio | $1,200.00   | 15 Nov    | Kept   | Settled     |
| INV-120   | Vale Interio| $300.00     | 18 Nov    | Open   | Part-paid   |
|           |             | (paid 100)  |           |        | $100.00     |
+-----------+-------------+-------------+-----------+--------+-------------+
| [ + Record promise ]  amount ≤ balance · date ≥ today · one open per inv |
+--------------------------------------------------------------------------+
```

**Rule shown:** a part payment below the promised amount does **not** keep the promise. INV-120 stays open until 18 Nov + 3 days, then becomes broken for the remaining $200.00.

## W9. Exceptions and holds

**Purpose:** one place for everything that needs a person: disputes, opt-outs, unverified claims, escalations, overpayments.

```text
+--------------------------------------------------------------------------+
| Exceptions & holds                                    7 items            |
+--------------------------------------------------------------------------+
| ✕ STOP   INV-111 Cedar Labs     Disputed: rate/hours (Rahul, 12 Nov)     |
|          No reminders until resolved.  [ Resolve: upheld | rejected ]    |
| ✕ STOP   Granite Works          Contact opted out (billing@…)            |
|          [ Choose another billing contact ]  (Admin only)                |
| ‖ HOLD   INV-118 Oakline Media  Client says paid 17 Nov · check by 25 Nov|
|          [ Record payment ]  [ Payment not found → ask for reference ]   |
| ‖ HOLD   INV-117 Redwood        Missing PO · [ Send PO request ]         |
| ‖ ENDED  INV-116 Juniper        Manual hold ended 18 Nov                 |
|          [ Chase now ]  [ Hold again… ]                                  |
| ⚑ ESCAL  INV-105 Harbour & Pine 3 reminders, no reply → call the client  |
|          [ Mark done ]  [ Add note ]                                     |
| ⚑ CHECK  INV-110 Vale Interiors Overpaid by $50.00 → review (no refund   |
|          action in NoChase)                                              |
+--------------------------------------------------------------------------+
```

## W10. State: empty organisation

```text
+--------------------------------------------------------------------------+
| Invoices                                                                 |
|                                                                          |
|      No invoices yet.                                                    |
|      Export unpaid invoices as CSV from Xero, QuickBooks, Zoho Books,    |
|      Tally or a spreadsheet, then import them.                           |
|      [ Download CSV template ]      [ Import invoices ]                  |
|                                                                          |
+--------------------------------------------------------------------------+
```

## W11. State: blocked at final re-check (F4)

```text
+--------------------------------------------------------------------------+
| ✕ Not sent: Kite Studio reminder                                         |
|                                                                          |
|  The final check just before sending found a change:                     |
|   • INV-109 was settled by a payment imported at 11:30.                  |
|  The reminder has been regenerated for INV-104 only ($600.00) and        |
|  needs your approval again.                                              |
|                                                                          |
|           [ Review new draft ]        [ View audit trail ]               |
+--------------------------------------------------------------------------+
```

## W12. State: sending disabled / waiting

```text
+--------------------------------------------------------------------------+
| ⚠ Sending is turned off for Orbit Digital. Approved reminders wait here. |
|   Admins can turn it on in Settings → Sending.                           |
+--------------------------------------------------------------------------+
| ⏳ Daily email limit reached. 2 approved reminders will be re-checked     |
|   and sent tomorrow. Nothing has been sent twice.                        |
+--------------------------------------------------------------------------+
```

## Screen-to-requirement map

| Wireframe | Requirements | Features |
|---|---|---|
| W1 Onboarding | FR-01, FR-22 | — |
| W2 Settings | FR-22, FR-23 | — |
| W3 Invoice list | FR-21, FR-11 | F2, F7, F10 |
| W4 Invoice detail | FR-07, FR-20 | F2, F5, F10 |
| W5 CSV import | FR-02, FR-03 | — |
| W6 Composer | FR-12, FR-13 | F3, F8, F9 |
| W7 Approval queue | FR-14 | F3 |
| W8 Promise log | FR-09 | F5 |
| W9 Exceptions and holds | FR-10, FR-18, FR-19 | F1, F5 |
| W10 Empty state | FR-21 | — |
| W11 Blocked at re-check | FR-15 | F4 |
| W12 Sending disabled / quota | FR-16, FR-22 | — |

## Accessibility notes

- **Status:** always text plus a symbol, never colour alone.
- **Keyboard:** all actions are reachable; focus order follows reading order.
- **Tables:** row headers and screen-reader labels (for example "Balance 600 US dollars").
- **Errors:** placed next to the field, in words, with an example of the right format.
