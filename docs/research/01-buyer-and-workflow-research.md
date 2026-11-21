# 01 — Buyer and Workflow Research: Late-Payment Follow-up in Small B2B Agencies

- **Date researched:** 2026-11-10
- **Status:** Desk research only. **No user interviews have been run yet.** Every statement about buyer behaviour below is either (a) attributed to a dated public source or (b) explicitly labelled as a *hypothesis* to test in interviews.
- **Companion doc:** [01-competitor-comparison.md](01-competitor-comparison.md)
- **Product context (from the approved project brief, not changed here):** a *non-collecting* AR follow-up assistant. MVP = business accounts, customer records, manual invoice entry / CSV import, open/overdue/paid/disputed + partial payments, AI reminder drafts grounded in invoice records, approval queue, reminder schedule, payment promises, audit history, dashboard. **Excluded:** payment processing, custody of funds, collections-agency behaviour, legal threats, bank integrations, automatic debt chasing, accounting-platform replacement, unrestricted auto-send. Disputes and opt-outs are stop/hold conditions. All examples use synthetic data.

```callout
**In short.**
- **Who:** owner-led B2B agencies and consultancies of 3–30 people, on Xero or QuickBooks, with no credit controller.
- **Problem:** late invoices are common (QuickBooks surveys: 56% of US and 62% of UK small businesses are owed money). What we *don't* yet know is how agencies handle promises, pauses and wrong reminders. That is what the hypotheses and interview questions are for.
- **Workflows:** five (W1–W5): weekly review, promises, account-lead check, pre-send safety check, dispute/opt-out hold.
- **Our small job:** a follow-up layer next to the ledger, not an accounting or collections platform.
- **Status:** desk research only. No interviews yet. Every buyer-behaviour statement is a hypothesis.
```

## 0. Evidence rules used in this doc

1. Each fact has a source link and the date shown on that source (or "no date shown").
2. Vendor blogs and marketing pages are labelled **[vendor]**. Their numbers are vendor claims, not independent evidence.
3. **No legal rules are inferred from marketing copy.** Where a vendor mentions late fees, statutory interest, or "letters before action", we record only *that the vendor offers the feature*. Whether any of it is lawful or appropriate for a given buyer, contract, or jurisdiction is an **open question for qualified counsel**, not something this research answers.
4. Facts read via an automated page extractor (not verbatim) are marked *(extracted)*; re-check before quoting externally.

---

## 1. Buyer segment (one)

**Owner-led B2B service agencies and consultancies, 3–30 people, billing other businesses on retainers, milestones or time-and-materials, using Xero or QuickBooks Online, with no dedicated credit controller.**

| Attribute | Definition | Why this segment |
|---|---|---|
| Business type | Marketing/creative/digital agencies, dev shops, management & IT consultancies | Project/retainer billing to business clients; Xero lists "marketing agencies" among B2B providers frequently affected by late payment (Xero AU guide, published 2026-08-25) |
| Size | 3–30 staff; roughly 10–150 open invoices a month | Small enough that nobody owns AR full-time; matches Paidnice Essentials/Pro bands and sits below Upflow/Kolleno's turnover-based tiers |
| Who chases today (hypothesis) | Founder/MD, ops manager, or an outsourced bookkeeper | To validate (Q1–Q3 in §6) |
| Who else is involved (hypothesis) | Account lead who "owns the client relationship" and knows context (disputes, scope changes, champion on leave) | Core of the coordination problem; to validate |
| Tooling (hypothesis) | Xero/QBO + inbox + spreadsheet/notes + Slack; built-in reminders on or off | To validate |
| Buying trigger (hypothesis) | A cash-crunch month, a bad reminder sent to a key client, or bookkeeper turnover | To validate |

**Out of segment:** firms with a credit-control team, B2C businesses, firms on NetSuite/SAP, and anyone needing debt recovery or credit decisions. These are the buyers the collections platforms in the comparison serve.

### Context data (attributed; not agency-specific)

| Finding | Source (date) | Caveat |
|---|---|---|
| 56% of US small businesses surveyed were owed money on unpaid invoices, averaging $17.5K; 47% had some invoices 30+ days overdue; "nearly 1 in 10" invoices fall into that bucket on average | [Intuit QuickBooks Small Business Late Payments Report 2025 (US)](https://quickbooks.intuit.com/r/small-business-data/small-business-late-payments-report-2025/), January 2025 wave, n=2,487, 0–100 employees. Page shows no clear publication date | Vendor-run survey; not split by industry |
| 62% of UK small businesses surveyed were owed money (avg £21.4K); 54% have ≥ 1% of invoices 30+ days overdue; on average 11% of invoices are 30+ days overdue. Those with the most 30+ day overdue invoices were > 1.5× more likely to report cash-flow problems and > 3× more likely to report greater credit-card reliance | [QuickBooks UK report](https://quickbooks.intuit.com/uk/blog/small-business-late-payments-report-2025/), published 31 Mar 2025, November 2024 wave, n=1,063. Figures re-checked by Nasreen 2026-11-10 | Same caveats; the multipliers are associations, not causes |
| Australian small businesses were paid an average of 6.0 days late in the June 2026 quarter (22.9 days average to pay) | [Xero AU guide](https://www.xero.com/au/guides/late-payment-small-business-australia/), published 2026-08-25, citing Xero Small Business Insights | Aggregate across industries |
| 20% of businesses spend 6–12 working days a year chasing overdue payments | GoCardless 2025 survey, **as cited by** the Xero AU guide above | Secondary citation; primary not read |
| Agencies described as among the worst-hit sectors, attributed to project billing, complex approvals, scope creep, no credit control team | [Chaser blog](https://chaserhq.com/blog/the-rise-of-unpaid-invoices-in-the-creative-agency-sector) **[vendor]**, no date shown *(partly extracted)* | Main stat is from a 2022 report with no stated method and isn't agency-specific — treat as anecdote |
| A practitioner-style sequence: friendly resend → multi-channel follow-up incl. client AP → pause work → written escalation/payment plan → final notice | [Wayfront blog](https://wayfront.com/blog/client-not-paying-invoice) **[vendor]**, last updated 2025-11-28 | Advice content, not observed behaviour. Its "14 hours a week" figure attributed to QuickBooks **could not be found** in either QuickBooks report — do not reuse |

**What the evidence does *not* tell us:** how agencies record promises, who decides to pause a reminder, or how often a wrong reminder goes out. Those are the core of our hypotheses and must come from interviews and a pilot.

---

## 2. Workflows

Each workflow is written as the *current* process we believe exists (hypothesis), the failure points, and the minimal job our product would do.

### W1 — Weekly overdue review and triage
**Trigger:** Weekly (or "when cash looks tight").
**Current (hypothesis):** Founder/bookkeeper opens Xero/QBO aged receivables → exports or eyeballs the list → cross-checks inbox/Slack for context → decides per invoice: remind, call, wait, or escalate to the account lead.
**Failure points:** Context lives in different places; no record of "why we're waiting"; review is skipped in busy weeks.
**Minimal job:** One list of overdue invoices (entered manually or imported by CSV from the ledger), each with a status (*chasing / promised / disputed / on hold / escalated*), an owner, an outstanding balance after partial payments, and a next-action date.

### W2 — Capturing and tracking a promise to pay
**Trigger:** Client replies "we'll pay on the 30th" / "it's in the next payment run" by email, call, or to the account lead on Slack.
**Current (hypothesis):** The promise is remembered, starred in email, or noted in a spreadsheet. Automated reminders may keep firing. If the date passes, someone may or may not notice.
**Failure points:** Reminder sent after a promise (awkward); missed promise not followed up (cash slip); promise given to the account lead never reaches whoever chases.
**Minimal job:** Log promise (date, amount, who promised, channel, who logged it) in a few seconds → suppress reminders until the promise date + grace → alert the owner the day after a missed promise.

### W3 — Account-lead coordination before escalation
**Trigger:** Invoice crosses a threshold (e.g. 14/30 days overdue) or a key client is involved.
**Current (hypothesis):** Finance person messages the account lead: "Can I chase X?" Replies are slow or lost. Sometimes finance chases without asking and hits a sensitive moment (pitch, renewal, a known dispute).
**Failure points:** Relationship damage; finance blocked waiting; no record of who approved what.
**Minimal job:** "Check with account lead" step: lead gets a one-click *OK to chase / hold until date / disputed — here's why*. Answer goes on the invoice timeline.

### W4 — Pre-send safety check (avoiding incorrect reminders)
**Trigger:** Any reminder about to go out (automated or manual).
**Current (hypothesis):** Built-in ledger reminders run on schedule with no knowledge of payments-in-transit, partial payments, credit notes pending, disputes, or promises held outside the ledger.
**Failure points:** Reminders for paid/part-paid/disputed/promised invoices; wrong contact; wrong amount after a credit note.
**Minimal job:** Nothing is sent automatically. Every AI draft goes to an approval queue. At approval time, re-check the invoice record: block if status is paid, disputed, promised (before promise date + grace), on hold, or the contact has opted out; recompute the outstanding balance after partial payments so the draft quotes the right amount; flag mismatches (amount or recipient changed since drafting, record last updated long ago so a fresh CSV import may be needed). The draft only uses facts from the invoice record — no invented fees, no legal threats.

### W5 — Dispute/query hold (secondary)
**Trigger:** Client says the invoice is wrong (scope, PO number, rate).
**Minimal job:** Mark disputed with reason → reminders stop → account lead assigned → resolved state returns it to chasing or to credit-note. *(Full dispute management is out of scope — see §3.)*
**Opt-out variant:** if a client contact asks not to receive reminders, mark the contact opted-out → all drafts for that contact are blocked → owner must pick another contact or handle it personally. Opt-out is a hard stop, like a dispute.

---

## 3. Our small workflow vs. accounting and collections platforms

| | Accounting ledger reminders (Xero / QBO built-in) | **Our wedge: "follow-up coordination layer"** | AR / collections platforms (e.g. Upflow, Kolleno; Chaser and Paidnice at the top tiers) |
|---|---|---|---|
| Core job | Send scheduled emails on due-date rules | Know *why* each overdue invoice is waiting, who owns it, and never send a reminder that contradicts that | Run the whole order-to-cash / collections function |
| Promise-to-pay | Xero: an expected payment date + notes field exists, but its effect on reminders is not stated; reminders are turned off by hand per invoice/customer (verified on Xero Central 2026-11-11; corrects an earlier AI-assistant answer). QBO: not stated in Intuit's official reminders help article; only an account-wide reminder setting is shown (Nasreen, 2026-11-11) | First-class: capture in seconds, suppress, alert on miss | Present in Paidnice, Upflow, Kolleno (see comparison) |
| Account-lead input | None | One-click hold/OK from the person who owns the relationship | Assignment/@mention exists, but built for a finance team, not a non-finance account lead |
| Payments, cash application, credit checks, debt recovery, late fees, AI agents, forecasting | Some (payments, invoicing) | **Explicitly not built** | Core features |
| Buyer | Every ledger user | Owner-led agency, no credit controller | CFO / AR manager / credit control team |

**Positioning hypothesis:** we work *alongside* the ledger (manual entry or CSV import; no live ledger or bank integration in the MVP) and replace the spreadsheet + memory + Slack thread, not the ledger and not a collections platform. If interviews show buyers want late fees, payment portals, or debt recovery, that's a sign they are a Paidnice/Chaser buyer, not ours.

**Explicit non-goals (match the project brief's exclusions):** collecting or holding payments, bank/card integrations, charging late fees or interest, sending legal/pre-action letters or threats, automatic or unapproved sending, credit scoring, debt-collection referral, replacing the accounting ledger, and anything that needs a legal judgement. Any feature touching late fees or statutory interest needs legal review per jurisdiction before it's even scoped.

---

## 4. Pain hypotheses (5)

Each one is a **hypothesis**, not a finding. "Signal" says what would confirm or kill it.

| # | Hypothesis | Confirm if… | Kill if… |
|---|---|---|---|
| H1 | Promises to pay are captured informally (inbox, memory, Slack) and are regularly not followed up when missed. | ≥ 3 of 5 interviewees can name a recent missed promise they noticed late | Most already log promises reliably in the ledger or a tool |
| H2 | Automated or manual reminders sometimes go to clients who have paid, promised, or disputed, and this causes real awkwardness with valued clients. | Interviewees describe a specific incident in the last 6 months, unprompted or on first probe | Incidents are rare or shrugged off as harmless |
| H3 | Finance people delay or avoid chasing because they need account-lead sign-off, and getting it is slow. | Interviewees describe asking an account lead first and waiting days | Founder does both roles, or chases without coordination and is fine with it |
| H4 | The weekly overdue review takes meaningful time mainly because context is scattered, not because the invoice list is hard to get. | Time is spent cross-checking inbox/Slack/notes rather than exporting aged AR | Review is fast, or the pain is in getting the data |
| H5 | Small agencies avoid full AR platforms because of price, setup, and "too much for us", but leave ledger reminders off or minimal because they don't trust them. | Interviewees have reminders off/limited and cite tone or accuracy; have looked at and rejected a dedicated tool | They are happy with ledger reminders or already use an AR tool well |

---

## 5. Rough metrics for a future pilot

Baseline for 2–4 weeks (manual log or ledger export), then compare during a 6–8 week pilot. All are rough, small-n signals, not statistically significant.

| Metric | Definition | Maps to | How measured |
|---|---|---|---|
| Incorrect-reminder rate | Reminders sent to an invoice that was paid, part-paid, promised, or disputed at send time ÷ all reminders | H2, W4 | Send log joined to ledger payment timestamps + promise/dispute log |
| Blocked-send count | Sends held by the pre-send check, and % the user confirmed were correctly held | W4 | Product event log + user confirm/override |
| Promise kept rate | Promises paid by promised date (+ grace) ÷ promises logged | H1, W2 | Promise log vs. ledger payments |
| Missed-promise follow-up lag | Days from missed promise date to next contact | H1, W2 | Promise log + activity timeline |
| Account-lead response time | Median hours from "check with lead" request to answer | H3, W3 | Product event timestamps |
| Weekly review time | Self-reported minutes per weekly AR review (before vs. during) | H4, W1 | Short weekly check-in question |
| Overdue invoices with no status | Share of overdue invoices without owner + status + next action | W1 | Product snapshot weekly |
| Days late (context only) | Avg days past due on invoices paid in period | Outcome | Ledger export. Too noisy to attribute to us in a small pilot; track, don't claim |
| Retention signal | Weeks with ≥ 1 review session; would they pay (Sean Ellis–style question at end) | Overall | Product usage + exit survey |

---

## 6. Interview questions (discovery, 30–40 min)

Goal: get **stories about specific recent invoices**, not opinions. Don't pitch. Record (with consent) and note direct quotes. Don't ask for legal opinions or give any.

**Context**
1. Walk me through how a client invoice gets created and sent today. Who does it, in what tool?
2. Roughly how many invoices go out a month, and how many are overdue right now?
3. Who, by name/role, is responsible for getting overdue invoices paid? Is that written down anywhere?

**Last overdue invoice (story)**
4. Think of the last invoice that went overdue. What happened, step by step, from the due date until it got paid (or now)?
5. Where did you look to decide what to do next? (ledger, email, Slack, spreadsheet, someone's head)
6. Did anyone else need to be involved before you chased? How did you reach them and how long did it take?

**Promises to pay** (H1)
7. When a client says "we'll pay on X date", where does that get recorded? Show me if you can.
8. Tell me about the last time a client missed a date they promised. When did you notice?

**Awkward or wrong reminders** (H2)
9. Have you ever sent (or had the system send) a reminder you wish hadn't gone out? What happened next?
10. Are your Xero/QBO automatic reminders on? Why / why not? What would make you trust them more?

**Account-lead coordination** (H3)
11. Are there clients you're not allowed, or don't feel comfortable, chasing without checking first? Why?
12. What happens when you need an account lead's input and they're busy?

**Time and tools** (H4, H5)
13. How long does a typical "who owes us what" review take? What part takes longest?
14. Have you looked at or tried any tool for this (Chaser, Paidnice, etc.)? What did you decide and why?
15. If this problem disappeared tomorrow, what would be different in your week?

**Close**
16. Is there anything about chasing payments I should have asked but didn't?
17. Can I follow up, and is there someone else (bookkeeper, account lead) I should talk to?

**Interview hygiene:** log each interview as a dated note with role, company size, tool stack, and verbatim quotes. Never write synthesis that cites an interview that didn't happen. Synthesis starts only after ≥ 5 completed interviews.

---

## 7. Evidence vs hypotheses vs risks

This section keeps the three kinds of statement apart so nobody reads a risk or a guess as a finding.

### 7a. Evidence-backed facts (sourced, dated)
| Fact | Source |
|---|---|
| Over half of surveyed small businesses (US 56%, UK 62%) were owed money on unpaid invoices | QuickBooks US (Jan 2025 wave) and UK (published 31 Mar 2025) reports, §1 |
| AU small businesses paid on average 6.0 days late, June 2026 quarter | Xero AU guide, published 25 Aug 2026 |
| Paidnice, Upflow and Kolleno advertise promise-to-pay tracking; Paidnice and Upflow advertise pausing or approval before sending | Vendor pages read 2026-11-10 (see comparison doc) |
| Chaser's pages read today do not mention promise-to-pay capture | Vendor pages read 2026-11-10 (absence on pages read ≠ absence in product) |
| Entry prices: Paidnice US$69/mo; Chaser £199/mo monthly or £179/mo on yearly billing; Kolleno $545/user/mo on annual billing; Upflow quote-only | Vendor pricing pages, browser-checked 2026-11-10 |
| *(Added 2026-11-19)* Finalised closest competitors target our segment directly. Solido names consultancies and agencies ($49/mo, card for trial); DueKind names agencies (free to $24.99/mo, every send approved); CollectLean targets small B2B teams ($19–69/mo). None of the five states a "customer says they paid → hold and check" state | Vendor pages read 2026-11-19 (comparison doc, "Finalised closest competitors") |

### 7b. Hypotheses (not yet evidence; to test in interviews/pilot)
- Buyer tooling, who chases, buying triggers (§1 table rows marked "hypothesis")
- All "Current" descriptions in workflows W1–W5 (§2)
- H1–H5 (§4)
- Positioning and price-point hypothesis (§3; comparison doc)

### 7c. Risks
| # | Risk | Type | Mitigation / next step |
|---|---|---|---|
| R1 | Wedge is too thin: Paidnice already covers promises, pausing and approval at US$69/mo | Market | Interview Q14; test whether account-lead coordination and pre-send checks are valued separately. **Update 2026-11-19:** risk is higher than first thought. Solido (agencies, promise and dispute holds, own mailbox) and DueKind (agencies, approval-only, from free) overlap closely. The remaining gap is "already paid" holds, reasons beyond disputes, and a next step on every invoice |
| R2 | Xero/QBO may already offer (or soon ship) promise tracking or pausing, so the baseline is stronger than assumed | Market | Xero (Xero Central, verified 2026-11-11): manual pause per invoice/customer yes; expected-payment-date field yes, link to reminders not stated. **Partly realised** — the baseline is stronger than first thought. QBO (official article, 2026-11-11): account-wide reminders only; no promise capture or per-invoice pause stated |
| R3 | CSV-only data gets stale: a reminder could be approved on an invoice that was paid after the last import | Product / correctness | Pre-send check flags stale records; show "last imported" date; metric "incorrect-reminder rate" |
| R4 | Partial payments or credit notes mis-entered → reminder quotes the wrong amount | Product / correctness | Balance computed from recorded payments; amount-changed flag; tests for partial-payment cases |
| R5 | AI draft adds content not in the invoice record (fees, threats, wrong dates) | Safety | Drafts grounded only in record fields; human approval required; tests for forbidden content |
| R6 | Cross-tenant leakage of invoice details | Security / privacy | Tenant scoping on every query; tests later in build |
| R7 | Legal/regulatory rules on reminder wording, fees or interest vary by jurisdiction and are not known from this research | Legal | Not inferred from vendor copy; feature excluded; needs counsel before any related scope |
| R8 | Desk sources are mostly vendor-run surveys or vendor blogs and not agency-specific | Evidence quality | Treat as context only; rely on interviews for segment claims |
| R9 | Some competitor prices came from automated extraction | Evidence quality | Browser-checked 2026-11-10; Chaser Care pricing not publicly shown |

## 8. Open questions / to verify next

- ~~What do Xero and QBO's built-in reminders support?~~ Answered in the comparison doc baselines and [02-verification-and-extended-competitors.md](02-verification-and-extended-competitors.md). Open: does Xero's expected payment date affect reminders in practice? (ask in interviews or test in a Xero demo company)
- Which jurisdictions will pilot users be in? Any reminder wording, late-fee or interest feature needs a legal review for that jurisdiction — **not** inferred from vendor pages.
- Recruit 5–8 interviewees in the segment (sources: founder networks, bookkeeper partners).

## Sources (all accessed 2026-11-10)

- Intuit QuickBooks, *Small Business Late Payments Report 2025* (US): https://quickbooks.intuit.com/r/small-business-data/small-business-late-payments-report-2025/ — no clear publication date on page
- Intuit QuickBooks UK, *Small Business Late Payments Report 2025*: https://quickbooks.intuit.com/uk/blog/small-business-late-payments-report-2025/ — published 31 Mar 2025
- Xero, *Late payment and small business in Australia*: https://www.xero.com/au/guides/late-payment-small-business-australia/ — published 25 Aug 2026
- Chaser blog **[vendor]**: https://chaserhq.com/blog/the-rise-of-unpaid-invoices-in-the-creative-agency-sector — no date shown
- Wayfront blog **[vendor]**: https://wayfront.com/blog/client-not-paying-invoice — last updated 28 Nov 2025
