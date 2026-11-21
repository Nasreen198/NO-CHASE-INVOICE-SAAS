# 02 — Re-verification and Extended Competitor Scan

- **Date researched:** 2026-11-11
- **Builds on:** [01-competitor-comparison.md](01-competitor-comparison.md), [01-buyer-and-workflow-research.md](01-buyer-and-workflow-research.md)
- **Method:** Claims re-read on vendor pages by automated fetch, plus the in-app browser for pages that need JavaScript (Xero Central). *(extracted)* = read through a page-text extractor, not verbatim. "Not found" = not on the pages read, which does **not** mean the product lacks it.
- **Rules unchanged:** vendor copy is not evidence of legal rules; late fees are recorded as features only; no interviews have been run.

---

## 1. Headline findings

1. **Correction — Xero *does* have an expected payment date.** Xero Central documents adding an *expected payment date and notes* to an unpaid invoice "so you know when your customer has agreed to pay you". The Task-1 doc said nothing was found; that came from an AI-assistant answer, which was wrong. Xero's help pages **don't say** that this date pauses or changes reminders.
2. **Pausing on a promise is rarer than recording one.** Of everything checked, only **Paidnice** states that a promise (or open query) can pause reminders. Upflow and Kolleno log promises but **don't state** a pause; Chaser, Xero, QuickBooks, FreshBooks, InvoiceSherpa, Harvest and Productive don't state one either.
3. **Account-lead approval is not described anywhere.** No product's pages describe a non-finance account manager approving or holding a reminder. Closest: Productive.io lets project/account managers hold invoicing permissions; Kolleno and Upflow have roles and assignment for finance teams.
4. **Every product stops reminders only once payment is *recorded*.** Xero ("once a payment's matched", marketing page), QuickBooks (unpaid + emailed), Productive (full payment recorded), Chaser (syncs before each send). Paid-but-unrecorded remains a real gap (H2, R3).
5. **Agency tools are a real baseline.** Productive.io names agencies explicitly and sends automatic payment reminders from inside the agency's project tool. Some buyers may never open a separate AR product.

---

## 2. Re-verification of Task-1 claims

| Vendor | Claim in Task-1 docs | Result (2026-11-11) | Source |
|---|---|---|---|
| Paidnice | Triggers before/on/after due, on amount change, thank-you after payment | **Confirmed** | paidnice.com/email-sms-reminders |
| Paidnice | "Or later" catch-up up to 30 days | **Confirmed** | same |
| Paidnice | Safe Mode holds every send; drafts for approval | **Confirmed** | same |
| Paidnice | Freeze invoice or contact | **Confirmed** | same; /late-fees |
| Paidnice | Portal promise can pause chasing, sets expected date in Xero/QBO, owner emailed if missed | **Confirmed** — wording is "can", i.e. optional | /customer-payment-portal |
| Paidnice | Query (dispute) can pause reminders & late fees | **Confirmed** ("can") | same |
| Paidnice | Per-reminder "skip when promised or query open" | **Confirmed** | /email-sms-reminders |
| Paidnice | AI drafts replies that wait for approval | **Confirmed**: AI replies are gated; reminder policies can run automatically. *Correction note 2026-11-17: the Xero App Store listing also describes a Draft mode ("Run a policy in Draft to approve each action, or Active to send on schedule"), so approve-each-action is optional, not missing* | /ai-accounts-receivable; apps.xero.com/au/app/paidnice |
| Paidnice | Sync frequency | **Not found** (a daily check applies to escalations only) | /escalations |
| Paidnice | Non-finance person can approve/hold | **Not found** | — |
| Chaser | Pause reminders per invoice | **Confirmed** *(extracted)*; per customer **not stated** | chaserhq.com/features/email |
| Chaser | Promise-to-pay capture | **Not found.** New: AI email generator *detects* promise-to-pay intent in replies and drafts a response *(extracted)* | /features/ai-email-generator |
| Chaser | Sync before each send | **Confirmed** for Xero and **QuickBooks Online**: before every reminder, hourly, on demand *(extracted)* | /integrations/xero, /integrations/quickbooks-online |
| Chaser | Approval before send | **Not found** for reminders | email/SMS/call/letter pages |
| Chaser | Task assignment | **Confirmed** (assignment controls; details not given) *(extracted)* | /chaser-task-list |
| Chaser | SMS / auto-call / letter pricing | **Not shown**; SMS cost "may vary" by plan and volume *(extracted)* | /features/sms |
| Upflow | Email, SMS, calls, letters | **Confirmed** | upflow.io/features/cash-collection |
| Upflow | AI logs promise-to-pay dates and disputes | **Confirmed** | same; /upflow-intelligence |
| Upflow | Off / ask before sending / autonomous modes | **Confirmed** (FAQ) | same |
| Upflow | Disputes escalate to a collector | **Confirmed** | same |
| Upflow | Shared inbox, @mentions + Slack, roles | **Confirmed** | same |
| Upflow | Stops chasing already-paid customers | **Confirmed** | /features/cash-application |
| Upflow | Promise pauses reminders | **Not found** | — |
| Kolleno | Tracks promises; task if promised date missed | **Confirmed** | kolleno.com/collections-task-management/ |
| Kolleno | Assign/reassign, rules, admin/member/viewer | **Confirmed** | same |
| Kolleno | Dispute workspace, reason codes, AI ranking, chargebacks | **Confirmed** | /dispute-management/ |
| Kolleno | Copilot vs autonomous; approval workflows; audit trail | **Confirmed**, but no switch between modes described | /kolleno-ai-agents/, /collections-automation/ |
| Kolleno | Real-time two-way ERP sync | **Confirmed** | /dispute-management/ |
| Kolleno | Promise or dispute pauses reminders | **Not found** | — |
| Kolleno | Customer records promise in portal | **Not found** (portal: view, pay, credit notes) | /customer-payment-portal/ |

**No Task-1 vendor claim was contradicted.** Two Task-1 statements were too strong and are corrected in the 01 docs: the Xero promise finding (wrong) and the implied "promise → pause" for Upflow/Kolleno (not stated).

---

## 3. Xero baseline — now verified from Xero Central

Read in the in-app browser on 2026-11-11.

| Question | Finding | Source |
|---|---|---|
| Automatic reminders | Up to **five** per organisation; three defaults; "due in" (before) or "overdue by" (after); 0 days = on due date | [Set up and add invoice reminders](https://central.xero.com/0/article/Set-up-invoice-reminders); [How invoice reminders work](https://central.xero.com/0/article/How-invoice-reminders-work) |
| Conditions | Invoice must be **marked as sent**; contact needs an email; optional "don't send for amounts under X"; needs admin or standard user role | Set up and add invoice reminders |
| Pause per customer / invoice | **Yes, manually.** Reminders can be stopped for certain customers or specific invoices; Xero's own examples: a partly paid invoice, or one "you've already spoken to a customer about" | How invoice reminders work; [Turn invoice reminders on or off](https://central.xero.com/0/article/Turn-invoice-reminders-on-or-off) (steps in collapsed sections, not readable) |
| Promise / expected date | **Yes, a field:** expected payment date + notes on Awaiting Payment invoices, for when the customer "has agreed to pay" | [Add an expected payment date to an unpaid invoice](https://central.xero.com/0/article/Add-an-expected-payment-date-to-an-unpaid-invoice) |
| Does the expected date affect reminders? | **Not stated** in any article read | — |
| Stop when paid | "Once a payment's matched, the reminders stop" — marketing page, not help docs | [xero.com/us/…/send-invoices](https://www.xero.com/us/accounting-software/send-invoices/) |
| Plans | Not mapped to plans on the marketing page | same |

**What it means:** Xero lets a user *write down* a promise and *manually* stop reminders. It doesn't state any link between the two. A user who records "client promised the 30th" still has to remember to turn reminders off, and back on if the date passes. Our wedge is that link — record → automatic hold → alert on miss — plus the account-lead step.

---

## 4. Extended competitor scan

All facts from vendor pages read 2026-11-11. Prices as shown; re-check before use.

| | InvoiceSherpa | FreshBooks | Productive.io | Harvest |
|---|---|---|---|---|
| **Type** | SMB AR automation add-on | Small-business invoicing/accounting | Agency/consultancy management (projects, time, invoicing) | Time tracking + invoicing |
| **Agencies named?** | Yes, in industry list | Not for reminders (nav links only) | **Yes**, "Agency" industry tile; agency testimonials | Not on pages read ("Advertising & Marketing" in nav) |
| **Price shown** | Tiers $49 / $99 / $199 per month by open invoices (100 / 101–500 / unlimited); second set $41 / $83 / $166 — monthly vs yearly mapping **unclear**; **1% transaction fee on invoices paid**; 14-day trial | Lite $23, Plus $43, Premium $70 /mo (USD, before 80%-off promo); client limits 5 / 50 / unlimited; Select by quote | Essential $10–12, Professional $25–29 per month, Ultimate by quote; reminders on **Professional+** only | Teams $9/$11, Enterprise $14/$17.50 per seat/mo (annual vs monthly not labelled on page) |
| **Reminders** | Email + SMS; on creation, upcoming due, past due, thank-you | Up to **3** automated email reminders, before/after due | Email reminders before/after due via templates; applied per invoice when sent | "Late payment reminders for a customized timeframe" |
| **Pause per invoice / client** | Not on vendor pages (one testimonial claims it — not evidence) | **Per client** checkbox; per-invoice settings; bad debt stops reminders | Edit/delete per invoice; auto-stop when fully paid, marked unsent, or zero amount; per-client pause not found | Not found (help centre blocked: HTTP 403) |
| **Promise / expected date** | Not found ("payments expected" is a report metric) | Not found | Not found | Not found |
| **Disputes** | Not found as feature; portal lets clients ask questions | Not found | Not found | Not found |
| **Approval before send** | Not found — described as automatic | Not found — checkbox "automatically send" | Invoice finalize/send permissions; reminders added at send time | Not found |
| **Roles for account/project managers** | Unlimited users (tier unclear) | Team members add-on $11/mo | **Yes:** "Invoicer" (typically project/account managers) can finalize and send; permission to view/send reminders | Custom permissions on Enterprise |
| **Accounting** | QuickBooks, Xero, Clio | App marketplace (not detailed) | Copy to accounting (e.g. QuickBooks); payments sync not confirmed | Copies invoices/payments to QBO or Xero |
| **Late fees** | Auto late fee (feature only) | Scheduled late fees (feature only) | Not found | Not found |
| **Sources** | invoicesherpa.com, /pricing, /accounts-receivable-automation-software | freshbooks.com/pricing; support article "What are payment reminders and late fees?" | productive.io/pricing; help.productive.io reminders/permissions articles (dated 2026-09-24) | getharvest.com/pricing, /features/invoicing-and-payments |

### Not covered (named only, from general knowledge, unverified)
Gaviti, Tesorio, Growfin, YayPay, Invoiced, Versapay (mid-market AR); HighRadius, Billtrust, Esker (enterprise); Zoho Invoice, Wave (SMB invoicing); Accelo, Scoro (agency management). Outside our segment, or same pattern as tools already checked; research only if interviews mention them.

---

## 5. What changes for our positioning

| Task-1 wedge part | Status after re-check |
|---|---|
| Capture promises from any channel | **Weaker as a differentiator.** Xero, Paidnice, Upflow, Kolleno all record promises in some form. Keep it, but it's table stakes |
| Automatic hold on promise / dispute / opt-out, with alert on missed promise | **Strongest gap.** Only Paidnice states it (optional "can"); the ledgers and agency tools don't |
| Account lead's one-click OK / hold / disputed | **Still not found anywhere.** Unvalidated: interviews must confirm agencies want it (H3) |
| Pre-send check against stale/unrecorded payments | Partly covered by Chaser (sync before each send) and real-time platforms; **not** by ledgers or CSV-based tools. Our CSV-only MVP has the same weakness (R3) |

**Revised one-line wedge (proposal):** *a promise or dispute automatically holds reminders until it's resolved, the account lead can hold or release with one click, and nothing sends without a final check against the latest record.*

---

## 6. Gaps / not verified

- Xero "turn reminders on or off" step-by-step sections didn't render in the browser; the capability is confirmed from "How invoice reminders work".
- Xero stop-when-paid rule is from a marketing page, not help docs.
- Harvest help centre returned HTTP 403; reminder details unknown.
- InvoiceSherpa and Harvest monthly/annual price mapping unclear.
- Chaser facts are mostly *(extracted)*; key ones (pause per invoice, sync before send) are consistent across two pages.
- Interviews still not run; all pain statements remain hypotheses.
