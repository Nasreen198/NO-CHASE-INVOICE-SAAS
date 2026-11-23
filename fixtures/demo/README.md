# NoChase demo sample files

The data is synthetic: every client name and email address is made up, using `example.com` addresses. Dates assume today is **2026-11-23**. The checks in `apps/api/test/demo-fixtures.test.ts` confirm that every file imports exactly as described below.

## How to use (live site → Import CSV)
1. **Invoices and clients** tab → upload `01-invoices.csv` → **Commit import**.
2. **Payments** tab → upload `02-payments.csv` → **Commit import**.
3. **Payments** tab → upload `04-bounced-payment.csv` → **Commit import**. This step bounces the cheque on NC-1012.
4. Optional: upload `03-invoices-with-errors.csv` on the Invoices tab to see every error message. Commit stays disabled, and nothing is imported.

## What each invoice should show (Invoices page)
| Invoice | Client | Condition shown | Balance | Status |
|---|---|---|---|---|
| NC-1001 | Acme Studio Ltd | Not due yet (due 2026-12-01, worked out from 30-day terms) | $1,200.00 | Open |
| NC-1002 | Brightline Media | Not due yet, in INR | ₹3,50,000.00 | Open |
| NC-1003 | Kite Design | **Due today** (2026-11-23) | $800.00 | Open |
| NC-1004 | Northwind Consulting | Overdue 10 days, with a PO number | $2,500.00 | Open |
| NC-1005 | Harbor Logistics | Overdue 53 days, in GBP | £4,200.00 | Open |
| NC-1006 | Orion Analytics | Overdue 101 days (90+), in EUR | €9,800.00 | Open |
| NC-1007 | Pinecrest Legal | **Part-paid** ($1,000 of $4,000) and overdue | $3,000.00 | Open |
| NC-1008 | Sunrise Retail | Part-paid, not due yet, in INR | ₹2,50,000.00 | Open |
| NC-1009 | Bluewave Tech | **Paid in full** | $0.00 | Paid |
| NC-1010 | Maple Events | **Overpaid** by $50 (a review task is created) | −$50.00 | Overpaid: needs review |
| NC-1011 | Cedar Health | **Credit note** of A$300, still overdue | A$3,000.00 | Open |
| NC-1012 | Granite Works | Paid by cheque (after file 2), then the **cheque bounced** (file 4): reopened with a "needs review" hold | $1,500.00 | Open |
| NC-1013 | Sakura Works | Overdue, **JPY** (no decimals) | ¥125,000 | Open |
| NC-1014 | Gulf Trading | Overdue, **KWD** (3 decimals) | KWD 310.500 | Open |
| NC-1015 | Willow Studio | Paid in **two payments on the same day** | $0.00 | Paid |
| NC-1016 | Atlas Partners | **Draft**: no dates yet; payments are refused | $2,100.00 | Draft |
| NC-1017 | Fern & Co | **Void**: cancelled; payments are refused | $700.00 | Void |
| NC-1018 | Acme Studio Ltd | A **second invoice for the same client** as NC-1001, overdue 4 days | $650.00 | Open |
| NC-1019 | Quill Publishing | **Settled by a credit note** (no money received) | $0.00 | Paid |
| NC-1020 | Redwood Labs | Overdue, in SGD, with **no contact email** (it can't be chased until a contact is added) | S$5,400.00 | Open |

Money is never added up across currencies: each invoice shows its balance in its own currency. How a balance is written (the ₹ or $ sign, the grouping, the commas) depends on your browser's language setting.

## Conditions that come later
These come with later milestones and are set inside the app, not by import:
- **Milestone 3:**
  - disputes
  - payment promises
  - manual holds
  - "client says paid"
  - opted-out contacts
  - the "chase / don't chase" decision
- **Milestone 4:** reminder drafts
- **Milestone 5:** approval and sending

## What `03-invoices-with-errors.csv` shows
| Row | Problem | Message |
|---|---|---|
| 2 | No invoice number | invoice_number is required |
| 3 | `1,50,000` (digit grouping) | Use digits and a dot, e.g. 150000.00 |
| 4 | `₹500` (currency symbol) | Use digits and a dot, e.g. 150000.00 |
| 5 | `US$` | Invalid currency code |
| 6 | `XAU` (gold, not money) | Currency not supported |
| 7 | JPY `10.5` | JPY has no decimal places, e.g. 1500 |
| 8 | USD `10.005` | USD allows at most 2 decimal places, e.g. 150000.00 |
| 9 | Due before issue | due_date is before issue_date |
| 10 | Due date ≠ issue + terms | due_date and terms_days disagree (issue_date + 30 days is 2026-12-01) |
| 11 | `not-an-email` | Invalid email address |
| 12 | `23/11/2026` | Use a date like 2026-11-23 (YYYY-MM-DD) |
| 13 | No due date and no terms | Give due_date, or issue_date with terms_days |
| 14 | Status `paid` | status must be open, draft or void (payments settle an invoice) |
| 16 | Same number as row 15 | Duplicate invoice_number in this file (also on row 15) |
