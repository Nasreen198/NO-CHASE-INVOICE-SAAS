# 07 — Three Concepts: Delay Resolution, Receivables Intelligence, Follow-Up Operations

- **Date researched:** 2026-11-17
- **Method:** web search + page fetches by research agents, plus a second fetch to resolve conflicting claims. G2 / Capterra / Software Advice were **not opened**; anything from them comes from search snippets.
- **Status:** desk research only. No product was trialled, no interviews were run.

**Evidence labels**
- **DOC**: vendor help or product documentation describing how a feature behaves (strongest).
- **MKT**: vendor marketing page, app-store listing or vendor blog. A claim, not proof.
- **REV**: user review, forum or community post (snippet unless stated).
- **Obs**: my own observation or inference. Not a fact.
- "Not found" means not found on the pages read. It does **not** mean the feature doesn't exist.

---

## Concept 1: Payment Delay Resolution
*Knowing why an invoice is unpaid (dispute, missing PO, approval delay, broken promise, wrong contact) and deciding the next step.*

| Product | How it works | Target | Evidence |
|---|---|---|---|
| **Paidnice** | Customer portal: pick a promise date, "say what is wrong" (query), add a PO number, or request a payment plan (Pro). Reminders "can pause" while a promise/query is open. Team "sees the reason and the next step". "Broken" promise status after a grace period. AI reads email/SMS replies, logs promise dates and PO numbers, and drafts replies for approval. | Xero/QBO small businesses ("solopreneur or a big agency") | MKT https://www.paidnice.com/customer-payment-portal ; MKT https://www.paidnice.com/blog/broken-promise-to-pay ; MKT https://www.paidnice.com/blog/customer-reply-payment-reminder |
| **Upflow** | AI reads email replies and proposes a dispute reason from your custom list, quoting the trigger text; a user accepts it. AI suggests promise dates. Promise can pause collection until the date; expiry notifies owners. | SMB to mid-market finance teams | DOC https://docs.upflow.io/en-us/core-entities/invoices/ai-suggested-invoice-disputes ; DOC https://docs.upflow.io/en-us/core-entities/invoices/promise-to-pay |
| **Kolleno** | AI drafts promises from emails (7-day default if no date). A broken promise sends the task back to "In progress". Disputes have reason codes, with AI classifying the cause. | Mid-market | DOC https://help.kolleno.com/en/articles/12883857-ai-detection-of-promise-to-pays-explained ; DOC https://help.kolleno.com/en/articles/16800530-how-the-ai-task-manager-handles-promises-to-pay ; MKT https://www.kolleno.com/dispute-management |
| **ezyCollect** | Promise pauses the invoice (yellow icon) and turns red if missed, then chasing resumes. "Invoice Dispute" status stops chasing. AI "Aimie" recommends next actions per account. | AU SMB to mid-market collectors | DOC http://help.ezycollect.com.au/en/articles/5965234-promise-to-pay ; DOC http://help.ezycollect.com.au/en/articles/7221922-invoice-status ; MKT https://ezycollect.io/products/augmented-collections/ |
| **Recovr** | "A dispute or a promise to pay puts reminders on hold, with a reason and a date to resume." Dispute reasons tracked. | EU SMEs to enterprise | MKT https://www.recovr.eu/en/solutions/litiges-recouvrement |
| **Chaser** | An expected payment date pauses chasing until that date. **No dispute feature described**: the workaround is moving the customer to an empty "Disputes" schedule (Basic plans have one schedule). | UK SMB, Xero/QBO | DOC https://help.chaserhq.com/stop-or-pause-chasing |
| **Tesorio, HighRadius, Billtrust, Esker** | AI tags inbound email as promise, dispute or question; dispute reason codes and routing; next-best-action suggestions. | Mid-market / enterprise | MKT https://tesorio.com/product/ai-agents ; MKT https://www.highradius.com/product/automated-dispute-management/ ; MKT https://www.esker.com/blog/invoice-cash/5-ar-tasks-ai-can-handle |
| **Xero** | **No dispute flag on sales invoices.** The idea has ~540 votes and has been open since 2013; Xero suggests notes or tracking categories as workarounds. | — | REV https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/44960557-sales-invoices-flag-as-in-dispute-query |
| **QuickBooks Online** | Payments Agent drafts reminders. No dispute or promise handling found. A user asking how to stop reminders during a dispute got no answer on the page read. | — | DOC https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/get-started-payments-agent/L5y4ix9cA_US_en_US ; REV https://quickbooks.intuit.com/community/transactions-28/how-do-i-cancel-an-automatic-invoice-reminder-on-a-customer-by-customer-basis-119157 |

**Limitations found**
- Reason lists are about **disputes only**. Missing PO, approval pending and wrong contact are free text or tasks, not reasons (Obs, from all pages read).
- Next-best-action is enterprise-only or per account (ezyCollect, HighRadius, Esker).
- Paidnice is mostly MKT; no help docs found.

**Common or opportunity?**
- **Common:** promise tracking that pauses reminders, plus a broken-promise alert.
- **Common in mid-market:** AI classifying replies.
- **Opportunity (Obs):** one per-invoice "why unpaid" status covering *all* reasons, with a suggested next step, for small businesses. Not found on any page read.

---

## Concept 2: Receivables Intelligence
*Expected payments, cash-flow visibility, payment risk, customer payment behaviour, balances.*

| Product | How it works | Target / price | Evidence |
|---|---|---|---|
| **Chaser** | Receivables forecast (beta): due-date vs predicted totals using each customer's average days to pay; a promise/expected date overrides the prediction. ML payer rating Good/Average/Bad. Late-payment predictor gives low/med/high risk per invoice; no reason shown. Forecast is included in Complete (£899/mo), add-on for other plans. A separate cash-flow product is £29/mo. | UK SMB to lower mid-market; Compact £199, Core £599, Complete £899 /mo | DOC https://help.chaserhq.com/receivables-forecasting ; DOC https://help.chaserhq.com/predict-late-payments ; MKT https://www.chaserhq.com/chaser-detailed-pricing-breakdown |
| **Paidnice** | "Each customer gets a 0 to 100 score from how they pay." "Forecasts the cash landing each week." DSO and ageing dashboards, weekly email report. **How the score/forecast is calculated is not documented.** | Xero/QBO SMB; priced by invoice volume | MKT https://apps.xero.com/au/app/paidnice |
| **Kolleno** | Forecast combines promises (with a confidence score), weighted average days-to-pay and history; broken promises roll forward. Best-documented forecast. | Mid-market; $545–$995 per user/mo | DOC https://help.kolleno.com/en/articles/12691187-understanding-cash-flow-forecasting-in-kolleno ; MKT https://kolleno.com/pricing |
| **Upflow** | Cohort-based forecast (collection rate by months since billing), not per invoice; method openly documented. | SMB to mid-market; quote (~$440–489/mo third-party) | DOC https://docs.upflow.io/en-us/analytics/widgets/cash-forecast |
| **ezyCollect** | "Credit Insights": late-payment score and 12-month failure-risk score from bureau data, rated daily. | AU SMB to mid-market | MKT https://apps.xero.com/au/function/debtor-tracking/app/ezycollect |
| **Tesorio, YayPay, HighRadius, Gaviti, Versapay** | ML pay-date prediction, risk scores, 13-week forecasts; Gaviti markets "score driver" drill-down. | Mid-market / enterprise | MKT https://tesorio.com/blog/ai-improves-customer-payment-prediction ; MKT https://www.quadient.com/en/blog/yaypays-payer-analysis ; MKT https://gaviti.com/pricing/ |
| **Xero** | Short-term cash flow (7/30 days); Analytics Plus cash-flow manager; manual expected payment date. Users ask for bulk expected dates and average days-to-pay in lists. | Native | MKT https://www.xero.com/accounting-software/analytics/cash-flow/ ; REV https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/46247506-sales-invoice-expected-dates-bulk-update ; REV https://productideas.xero.com/forums/967115-invoices-quotes/suggestions/51398923-invoicing-awaiting-payment-list-display-averag |
| **QuickBooks Online** | Cash Flow Planner (beta): ML predicts pay dates from amount, viewed/sent and history; overdue invoices are excluded until you set a date. | Native | DOC https://quickbooks.intuit.com/learn-support/en-global/help-article/money-movement/cash-flow-planner/L8kvVEdNC_ROW_en |
| **Float / Fathom** | Float applies average days late to set expected dates (Xero); Fathom gives 3-way forecasts. Neither handles promises. | SMB add-ons | MKT https://www.floatapp.com/blog/xero-data-cash-flow-forecast ; MKT https://fathomhq.com/xero |
| **CollectLean, Recovr** | No forecast or risk score found. | — | MKT https://collectlean.com/ |

**Limitations found**
- Scores are opaque bands or percentages. **No tool found explains in plain language** why a customer or invoice is risky, e.g. "usually pays 12 days late; 2 of last 3 promises kept" (Obs).
- Forecasts that combine promises and behaviour are top-tier (Chaser Complete, Kolleno) or undocumented (Paidnice).
- Xero/QBO users ask for bulk expected dates and average days-to-pay (REV).

**Common or opportunity?**
- **Common:** ageing, DSO, risk scores.
- **Opportunity (Obs):** a cheap, *explained* "expected this week" view built from promises plus history. Risk: Xero and QBO are adding predictions, so prediction alone won't stand out.

---

## Concept 3: Invoice Follow-Up Operations
*Tracking, team responsibility, communication history, reminders, promises, escalation.*

| Product | Owners / tasks | Comms history | Approval before each send? | Escalation | Evidence |
|---|---|---|---|---|---|
| **Paidnice** | Escalation steps assigned to a person; shared inbox with owner | AI-read replies | **Yes, optional:** "Run a policy in Draft to approve each action, or Active to send on schedule" | Calls, credit stop, **late fees, legal letters** | MKT https://apps.xero.com/au/app/paidnice |
| **Chaser** | Task list with assignment | Email/CRM logging, in-app calls | **No gate found**; "Forewarn" only notifies the sender before a chase | **Late fees, debt-collection service** | MKT https://www.chaserhq.com/chaser-task-list ; DOC https://help.chaserhq.com/forewarn-emails |
| **Upflow** | Users assigned to customers; owner to-do lists | Two-way Gmail/Outlook sync | Not found for automated sends; AI skills can be "ask-first" | Workflow steps | DOC https://docs.upflow.io/en-us/core-entities/customers/assign-users-or-workflows-to-your-customers ; DOC https://docs.upflow.io/en-us/collection-and-collaboration/emails/collection-agents |
| **Kolleno** | Emails/calls/SMS create owner tasks; promise creates a "Waiting" task | Collections inbox | Not found | Workflows | DOC https://help.kolleno.com/en/articles/15230545-what-creates-a-task |
| **Recovr** | Tasks for account owners; Smart Inbox | Yes | AI drafts approved by the team | **Formal notices, lawyers, bailiffs, agencies** | MKT https://www.recovr.eu/en/tarifs |
| **ezyCollect** | Daily call list, notes, audit trail | Notes | Not found | **Demand letter, collection agency** | MKT https://ezycollect.io/ |
| **CollectLean** | Not described | Not described | Edit each email (from 2026-11-12 check); approval gate not confirmed | Not described | MKT https://collectlean.com/ |
| **Xero** | — | — | Built-in reminders (max 5) send automatically. **JAX "Payment Follow Ups" announced as coming soon**; per-message approval not stated | — | MKT https://blog.xero.com/product-updates/xerocon-london-2026-agentic-era-small-business-finance/ |
| **QuickBooks Online** | — | — | Payments Agent: you approve the **schedule**, not each message | **Late fees** | DOC https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/get-started-payments-agent/L5y4ix9cA_US_en_US |
| **Viktor** | AI assistant in Slack/Teams | Slack thread | Sensitive actions wait for approval | — | MKT https://viktor.com/blog/how-to-chase-unpaid-invoices-with-an-ai-employee |

**Complaints (REV, snippets):**
- **Chaser:** expensive collections add-on; replies come from a confusing sender address. https://www.softwareadvice.com/debt-collection/chaser-profile/reviews
- **Upflow:** reminders land in spam. https://www.capterra.com/p/193097/Upflow/reviews/
- **Paidnice:** a misconfigured rule added wrong fees that had to be removed one by one. https://www.capterra.co.uk/software/254868/paidnice

**Common or opportunity?**
- **Common:** reminder sequences.
- **Mostly mid-market:** owners, tasks and timelines (Upflow, Kolleno).
- **SMB escalation usually means things our brief excludes:** fees, legal letters, collections.
- **Opportunity (Obs):** a gentle, owner-aware workflow for small teams where escalation means *asking a person* (e.g. the account lead), not adding fees or threats.

---

## Do any competitors combine all three?

| Product | 1. Delay reasons | 2. Receivables intelligence | 3. Follow-up ops | Target |
|---|---|---|---|---|
| Upflow | ✔ AI dispute reasons, promises (DOC) | ✔ cohort forecast (DOC) | ✔ owners, tasks, inbox (DOC) | SMB–mid-market, quote |
| Kolleno | ✔ promises, dispute codes (DOC/MKT) | ✔ forecast with promises (DOC) | ✔ AI task manager (DOC) | Mid-market, $545+/user/mo |
| Tesorio / YayPay / HighRadius / Gaviti | ✔ (MKT) | ✔ (MKT) | ✔ (MKT) | Mid-market / enterprise |
| **Paidnice** | ✔ queries, promises, PO, broken status (MKT) | ◐ score + weekly forecast, method undocumented (MKT) | ◐ inbox, Draft-mode approval, escalation steps (MKT) | **Xero/QBO small business** |
| Chaser | ◐ expected date pauses; no dispute feature (DOC) | ✔ forecast + risk (DOC, top tier) | ◐ tasks, auto-send (MKT/DOC) | UK SMB, £199–899/mo |
| ezyCollect | ✔ promise + dispute status (DOC) | ✔ credit scores (MKT) | ◐ call list, notes (MKT) | AU SMB–mid |
| Recovr | ✔ hold with reason + date (MKT) | ✘ not found | ✔ tasks, inbox, AI drafts approved (MKT) | EU SME–enterprise |
| CollectLean | ◐ promises, disputes logged (MKT) | ✘ not found | ◐ sequences (MKT) | Small B2B, $19–69/mo |
| Xero / QBO | ✘ no dispute flag | ◐ cash-flow tools, manual dates | ◐ auto reminders; Xero JAX coming | Native |

✔ found · ◐ partial · ✘ not found on pages read

**Answer:**
- **Yes, all three are combined, but in mid-market tools.** Upflow and Kolleno are documented best; Tesorio, YayPay, HighRadius and Gaviti claim it. All are priced and built for finance teams.
- **For small businesses, Paidnice is the closest to all three.** But its intelligence is undocumented and its escalation includes fees and legal letters. Everything we read about it was MKT.

---

## Correction to earlier docs (flagged, not silently changed)
- **Paidnice approval:** earlier docs (03, 04, 05) said Paidnice "reminder rules can run automatically". That is true in Active mode, but Paidnice **also offers a Draft mode to approve each action**. So "human approval" alone is **not unique** to us. Docs 03–05 have **not** been edited; this needs the developer's decision.
- **Xero JAX "Payment Follow Ups"** is announced as coming soon. Xero may soon cover basic AI chasing natively.

## Potential gaps for a small-business SaaS (observations, to test)

| # | Gap | Why it looks open | Evidence strength |
|---|---|---|---|
| G-A | **One "why unpaid + next step" per invoice**, covering all reasons (dispute, missing PO, approval pending, wrong contact, promised, broken promise) | Reason lists are dispute-only; next-best-action is enterprise | Medium (absence on pages read) |
| G-B | **Explained expected cash**, e.g. "Acme: promised Fri; usually 12 days late; 2 of 3 promises kept" | Scores are opaque; promise + behaviour forecasts are top-tier or undocumented | Medium |
| G-C | **Gentle escalation**: the next step is a person (account lead, owner), not fees, legal letters or collections | SMB tools escalate to fees, letters, agencies | Strong (documented in Chaser, Paidnice, ezyCollect, Recovr, QBO) |
| G-D | **Light team ownership** for 3–30 people: owner per client, simple timeline | Only mid-market tools do this well | Medium |
| G-E | **Dispute/hold flag for Xero/QBO users** | Xero idea open since 2013; QBO user unanswered; Chaser uses a workaround | Strong (forum evidence) |
| G-F | **Affordable all-three bundle** | All-three tools cost $440+/mo or per user | Medium (prices partly third-party) |

**Not a gap:**
- **Human approval alone:** Paidnice Draft mode, Recovr, Viktor.
- **Promise tracking alone:** most tools have it.
- **AI reading replies:** Upflow, Paidnice, Kolleno and others.

## Limits of this research
- Many claims are MKT only (Paidnice, Recovr, Tesorio, HighRadius, Gaviti).
- Help docs could not be read for CollectLean, Gaviti or YayPay.
- Review evidence is from search snippets, so the sample is small and possibly selective.
- No product was trialled; trials need founder approval and synthetic data only.
