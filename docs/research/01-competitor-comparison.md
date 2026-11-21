# 01 — Competitor Comparison: Invoice Follow-up / Accounts Receivable

- **Date of all page reads:** 2026-11-10 (public vendor pages, no logins, no demos)
- **Products compared:** Chaser, Paidnice, Upflow, Kolleno (Task 1). **Added 2026-11-19:** the finalised closest competitors, CollectLean, Recovr, ezyCollect, Solido and DueKind (see "Finalised closest competitors")
- **Companion doc:** [01-buyer-and-workflow-research.md](01-buyer-and-workflow-research.md)

```callout
**In short.**
- **Who's here:** four tools, from simplest to biggest: Paidnice (US$69/mo), Chaser (£199/mo monthly), Upflow (quote only) and Kolleno ($545/user/mo, annual billing).
- **Common features:** recording promises to pay, automatic reminders and accounting sync.
- **Rarer:** pausing reminders because of a promise (only Paidnice states it), and any step where the account lead approves or holds a reminder (none found).
- **Everything beyond follow-up is platform territory we deliberately don't build:** payments, late fees, credit checks and debt collection.
- **Baselines:** Xero and QuickBooks built-in reminders send on a schedule and stop only once payment is *recorded*.
```

## How to read this

- Everything here is **what the vendor's own page says**, with the URL. It is not verified by product use.
- *(extracted)* = read via an automated page extractor, not verbatim. Check against the live page before quoting externally.
- "Not found" = not on the pages read. It does **not** mean the product lacks the feature.
- Vendor statements about late fees, statutory interest, or legal letters are recorded as **features offered**, not as statements of law. **No legal rules are inferred from this copy.**
- Prices change. Re-check before using in any pitch or deck.

## Why these four

| Product | Why included |
|---|---|
| **Chaser** | Established SMB/mid-market credit-control tool with Xero/QBO/Sage integrations; closest "automated chasing" competitor |
| **Paidnice** | Xero/QBO-first SMB tool; strongest on promises, queries, and pausing reminders. The closest feature overlap with our wedge |
| **Upflow** | B2B AR platform for finance teams; shows where the market goes upmarket (AI agents, cash application) |
| **Kolleno** | Full collections/O2C platform with credit risk, disputes, collection-agency referral; the "collections platform" end of the range |

---

## Summary table

| Dimension | Chaser | Paidnice | Upflow | Kolleno |
|---|---|---|---|---|
| **Stated target** | "Thousands of businesses"; partners with accountants/bookkeepers *(extracted)* | Service, professional, wholesale, property businesses; bookkeepers; "AR automation for Xero & QuickBooks" | "B2B finance teams"; CFO, Controller, AR Manager | "CFOs and Credit Controllers"; tiers by turnover |
| **Entry price shown** | Compact £199/mo on monthly billing, or £179/mo on yearly billing; revenue < £4M, 4 users *(browser-checked)* | Essentials US$69/mo, ≤150 invoices/mo, 600 emails, 2 users; first 20 actions free *(browser-checked)* | All subscription tiers "Ask for a quote"; free "Discover" tier. Optional payments add-on has a $390/mo platform fee *(browser-checked)* | Business Pay $545/mo per user on annual billing, $650 on monthly; < £1M turnover, < 100 invoices *(browser-checked)* |
| **Pricing basis** | Annual revenue band + users/workflows | Invoices per month; SMS per message | Annual invoiced revenue band | Annual turnover band + users |
| **Reminder channels** | Email, SMS, automated calls, in-app calling (nav); letters (nav, not read) | Email, SMS, WhatsApp; calls & letters as escalations | Email, SMS, calls, letters | Email, SMS, calls |
| **Promise to pay** | **Not found** (payment *plans* exist; AI email generator detects promise intent in replies) *(extracted)* | Customer can promise a date in portal; can pause chasing; sets expected date in ledger; owner emailed if missed | "AI detection and logging for promise-to-pay dates"; pause **not stated** | Track promises; auto task if promised date missed; pause **not stated** |
| **Disputes / queries** | Pause/adjust reminders per invoice; "dispute and payment query management" in paid **Care** add-on *(extracted)* | Customer "query" via portal; reminders & late fees can pause while open | Disputes detected by AI, flagged & escalated to a collector | Dispute workspace with reason codes, AI prioritisation; aimed at chargebacks/deductions |
| **Avoid reminding paid invoices** | Xero: syncs "before every reminder is sent, every hour or on demand" *(extracted)*; exclusion logic not stated | "Syncs payments from Xero and QuickBooks and only chases invoices that are still unpaid"; sync interval not stated | AR aging reflects payments so team "stops chasing customers who have already paid"; real-time cash-app sync | "Real-time, two-way data sync"; auto cash application |
| **Human approval before send** | Not found | "Safe Mode holds every send for review"; drafts for approval; test policy on a real invoice | Per-skill autonomy: off / ask before sending / autonomous | AI can draft as Copilot or run independently; approval workflows described |
| **Team / non-finance input** | Task management (nav, not read) | Escalation to Asana/Jira/Slack/Teams (Pro); sender can move to director as invoice ages | Shared AR inbox; @mention with Slack notifications; unlimited seats | Assign/reassign tasks; rules-based assignment; roles admin/member/viewer |
| **Ledger integrations** | Xero, QBO, Sage (50/200/BC/Intacct), NetSuite, Dynamics BC, SAP, Odoo, others; CRM: HubSpot, Salesforce, etc. | Xero, QBO on all plans; NetSuite/Sage Intacct/BC etc. on Custom only | NetSuite, Sage Intacct, QBO, Xero, Pennylane, others; HubSpot, Salesforce, Slack | Xero, QBO, Sage Intacct on entry tier; NetSuite/SAP/BC on Enterprise |
| **Beyond follow-up** | Payment portal, payment plans, credit checks, debt-collection service ("no-win-no-fee"), Care outsourced credit control | Late fees/interest, payment plans (Pro), payment portal, Creditsafe checks (Custom), solicitor letter option | Payments portal, cash application, forecasting, AI agents, MCP | Cash application, credit risk monitoring, collection-agency referral, AI agents, forecasting, AP portal agent |

---

## Product notes and sources

### Chaser — https://www.chaserhq.com/
- Pricing: https://www.chaserhq.com/chaser-pricing (note: `/pricing` returned **404** on 2026-11-10). **Browser check 2026-11-10 (UK selected):** the default view shows the *Yearly* toggle on, "Save 10%", and Compact "From £179 per month" ("Save £240 per year"), Core £539, Complete £809, Custom "Custom". Limits are by revenue band (< £4M / < £10M / < £100M / > £100M), users, templates and workflows; no invoice-count limits. **Monthly billing:** Compact £199, Core £599, Complete £899 — confirmed by Nasreen in her own browser on 2026-11-10 (the toggle hadn't changed the display in Claude's browser; the values were in the page markup). **Care add-on:** an earlier automated extraction reported bundle prices (from £899/mo), but Nasreen found **no Care pricing shown** when she checked on 2026-11-10. Treat Care pricing as **not publicly listed**; do not quote the £899 figure. Per the Care page (checked by Nasreen 2026-11-10), Care is a **done-for-you service**: Chaser's software plus a human AR specialist who handles chasing, reconciliation, reporting and risk assessments in the customer's brand voice. That is outsourced credit control, outside our MVP (no collections-agency behaviour, no automatic chasing).
- Reminders: schedules before/on/after due date, per customer segment; templates with merge fields — https://www.chaserhq.com/features/email *(extracted)*.
- Sync: Xero sync "before every reminder… every hour or on demand" — https://www.chaserhq.com/integrations/xero *(extracted)*.
- Payment plans: instalment plans auto-chased; **no promise-to-pay capture and no pause described** — https://www.chaserhq.com/features/payment-plans *(extracted; page text mostly boilerplate)*.
- Debt collection: collectors via letter/SMS/phone/email, percentage fee on success, no rate shown — https://www.chaserhq.com/debt-collections *(extracted)*.
- Credit checks: reports, scores, monitoring; no bureau named — https://www.chaserhq.com/features/credit-checking *(extracted)*.
- Free trial: 10 days, no card — https://www.chaserhq.com/features/payment-portal *(extracted)*.

### Paidnice — https://www.paidnice.com/
- Pricing: https://www.paidnice.com/pricing. Essentials US$69/mo (≤150 invoices, 600 emails, 2 members). Pro from US$99/mo (≤300 invoices) to US$799/mo (≤4,000), unlimited users. Custom from US$999/mo. SMS US$0.10/message. Monthly billing, no contracts. **Essentials vs Pro, resolved by browser check 2026-11-10:** the Essentials card lists custom email domain, payment plans, calls and webhook integrations with a **cross icon and grey text** (not included); the Pro card lists them with check marks. This matches the FAQ: those features start on Pro. The earlier "inconsistency" came from the text extractor dropping the icons.
- Reminders: triggers before/on/after due date, on amount change, after payment (thank-you); "or later" catch-up up to 30 days; rotating templates; AI tone rewrite; Safe Mode; per-group policies — https://www.paidnice.com/email-sms-reminders.
- Promises & queries: portal promise date pauses chasing, sets expected payment date in Xero/QBO, owner emailed if it passes; query pauses reminders and late fees — https://www.paidnice.com/customer-payment-portal.
- Freeze: invoice or contact can be frozen so no reminders apply — https://www.paidnice.com/email-sms-reminders.
- AI: reads replies, logs payment date, drafts next step; every AI draft waits for approval — https://www.paidnice.com/ai-accounts-receivable.
- Late fees / UK statutory interest feature — https://www.paidnice.com/late-fees. *Recorded as a feature only; not evidence of what any jurisdiction allows.*
- Escalations to Asana/Jira/Slack/Teams (Pro); solicitor letter option — https://www.paidnice.com/escalations.

### Upflow — https://upflow.io/
- Pricing: https://upflow.io/pricing. **Browser check 2026-11-10:** tiers by annual invoiced revenue (Starter up to $10M, up to 40,000 new invoices/yr … "Entreprise" over $100M); every subscription tier is "Ask for a quote"; unlimited user seats; free Discover plan; plans carry a yearly commitment per the FAQ. The **$390/month** is the *platform fee for the optional "Upflow Payments" add-on*, not the subscription price; its fees are cards 3.5% + $0.30 and ACH 0.8% capped at $5. SMS, calls and letters are "subject to usage fee" (amount not shown).
- Collections: multi-channel (email, SMS, calls, letters), smart rules, sending from own domain, AI detection of promise-to-pay dates and disputes with off/ask/autonomous modes; shared AR inbox; @mentions with Slack — https://upflow.io/features/cash-collection.
- Payments portal, autopay, ACH/SEPA/BACS/cards — https://upflow.io/features/payments.
- Cash application with real-time ERP sync — https://upflow.io/features/cash-application.
- AI agents (Insights, Collections, Cash App) — https://upflow.io/upflow-intelligence.
- Integrations: NetSuite, Sage Intacct, QBO, Xero, Pennylane, Chargebee, Stripe Billing, HubSpot, Salesforce, Slack, Gmail — https://upflow.io/integrations. QuickBooks Online conflict **resolved by browser check 2026-11-10:** QBO is a listed integration; "Coming soon" on the pricing page applies only to QBO in the *payments* "real-time ERP sync & reconciliation" row.

### Kolleno — https://www.kolleno.com/
- Pricing: https://www.kolleno.com/pricing. **Browser check 2026-11-10:** the Monthly/Annual toggle loads with **Annual** active. Business Pay shows "$545 /mo" with "Monthly price $650" beneath, "per user", so $545 is the per-month price on annual billing and $650 on monthly billing. Business Plus: $995 annual / $1,245 monthly. Enterprise and Enterprise Plus: "Custom". Plan table: minimum users 1/2/3/4; turnover < £1M / £1M–£100M / £100M–£1Bn / £1Bn+; invoice volume < 100 / < 300 / > 1,000 / > 1,000 (the page doesn't say per what period). CTAs lead to demo/sales. AI agent runs charged separately on token usage — https://www.kolleno.com/kolleno-ai-agents/.
- Collections automation with conditional triggers, segment rules — https://www.kolleno.com/collections-automation/.
- Promise to pay and task assignment/escalation — https://www.kolleno.com/collections-task-management/.
- Disputes (chargebacks/deductions, reason codes) — https://www.kolleno.com/dispute-management/.
- Credit risk monitoring, collection-agency connection — https://www.kolleno.com/credit-risk-management/.
- Cash application — https://www.kolleno.com/cash-application/.
- Note: security certification wording is inconsistent between homepage and AI FAQ (SOC 1/SOC 2 Type II vs SOC 2 Type 1/2).

---

## What this means for our wedge

1. **Recording promises is not unique; pausing on them is rarer.** Paidnice, Upflow, Kolleno and even Xero record promises in some form. Re-check on 2026-11-11 found only Paidnice *states* that a promise can pause reminders (see 02 doc). Our wedge can't be "we track promises". It has to be *how cheaply and accurately* promises from any channel (email, call, the account lead's Slack) get onto the invoice, and the **account-lead hold/OK step** for non-finance staff.
   Our MVP also differs by *design*, not just scope: no automatic sending at all (approval queue only), no payment collection, no late fees, and invoice data comes from manual entry or CSV import rather than a live ledger sync. That keeps us out of collections-platform territory, but it means stale data is our risk (see research doc §7c, R3).
2. **Price floor for SMB.** Paidnice starts at US$69/mo; Chaser at £179/mo on yearly billing; Upflow and Kolleno are sales-led and turnover-tiered for finance teams. A narrow coordination layer probably has to land at or below the Paidnice entry point (hypothesis; validate in interviews).
3. **Everything else is platform territory.** Payments, late fees, credit checks, debt collection, cash application, and AI agents are where all four invest. We deliberately don't build these.
4. **Risk:** if interviewees already use Paidnice/Chaser well, or Xero links its existing expected-payment-date field to reminders (or QBO adds one), the wedge shrinks. Interview Q14 tests this directly.

## Finalised closest competitors (added 2026-11-19, after Task 1)

The four products above were the Task 1 comparison. Later research fixed a shortlist of the products **closest to our goal**: CollectLean, Recovr, Paidnice and ezyCollect (Viktor was dropped because it is a general AI assistant in Slack/Teams, not an invoice follow-up product). Solido and DueKind were found afterwards and are closer still. Paidnice is covered above; the other five are below.

All pages were read on **2026-11-19**.

**Evidence labels:**
- **DOC** = vendor help docs
- **MKT** = vendor marketing, pricing or app-store listing
- **REV** = independent review

"Not found" means not on the pages read. G2/Capterra review pages returned 403, so review figures come from search snippets.

### Summary table

| Dimension | CollectLean | Recovr | ezyCollect | Solido | DueKind |
|---|---|---|---|---|---|
| **Stated target** | Small B2B teams invoicing on terms; "not a consumer collections agency" | SMEs to groups and accounting firms, from ~100 invoices/month | SMBs (business services, construction, wholesale); CEOs/CFOs, credit managers | Consultancies, agencies, professional services (AU/NZ) | Freelancers, agencies, consultants, small service businesses |
| **Entry price** | Essential $19/mo ($190/yr); Growth $39; Enterprise $69. 14-day trial, no card | Not shown: quote after demo; one-time onboarding fee | Not shown: demo, "free trial" | Starter $49/mo (100 emails, 1 user, $0.79 extra email); $199; $499. 30-day trial, **card required** | Free (25 sends/mo); Solo $9.99/mo; Team $24.99/mo. 30 days Solo, no card |
| **Pricing basis** | Open invoices (50 / 500 / unlimited), drafts, integrations | Monthly invoice volume, plan, add-ons, entities | Not found | Emails sent + users; SMS extra | Sends and AI drafts per month |
| **Channels** | Email; SMS and letters on Enterprise | Email, SMS, letter, registered mail; AI voice calls add-on | Email, SMS, call tasks | Email, SMS, tasks | Email only |
| **Approval before sending** | "A reminder does not send until you send it", except an approved sequence, which then sends on its own | Optional: send automatically, or approve each one or in bulk | Automated workflows; per-reminder approval not found | Approval offered, but rules can also send "automatically once a rule matches" | **Always:** "Nothing sends without your sign-off"; no autosend mode |
| **Promise to pay** | Logged with date and amount; reminders restart if the date passes; missed-promise alert not found | AI spots promise in email; one click pauses until the date; broken promises flagged | Portal promise pauses reminders; help doc: missed promise turns icon red and chasing resumes | Date, partial amount, note; pauses that invoice; lapses and resumes automatically | Promise calendar flags slipped promises; pause not found |
| **Disputes** | Dispute pauses that invoice; reason codes not found | Hold "with a reason and a date to resume"; statuses Paused / Promise / Disputed / Uncollectible | Dispute, Exclude, Pause (with expiry), Custom statuses; free-text reasons | Hold when raised; free-text reason required; resolve then resume | Not found |
| **Avoid reminding paid invoices** | Sequences stop on payment; Xero/QBO/Stripe sync; **portal lets clients upload proof of payment** | ERP payment sync; rules can pause (e.g. credit balance) | Two-way sync, **once a day by default** (DOC) | Queued reminders cleared when payment syncs (Xero listing: "within minutes"); no "customer says paid" flow | Manual / CSV; how invoices are marked paid not found |
| **Sending mailbox** | Not found | Your own domain; AI "Smart Inbox" reads and drafts replies | Not found | Your own Gmail / Microsoft 365; replies come back to you | Your own Gmail/Outlook, **send-only, "cannot read your mail"** |
| **Team** | Overdue invoices become tasks | Tasks, roles, account managers, SSO | Call and account-manager tasks; pause a whole customer | Tasks with owner and due date; roles; per-client holds | Team plan: roles and shared approval queue |
| **Ledger integrations** | QBO, Xero, Stripe (Growth); NetSuite, Sage Intacct (Enterprise); **CSV on all plans** | Exact, Odoo, Pennylane, Sage, SAP, NetSuite, Dynamics; Xero/QBO not found | Xero, QBO, MYOB, NetSuite and others; CSV | Xero, QuickBooks; CSV not found | **None:** CSV and manual only |
| **Beyond follow-up** | Customer portal, SMS/letters | Payments, late fees, formal notices, lawyer letters, bailiff, collection agency | Payments, payment plans, credit applications and scores | Payer ratings, reporting | Payment-link draft, client risk insights; avoids late-fee threats |
| **Independent reviews** | None found | Capterra 4.6 (14), snippet | Capterra 4.9 (12), snippet | Xero App Store 5.0 (1) | None found |

### Sources (accessed 2026-11-19)
- **CollectLean:**
  - https://collectlean.com/ (MKT)
  - https://collectlean.com/resources/integrations (MKT)
  - https://www.goodfirms.co/software/collectlean (REV)
- **Recovr:**
  - https://www.recovr.eu/en (MKT)
  - https://www.recovr.eu/en/pricing (MKT)
  - https://www.recovr.eu/en/features/invoice-follow-up (MKT)
  - https://www.recovr.eu/en/features/recovr-ai (MKT)
  - https://www.recovr.eu/en/features/disputes-collections (MKT)
  - https://www.capterra.com/p/10025664/Recovr/ (REV snippet)
- **ezyCollect:**
  - https://ezycollect.io/ (MKT)
  - http://help.ezycollect.com.au/en/articles/5965234-promise-to-pay (DOC)
  - http://help.ezycollect.com.au/en/articles/7221922-invoice-status (DOC)
  - http://help.ezycollect.com.au/en/articles/794294-how-to-change-sync-interval (DOC)
  - https://capterra.com/p/135729/ezyCollect/reviews/ (REV snippet)
- **Solido:**
  - https://solido.ai/ (MKT)
  - https://solido.ai/pricing (MKT)
  - https://solido.ai/features/invoice-reminders (MKT)
  - https://solido.ai/features/promises (MKT)
  - https://solido.ai/features/disputes (MKT)
  - https://apps.xero.com/uk/function/debtor-tracking/app/solido (MKT)
- **DueKind:**
  - https://duekind.com/ (MKT)
  - https://duekind.com/pricing (MKT)

### What the finalised competitors mean for us
1. **Solido is the closest overall.** It targets agencies, sends from your own mailbox, syncs Xero/QBO payments, and has promise holds, dispute holds and owners. But its rules can auto-send, it has no lapsed-promise alert or "customer says paid" flow, disputes are free text only, and it needs a card and $49/month.
2. **DueKind is closest on strict approval and price** (free to $24.99). But it has no ledger sync, no disputes, and nothing described for paid invoices.
3. **"Customer says they paid" is weak everywhere.** None of the five has a "hold and check" state. CollectLean's proof-upload portal comes nearest. ezyCollect syncs once a day by default, so a reminder can still go out after payment.
4. **Reasons are mostly "promise" or "dispute".** ezyCollect (custom statuses with expiry) and Recovr (Paused / Disputed / Uncollectible) go further, but none has reasons like *PO needed*, *awaiting client approval* or *wrong contact*.
5. **Recovr and ezyCollect go far beyond follow-up** (payments, legal steps, collections, credit). That is outside our non-collecting scope.

These are observations from vendor pages, not trials. "Not found" is not proof a feature is missing.

## Baseline: Xero built-in invoice reminders

First gathered by Nasreen on 2026-11-10 from an AI assistant's answer. **Re-verified against Xero Central on 2026-11-11** (see [02-verification-and-extended-competitors.md §3](02-verification-and-extended-competitors.md) for article links). One AI-answer claim was **wrong** and is corrected below.

| Question | Finding (verified 2026-11-11) |
|---|---|
| Automatic reminders before/after due date? | Yes. Up to five reminders per organisation (three defaults); "due in" for before, "overdue by" for after; 0 days = on the due date. Only for invoices **marked as sent**; optional "don't send under amount X" |
| Pause or stop for one invoice or customer? | Yes, manually, for certain customers or specific invoices (Xero's examples: partly paid, or already discussed with the customer). Exact menu path not read (collapsed sections) |
| Record a promise to pay / expected payment date? | **Correction: yes, a field exists.** Expected payment date + notes on Awaiting Payment invoices, for when the customer "has agreed to pay". **Effect on reminders: not stated** |
| Stop automatically when paid? | "Once a payment's matched, the reminders stop" — from Xero's marketing page, not help docs |

**What this means:** Xero lets a user *record* a promise and *manually* stop reminders, but doesn't state any link between the two. Someone must still remember to turn reminders off, and back on if the date passes. No automatic hold for promises or disputes, and no account-lead input — the gaps our wedge targets. Payments made but not yet matched still risk a reminder.

## Baseline: QuickBooks Online built-in invoice reminders

Read by Nasreen on 2026-11-11 from Intuit's official help article *"Send invoice reminders automatically or manually in QuickBooks Online"* (Intuit Learn & Support), **US version**: https://quickbooks.intuit.com/learn-support/en-us/help-article/invoicing/send-invoice-reminders-automatically-manually/L84cQjpxo_US_en_US (UK, Global and AU versions also exist and may differ).

| Question | Finding (from the official article) |
|---|---|
| Automatic reminders before/after due date? | Yes. Up to three reminder rules, each up to 90 days before or after the due date. Rules are set once, account-wide (Settings → Account and settings → Sales → Reminders) and apply to every matching invoice |
| Pause or stop for one invoice or customer? | **Not stated.** The article only shows the account-wide on/off setting. A manual "Send reminder" option exists per invoice |
| Record a promise to pay / expected payment date? | **Not stated** |
| When is a reminder sent? | When the invoice matches the reminder settings, **is still unpaid**, and **has already been emailed** to the customer |

**Inference (Nasreen's, not stated in the article):** if a customer has paid but the payment isn't yet recorded, the invoice still counts as unpaid, so QuickBooks may still send a reminder, which can upset the customer and the relationship. This supports H2 and risk R3.

**Xero vs QuickBooks baseline:** both schedule reminders and stop once payment is *recorded*. Xero has an expected-payment-date field and manual per-invoice/per-customer turn-off (verified); the QuickBooks article states neither. Neither states an automatic hold for promises or disputes, or account-lead input.

## Gaps / not verified

- Xero built-in reminders: verified against Xero Central 2026-11-11 (one AI-answer error corrected). QuickBooks Online built-in reminders: checked from Intuit's official US help article (see Baseline section).
- Chaser pages for SMS, calls, task list, AI email generator, and detailed pricing were not read.
- ~~Upflow numeric pricing, Kolleno monthly/annual, Paidnice Essentials vs Pro~~: resolved by browser check on 2026-11-10 (see product notes).
- ~~Chaser monthly-billing prices~~: confirmed £199 / £599 / £899 by Nasreen on 2026-11-10.
- Chaser Care add-on pricing: checked by Nasreen 2026-11-10, no price shown. Not publicly listed; the earlier extracted £899 figure is unverified and not used.
- No product trials or demos were done.
