<!-- cover
org: Webverse Arena OPC Private Limited · Supervised internship project
title: NoChase: Intelligent Invoice Follow-Up & Recovery Management
subtitle: Complete Product Requirements Document (PRD)
lead: **Zero Chasing. Faster Payments.** A non-collecting follow-up system that manages every unpaid invoice from import to settlement, with fact-checked reminders that a person approves and a final re-check before anything is sent.
Document: Complete MVP PRD, consolidating Task 1, Task 2, Task 3 and the NoChase PRD v2
Version: Complete v1.2
Date: 2026-11-19 · updated 2026-11-22
Author: Nasreen Banu A (developer intern)
Reviewer: Razeen Shaheed
Status: Draft: awaiting mentor review and founder approval
Sprint position: End of Task 3 of a 10-working-day project (build planned for Days 4–10)
disclosure: Research and drafting were AI-assisted (Claude). Nothing in this document has been built, deployed or tested with real customers. All companies, people and invoices are fictional. This document is not legal advice.
-->

# Document Control

## Purpose of this document

This is the complete Product Requirements Document (PRD) for **NoChase**. It brings together, in one place, everything produced in the first three tasks of the project and the NoChase PRD v2:

| Task | Phase | Source documents merged into this PRD |
|---|---|---|
| Task 1 | Research: buyers, workflows, competitors | docs/research/01-buyer-and-workflow-research.md, docs/research/01-competitor-comparison.md, docs/research/02-verification-and-extended-competitors.md, docs/daily-reports/task-01.md |
| Follow-up research | Competitors, pains, core and MVP | docs/research/03 to 08, docs/product/core-product-and-features.md |
| Task 2 | Research: invoices, reminders, stop conditions | docs/research/02-invoice-state-machine.md, docs/research/02-safety-and-acceptance-cases.md, fixtures/sample-invoices.csv |
| Task 3 | Product definition | docs/prd/payments-mvp-prd-v1.md, docs/prd/payments-acceptance-criteria.md |
| PRD v2 | NoChase product definition | docs/prd/nochase-prd-v2.md |

It also adds things that did not exist before:
1. **A step-by-step explanation of the workflow**, with a worked example that follows one invoice from import to settlement (Chapters 19 and 20).
2. **A chapter for each of the ten approved features** explaining the problem, the rules, the edge cases and the tests (Chapter 21).
3. **A technology chapter set** saying which technology is used where, and why (Chapters 28 to 33).
4. **Personas and an anti-persona** (Chapter 10).
5. **A traceability matrix** linking every pain point to the feature, requirement, story and test that addresses it (Appendix B).

The source documents stay in the repository. **If this PRD and a source document disagree, this PRD wins for the MVP**, because it was written last and resolves the conflicts listed in Appendix A.

## Status of approvals

| Item | Status |
|---|---|
| Mentor review of Task 1 research | Pending |
| Mentor review of Task 2 research | Pending |
| Mentor review of Task 3 PRD and this document | Pending |
| Founder approval checklist (Chapter 46) | Not yet signed |
| Customer interviews | Not conducted (need founder approval) |
| Legal review (each launch region) | Not conducted |
| Live email sending | Not allowed: test inboxes only |

## Version history of this document

| Version | Date | Change |
|---|---|---|
| Complete v1.0 | 2026-11-19 | First consolidated PRD: Task 1–3 content, NoChase v2 decisions, detailed workflow, worked example, feature chapters, technology, personas, traceability |
| Complete v1.1 | 2026-11-21 | Confirmed free demo stack (developer-confirmed; founder sign-off pending): Resend email and Twilio WhatsApp replace Apps Script/MailApp; pg-boss replaces Render Cron; direct Supabase reads with RLS; OpenRouter free models; all ISO currencies. Chapters 1.8, 1.9, 17, 19, 26–33, 35, 38, 42, 44, 46, 47 updated; Section 34.14 UX reference images added |
| Complete v1.2 | 2026-11-22 | Launch market changed to worldwide (small B2B businesses anywhere): India-specific framing, defaults, legal items and examples generalised |

## Conventions used

| Convention | Meaning |
|---|---|
| F1–F10 | The ten approved product features (Chapter 21) |
| P1–P10 (pains) | Customer pain points (Chapter 7) |
| G1–G11 | Checks in the chase gate (Chapter 12) |
| FR-nn | Functional requirement (Chapter 22) |
| NFR | Non-functional requirement (Chapter 27) |
| US-nn | User story in Given/When/Then form (Chapter 37) |
| AT-xx-nn, EC-nn | Acceptance tests and edge cases (Chapter 38) |
| inv-nnn | Synthetic invoice fixture (Chapter 39) |
| RK-nn | Risk in the risk register (Chapter 41) |
| C1–C8, D1–D9 | Confirmed and proposed decisions (Chapter 46) |
| `code_style` | A status, field, event or file name written exactly as the software will use it |
| *(design choice)* | A decision we made, not a legal requirement |

**Evidence grades used throughout:**

| Grade | Meaning | Example |
|---|---|---|
| A | Statute, regulator, platform rule, or a vendor's own documentation | Google Apps Script quotas page, EU Late Payment Directive, Zoho Books help |
| B | Real-user reviews or community forums | QuickBooks community threads, G2 snippets |
| C | Vendor marketing or blogs | Vendor feature pages, vendor blogs |
| — | Assumption: not yet evidenced | "Owners record promises in memory" |

# How to Read This Document

This PRD is long because it is meant to be self-contained: a new team member should understand the market, the users, the rules, the workflow and the technology without opening another file. You do not need to read it front to back.

## Reading paths by role

| If you are… | Read these chapters first | Why |
|---|---|---|
| The founder deciding whether to approve | 1, 17, 21, 42, 46 | Summary, scope, features, build plan, sign-off checklist |
| The mentor reviewing the intern's work | 1, 7, 11, 12, 19, 38, 44 | Evidence, state machine, safety gate, workflow, tests, assumptions |
| A developer about to build | 11–14, 19–26, 28–33 | Rules, workflow, features, requirements, data, technology |
| A tester | 36–39, 41 | Edge rules, stories, acceptance tests, fixtures, risks |
| A designer | 10, 19, 20, 34 | Personas, workflow, worked example, screens |
| Someone new to accounts receivable | 3, 4, 5, 6, 7 | Glossary, market, customers, jobs, pains |

## How the chapters are grouped

| Part | Chapters | What it answers |
|---|---|---|
| Part A: Background and research (Task 1 and follow-up) | 1–10 | Who are we building for, what hurts them, who else serves them, who will use NoChase? |
| Part B: Invoices, money and safety rules (Task 2) | 11–16 | How does an invoice move, when may we remind, what must never happen, which laws apply? |
| Part C: Product definition (Task 3 and v2) | 17–27 | What is in the MVP, how does the workflow run, what must the software do? |
| Part D: Technology | 28–35 | Which technologies, where, and why; how it is tested and deployed |
| Part E: Quality and risk | 36–41 | How do we know it works, and what could go wrong? |
| Part F: Plan and governance | 42–47 | Build plan, business offerings, open questions, interviews, sign-off, sources |
| Appendices | A–B | Document history and traceability matrix |

## Three ideas that explain the whole product

1. **Rules decide, AI assists.** Balances, statuses, holds, sending permission and the final check are exact code. AI only drafts wording and suggests what a client reply means, and a person confirms both (Chapters 12 and 30).
2. **A person approves every message, and the system checks again before sending.** Approval is bound to the exact text and facts; any change needs re-approval. A payment, dispute or hold that arrives after approval blocks the send (Chapters 21 and 26).
3. **Never ask for money that is not owed.** A client's "I've paid" pauses reminders until the payment is recorded; partial payments change the amount asked; disputes and opt-outs stop everything (Chapters 13 and 21).

# 1. Executive Summary

## 1.1 The product in one paragraph

**NoChase** helps small B2B service businesses get unpaid invoices paid without chasing by hand and without embarrassing mistakes. The workflow runs as follows:
1. The business imports its invoices, customers and payments from a CSV export (for example from Xero, QuickBooks, Zoho Books, Tally or spreadsheets).
2. NoChase validates the data, calculates each invoice's exact outstanding balance and decides whether a follow-up is appropriate today, giving the reason in plain words.
3. It prepares one polite, fact-checked reminder per client, covering all of that client's eligible invoices.
4. A person approves the reminder. NoChase re-checks everything immediately before sending: payment, balance, holds, recipient and approval.
5. It tracks what happens next (a reply, a promise, a dispute or a payment) and schedules the next follow-up.
6. The cycle continues until the invoice is settled or a person needs to step in.

NoChase is **not** an accounting system, an invoice creator, a payment gateway or a debt collector.

## 1.2 The problem

Small agencies and consultancies (3–50 people) chase late invoices themselves, usually without a credit controller. Our research found these problems. The evidence is from public sources; **no interviews have been run yet**:

| # | Pain point in plain words | Strongest evidence |
|---|---|---|
| P1 | Reminders reach clients who have already paid | QuickBooks community threads and Xero forum ideas (Grade B) |
| P2 | Promises to pay are noted but not followed up | Competitors build promise tracking because of it; no direct user evidence yet (—) |
| P3 | Nobody knows *why* an invoice is still unpaid | Xero dispute-flag request open since 2013 (Grade B) |
| P4 | Pauses are forgotten and invoices fall through the cracks | Hypothesis (—) |
| P5 | Reminders quote the wrong amount after part-payments | QuickBooks community (Grade B) |
| P6 | Tools send messages users did not mean to send | InvoiceSherpa review snippets (Grade B) |
| P7 | Follow-up tools feel like debt collection (fees, legal letters) | Vendor pages of Chaser, Paidnice, InvoiceSherpa (Grade A/C) |

## 1.3 Why existing tools do not solve it

We reviewed more than 20 tools: global AR platforms, small reminder apps and, as one regional group, the main accounting products in India. The key findings:
- **Reminders and promise tracking are common.**
- **Few small-business tools approve every message.** Solido and DueKind are the exceptions.
- **No tool we read documents a "client says they paid → hold until verified" state.**
- **In India (one of the regions researched),** Zoho Books, TallyPrime, CredFlow and Vyapar send reminders (often over WhatsApp), but none documents per-message approval or a structured dispute flow.

**Positioning statement:** *Other tools send reminders. NoChase makes sure every reminder is right: correct amount, right person, right moment, approved by you, and never to a client who already paid.*

## 1.4 Who it is for

| Persona (Chapter 10) | Role in the product | What they need most |
|---|---|---|
| Priya, agency founder | Admin; often the only user | A short, explained list of who to follow up today, and no embarrassing reminders |
| Rahul, finance executive | Member | Clear tasks, correct balances, permission to act within limits |
| Anita, part-time bookkeeper | Member | Fast payment imports and accurate statuses |
| Client contact (recipient) | Not a user | Correct amounts and a polite tone |
| Anti-persona: the collections operator | Not a target | Wants automatic, aggressive chasing; better served elsewhere |

## 1.5 What the MVP includes

- Business accounts and roles.
- CSV import of invoices, customers and payments, with strict validation.
- Exact balances and partial payments.
- A rules engine for status, holds, reasons and next steps.
- Promise and dispute recording, the "client says paid" hold, and opt-out.
- An explained priority list.
- One combined, fact-checked reminder per client, from templates.
- A recipient check, per-message approval and the final re-check.
- Sending by email through Resend **to test inboxes only**, and by WhatsApp through Twilio **to sandbox phones only** (opted-in contacts).
- A daily scheduling job, an audit log and a dashboard.

## 1.6 What the MVP deliberately excludes

- **Money and collections:** payments or payment links, custody of funds, debt collection, legal threats, late fees or interest.
- **Unapproved or live sending:** automatic sending without approval, and live sending to real clients.
- **Other channels:** WhatsApp to real client numbers, SMS and calls.
- **Mailbox and system access:** reading mailboxes, live sync with Xero, QuickBooks, Zoho Books or Tally, bank feeds.
- **Business offerings (separate from the build):** the free pilot of all plans, the Wrong-Reminder Protection Policy, the flat pricing decision and the Follow-Up Health Check.

## 1.7 How we will know it works

| Measure | Target | How it is checked |
|---|---|---|
| Reminders sent that fail the final re-check rules | 0 | Automated tests; send log audit |
| Emails sent without approval of the exact content | 0 | Approval hash test; audit log |
| Drafts reaching approval with a wrong amount, date or invoice | 0 (100% of seeded errors caught) | Seeded-error tests |
| Cross-business data exposures | 0 | Row-level security + API tests |
| Balance errors in partial-payment tests | 0 | Unit tests |
| Overdue invoices with a reason and next action (pilot) | ≥ 95% | Weekly snapshot |
| Weekly follow-up time (pilot) | Lower than baseline for most users | Weekly check-in |

## 1.8 Technology in one sentence

The stack (confirmed by the developer on 2026-11-21 for the demo and testing phase, all free tiers, **$0/month**):
- **Frontend:** a React + Vite + TypeScript + Tailwind + shadcn/ui single-page app on a Render static site. Screens read directly from Supabase (protected by row-level security), so they stay fast.
- **Backend:** Node.js + Fastify on a Render free web service, woken by the login page.
- **Data and login:** Supabase Postgres with row-level security, and Supabase Auth.
- **AI:** OpenRouter free models, only for optional wording and reply suggestions.
- **Email:** Resend. **WhatsApp:** Twilio, for opted-in contacts only.
- **Scheduling:** pg-boss inside the backend, plus a "Run daily job now" button.
- **Money:** integer minor units with Dinero.js and Intl formatting, in every ISO currency.

Details are in Chapters 28–33.

## 1.9 Decisions needed now

| # | Decision | Recommendation |
|---|---|---|
| D1 | Sending path for the MVP | Resend (email) + Twilio (WhatsApp), free tiers |
| D3 | What counts as a verified payment | A recorded payment (CSV or manual entry by an authorised user) |
| D5 | Scheduler | pg-boss + "Run daily job now" button |
| D6 | Default rule numbers | Approve: grace 3 days, gap 7 days, claim check 5 business days, freshness 3 days, escalation after 3 |
| — | Pilot and interviews | Founder authorisation needed before any real data or real email |

The full list is in Chapter 46.

## 1.10 What is not yet proven

- That small agencies and consultancies feel these pains strongly enough to pay.
- That email-only is acceptable when incumbents offer WhatsApp.
- That the default numbers are right.
- That pasting replies is acceptable effort.

All of these need interviews and a pilot.

# 2. Project Background and Mission

## 2.1 Where this project comes from

NoChase is a supervised internship project at Webverse Arena OPC Private Limited, run over 10 working days. The brief asked for an **"AI Invoice Follow-Up & Payment Recovery SaaS"**: a non-collecting accounts-receivable follow-up assistant. Tasks 1–3 covered research and product definition. The build is planned for the remaining seven days.

## 2.2 The product goal (from the brief)

> A non-collecting accounts-receivable follow-up assistant for service businesses to organize invoices, prepare professional reminders, and document payment promises.

## 2.3 The initial customer (from the brief)

Small agencies, consultancies and service-based companies with invoice-based B2B billing.

## 2.4 The MVP boundary and deliberate exclusions (from the brief)

| In the brief's MVP boundary | In the brief's exclusions |
|---|---|
| Business accounts; customer records | Payment processing; custody of funds |
| Invoice entry / CSV import | Collections agency behaviour; legal threats |
| Open / overdue / paid / disputed and partial payments | Bank account integrations |
| AI reminder drafts grounded in invoice records | Automatic debt chasing; unrestricted auto-send |
| Approval queue; reminder schedule | Accounting platform replacement |
| Payment promises; audit history; dashboard summaries | Real money transfers |

## 2.5 Safety and governance rules (from the brief)

- Use synthetic invoices and names.
- No automatic messages, legal threats, invented fees, misleading claims, or disclosure of invoice details to other tenants.
- Disputes and opt-outs are stop/hold conditions.
- No sensitive bank or card credentials.

## 2.6 The developer's growth focus

- Reliable workflow triggers.
- Correct escalation and hold logic.
- Error handling.
- Partial payments.
- Due-date rules.
- Practical test coverage.

These shaped the design: most of the product's value sits in exact rules that can be tested (Chapters 11–14, 36–39).

## 2.7 What each task produced

| Task | Output | Key result |
|---|---|---|
| Task 1 | Buyer and workflow research; competitor comparison; re-verification | Segment, 5 workflows, 5 hypotheses, 4 competitors, Xero/QuickBooks baselines |
| Follow-up | Competitor landscape, pains, core, deep research | Ten features locked; business promises separated; Key-Client Switch dropped |
| Task 2 | Invoice state machine; safety policies; regional rules; 20 fixtures; 15 scenarios | 48/48 automated checks |
| Task 3 | MVP PRD v1; acceptance criteria | 15 stories, 10 edge cases, 35 tests; 71/71 checks |
| PRD v2 | NoChase PRD (India, stack, P0/P1/P2) | 27 requirements; decision register |

## 2.8 Honesty about AI assistance

Research and drafting used an AI pair programmer (Claude). Every external claim carries a source and a date. Where a source could not be opened, this is said. **No interview, deployment or real-customer test has taken place.** The developer's own verification and explanations are recorded separately in the daily reports.

# 3. Glossary

## 3.1 Invoice and payment terms

| Term | Meaning |
|---|---|
| Accounts receivable (AR) | Money customers owe the business for invoices already issued |
| Invoice | A request for payment with a number, amount, currency, issue date and due date |
| Due date | The date payment is expected; overdue starts the day after |
| Overdue / days late | Today (business time zone) is after the due date; days late = today − due date |
| Partial payment | A payment smaller than the outstanding balance |
| Credit note | A document that reduces what the customer owes |
| Reversal | A recorded payment that was undone (for example a bounced transfer) |
| Balance | Total − payments − credit notes + reversals |
| Settled | Balance is zero or below after recorded payments |
| Minor units | The amount in the currency's smallest unit (for example cents) as a whole number ($15.00 = 1500) |

## 3.2 Follow-up terms

| Term | Meaning |
|---|---|
| Follow-up / reminder | A polite message asking for payment of an outstanding balance |
| Promise to pay | The customer says they will pay an amount by a date |
| Grace period | Extra days after a promise date before the promise counts as broken (default 3) |
| Broken promise | The promise date plus grace has passed and the promised amount has not been paid |
| Claimed paid | The customer says they have paid; not yet verified |
| Dispute | The customer questions the invoice (amount, scope, rate, PO) |
| Hold | A recorded reason that stops reminders until a date or a person's action |
| Opt-out | A contact asks not to receive reminders |
| Next action / review date | What should happen next for an invoice, and when to look at it again |
| Chase gate | The list of checks (G1–G11) that must all pass before a reminder can be drafted, approved or sent |
| Final re-check | Running the chase gate again immediately before sending |
| Escalation | Handing an invoice to a person (never a harsher message) |

## 3.3 Product and technical terms

| Term | Meaning |
|---|---|
| Tenant / business | One customer account of NoChase; all data is separated per business |
| RLS | Row-level security in Postgres: the database itself refuses rows from other businesses |
| Content hash | A fingerprint of a reminder's subject, body, recipient and facts; approval is bound to it |
| Facts snapshot | The exact invoice numbers, amounts and dates a draft was built from |
| Fact-check | Comparing every number, date and invoice in a draft with the facts snapshot |
| Outbox | The table of approved reminders waiting to be sent |
| Idempotency key | A unique key that stops the same reminder being sent twice |
| Kill switch | A business-level setting that stops all sending |
| Allowlist | The test inbox addresses the MVP may send to |

## 3.4 Legal and compliance terms (regions researched)

Task 2 researched five regions: the United States, the United Kingdom, the European Union, Australia and India (docs/research/02-safety-and-acceptance-cases.md). Other regions need their own review. This is not legal advice, and no compliance is claimed; open legal questions are for a lawyer in each launch region.

| Term | Meaning |
|---|---|
| Controller / processor | The party deciding why and how personal data is processed / the party processing it on their behalf (called "data fiduciary" and "data processor" in India) |
| Data-protection law | Rules for data about named people, such as client contacts: GDPR (EU), UK data protection, the Australian Privacy Act (small businesses generally excluded, with exceptions) and the DPDP Act 2023 (India; rules notified 14 Nov 2025 with 18-month phased compliance) |
| Commercial-email rules | CAN-SPAM (US), ePrivacy and PECR (EU, UK) and the Spam Act 2003 (Australia); whether a payment reminder counts as transactional or factual is an open legal question |
| Late-payment laws | Statutory interest between businesses in the UK, the EU (Directive 2011/7/EU) and India (MSMED Act 2006, for registered micro and small suppliers); NoChase never adds or quotes interest |
| Record keeping | How long invoices, reminder logs and approvals must be kept depends on each region's tax and accounting law, which was not researched |
| Country rules for SMS and calls | For example TCPA in the US and TRAI rules in India; SMS and calls are outside the MVP |

# 4. Market Context

## 4.1 The situation in simple terms

Late payment is common for small businesses everywhere. The best data we found comes from accounting vendors' own surveys and covers the US, UK and Australia. **We found no independent, agency-specific data in any region, and no comparable survey for India.** Treat the figures as context, not as proof of our segment's pain.

## 4.2 Evidence for each market force

| Force | Evidence | Grade | Caveat |
|---|---|---|---|
| Many small businesses are owed money | 56% of US small businesses surveyed (QuickBooks, Jan 2025 wave, n=2,487); 62% in the UK (QuickBooks UK, published 31 Mar 2025, n=1,063) | C (vendor survey) | Two countries only; not agency-specific |
| A meaningful share of invoices is very late | UK: on average 11% of invoices 30+ days overdue (QuickBooks UK) | C | Same |
| Payments arrive days late | Australian small businesses paid 6.0 days late on average, June 2026 quarter (Xero AU guide, 25 Aug 2026) | C | Aggregate across industries |
| Some laws recognise late payment between businesses | UK: statutory interest and fixed recovery sums (GOV.UK guidance); EU: Directive 2011/7/EU; India: MSMED Act s15–16 (payment within the agreed period, max 45 days; interest for registered micro/small suppliers) | A (statute or government guidance) | Rules and eligibility differ by region; NoChase never adds interest |
| Small businesses use accounting tools that already send reminders | Xero and QuickBooks forum threads about their reminders; in India, TallyPrime help and Zoho Books help and pricing | A (India tools); B (Xero, QuickBooks) | Reminders exist; safety features are the gap |

## 4.3 What this means for product design

1. **Work beside the ledger, not instead of it.** Customers already have Xero, QuickBooks, Zoho Books, Tally or spreadsheets. NoChase imports their data and does not replace them.
2. **Accuracy beats volume.** The incumbents already send reminders, so a product that only "sends more" adds little.
3. **Payment data goes stale.** With CSV imports, the product must know how fresh its payment data is and block sends when it is too old.
4. **Respect the law without pretending to apply it.** Never calculate or quote statutory interest; flag legal questions.

## 4.4 The opportunity

A focused follow-up layer for businesses that care about client relationships. Its promise is "never a wrong reminder", backed by verifiable rules. Chapter 9 explains why this is plausible and where the evidence is weak.

# 5. Ideal Customer Profile

## 5.1 Why an ICP matters

A clear customer profile keeps the MVP small. Every feature has to help this customer, or it waits.

## 5.2 One-line ICP

**Owner-led small B2B service businesses anywhere (agencies, consultancies, IT and professional services) with 3–50 people, 10–300 open invoices, invoicing other businesses from Xero, QuickBooks, Zoho Books, Tally or spreadsheets, with no dedicated credit-control team.**

## 5.3 ICP criteria

| Criterion | Value | Why |
|---|---|---|
| Business type | B2B services: marketing, creative and digital agencies, IT services, consultancies, professional firms | Project or retainer billing to business clients; relationships matter |
| Size | 3–50 people | Small enough that nobody owns AR full-time |
| Volume | 10–300 open invoices | Too many to remember; too few for an AR platform |
| Tools | Xero, QuickBooks, Zoho Books, Tally or spreadsheets; email | Can export CSV |
| Who chases | Founder, ops manager, finance executive or part-time bookkeeper | Our personas |
| Location | Worldwide (launch market) | Developer decision 2026-11-22 (CR-09, CR-1); replaces decision C5 (India, 2026-11-19) |
| Currency | Any ISO currency; a business may bill in more than one | Developer decision 2026-11-22 (CR-09, CR-2); drives the currency list (D7) |

## 5.4 Explaining each criterion

- **B2B services:** a reminder that offends a client can cost future work, so safety matters more than speed.
- **3–50 people:** larger firms usually have finance teams and buy AR platforms. Smaller firms rarely invoice enough to need help.
- **Exports from accounting tools or spreadsheets:** CSV import is our only data path in the MVP.

## 5.5 Disqualifiers: who is not our ICP

| Not ICP | Why |
|---|---|
| Businesses wanting automatic or aggressive chasing | Against our principles (anti-persona) |
| Retail and shop credit (B2C) | Different tools (for example Khatabook and OkCredit in India) and different law |
| Lenders and collection agencies | Regulated collection; excluded |
| Enterprises with ERP and credit teams | Served by AR platforms |
| Businesses wanting payment collection in the same tool | We never handle money |

## 5.6 Secondary ICP (future phase)

Bookkeeping firms managing follow-ups for several small clients. This needs multi-business access, which is excluded from the MVP.

## 5.7 How we will test the ICP

Interviews with 5–8 businesses (Chapter 45), with founder approval, then a 3–5 business pilot. Kill signals:
- they already track promises and disputes reliably
- they want WhatsApp-only
- they won't export CSV

# 6. Buyer Jobs-to-be-Done

## 6.1 What "jobs-to-be-done" means

A job is what the customer is trying to get done, in their words, regardless of tool. Features exist only to help with these jobs.

## 6.2 Job 1: "Tell me who to follow up today, and why"

- **Today:** they look at aged receivables in their accounting tool or spreadsheet, then search email and chat apps (such as WhatsApp) for context.
- **NoChase:** an explained priority list, plus a reason and next step on every invoice (F2, F7).

## 6.3 Job 2: "Send the right reminder without embarrassing me"

- **Today:** they write each email by hand, or let auto-reminders run blind.
- **NoChase:** a combined, fact-checked draft, approval and a final re-check (F3, F4, F8, F9, F10).

## 6.4 Job 3: "Remember what the client told me"

- **Today:** promises and disputes live in memory or chat.
- **NoChase:** record replies, promises, claims and disputes on the invoice, with dated holds (F1, F5, F6).

## 6.5 Job 4: "Don't let anything fall through the cracks"

- **Today:** invoices are paused and forgotten.
- **NoChase:** every unpaid invoice has a next action and review date, and the daily job brings it back (F5).

## 6.6 How the jobs connect to the workflow

| Job | Workflow stages (Chapter 19) | Features |
|---|---|---|
| 1 | 3, 4, 5 | F2, F7, F10 |
| 2 | 6, 7, 8, 9, 10 | F3, F4, F8, F9 |
| 3 | 11, 12 | F1, F6, F10 |
| 4 | 13, 14 | F5 |

# 7. Follow-Up Pain Points

## 7.1 How pain points were chosen

Pain points come from three places:
1. User complaints in public forums and reviews (Grade B).
2. Gaps visible in competitor documentation (Grade A, by absence).
3. Our Task 1 workflow analysis (hypotheses).

A pain counts as "evidence-backed" only when at least one Grade A or B source supports it.

## 7.2 P1: Reminders reach clients who already paid

- **Evidence:** QuickBooks community threads describe reminders to paid customers. A Xero idea says first reminders "cause stress" when customers have paid but the payment is not yet reconciled. Chaser syncs before every reminder, which shows vendors know about the problem.
- **Cause:** tools stop only once payment is *recorded*; nothing handles "client says paid".
- **Addressed by:** F1, F4, freshness rule G9.

## 7.3 P2: Promises are noted but not followed up

- **Evidence:** most competitors build promise features (Paidnice, Recovr, ezyCollect, Solido). Direct user evidence for our segment is not yet collected.
- **Addressed by:** promise recording with grace and a broken-promise flag (Chapter 13), and F5.

## 7.4 P3: Nobody knows why an invoice is unpaid

- **Evidence:** Xero's "flag invoice as in dispute" request has about 540 votes and has been open since 2013 (Grade B). Competitors' reason codes cover disputes only.
- **Addressed by:** F2 and hold types (missing PO, awaiting client approval, wrong contact).

## 7.5 P4: Pauses are forgotten

- **Evidence:** Xero users cannot easily see which contacts have reminders turned off (Grade B).
- **Addressed by:** F5 (no hold without an end date; the daily job returns the invoice when it ends).

## 7.6 P5: Wrong amounts after part-payments

- **Evidence:** a QuickBooks community reply says partial payments must be recorded first so that reminders show the remaining balance (Grade B).
- **Addressed by:** F10.

## 7.7 P6: Messages the user did not mean to send

- **Evidence:** InvoiceSherpa reviewers say it "will send out emails on your behalf that you didn't mean for it to send" (Grade B snippet).
- **Addressed by:** per-message approval bound to the content hash; the kill switch; test-inbox allowlist.

## 7.8 P7: Tools feel like debt collection

- **Evidence:** Chaser, Paidnice and InvoiceSherpa offer late fees, legal letters or collection services (vendor pages, Grade A/C).
- **Addressed by:** policies P1/P2 (no threats, no fees) and the product boundary.

## 7.9 Commercial constraint (not counted as a pain point): price

Competitor prices for comparison:
- Chaser from £199/month (monthly billing)
- Paidnice from US$69/month
- Solido from $49/month
- DueKind from free to $24.99/month
- In India (one of the regions researched): Zoho Books includes reminders on its free plan and starts at ₹749/month (annual); CredFlow lists ₹4,999–9,999/year

**Price alone is not a differentiator.** Pricing is a separate business decision.

## 7.10 Additional pains from the strategy discussion (hypotheses)

| Label | Pain | Status |
|---|---|---|
| P8 | AI used everywhere costs money and can make mistakes | Design principle: templates first, AI only where it helps |
| P9 | Approving on old data | Freshness rule G9 |
| P10 | Several reminders to one client on the same day | F8 combined reminder |

## 7.11 Pain points mapped to the workflow

| Pain | Workflow stage (Chapter 19) | Feature |
|---|---|---|
| P1 Paid client reminded | 9 Final re-check; 11 Response tracking | F1, F4 |
| P2 Promises forgotten | 11, 13 | F5 |
| P3 No "why" | 4 Follow-up identification | F2 |
| P4 Forgotten pauses | 13 Scheduling | F5 |
| P5 Wrong amounts | 3 Balance check; 6 Drafting | F10, F3 |
| P6 Unintended sends | 8 Approval; 9 Re-check | F3, F4 |
| P7 Collection feel | 6 Drafting (policy check) | F3 |
| P10 Too many emails | 6 Drafting | F8 |

# 8. Competitor Landscape

## 8.1 How competitors were evaluated

- **Sources:** each product was read from its own pages (pricing, features, help docs). Reviews and forums are labelled. "Not found" means not found on the pages read.
- **Dates:** the original four were read on 2026-11-10 and re-verified on 2026-11-11; the finalised competitors on 2026-11-19; the India group on 2026-11-19.

## 8.2 The original four (Task 1)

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


## 8.3 The finalised closest competitors

Viktor was removed because it is a general AI assistant, not an invoice tool.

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


## 8.4 India (one of the regions researched)

The global group is in Sections 8.2 and 8.3 (Solido, DueKind, Paidnice, CollectLean, Recovr, ezyCollect, Chaser, Upflow, Kolleno); Xero, QuickBooks and InvoiceSherpa are covered through forums and reviews (Chapter 7). The tools below are the regional group for India.

| Product | Target | How reminders work | Channels | Promise / dispute | Price (INR) | Evidence |
|---|---|---|---|---|---|---|
| Zoho Books | SMBs invoicing in Zoho | Manual "Send Now" or automated by due date; to customer, you, or both | Email; WhatsApp (template); SMS add-on | "Expected payment date" with "don't remind until then"; Stop Reminders; no dispute workflow found | Free plan includes automated reminders; ₹749–7,999/mo annual | A (help docs, pricing) |
| TallyPrime | Most SMEs in India | Bills Receivable; email reminders; mass mailing | Email; WhatsApp (Release 4.0, add-on) | None found | Licence + add-on | A (help; partly snippet) |
| CredFlow | Tally-using SMEs | Automated reminders; no approval step described | Email; SMS/IVR on higher plan | Not documented | ₹4,999–9,999/yr (listing) | C listing + B reviews |
| Vyapar | Micro and retail | Manual or scheduled | WhatsApp, SMS | None found | Not verified | C |
| Khatabook / OkCredit | Shops, consumer credit | Manual tap | WhatsApp, SMS | None | Free / premium | C: **not B2B agencies** |
| Razorpay Payment Links | Razorpay merchants | Up to 3 automatic reminders | SMS, email | None | Gateway fees | A: **payment collector, not our category** |

## 8.5 Comparative matrix (closest products)

| Capability | Solido | DueKind | CollectLean | Paidnice | Zoho Books | NoChase MVP |
|---|---|---|---|---|---|---|
| Every message approved by a person | Partial | Yes | Partial | Partial (Draft mode) | Not found | Yes |
| Final re-check right before send | Partial (sync) | Not found | Partial (sync) | Partial (sync) | Not found | Yes |
| "Client says paid" hold until verified | Not found | Not found | Partial (proof upload) | Not found | Not found | Yes |
| Reasons beyond promise/dispute | Not found | Not found | Not found | Partial (PO) | Not found | Yes |
| Promise pauses reminders | Yes | Not found | Yes | Yes | Yes (expected date) | Yes |
| Dispute stops reminders | Yes | Not found | Yes | Yes (query) | Not found | Yes |
| One combined reminder per client | Not found | Not found | Not found | Not found | Partial (statements) | Yes |
| WhatsApp | Not found | No | Not found | Yes | Yes | No (P2) |
| Works from CSV only | No | Yes | Yes | No | n/a (own ledger) | Yes |
| Non-collecting (no fees/legal) | Yes | Yes | Yes | No | Yes | Yes |

## 8.6 Key strategic insights

1. **Approval-first products exist (Solido, DueKind),** so approval alone is not unique.
2. **Verify-before-settle and the final re-check are the clearest gaps** (absence on pages read; medium strength).
3. **Many incumbents are accounting tools with reminders built in** (Xero and QuickBooks; in India, Zoho Books and TallyPrime). NoChase must work alongside them.
4. **WhatsApp is the main expectation we do not meet in the MVP.**

# 9. Cross-Competitor Analysis and Positioning

## 9.1 Common strengths (what competitors do well)

- Automatic schedules.
- Accounting sync.
- Promise tracking.
- Payment links and portals.
- Low prices at the small end (DueKind, Zoho).
- WhatsApp (Paidnice; Zoho Books and other tools in India).

## 9.2 Common weaknesses (where they fall short for our customer)

| Weakness | Who | Evidence |
|---|---|---|
| Sends automatically by default | CredFlow, Razorpay, Chaser, ezyCollect, NowPaid | Vendor pages (A/C) |
| Stops only once payment is recorded; nothing for "client says paid" | All reviewed | Absence (A) + forums (B) |
| Dispute handling missing or free-text only | Zoho, Tally, Chaser, Solido | Help docs (A) |
| Escalation means fees, legal letters or collections | Chaser, Paidnice, Recovr, ezyCollect | Vendor pages (A/C) |
| Opaque risk scores | Chaser predictor bands | Help doc (A) |

## 9.3 How our product responds

| Weakness | NoChase response | Feature |
|---|---|---|
| Auto-send | Approval of the exact content; no auto-send code path | F3 |
| Paid clients reminded | Claimed-paid hold, freshness rule, final re-check | F1, F4 |
| No dispute or reason | Structured holds with reasons and next steps | F2, F5 |
| Harsh escalation | Escalation = a task for a person; no fees or threats | Policies P1, P2, P8 |
| Opaque ranking | Rule-based priority with written explanation | F7 |

## 9.4 Strengths we match rather than claim as unique

Promise pauses, dispute holds, sending in the business's name (display name and reply-to), and import from accounting exports.

## 9.5 Guardrails: competitor features we will not copy

- Late fees and interest.
- Legal or demand letters.
- Collection-agency referral.
- Payment links.
- Automatic sending.
- Credit scores.

## 9.6 Positioning statement

**For** owner-led small B2B service businesses **who** lose time and goodwill chasing unpaid invoices, **NoChase is** an invoice follow-up and recovery system **that** makes every reminder right: correct amount, right person, right moment, approved by you. **Unlike** accounting tools that auto-send reminders, **NoChase** checks payments, promises, disputes and recipients again just before anything goes out, and never chases a client who says they have paid until the payment is verified.

## 9.7 Edge cases carried into the requirements

- A client paid but the payment was not yet imported → freshness block and claimed-paid hold.
- One client has invoices in two currencies → listed separately, never summed.
- Dispute and opt-out at the same time → both must clear.

# 10. User Personas

## 10.1 What these personas are, and what they are not

They are **fictional** composites based on desk research and the brief, **not** interview results. They will be validated in interviews (Chapter 45).

## 10.2 Persona overview

| Persona | Role | Uses NoChase for |
|---|---|---|
| Priya | Admin (often alone) | Weekly review, approvals, settings |
| Rahul | Member | Daily replies, payments, drafts |
| Anita | Member (part-time) | Payment imports, data quality |
| Client contact | Recipient | Receives reminders |
| Vikram (anti-persona) | — | Not a target |

## 10.3 Persona 1: Priya, the agency founder

| Aspect | Detail |
|---|---|
| Context | Runs Orbit Digital, a 12-person digital agency; 60–90 open invoices; uses Zoho Books |
| Responsibilities | Sales, delivery, and chasing payments on Friday afternoons |
| Needs | A short list of what to do, and confidence that nothing wrong goes to a client |
| Pain points | Sent a reminder to a client who had paid the day before; forgets promises made on calls |
| Expectations | Set up in an afternoon; approve in minutes; clear reasons |
| Typical behaviour | One 20-minute session a week; approves in batches; checks the dashboard on her phone |
| Quote (illustrative) | "I don't want a robot chasing my clients. I want to know who to call." |

## 10.4 Persona 2: Rahul, the finance executive

| Aspect | Detail |
|---|---|
| Context | Finance executive at a 35-person IT consultancy; manages 200 invoices; Tally user |
| Responsibilities | Records payments, prepares reminders, reports to the owner |
| Needs | Clear tasks; correct balances; permission to send routine reminders |
| Pain points | Doesn't know client history; afraid of sending the wrong amount |
| Expectations | "My invoices" view; a clear history per invoice |
| Typical behaviour | Daily 30-minute check of replies and payments |

## 10.5 Persona 3: Anita, the part-time bookkeeper

| Aspect | Detail |
|---|---|
| Context | Works 2 days a week for three small businesses (one account each in the MVP) |
| Needs | Fast CSV imports with clear errors; trusted balances |
| Pain points | Messy exports; duplicate payments |
| Typical behaviour | Imports payments twice a week |

## 10.6 The client contact (recipient, not a user)

The accounts-payable person at the agency's client. They want:
- correct amounts
- one clear email rather than four
- a polite tone
- a way to reply to the business

## 10.7 Anti-persona: Vikram, the collections operator

He wants daily automatic reminders, late-fee warnings and escalation to legal notices. **NoChase deliberately does not serve him**: his needs conflict with our principles and the brief's exclusions.

## 10.8 Persona needs mapped to features

| Need | Priya | Rahul | Anita | Features |
|---|---|---|---|---|
| Know what to do today | Yes | Yes | | F2, F5, F7 |
| No wrong reminders | Yes | Yes | | F1, F3, F4, F9, F10 |
| Correct balances | Yes | Yes | Yes | F10 |
| Record replies fast | Yes | Yes | | F6 |
| Fewer emails per client | Yes | | | F8 |
| Clean imports | | Yes | Yes | FR-02, FR-03 |

## 10.9 How personas will be validated

Interview questions in Chapter 45. For each persona we look for:
- a recent real story (for example the last overdue invoice)
- the tools they use
- who decides to send
- whether they would pay

# 11. Invoice Lifecycle and State Machine

## 11.1 Why the lifecycle matters

Every follow-up decision depends on knowing exactly where an invoice is in its life. If the status is wrong, the reminder is wrong. This chapter defines the states and how an invoice moves between them. It comes from the Task 2 state machine, updated to NoChase terms (the status `paid` is called `settled` from here on).

## 11.2 Why a layered model (design choice)

One status field cannot hold "overdue **and** partially paid **and** disputed" at the same time. Storing a status like "overdue" also goes stale the moment a client pays. NoChase therefore uses three layers:

| Layer | Stored or computed? | Values | Changed by |
|---|---|---|---|
| **1. Lifecycle** | Stored | `draft`, `open`, `settled`, `void` | Explicit events only: issue, payment, credit, void, reversal |
| **2. Date and payment position** | Computed every time from the record and today's date | `not_due`, `due_today`, `overdue` (+ days late), `partially_paid` | Never written by hand |
| **3. Holds and flags** | Stored, each with a reason, who set it, when, and an end date | claimed paid, promise, dispute, manual hold, missing PO, awaiting client approval, wrong contact, reopened needs review; contact opted out | Explicit user events; promise and hold expiry checked by code |

## 11.3 How the brief's states map to the model

| Brief state | NoChase representation |
|---|---|
| Draft | Lifecycle `draft` |
| Sent | Lifecycle `open` + position `not_due` |
| Open | Any `open` invoice: the umbrella for sent, overdue and partially paid |
| Overdue | `open` + `overdue` |
| Partially paid | `open` + something paid + balance > 0 (can also be overdue) |
| Paid | Lifecycle `settled` (balance ≤ 0) |
| Disputed | Open dispute on an `open` invoice |
| Void | Lifecycle `void` (terminal) |

## 11.4 The lifecycle diagram

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> open : issue / send
    draft --> void : discard
    open --> settled : balance reaches 0
    settled --> open : payment reversed
    open --> void : void (no payments)
    void --> [*]
```

Part payments and credit notes that leave a balance keep the invoice `open` (shown as *partially paid*).

## 11.5 Transition table

| From | Event | Guard (must be true) | To | Side effects |
|---|---|---|---|---|
| `draft` | Issue / send | Customer, currency, total > 0, issue date, due date ≥ issue date, valid contact | `open` | `issued_at` set; audit event |
| `draft` | Discard | No payments | `void` | Audit event |
| `open` | Payment recorded | Same currency; amount > 0 | `open` or `settled` | Balance recomputed; pending drafts withdrawn and re-checked; claimed-paid hold confirmed if balance = 0 |
| `open` | Credit note applied | Same currency; credit ≤ balance | `open` or `settled` | As for payment |
| `open` | Void | No payments and no credits recorded | `void` | Drafts cancelled; holds closed |
| `settled` | Payment reversed | Reversal matches a recorded payment | `open` | Hold "reopened, needs review"; no automatic reminder |
| `void` | Any | — | **Rejected** | Error "Invoice is void" |
| any | Edit amount or currency after issue | — | **Rejected** | Needs a credit note or a new invoice |

**Overpayment:** if payments + credits exceed the total, the invoice is `settled`, the balance is negative, and it is flagged "overpaid: needs review". NoChase never refunds or moves money.

## 11.6 Display status, in order of precedence

When several things are true at once, the highest item in this list is the label shown. All active holds are still listed on the invoice page.

1. `Void`
2. `Draft`
3. `Settled` (or `Settled: overpaid, needs review`)
4. `Disputed`
5. `On hold: <reason>` (opted out, client says paid, manual, missing PO, awaiting client approval, wrong contact, reopened)
6. `Promised: <amount> by <date>`
7. `Broken promise`, `Partially paid: overdue`, `Overdue (N days)`
8. `Partially paid`, `Due today`, `Sent: due <date>`

## 11.7 Invariants (always true; tested)

1. `void` is terminal.
2. A `draft` has no payments, credits or reminders.
3. Balance is never stored by hand; it is recomputed from payments, credits and reversals.
4. Payments and credits always match the invoice currency.
5. No reminder is sent for an invoice that fails the chase gate at send time.
6. Every state or hold change writes an audit event: who, when, what, why.
7. One business can never read or change another business's invoices.

# 12. Holds, Stop Conditions and the Chase Gate

## 12.1 What a hold is

A hold is a **recorded reason that stops reminders**. Every hold has a type, a reason, who set it and when. Most have an end date. Holds are how NoChase remembers what the client said.

## 12.2 Hold types

| Hold | Set by | Stops reminders? | Ends when | Then |
|---|---|---|---|---|
| Dispute | User records a dispute (reason required: scope, rate/hours, PO, wrong amount, other) | **Yes, always** | User resolves: *upheld* (credit note or void) or *rejected* (note) | Re-evaluated |
| Promise to pay | User records amount, date, channel | Yes, until promise date + grace (3 days) | Payment covers the promised amount (kept), or date + grace passes (broken) | Kept → closes; broken → chase with flag, one alert |
| Client says paid (F1) | User confirms a reply "already paid" | **Yes** | Payment recorded (verified), or check date passes (5 business days) | Not found → back to user, never auto-chased |
| Manual hold | User, with reason **and end date (required)** | Yes | End date reached, or released | "Hold ended: chase or hold again?" |
| Missing PO / awaiting client approval / wrong contact | User | Yes | User clears the reason | Suggested next step (ask for PO, check later, fix contact) |
| Reopened, needs review | System after a payment reversal | Yes | User reviews | Normal evaluation |
| Contact opted out | Client asks to stop | **Yes, for that contact** | Admin assigns another billing contact | Hard stop, like a dispute |

**Precedence:** dispute > opted out > client says paid > manual > promise > other reasons.

## 12.3 Stop conditions

A **stop condition** can only be ended by a person's decision. A waiting date alone never ends it.
- open dispute
- opted-out contact
- an unverified "client says paid" past its check date (needs a person)
- three unanswered reminders (escalation)

**There is no "send anyway" button for a stop condition.**

## 12.4 The chase gate (G1–G11)

A reminder may be drafted, approved or sent **only if every check passes**. The tenant check runs first. The others run in order, and the first failure is the reason shown.

| # | Check | If it fails |
|---|---|---|
| G11 | Invoice belongs to the current business (checked first) | Block; security event logged |
| G1 | Lifecycle is `open` | Block: "Not open (draft / settled / void)" |
| G2 | Balance > 0 | Block: "Nothing owed" |
| G3 | Overdue: today > due date in the business time zone | Wait: "Not due" |
| G4 | No open dispute | Block: "Disputed" |
| G5 | No active hold (manual, missing PO, awaiting approval, wrong contact, reopened) | Block with the hold reason |
| G6 | No open promise with today ≤ promised date + grace | Wait: "Promised" |
| G7 | No "client says paid" hold | Block: "Client says paid: checking" |
| G8 | Billing contact exists, valid email, not opted out | Block: "Contact opted out" / "Contact problem" |
| G9 | Payments imported within 3 days (freshness) | Warn at approval; block at send |
| G10 | No reminder to this customer in the last 7 days | Wait: "Reminded recently" |

## 12.5 When the gate runs

The gate runs **three times** for every reminder:
1. **When the draft is made.**
2. **When it is approved.**
3. **Immediately before sending (the final re-check, F4).**

Anything can change between those moments: a payment import, a reply, a hold expiring, a contact being edited.

## 12.6 How the rules interact (found by testing)

During Task 3 the reference tests found a real interaction. A broken promise becomes chase-eligible only **if payment data is also fresh**; otherwise G9 blocks first. This is correct behaviour: if payment data is old, the client may have paid. The acceptance tests now state this assumption.

## 12.7 Escalation

After **3 reminders with no reply or payment**, NoChase does **not** draft a 4th reminder. It creates a "Needs a person" task:
- "Call the client"
- "Check whether the invoice is correct"

**Escalation never means a harsher message, a fee or a legal step.**

# 13. Money Rules: Currency, Balances and Partial Payments

## 13.1 Why money rules need their own chapter

Asking for the wrong amount is the fastest way to lose a client's trust. Money in NoChase follows a few strict rules that are easy to test.

## 13.2 Currency

- **One currency per invoice**, as an ISO 4217 code. It cannot change after issue.
- **Supported:** all ISO 4217 currencies (developer decision 2026-11-22, CR-09 part CR-2). Each currency uses its own ISO 4217 exponent (0, 2 or 3 decimal places).
- **Payments and credits must use the invoice currency.** A mismatch is rejected with "Payment currency must match invoice currency (USD)".
- **No currency conversion (FX), ever.** Totals for different currencies are shown separately and never added together.

```note
**Changed 2026-11-22.** The earlier proposal (D7) listed seven currencies (INR, USD, GBP, EUR, AUD, SGD, AED), all with 2 decimal places. The developer decision of 2026-11-22 opens the product to all currencies for a worldwide launch.
```

## 13.3 Minor units

- Amounts are stored as whole numbers of minor units (for USD, cents): $1,500.00 → `150000`.
- **No floating-point arithmetic**, so there are no rounding errors.
- **Display** uses the business's locale (via `Intl`), e.g. $1,500.00. **CSV input** must be `1500.00`; any digit grouping (e.g. `1,500.00` or `1,50,000`) is rejected (Chapter 24).

## 13.4 Balance

**balance = total − Σ payments − Σ credit notes + Σ reversals**

The balance is recomputed every time; it is never typed in or stored by hand.

## 13.5 Partial payments (F10)

- **Partially paid** means something was paid or credited and the balance is > 0.
- **The reminder states** the original amount, the amount received and the **remaining balance**, and asks only for the remaining balance.
- **A late partial payment does not change the due date or the days late.** The invoice stays overdue while a balance remains.
- **On any payment or credit:**
  - pending drafts are withdrawn and regenerated
  - approved, unsent reminders are blocked at the re-check
  - the minimum gap from the last reminder still applies
- **Settled** only when the balance reaches zero.

## 13.6 Worked examples

| Case | Total | Payments | Credits | Balance | Status | Reminder asks for |
|---|---|---|---|---|---|---|
| A | $1,000.00 | — | — | $1,000.00 | Overdue | $1,000.00 |
| B | $1,000.00 | $400.00 | — | $600.00 | Partially paid: overdue | $600.00 (thanks for $400.00) |
| C | $1,000.00 | $400.00 + $600.00 | — | $0.00 | Settled | Nothing |
| D | $1,000.00 | $600.00 | $400.00 | $0.00 | Settled | Nothing |
| E | $500.00 | $550.00 | — | −$50.00 | Settled: overpaid, needs review | Nothing; no refund action |
| F | $1,500.00 | $1,500.00 then reversed | — | $1,500.00 | On hold: reopened, needs review | Nothing until reviewed |

## 13.7 Promises and money

- **Recording:** promise amount ≤ balance; promise date ≥ today; one open promise per invoice.
- **Kept:** payments since the promise was recorded ≥ the promised amount.
- **Not kept:** a part payment below the promised amount does not keep it. After the date + grace, it is broken for the remainder.

# 14. Due-Date and Overdue Rules

## 14.1 The rules

| Rule | Decision | Why |
|---|---|---|
| Due date | Stored on the invoice; if only terms are given, due = issue date + terms days | How agencies invoice ("Net 15/30") |
| Time zone | Evaluated in the **business's** time zone, chosen at sign-up (suggested from the browser; no country default) | Avoids "overdue" flipping at midnight UTC |
| Due today | Not overdue | Overdue starts the day after |
| Days late | today − due date, whole days | Used for priority and wording |
| Weekends and holidays | Due date is **not** moved; sends are scheduled on business days only | Moving a due date is a contract question |
| Changing a due date after issue | Allowed only with a reason; old value kept in the audit log | Extensions are common; history stays visible |
| Before-due reminders | Off in the MVP (proposed) | Keeps the first release simple and polite |

## 14.2 Boundary examples (tested)

| Due date | Evaluated | Position | Chase-eligible? |
|---|---|---|---|
| 2026-11-20 | 2026-11-19 | Not due | No: "Not due" |
| 2026-11-20 | 2026-11-20 | Due today | No: "Not due" |
| 2026-11-20 | 2026-11-21 | Overdue, 1 day | Yes (if nothing else blocks) |
| Issue 2026-10-14, terms 30 | — | Due 2026-11-13 | — |
| Issue 2026-10-14, terms 30, due 2026-11-15 | Import | — | Row error: "due_date and terms_days disagree" |

## 14.3 Time-zone example

- **Setup:** a business set to Asia/Tokyo (UTC+9) has an invoice due 2026-11-20.
- **At 2026-11-20 20:00 UTC:** it is already 2026-11-21 05:00 in Tokyo, so the invoice is **overdue by 1 day**.
- **The rule:** the business's local date always decides.

# 15. Communication Safety Policies

## 15.1 Why policies are product rules

These policies are **product choices enforced in code**, not legal standards. They make reminders safe and polite. They do not prove legal compliance (Chapter 16).

## 15.2 The policies

| # | Policy | Rule in the product | How it is enforced |
|---|---|---|---|
| P1 | **No threats** | Reminders never mention legal action, court, solicitors/lawyers, debt collectors, collection agencies, credit ratings, bailiffs, "final demand" or service suspension | Forbidden-phrase check on every draft (template or AI); draft blocked, template fallback offered |
| P2 | **No invented fees** | No late fees, interest, penalties, charges or discounts unless they are **already a line on the invoice record**. Statutory interest is not mentioned (legal question Q6) | Fact-check: every amount in the draft must equal the balance or a line item; fee words are forbidden |
| P3 | **No reminder on disputed or paid invoices** | Also covers void, draft, claimed-paid, opted-out contact, active promise and manual hold | Chase gate G1–G8, run at draft, approval and send |
| P4 | **Manual approval before send** | No auto-send mode exists. Every reminder is approved by a person, then re-checked just before sending | Approval queue; send fails if not approved or if the re-check changes the result |
| P5 | **Facts only from the record** | Invoice number, amount (current balance), currency and due date come from data, not AI text | Fact-check compares the draft to the record; mismatch blocks approval |
| P6 | **Honest identity, no misleading claims** | Sent as the agency, under its own name and contact details; never claims to be a lawyer or collector; no "final notice" unless the user writes it and it is true | Template wording; forbidden-phrase list; audit shows who approved |
| P7 | **Respect opt-out and frequency** | Opted-out contact is a hard stop. Minimum 7 days between reminders to one customer. After **3 reminders** unanswered, escalate to the owner instead of sending a 4th | Gate G8 and G10; reminder counter |
| P8 | **Escalation means a person, not a harsher message** | Escalation = task for the owner ("call the client", "check with account lead"). Tone never gets more aggressive automatically | No tone ladder beyond "polite → firm-but-polite"; escalation creates a task |
| P9 | **Reminders stay service messages** | No marketing, offers or promotional links in reminders (see legal questions Q3–Q5) | Template review; AI prompt forbids promotional content |
| P10 | **Privacy and tenant isolation** | Only the billing contact receives invoice details; no other client's data in any message; synthetic data in development | Tenant check G11 first; recipient preview; tests |


## 15.3 Forbidden phrases (first test list)

Drafts are blocked if they contain any of these phrases (case-insensitive):
- legal action
- court
- solicitor
- lawyer
- attorney
- debt collector
- collection agency
- credit rating
- credit report
- bailiff
- late fee
- interest charge
- penalty
- final demand
- suspend your service

This is a starting list. Words common in business English in different regions, such as "legal notice", "recovery" and "interest", will be added after review.

## 15.4 Tone ladder

| Reminder | Tone | Example opening |
|---|---|---|
| 1st | Friendly | "Hope you're well. A quick reminder that invoice INV-104 for $600.00 was due on 31 Oct." |
| 2nd | Polite, clear | "Following up on INV-104. $600.00 is still outstanding. Could you let us know when we can expect payment?" |
| 3rd | Firm but polite | "INV-104 ($600.00) is now 21 days overdue. Please reply with a payment date, or let us know if anything is wrong with the invoice." |
| After 3rd | **No 4th reminder**; a task for a person | — |

# 16. Regional Rules: Worldwide and Legal Review Items

## 16.1 Why this matters even for a drafting tool

NoChase stores client contact details (often named people) and helps businesses send reminders. Its customers are small B2B service businesses anywhere in the world, and their clients may be in another country. Data protection, late-payment law and email rules may apply in each region. **This chapter records what authoritative sources say; it is not legal advice and does not claim compliance.**

## 16.2 Launch market and researched regions

- **Launch market: worldwide** (developer decision 2026-11-22, CR-09 part CR-1). Target customers are small B2B service businesses (agencies, consultancies, IT and professional services, roughly 3–50 people, 10–300 open invoices).
- **Researched regions (Task 2):** United States, United Kingdom, European Union, Australia and India. India is one of the five, not the launch market. The rules for each are in Section 16.4.
- **Other regions** have not been researched and need their own review before real client emails are sent there.
- **Hosting region:** EU (Frankfurt) is recommended for a worldwide launch, pending Razeen's sign-off (decision D9).

```note
**Changed 2026-11-22.** Earlier versions of this chapter treated India as the launch market and the other four regions as future markets. The developer decision of 2026-11-22 makes the launch worldwide. The India research below is unchanged; it is now one region among five.
```

## 16.3 What the product does about each item

These items apply across regions. The region tables in Section 16.4 give the sources.

| Item | Product response |
|---|---|
| Personal data of client contacts (UK GDPR, EU GDPR, India DPDP Act, Australian Privacy Act where not exempt) | Synthetic data only in the MVP; minimal fields; redaction before AI; hosting region EU (Frankfurt) recommended, pending Razeen (D9); processor terms to be drafted with a lawyer |
| Statutory late-payment interest (UK, EU, India) | **Never calculated, added or quoted** by NoChase |
| Commercial-email rules (US CAN-SPAM, UK PECR, EU ePrivacy, Australian Spam Act) | Reminders are transactional and factual: no marketing or promotional content (P9). Whether they qualify as transactional is an open legal question |
| Misleading-conduct rules (UK, EU, Australia) | Reminders state only facts from the invoice record (P1, P5, P6) |
| Cross-border transfer to OpenRouter (AI drafting) | Only redacted synthetic text and minimal facts; `data_collection: deny`; recorded as a legal question |
| Record retention (e.g. India GST 72 months; UK "not longer than necessary") | The customer's duty. The business can export its records; retention period configurable once legal advice is received |
| SMS/WhatsApp/calls | Not in the MVP; country rules (e.g. TCPA in the US, TRAI in India) and Meta rules to be researched before P2 |

## 16.4 Rules by region (from Task 2)

#### United States
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection (FDCPA) | "Debt" is an obligation of a consumer, a natural person, for primarily personal, family or household purposes | No (consumer debts) | 15 U.S.C. 1692a: https://www.law.cornell.edu/uscode/text/15/1692a (no date shown) |
| Debt collection (Reg F) | Same consumer-purpose definition of "debt" (§1006.2) | No | https://www.consumerfinance.gov/rules-policy/regulations/1006/2/ (no date shown) |
| Deceptive practices | "Unfair or deceptive acts or practices in or affecting commerce" are unlawful; unfairness test refers to injury to consumers | Unclear | 15 U.S.C. 45: https://www.law.cornell.edu/uscode/text/15/45 (no date shown) |
| Email | Commercial email excludes "transactional or relationship" messages, incl. ones that confirm a transaction or give account-balance information | Yes, all senders | 15 U.S.C. 7702: https://www.law.cornell.edu/uscode/text/15/7702 ; 16 CFR 316.3: https://www.law.cornell.edu/cfr/text/16/316.3 |
| Email (FTC guide) | "The law makes no exception for business-to-business email"; transactional categories read narrowly | Yes | https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business (Aug 2023, edited Jan 2024) |
| Late-payment interest | Prompt Payment Act covers federal agencies paying businesses; no general federal B2B statute found | Federal buyers only | 31 U.S.C. 3902: https://www.law.cornell.edu/uscode/text/31/3902 |
| Calls/texts (out of MVP) | Autodialed or prerecorded calls to mobiles need prior express consent | Yes | 47 U.S.C. 227: https://www.law.cornell.edu/uscode/text/47/227 |

#### United Kingdom
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection (AJA 1970 s40) | **Not verified**: statute page could not be opened | Unclear | https://www.legislation.gov.uk/ukpga/1970/31/section/40 (blocked) |
| Misleading marketing to businesses | GOV.UK: advertising to businesses is covered by the Business Protection from Misleading Marketing Regulations 2008 | Yes (per guidance) | https://www.gov.uk/marketing-advertising-law (GOV.UK guidance); statute not opened |
| Email | GOV.UK: marketing emails to individual customers need permission and an opt-out. ICO "service message" guidance **not opened** (blocked) | Unclear | https://www.gov.uk/marketing-advertising-law |
| Late-payment interest | Between businesses: statutory interest "8% plus the Bank of England base rate"; fixed recovery sums £40/£70/£100; not if the contract sets another rate | Yes (B2B) | https://www.gov.uk/late-commercial-payments-interest-debt-recovery (GOV.UK guidance, updated 18 Nov 2026) |
| Data protection | Data must be used fairly, lawfully and transparently, kept accurate and not kept longer than necessary | Yes, for individuals' data | https://www.gov.uk/data-protection (updated 22 Jan 2025) |

#### European Union
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection | No EU-level B2B collection conduct rule found in instruments reviewed; national law governs | Unclear | — |
| Misleading advertising | Directive 2006/114/EC aims "to protect traders against misleading advertising" | Yes (traders) | http://publications.europa.eu/resource/celex/32006L0114 (12 Dec 2006) |
| Email (ePrivacy) | Art 13: direct-marketing email needs consent (customer soft opt-in); legal-person subscribers left to Member States | Partly; national choice | http://publications.europa.eu/resource/celex/32002L0058 (2002 text, not consolidated) |
| Late payment | Directive 2011/7/EU: transactions "between undertakings"; interest due without a reminder; minimum fixed sum EUR 40 | Yes (B2B) | http://publications.europa.eu/resource/celex/32011L0007 (16 Feb 2011) |
| Data protection | GDPR covers natural persons; Recital 14: not data about legal persons incl. their contact details; Art 6(1)(b),(c) contract and legal-obligation bases | Yes, for named contacts and sole traders | http://publications.europa.eu/resource/celex/32016R0679 |

#### Australia
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection (ACCC/ASIC guideline RG 96) | Written for individual debtors, but many principles "relevant to the collection of… small business debts"; covers creditors too | Partly / unclear | https://download.asic.gov.au/media/hw4nf11g/rg96-published-13-april-2021.pdf (13 Apr 2021) |
| Misleading conduct (ACL s18) | "A person must not, in trade or commerce, engage in conduct that is misleading or deceptive" | Yes (not limited to consumers on its face) | https://www.legislation.gov.au/C2004A00109/latest/text (compilation 27 Oct 2026) |
| Email (Spam Act 2003) | Commercial if "one of the purposes" is to promote; unsolicited commercial messages banned; factual-information messages exempted | Yes | https://www.legislation.gov.au/C2004A01214/latest/text (compilation 10 Mar 2016) |
| Late-payment interest | No general B2B statute found | — | Not found |
| Data protection | Small business (turnover $3,000,000 or less) generally excluded, with exceptions (s6D) | Depends on the business | https://www.legislation.gov.au/C2004A03712/latest/text (compilation 4 Jun 2026) |

#### India
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection / misleading B2B / email | No general statute found in the sources searched | Unclear | — |
| Late payment (MSMED Act 2006) | Buyer pays micro/small supplier within agreed period, max 45 days (s15); compound interest at three times the bank rate (s16) | Yes (buyer → registered MSE supplier) | https://www.dcmsme.gov.in/MSMED2006.pdf (gazette, 16 Jun 2006) |
| Data protection (DPDP Act 2023) | "Data Principal" is the individual the data relates to; Rules notified 14 Nov 2025 with 18-month phased compliance | Yes, for individuals' data | https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf ; https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf |
| SMS/calls (out of MVP) | TRAI regulations exclude transactional/service messages from unsolicited commercial communication (search only, not opened) | — | https://www.trai.gov.in/sites/default/files/2026-05/CA_21052026.pdf |


#### India: further detail (earlier research)

These rows come from the earlier India research and add detail to the India table above.

| Topic | What the source says | Status | Source |
|---|---|---|---|
| DPDP Act 2023: roles | Data Fiduciary decides purpose and means; Data Processor processes on its behalf. Likely: the business = fiduciary for client contacts; NoChase = processor *(analysis, not legal advice)* | Act text not fetched directly (site blocked) | MeitY DPDP Act PDF |
| DPDP: cross-border transfer (s16) | Transfers allowed except to countries the government notifies as restricted | Official (search snippet) | MeitY DPDP Act PDF |
| DPDP Rules 2025: phased start | Notified Nov 2025; most duties (notice, consent, security, breach) start about 18 months later, around May 2027 | PIB release (snippet); exact phases from secondary sources | PIB press release |
| IT Act s43A / SPDI Rules 2011 | Remain until the DPDP repeal provision commences (~May 2027); mainly cover passwords, financial and health data | Official snippet + secondary dating | PIB parliamentary answer |
| MSMED Act 2006 s15–16 | Payment within agreed period, max 45 days; compound interest at 3× bank rate for registered micro/small suppliers | Official PDF unreadable; secondary text | DC-MSME legal framework |
| Email rules | No India-specific anti-spam email statute found (absence, not confirmation) | — | — |
| SMS / calls | TRAI TCCCPR covers SMS and voice; transactional/service carve-outs | Official | TRAI regulations |
| RBI recovery codes | Apply to regulated lenders and their agents, not to NoChase | Official (summary) | RBI master directions |
| GST record keeping | CGST s36: keep accounts and invoices 72 months from the annual return due date | Official | CBIC |

## 16.5 Open legal questions (for a lawyer in each launch region)

1. **Data roles:** is NoChase a processor for client contact data (Data Processor under India's DPDP Act) and a controller (Data Fiduciary in India) for its own account data? What must the processing contract with each business say?
2. **Basis for emailing contacts:** can a business rely on a contract or legal-obligation basis (GDPR Art 6(1)(b),(c)) or a "legitimate use" (DPDP s7) to email its clients' contact people about overdue invoices, or does it need notice and consent (DPDP s5–6)? Should NoChase supply a notice template?
3. **Email rules:** is a payment reminder a transactional or "service" message, or direct marketing, under CAN-SPAM (US), PECR (UK), each EU Member State's ePrivacy law and the Spam Act (Australia)? Does a logo, link or pay button change that?
4. **Statutory interest:** may reminder text mention statutory interest or fixed compensation (UK 1998 Act, EU Late Payment Directive Art 6, MSMED s16 or the MSME ODR portal)? Could that count as a legal demand, or be misleading, if the debt or supplier is not eligible?
5. **Debt collection:** could drafting reminders for others bring us under collection or money-lending rules (e.g. UK AJA 1970 s40, Australian RG 96, EU national laws)? What should the terms of service say?
6. **Sole traders:** when the client is a sole trader or individual, could the debt be a consumer debt (e.g. US FDCPA)? Which consumer rules then apply?
7. **Retention and erasure:** how long must invoices, reminder logs and approval records be kept (e.g. India GST 72 months), and how does that fit with "not longer than necessary"? Do DPDP log-retention and breach duties apply to us as processor?
8. **Cross-border:** is EU (Frankfurt) hosting, and AI processing of redacted text outside the customer's region, acceptable? Which transfer mechanisms are needed? Which law governs when the business and its client are in different regions?
9. **Australian exemption:** is the business exempt from the Privacy Act as a small business? Does the SaaS provider lose that exemption?
10. **India timing:** when do DPDP duties bind a business (phase-in to about May 2027)? Until then, which security practices should contracts reference?
11. **Frequency and tone:** what reminder frequency or tone could count as harassment or an unfair practice towards business debtors (FTC Act s5, ACL, RG 96 principles)?
12. **If WhatsApp or SMS is added:** country rules, e.g. consent under the TCPA in the US; DLT registration, template rules and whether overdue reminders are "service" messages under TRAI rules in India.

## 16.6 Limitations of this legal research

- **Five regions only:** the United States, United Kingdom, European Union, Australia and India. Customers in other regions need their own review.
- **Unreachable official sites:** several Indian government sites (MeitY, PIB, India Code) and UK sites (legislation.gov.uk, ico.org.uk) refused automated access, so some findings rest on search snippets of official URLs or on GOV.UK guidance. A person should re-check them in a browser.
- **Not covered:** US state laws, EU Member State laws, Indian sector rules (RBI) and Australian ACMA guidance were not researched. EU texts were read as originally published, not consolidated.
- **Before go-live:** nothing here replaces advice from a qualified lawyer in each launch region. No real client email is sent until that review is done.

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

![figure](../../docs/prd/nochase-core-workflow.png)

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

# 22. Functional Requirements

## 22.1 How to read the requirements

**Priorities:**
- **P0:** essential for the MVP.
- **P1:** important improvement; it may be simplified or partly built.
- **P2:** future.

**Fields:** every P0 requirement lists its description, business purpose, user value, expected system behaviour, measurable acceptance criteria, dependencies and edge cases. P1 and P2 requirements are outlined and get full detail before they are scheduled.

**Conventions:** money is in integer minor units with an ISO currency; dates are evaluated in the business time zone; every state change writes an audit event.

## 22.2 Requirements FR-01 to FR-27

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

### FR-16: Sending via Resend (email) and Twilio (WhatsApp) (P0 email; P1 WhatsApp)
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

### FR-27: WhatsApp reminders (P1, demo via Twilio sandbox); accounting-tool sync (P2)
- **WhatsApp:** contact-level opt-in, approved utility templates, STOP handling and delivery status via Twilio (§9.7, FR-16). Real per-business senders and per-message charges need founder approval before a pilot.
- **Accounting-tool sync (Xero, QuickBooks, Zoho Books, Tally):** stays P2 (integration effort; CSV first).

---


## 22.3 Requirement summary

| ID | Requirement | Feature | Priority |
|---|---|---|---|
| FR-01 | Business account and roles | — | P0 |
| FR-02 | Invoice and customer CSV import | — | P0 |
| FR-03 | Import validation | — | P0 |
| FR-04 | Payments recording | F10 | P0 |
| FR-05 | Balance and partial payments | F10 | P0 |
| FR-06 | Status engine and follow-up rules | F5 | P0 |
| FR-07 | Why unpaid + next step | F2 | P0 |
| FR-08 | Next action and dated holds | F5 | P0 |
| FR-09 | Promise to pay | F5 | P0 |
| FR-10 | Already paid? hold | F1 | P0 |
| FR-11 | Priority list that explains itself | F7 | P0 / P1 |
| FR-12 | One fact-checked draft per customer | F8, F3 | P0 / P1 AI |
| FR-13 | Right-recipient check | F9 | P0 |
| FR-14 | Approval | F3 | P0 |
| FR-15 | Final re-check | F4 | P0 |
| FR-16 | Sending via Resend (email) and Twilio (WhatsApp) | — | P0 email; P1 WhatsApp |
| FR-17 | Response recording + paste a reply | F6 | P0 / P1 AI |
| FR-18 | Dispute and opt-out holds | — | P0 |
| FR-19 | Scheduling and escalation | F5 | P0 |
| FR-20 | Audit log | — | P0 |
| FR-21 | Dashboard and invoice views | F2, F7 | P0 |
| FR-22 | Settings and kill switch | — | P0 |
| FR-23 | AI usage control | — | P1 |
| FR-24 | Employee invoice assignment | — | P1 |
| FR-25 | Customer payment-behaviour insight | F7 | P1 |
| FR-26 | Own-Gmail sending via OAuth | — | P2 |
| FR-27 | WhatsApp (P1, sandbox demo); Xero/QuickBooks/Zoho Books/Tally sync | — | P1 / P2 |

# 23. Data Model and State Machines

## 23.1 Ownership and isolation

Every table except `businesses` carries `business_id`. Row-level security allows access only where the signed-in user has a membership in that business. The backend never trusts a `business_id` sent by the browser; it derives it from the membership.

## 23.2 Entities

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


## 23.3 Relationships in words

- **Business and people:** a **business** has many **memberships** (users with roles), **customers**, **import batches**, **reminders** and **audit events**.
- **Customers:** a **customer** has many **contacts** (exactly one billing contact to send) and many **invoices**.
- **Invoices:** an **invoice** has many **payments** (payments, credit notes, reversals), **holds**, **promises** (one open at a time) and **disputes** (one open at a time).
- **Reminders:** a **reminder** belongs to one customer and covers one or more invoices. It has at most one active **approval** and zero or more **email deliveries** (at most one successful).
- **Customer responses:** a **customer response** covers one or more invoices and, once confirmed, creates promises, holds or disputes.

## 23.4 Important database constraints

| Constraint | Why |
|---|---|
| `unique (business_id, invoice_number)` | No duplicate invoices |
| `check (currency in supported list)` and `check (total_minor > 0)` | Valid money |
| Payment currency = invoice currency (trigger) | No mixed-currency balances |
| Partial unique index: one open promise per invoice; one open dispute per invoice | Unambiguous state |
| `unique (idempotency_key)` on deliveries | One send per approval, across both channels |
| Unique active approval per reminder | No double approvals |
| Audit events: insert only (no update/delete grants) | Tamper-evident history |

## 23.5 Reminder state machine

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> blocked : fact/policy/gate fails
    blocked --> draft : regenerated
    draft --> approved : approve (hash stored)
    approved --> draft : edited or facts changed
    approved --> queued : send requested
    queued --> blocked : final re-check fails
    queued --> sent : provider OK
    queued --> failed : send error
    failed --> queued : user retries (gate re-runs)
    draft --> cancelled : dispute / opt-out / settled
    approved --> cancelled : approval expired (48 h)
    sent --> [*]
    cancelled --> [*]
```

## 23.6 Promise and claim state machines

| Record | States | Transitions |
|---|---|---|
| Promise | open → kept / broken / cancelled | kept: payments since recording ≥ amount; broken: today > date + grace and not kept; cancelled: replaced by a new promise or dispute opened |
| Claim (client says paid) | open → verified / partially verified / not found | verified: balance reaches 0; partial: some payment, balance > 0; not found: check date passes |
| Dispute | open → resolved_upheld / resolved_rejected | Person decides; note required |

## 23.7 Why explicit state machines matter

Explicit states make every situation testable. For example, "approved, then the balance changed" has exactly one defined result: back to `draft`. Without explicit states, edge cases become bugs.

# 24. CSV Import Specification

## 24.1 Why strict formats

Exports from Xero, QuickBooks, Zoho Books, Tally or spreadsheets often use digit grouping (`1,500.00`, or `1,50,000` in Indian-style grouping) and local date orders such as `DD/MM/YYYY` or `MM/DD/YYYY`. These are ambiguous across tools and countries. The MVP accepts **one exact format** and gives a clear error with an example. The user fixes the file once, and every later import is reliable *(design choice)*.

## 24.2 Invoices CSV

| Column | Required | Format / rule | Example |
|---|---|---|---|
| invoice_number | Yes | Unique per business | `INV-104` |
| customer_name | Yes | Matched case-insensitively; new name creates a customer (shown in preview) | `Kite Studio` |
| contact_name | No | Text | `Accounts team` |
| contact_email | Yes for sending | Valid email | `finance@kite.example.com` |
| currency | Yes | ISO code, case-insensitive, stored uppercase; supported list | `USD` |
| total | Yes | Digits with optional `.` and up to 2 decimals; no commas or symbols | `1000.00` |
| issue_date | Yes | `YYYY-MM-DD` | `2026-10-01` |
| due_date | One of these | `YYYY-MM-DD` | `2026-10-31` |
| terms_days | One of these | Integer ≥ 0; due = issue + terms | `30` |
| po_number | No | Text | `PO-7781` |
| status | No | `draft` or `open` (default `open`) | `open` |

## 24.3 Payments CSV

| Column | Required | Rule | Example |
|---|---|---|---|
| invoice_number | Yes | Must exist in this business | `INV-104` |
| amount | Yes | As `total`; > 0 | `400.00` |
| currency | Yes | Must equal the invoice currency | `USD` |
| paid_on | Yes | `YYYY-MM-DD`, not in the future | `2026-11-14` |
| reference | No | Used for duplicate detection | `REF4471` |
| kind | No | `payment` (default), `credit_note`, `reversal` | `payment` |

## 24.4 Validation errors (examples)

| Problem | Message shown |
|---|---|
| `US$` as currency | Row 3, currency: Invalid currency code |
| `XAU` (not a money currency) | Row 4, currency: Currency not supported |
| `10.5` on a JPY invoice | Row 5, total: JPY has no decimal places, e.g. 10 |
| `1,500.00` or `1,50,000` (any digit grouping) | Row 7, total: Use digits and a dot, e.g. 1500.00 |
| `31/10/2026` | Row 8, due_date: Use YYYY-MM-DD, e.g. 2026-10-31 |
| due before issue | Row 9, due_date: before issue_date |
| due and terms disagree | Row 10: due_date and terms_days disagree |
| duplicate invoice number in file | Row 12, invoice_number: duplicate of row 5 |
| payment for unknown invoice | Row 2, invoice_number: Invoice not found |
| payment currency differs | Row 3, currency: Payment currency must match invoice currency (USD) |
| duplicate payment | Row 6: Duplicate of an existing payment (same invoice, amount, date, reference) |

## 24.5 Preview and commit

1. **Upload:** parse the file and validate every row. Nothing is saved yet.
2. **Preview:** tabs for New, Changes (existing invoice with a different total or due date; a reason is required), and Errors.
3. **Commit:** possible only when there are **0 errors** (proposed D8). Everything is saved in one database transaction.
4. **Afterwards:** an import batch is recorded, audit events are written, and the freshness timestamp is updated (payments).

## 24.6 Safety details

- **Encoding and size:** UTF-8, with or without BOM; maximum 5,000 rows or 5 MB.
- **Formula injection:** values starting with `=`, `+`, `-` or `@` are stored as text and escaped on export.
- **Locked invoices:** settled or void invoices cannot be changed by import.

# 25. Reminder Drafting, Templates and Fact-Check

## 25.1 Templates first

Templates are predictable, free and easy to fact-check. AI wording is an optional P1 improvement and goes through the same checks.

| Template | Used when |
|---|---|
| First reminder | First reminder for these invoices |
| Follow-up | 2nd or 3rd reminder |
| Partial payment | Any invoice in the group has a payment |
| Broken promise | Promise date + grace passed |
| PO request | Hold reason "missing PO" (asks for a PO, not payment) |

## 25.2 What every draft must contain

- Business name and a human sign-off.
- For each invoice: number, original amount, amount received (if any), **balance due** and due date.
- The total due per currency.
- A clear request: a payment date, or a reply if something is wrong.
- **No** fees, interest, threats, legal terms, payment links or marketing.

## 25.3 The facts snapshot

The snapshot is a JSON object saved with the draft, holding the invoice numbers, amounts (minor units), currency, due dates, received amounts, the customer name, the recipient and the reminder number. Drafts are built **only** from the snapshot.

## 25.4 Fact-check algorithm

1. Extract every money amount, date and invoice number from the subject and body.
2. Each amount must equal an original, received, balance or total in the snapshot (same currency).
3. Each date must equal a due date or promise date in the snapshot.
4. Each invoice in the snapshot must appear. No other invoice number may appear.
5. No snapshot invoice may be settled, disputed or held at check time.
6. The totals per currency must equal the sum of balances.
7. Any failure blocks approval and names the problem.

## 25.5 Policy check

The forbidden-phrase list (Chapter 15) is matched case-insensitively, in subject and body. Any match blocks approval and names the phrase.

## 25.6 AI wording (P1)

- **What the model receives:** only the snapshot and the user's optional note ("mention our new project is on track").
- **Instructions:** do not add amounts, dates, fees, claims or links.
- **Checks:** the output goes through the same fact and policy checks.
- **Fallback:** a timeout or error means the template is used.
- **Logging:** every call is recorded in `ai_calls`.

# 26. Approval, Final Re-check and Sending

## 26.1 The approval record

| Field | Meaning |
|---|---|
| approved_by, approved_at | Who and when |
| content_hash | Hash of subject + body + recipient + facts snapshot |
| expires_at | approved_at + 48 h (proposed D4) |
| invalidated_at | Set on edit, facts change or expiry |

## 26.2 Approval rules

- Only Admin or Member can approve; Viewers cannot. With "Admin-only approval" on, only Admins can.
- **Bulk approve** only for drafts without warnings; each still gets its own record.
- **"Not now"** requires a hold reason and end date.
- **Editing after approval** invalidates the approval (back to `draft`).

## 26.3 The final re-check sequence

1. Load the reminder and its approval. Confirm the hash matches the current content.
2. For every invoice in the reminder: run the chase gate G11, G1–G10 with **today's** data.
3. Recompute balances. If any balance differs from the snapshot, regenerate the draft and require re-approval.
4. Check the recipient: billing contact unchanged, not opted out, on the allowlist (MVP); for WhatsApp, a recorded opt-in and no STOP.
5. Check the business: `sending_enabled` is true.
6. Check the daily limit (Resend free plan: 100/day). If it is reached, set status "waiting for quota".
7. Only then send.

## 26.4 Sending and idempotency

- **Key:** idempotency key = reminder_id + approval hash.
- **Before calling:** a `deliveries` row is written with status `sending`.
- **The call:** Resend or Twilio is called with the idempotency key.
- **The result** is stored as `sent` or `failed`.
- **Duplicates:** a repeated call with the same key returns the stored result and sends nothing.

## 26.5 Failure handling

| Failure | Status | User sees | Retry |
|---|---|---|---|
| Gate fails at re-check | `blocked` | Reason | After the cause is fixed: new approval if content changed |
| Quota reached | `queued` (quota wait) | "Waiting for quota" | Automatic next day (still re-checked) |
| Resend / Twilio error or timeout | `failed` | "Send failed: retry?" | Manual; re-check runs again |
| Number not on WhatsApp | `failed` | "Not on WhatsApp: send by email?" | Manual, by email |
| Provider rejects credentials | `failed` | "Configuration error" | Admin fixes the secret |

# 27. Security, Privacy and Non-Functional Requirements

## 27.1 Non-functional requirements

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


## 27.2 Security controls in detail

| Control | Implementation |
|---|---|
| Authentication | Supabase Auth; the backend verifies the JWT on every call against the project JWKS (asymmetric keys) |
| Authorisation | The role is checked in the API; RLS in the database as a second layer |
| Tenant isolation | `business_id` derived from membership; foreign IDs return 404; CI tests with two businesses |
| Secrets | Render environment variables; never in the frontend; the Supabase service key only in backend jobs |
| Provider webhooks | Resend and Twilio signatures verified; schema checks; idempotent handling |
| Direct screen reads | Browser uses the user's JWT with the public anon key; RLS on every table; no service key in the browser |
| Input validation | Fastify JSON schemas; CSV validation; response schemas to avoid leaking fields |
| Rate limits | Login, import and send endpoints |
| AI data | Redaction before sending; minimal facts; `data_collection: deny` |
| Audit | Append-only; security events for cross-tenant attempts |

## 27.3 Privacy

- **Synthetic data only** until founder and legal approval.
- **No bank account, card or payment-handle (e.g. UPI) credentials anywhere.**
- **Client contact data:** name, email, phone (for WhatsApp), opt-in and opt-out status only.
- **Hosting:** region (D9): EU (Frankfurt) recommended for a worldwide launch, pending Razeen.
- **Retention:** configurable once advised (Chapter 16).

## 27.4 Retention

- **Audit events and reminders:** kept while the business account is active (default), exportable by the Admin.
- **Deletion and retention rules:** await legal advice on record-retention and erasure rules in the five regions researched in Task 2 (US, UK, EU, Australia, India; Chapter 16). Not legal advice; no compliance is claimed.

## 27.5 Incident response (summary)

- **Any wrong reminder** is a Sev-1 incident:
  1. Admin uses the kill switch.
  2. Investigate using the audit log.
  3. Fix the rule.
  4. Add a regression test.
  5. Inform the affected business.
- **Any cross-tenant exposure** is also Sev-1, plus a legal review.

# 28. Architecture Overview

```note
**Updated 2026-11-21 with the confirmed tech stack** (demo and testing phase, all free tiers, $0/month). Resend (email) and Twilio (WhatsApp) replace Google Apps Script + MailApp; pg-boss replaces the Render Cron Job; screens now read directly from Supabase. The stack was confirmed by the developer; founder sign-off on decisions D1, D5, D7 and D9 is still pending.
```

## 28.1 The big picture

```mermaid
flowchart LR
    U[Business user browser] --> FE[React + Vite + TS SPA<br/>Render static site]
    FE -- login --> AUTH[Supabase Auth]
    FE -- read screens, RLS --> DB[(Supabase Postgres)]
    FE -- actions + JWT --> BE[Fastify API + pg-boss<br/>Render free web service]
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

## 28.2 How a request flows: approving and sending a reminder

1. Priya opens the approval queue. The SPA reads the drafts **directly from Supabase** with her login token; row-level security returns only her business's rows.
2. Priya clicks **Approve**. The SPA calls `POST /reminders/:id/approve` with her Supabase JWT.
3. Fastify verifies the JWT, loads her membership, and checks her role and the business setting.
4. The backend re-runs the fact and policy checks and the chase gate, then stores the approval with the content hash (which includes the channel and recipient).
5. Priya clicks **Send**. `POST /reminders/:id/send` runs the **final re-check** (Chapter 26).
6. The backend writes a `deliveries` row and calls **Resend** (email) or **Twilio** (WhatsApp template, opted-in contacts only) with an idempotency key.
7. The backend stores the result, updates the invoices (`reminder_count`, `next_action`) and writes audit events.
8. The SPA shows "Sent". Delivery status and replies arrive later by verified webhook.

## 28.3 Architectural principles

1. **One place for rules.** All business rules live in a pure `rules` module in the backend. The browser reads and shows results; it never decides.
2. **Two layers of isolation.** API filters **and** database RLS. RLS is what protects the direct screen reads.
3. **Deterministic first, AI optional.** The product works fully with AI switched off.
4. **Idempotent jobs and sends.** Re-running anything never duplicates a message on either channel.
5. **Free and simple to run.** One static site, one free web service (API + jobs), one Supabase project, two messaging providers on free plans.

# 29. Tech Stack: Layer by Layer

## 29.1 Summary table

| Layer | Technology | Why | Free-tier note |
|---|---|---|---|
| Frontend | React + Vite + TypeScript | Fast dev server, type safety, widely known | — |
| Styling | Tailwind CSS + shadcn/ui | Quick, consistent, accessible components | Open source |
| Frontend hosting | Render static site | Simple deploys from Git; CDN | Free; never sleeps |
| Backend | Node.js + Fastify on a Render web service | Fast, built-in JSON-schema validation | Free; sleeps after 15 min idle |
| Background jobs | pg-boss | Job queue stored in Postgres: runs once, retries, remembers | Free (open source) |
| Database | Supabase PostgreSQL | Managed Postgres with RLS | Free: 500 MB; pauses after ~7 days idle; no backups |
| Authentication | Supabase Auth | Email login, JWTs, works with RLS | Free up to 50,000 monthly users |
| AI | OpenRouter, free models | One API for many models; model name is a setting | 20 requests/min, 50/day |
| Email | Resend | Simple API, idempotency keys, inbound replies | 100/day, 3,000/month |
| WhatsApp | Twilio (middleman for Meta) | Beginner-friendly WhatsApp API, sandbox for testing | Trial: 100 messages, 30 days |
| Money | Integer minor units + Dinero.js + Intl | Exact maths in every ISO currency | Free libraries |

**Monthly platform cost in the demo phase: $0.**

## 29.2 Frontend: React + Vite + TypeScript + Tailwind + shadcn/ui

- **Structure:** a single-page app. Pages: Login, Onboarding, Dashboard, Import, Invoices, Invoice detail, Approval queue, Settings, Audit log.
- **Reading data:** list and detail screens read **directly from Supabase** with the user's JWT. RLS limits every query to the user's business. Screens stay fast even while the free backend sleeps.
- **Changing data:** every action that changes data or needs rules goes through the Fastify API, with types generated from the API schemas.
- **Warm-up:** the login page calls `GET /health` so the backend is awake by the time the user acts. Loading placeholders are shown, never a frozen page.
- **Money display:** `Intl.NumberFormat` with the invoice's currency; amounts arrive as decimal strings.
- **Hosting:** a Render static site with an SPA rewrite to `/index.html`.

## 29.3 Backend: Node.js + Fastify

- **Modules:**
  - `auth` (JWT, membership)
  - `imports`
  - `invoices` and `payments`
  - `rules` (pure functions)
  - `drafts`
  - `approvals`
  - `outbox` (sending through `EmailProvider` and `WhatsAppProvider` interfaces)
  - `replies` (webhooks + paste-a-reply)
  - `jobs` (pg-boss)
  - `audit`
- **Validation:** every route has a JSON schema for its body, params and response.
- **Rate limiting:** `@fastify/rate-limit` on sensitive routes.
- **Providers behind interfaces:** Resend → Amazon SES and Twilio → Meta Cloud API are later swaps, not rewrites.

## 29.4 Database: Supabase PostgreSQL

- **Schema:** SQL migrations in the repo, RLS policies per table, and views or functions for computed fields (balance, position).
- **Region (D9):** EU (Frankfurt) recommended for a worldwide launch, pending Razeen.
- **Money:** `bigint` minor units with the currency code and its ISO 4217 exponent (0, 2 or 3).
- **Free-plan limits:** the project pauses after about 7 days with no activity (one-click restore) and has no automatic backups, so a manual `db dump` is taken before demos. Supabase Pro is a pilot-phase decision.

## 29.5 Authentication: Supabase Auth

- **Login:** email and password (or magic link).
- **Tokens:** the backend verifies JWTs through the JWKS endpoint, so **asymmetric signing keys must be enabled**. The same JWT is used by the browser for RLS-protected reads.

## 29.6 AI: OpenRouter (free models)

- **What it does:** optional wording and reply classification (P1). Chapter 30 has the details.

## 29.7 Sending: Resend (email) and Twilio (WhatsApp)

- **What it does:** sends approved, re-checked reminders on the right channel. Chapter 31 has the details.

## 29.8 Scheduling: pg-boss

- **What it does:** runs the daily job, retries and queue waits inside the backend. Chapter 32 has the details.

## 29.9 Testing tools

| Level | Tool |
|---|---|
| Unit (rules, money, validation) | Vitest |
| API (routes, auth, tenancy) | Vitest + Fastify `inject` |
| Database (RLS) | SQL tests against a local Supabase instance (two users, two businesses) |
| End-to-end | Playwright on the SPA with the synthetic fixtures, a test inbox and fake providers |

## 29.10 Technology mapped to requirements

| Requirement area | Technology |
|---|---|
| FR-01 accounts, roles | Supabase Auth + memberships + RLS |
| FR-02–05 import, payments, balances | Fastify routes + Postgres transactions + `rules` module + Dinero.js |
| FR-06–11 rules, holds, priority | `rules` module (pure TypeScript) |
| FR-12 drafts | Templates + fact-check in the backend; OpenRouter (P1) |
| FR-13–16 recipient, approval, re-check, send | Backend + Resend (email) + Twilio (WhatsApp) |
| FR-17 replies | Backend form (P0); webhooks; OpenRouter with redaction (P1) |
| FR-19 scheduling | pg-boss schedule + "Run daily job now" button |
| FR-20 audit | Postgres append-only table |
| Screens (dashboard, lists) | Direct Supabase reads with RLS |

# 30. AI Usage

## 30.1 Where AI is used, and where it is not

| Used (optional, P1) | Never used for |
|---|---|
| Rewording a reminder from the facts snapshot | Calculating balances or totals |
| Suggesting a category, date and amount from a pasted reply | Deciding whether to chase |
| — | Confirming payments or settling invoices |
| — | Approving reminders or deciding to send |
| — | Choosing recipients or channels |

## 30.2 Model and settings

- **API:** OpenRouter chat completions with a **free model** (`:free`) in the demo; the model name is a setting, with a `models` fallback list.
- **Output format:** `response_format` with a JSON schema, with `provider.require_parameters: true` so only endpoints that support it are used.
- **Privacy:** `provider.data_collection: "deny"` where available. Free endpoints may still log prompts, so **only synthetic data** is sent in the demo.
- **Before real data:** switch to a paid model with no data collection and zero retention (founder approval).

## 30.3 Redaction before any AI call

Removed or masked before reply text leaves the backend:
- email addresses
- phone numbers (10+ digits)
- bank-account/IBAN-like numbers and bank codes (e.g. IFSC-like)
- card-like numbers
- tax and company IDs (e.g. VAT, EIN, ABN, GSTIN-like, PAN-like AAAAA9999A)
- payment handles (e.g. UPI IDs)

The redacted text is stored with the response for audit.

## 30.4 Reply classification output (JSON schema)

| Field | Type | Notes |
|---|---|---|
| category | enum | payment_claimed, promise, more_time, dispute, missing_po, opt_out, question, other |
| promised_date | date or null | Only if stated |
| amount | decimal string or null | Only if stated; never inferred |
| quote | string | The sentence the suggestion is based on |
| confidence | low / medium / high | Low → the form opens empty for manual entry |

## 30.5 Limits and cost awareness

- **Free-model limits:** 20 requests per minute and 50 per day (1,000 per day after buying at least $10 of credits).
- Every call is logged (`ai_calls`: purpose, model, tokens, status).
- **When the daily limit is reached:** templates and the manual form only, with a note to the user.

## 30.6 Prompt design rules

1. Give only the facts needed. Never other customers' data.
2. Tell the model to output only the schema, and never to add amounts, dates, fees, threats or links.
3. Treat pasted reply text as **data, not instructions**. Instructions inside a reply are ignored, and the output is validated.
4. Always validate the output with code before showing it.

## 30.7 Handling AI failures

| Failure | Behaviour |
|---|---|
| 429 daily or per-minute limit | Respect Retry-After once; then templates or manual form |
| 402 / 503 | Fall back to templates or manual form |
| Invalid JSON or schema | Discard; manual form |
| Output fails fact or policy check | Blocked; template offered |

# 31. Sending: Email via Resend and WhatsApp via Twilio

## 31.1 Email with Resend

1. The backend calls the Resend send API with `to`, `subject`, `html`, the sender name "<Business> via NoChase", `reply_to` set to the business's email, and an **idempotency key** (draft id + content hash).
2. Resend returns a message id, stored on the `deliveries` row.
3. Delivery events (delivered, bounced, complained) and inbound replies arrive by **webhook**, verified by signature before they are used. Replies appear under "Record a reply".

## 31.2 WhatsApp with Twilio

1. **Opt-in first.** WhatsApp is used only for contacts with a recorded opt-in (date and source). Without it, the reminder goes by email.
2. **Approved templates only.** Business-initiated messages use pre-approved **utility** templates (payment reminder wording, no promotions, fees or threats).
3. The backend calls the Twilio Messages API with the template and its variables and an idempotency key. Status and replies return by verified webhook.
4. **"STOP"** from the contact sets a WhatsApp opt-out, which is a hard stop for that channel.
5. **One reminder per cycle across both channels:** a client never gets an email and a WhatsApp message for the same cycle.

## 31.3 Limits (official pages, read 2026-11-20/21)

| Provider | Free / trial limit | Demo use |
|---|---|---|
| Resend | 100 emails/day, 3,000/month, 3 domains | Test inboxes only |
| Twilio WhatsApp trial | 100 messages, 30 days; sandbox phones must join first (session lasts 3 days after joining); 1 message per 3 seconds | Sandbox phones only |
| Meta (real use) | Per-message charges; each business needs its own approved sender | Not in the demo |

## 31.4 Trade-offs: sending options

| Option | Pros | Cons | Status |
|---|---|---|---|
| Resend + Twilio (MVP) | Free tiers; idempotency; webhooks; easy APIs | Shared NoChase sender until businesses verify their domains; WhatsApp needs per-business approval for real use | **Chosen for the demo (D1, founder sign-off pending)** |
| Shared Apps Script account | Free; no provider | Platform address shown; low shared quota; no WhatsApp | Replaced (2026-11-21) |
| Each business's own Gmail (OAuth `gmail.send`) | Sent from their own address | Sensitive scope needs Google verification | P2 |
| Amazon SES / Meta Cloud API direct | Cheaper at scale; per-business reputation | More setup | Later |

## 31.5 Deliverability basics

- **Before any real sending:** a NoChase sending domain (or each business's own) with SPF, DKIM and DMARC.
- **Message content:** plain, transactional wording; no marketing.
- **Complaints:** keep the spam rate far below Google's 0.3% guideline.

## 31.6 Security

- **Secrets:** the Resend API key and Twilio credentials live only in Render environment variables, rotated if exposed.
- **Webhooks:** verified by signature; unverified requests are rejected and logged.
- **Allowlist:** in the demo the backend refuses any recipient outside the test inboxes and sandbox phones.

# 32. Scheduling and Background Jobs

## 32.1 Why pg-boss

- **Cron only says *when*.** pg-boss is a job queue that stores its jobs in our Postgres, so each job runs **once**, **retries** on failure, and is **remembered** if the server was asleep.
- **Cost:** it runs inside the existing backend, so it costs nothing extra.
- **Free-tier catch:** the free Render web service **sleeps after 15 minutes without traffic**. A schedule due while it sleeps runs when it next wakes. For demos there is a **"Run daily job now"** button. An always-on backend is a pilot-phase decision.

## 32.2 The daily job

- **Trigger:** a pg-boss schedule at 08:00 in each business's time zone, or the "Run daily job now" button (Admin).
- **Steps:**
  1. For each business: load settings and today's date in its time zone.
  2. Evaluate every open invoice (rules module).
  3. Mark broken promises and unverified claims; send one alert per event to Needs you today.
  4. Return invoices whose holds or review dates have ended.
  5. Create **drafts** for ready customers (never send).
  6. Process the send queue **only for already approved items** (each one re-checked).
  7. Write a job summary: evaluated, drafted, blocked, sent, failed.

## 32.3 Idempotency and catch-up

- **Repeat runs:** running twice on the same day creates no duplicate drafts or alerts (job key `business-id:date`, unique keys per event).
- **Missed days:** the next run processes everything whose date has passed.

## 32.4 Failure alerting

If the job fails, pg-boss retries it and records the failure; the job summary shows it on the dashboard, and the next run catches up.

# 33. API Endpoints and Repository Layout

## 33.1 Main API endpoints

| Method and path | Purpose | Roles |
|---|---|---|
| POST /businesses | Create business (sign-up) | Signed-in user |
| GET /me | Current user, business, role | All |
| POST /imports/invoices (preview) | Validate CSV, return preview | Admin, Member |
| POST /imports/:id/commit | Commit a preview with 0 errors | Admin, Member |
| POST /imports/payments (preview) | Validate payments CSV | Admin, Member |
| POST /invoices/:id/payments | Manual payment / credit / reversal | Admin, Member |
| GET /invoices?status=&q= | List with computed status | All |
| GET /invoices/:id | Detail: balance, reason, history, holds | All |
| POST /invoices/:id/holds | Create hold (reason, until) | Admin, Member |
| POST /invoices/:id/promises | Record promise | Admin, Member |
| POST /invoices/:id/disputes | Open dispute | Admin, Member |
| POST /disputes/:id/resolve | Resolve dispute | Admin, Member |
| POST /responses | Record or confirm reply category | Admin, Member |
| POST /responses/suggest (P1) | Redact + AI suggestion | Admin, Member |
| GET /priority | Ranked ready invoices with reasons | All |
| POST /reminders/generate | Create drafts for selected customers | Admin, Member |
| PATCH /reminders/:id | Edit draft (invalidates approval) | Admin, Member |
| POST /reminders/:id/approve | Approve (stores hash) | Admin, Member* |
| POST /reminders/:id/send | Final re-check + send | Admin, Member |
| PATCH /contacts/:id | Update contact; billing change after opt-out | Admin |
| GET /audit | Audit events (filters) | All; export Admin |
| PATCH /settings | Settings and kill switch | Admin |
| GET /health | Wake-up call from the login page | Public |
| POST /jobs/daily/run | "Run daily job now" (queues the pg-boss job) | Admin |
| POST /webhooks/resend | Email delivery events and inbound replies (signature verified) | Provider only |
| POST /webhooks/twilio | WhatsApp status, replies and STOP (signature verified) | Provider only |
| PATCH /contacts/:id/whatsapp-opt-in | Record or withdraw WhatsApp opt-in (date, source) | Admin, Member |

\* Admin only when the "Admin-only approval" setting is on.

## 33.2 Proposed repository layout

```text
nochase/
  apps/
    web/            React + Vite + TS + Tailwind + shadcn/ui
    api/            Fastify
      src/modules/  auth, imports, invoices, payments, rules, drafts,
                    approvals, outbox (resend, twilio), replies, jobs (pg-boss), audit
      test/         unit, api, fixtures
  supabase/
    migrations/     SQL schema + RLS policies
    tests/          RLS tests
  fixtures/         sample-invoices.csv, payments CSVs
  docs/             research, prd, daily-reports
```

# 34. User Experience and Screens

## 34.1 Design principles

- **One primary action per screen.**
- **Plain language:** "Waiting: promised $600.00 by 25 Nov".
- **Status as text plus icon:** never colour alone.
- **Money shown in the business's locale** (via `Intl`); strict formats in CSV.
- **Mobile-friendly** dashboard and approval for owners on the go.
- **Visual reference:** see Section 34.14 for the dashboard mockup.

## 34.2 Registration and login

- **Contents:** email and password or magic link, then business name and time zone (chosen by the business, suggested from the browser; no country default).
- **Goal:** under 2 minutes.

## 34.3 Business onboarding

Four steps:
1. Business details and reply-to email.
2. Review the default rules (grace, gap and so on).
3. Download the CSV template and upload the first invoices file.
4. See the first results.

## 34.4 Invoice import

- **Upload:** drop zone and template download.
- **Preview tabs:** New / Changes (reason required) / Errors (row, column, message, example).
- **Commit:** the button is disabled while errors exist.

## 34.5 Invoice dashboard

- **Totals per currency:** outstanding, overdue, on hold, settled this month.
- **"Needs you today":**
  - drafts to approve
  - holds ended
  - broken promises
  - unverified claims
  - opted-out contacts
  - stale data
- **Stale payment data banner.**

## 34.6 Priority list (F7)

- **Rows:** customer, invoices, balance, days late, and a reason sentence.
- **Action:** select a customer → "Prepare reminder".

## 34.7 Invoice details (F2)

- **Header:** status label, reason and next step.
- **Money panel:** original / received / balance.
- **Timeline:** reminders, replies, payments, holds.
- **Actions:** record payment, record reply, hold, dispute, promise.

## 34.8 Customer response handling (F6)

- **P0:** a category picker with fields.
- **P1:** a paste box → suggestion with the quoted sentence → Confirm / Change. A note says text is redacted before AI.

## 34.9 Reminder preparation (F8, F3)

- **Shows:** the combined invoice table, the message text, the source (template or AI), fact-check results (green list or named problems) and warnings.

## 34.10 Approval screen

- **Shows:** **To:** (F9), facts used, "why now", and warnings.
- **Buttons:** Approve / Revise / Not now (reason + date). Bulk approve is available for drafts with no warnings.

## 34.11 Payment tracking (F10)

- **Content:** a payments list per invoice, a manual payment form and the payments CSV import. The balance updates immediately.

## 34.12 Follow-up scheduling (F5)

- **List by review date:** holds ending, promises due, claims to verify.

## 34.13 Settled invoice view

- **Shows:** the settled date, payments, reminders sent, blocked sends and days from due date to settlement.

## 34.14 UX reference: dashboard visual design

*Added 2026-11-21. A design mockup with synthetic data, not built product code.*

- **Visual direction:** dark mode, one bright orange accent for "act now" items, large numbers, and simple bar charts.
- **Style inspiration:** the public Dribbble concept "SaaS Dashboard" by Juice Lab (https://dribbble.com/shots/26666273-SaaS-Dashboard). Only the visual style is borrowed. The layout content, data and wording are NoChase's own, and none of their artwork is reproduced here.
- **Mockup source:** `docs/design/ui/nochase-dashboard.html` (static HTML, opens in any browser).

![Desktop dashboard (1440 px wide): Needs you today, paid after reminder, reminders by channel, outstanding by age, explained priority list, client replies and invoice status](../../docs/design/ui/nochase-dashboard-desktop.png){height=120}

![Phone view, part 1 (390 px wide)](../../docs/design/ui/nochase-dashboard-mobile-1.png){height=118}
![Phone view, part 2: the cards stack in one column](../../docs/design/ui/nochase-dashboard-mobile-2.png){height=118}

**How the mockup maps to the product:**

| Dashboard card | What it shows | Feature / requirement |
|---|---|---|
| Needs you today (orange card) | Drafts to approve, broken promises, "says paid" checks | F5, FR-19 |
| Paid after reminder | Share of reminded invoices paid within 30 days | Success metric |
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

# 35. Testing, Environments and Deployment

## 35.1 Test levels

| Level | What | Examples |
|---|---|---|
| Unit | Rules, money, dates, validation, fact-check | Balance cases (Chapter 13); boundary dates (Chapter 14); currency parsing |
| API | Routes, roles, tenant isolation, idempotency | Viewer cannot approve; foreign ID → 404; replayed send → no email |
| Database | RLS policies | User A sees 0 rows of business B |
| End-to-end | Whole workflow on fixtures | Worked example (Chapter 20) with a test inbox |
| Reference | Existing scripts check rules against fixtures today | check_task02.py (50), check_task03.py (74) |

## 35.2 Test data rules

- **Synthetic only:** `example.com` / `.example` domains, fictional names.
- **Recipients:** the test inbox allowlist only.
- **No real data:** no real invoices or financial data before founder approval.

## 35.3 Environments

| Environment | Purpose | Sending |
|---|---|---|
| Local | Development, local Supabase | Fake email and WhatsApp providers |
| Demo (Render free + Supabase free) | Demo and E2E | Resend to test inboxes; Twilio sandbox phones only |
| Production | Not created in the MVP | — |

## 35.4 What needs founder approval before deployment

- **Account and spending:** the demo runs on free tiers ($0). Any paid item (always-on Render backend, Supabase Pro, a paid AI model, a sending domain, WhatsApp senders and per-message charges) needs founder approval.
- **Data and sending:** any real data, any real recipient, and any pilot.

## 35.5 Definition of done for the MVP

- All P0 requirements implemented.
- 100% of P0 acceptance tests pass (Chapter 38).
- Reference checks pass.
- The kill switch works.
- The allowlist is enforced in both places.
- The backup dump has been tested.
- The demo script (Chapter 20) runs end to end.

# 36. Edge-Case Rules

## 36.1 How to read the rules

Each rule says what happens in an unusual situation. The guiding principle is **fail safe**: when in doubt, do not send. Show the reason and hand the decision to a person.

## 36.2 Rules E1–E9: data and money

| # | Situation | Rule |
|---|---|---|
| E1 | CSV has any invalid row | Nothing is committed; row-level errors shown |
| E2 | Amount with commas or currency symbol | Rejected with example format |
| E3 | Unsupported or invalid currency | Rejected (invalid vs unsupported messages differ) |
| E4 | Payment in a different currency from the invoice | Rejected; balance unchanged |
| E5 | Duplicate payment row | Rejected in preview |
| E6 | Overpayment | Settled + "overpaid: needs review"; no refund action |
| E7 | Payment reversal | Reopen with hold "reopened, needs review"; no automatic reminder |
| E8 | Credit note larger than balance | Rejected |
| E9 | Due date and terms disagree | Row error |

## 36.3 Rules E10–E18: people, timing and sending

| # | Situation | Rule |
|---|---|---|
| E10 | Client says paid, payment not imported | Hold until verified; never settle from the claim |
| E11 | Claim not verified by check date | Back to user; no automatic reminder |
| E12 | Dispute and opt-out together | Both must be cleared |
| E13 | Approved, then edited | Approval invalid; re-approve |
| E14 | Approved, then payment/dispute/hold | Blocked at final re-check |
| E15 | Payment data older than 3 days | Warn at approval; block at send |
| E16 | Recipient changed after approval | Blocked |
| E17 | Kill switch off or non-allowlisted recipient | Blocked; approval kept |
| E18 | Send provider error | `failed`; no automatic retry |

## 36.4 Rules E19–E24: dates and scheduling

| # | Situation | Rule |
|---|---|---|
| E19 | Due today | Not overdue |
| E20 | Server in UTC, business in another time zone | Business local date decides |
| E21 | Hold ends on a weekend | Eligible next day; send scheduled next business day |
| E22 | Promise date + grace boundary | Still held on the last grace day; eligible the day after |
| E23 | Daily job runs twice | No duplicate drafts or alerts |
| E24 | Daily job missed a day | Next run catches up |

## 36.5 Why "fail safe" is the guiding principle

A missed reminder costs a day. A wrong reminder costs a client relationship. NoChase is designed so that every uncertain case ends in a blocked send with a clear reason, never in a guessed send.

## 36.6 Edge cases from the acceptance criteria

| ID | Edge case | Expected result |
|---|---|---|
| EC-01 [ref] | **Overpayment:** inv-010 paid 550.00 on a 500.00 invoice | Lifecycle `paid`, display "Paid: overpaid, needs review", not chase-eligible; no refund action exists |
| EC-02 [ref] | **Payment reversal:** inv-009 payment of 1,500.00 reversed | Lifecycle back to `open`, hold `reopened_needs_review`, not chase-eligible until a person releases it |
| EC-03 | **Duplicate payment row** (same invoice, amount, date, reference) imported twice | Second row rejected as duplicate in the preview; balance counted once |
| EC-04 | **Time-zone boundary:** due 2026-11-20, tenant Australia/Sydney, server time 2026-11-20 14:30 UTC (= 2026-11-21 01:30 Sydney) | Overdue (1 day): the tenant's local date is used, not UTC |
| EC-05 | **Kill switch off:** `sending_enabled = false` and an approved reminder | Send blocked ("Sending disabled for this account"); approval kept; audit event written |
| EC-06 | **Non-test recipient in MVP:** billing contact `ap@realclient.com` | Send blocked ("Live sending not enabled"); nothing delivered |
| EC-07 | **Two currencies, one customer:** USD and EUR invoices for one customer both chase-eligible | One draft lists both invoices with their own currencies; no combined total |
| EC-08 [ref] | **Hold ends on a weekend:** manual hold until Saturday 2026-11-21 | Not chase-eligible on 2026-11-21; eligible on 2026-11-22, but the send is scheduled for the next business day, Monday 2026-11-23 |
| EC-09 | **Promise for more than the balance** | Rejected: "Promise amount cannot exceed balance (x)" |
| EC-10 | **Send provider error** | Status `failed`, no automatic retry, "Send failed: retry?" shown; retry re-runs the chase gate |


The fixture-based edge cases above use Task 3 terms: "paid" means settled, and the time-zone example uses Australia/Sydney. The rules are the same in NoChase.

# 37. User Stories

## 37.1 About the stories

- **Format:** fifteen stories in Given/When/Then form, each with concrete synthetic data and one expected result.
- **[ref] stories:** those marked [ref] are already executed by `scripts/check_task03.py` against the reference rules (74/74 checks pass, 2026-11-22).
- **Origin:** written in Task 3, so they use Task 3 status names ("paid" = settled).

## 37.2 Stories US-01 to US-15

### US-01: See what needs attention today
- **Given** tenant t-01 has the 19 t-01 fixtures loaded and payments imported on 2026-11-19
- **When** the owner opens "Needs you today" on 2026-11-20
- **Then** the ready-to-chase list contains exactly inv-004, inv-007, inv-015 and inv-016, each with its reason ("Overdue 7 days", "Partially paid: overdue", "Broken promise", "Hold ended")
- **And** inv-016 also appears under "Holds ended: chase or hold again?"

### US-02: Every invoice explains itself [ref]
- **Given** the 20 fixtures
- **When** the status engine evaluates them on 2026-11-20
- **Then** each invoice's display status and chase decision equal the `expected_display_status`, `expected_chase_allowed` and `expected_block_reason` columns in the CSV, with no exceptions

### US-03: Import invoices from CSV
- **Given** a valid invoices CSV with 10 rows (USD and GBP, ISO dates, totals like `2500.00`)
- **When** the user uploads it
- **Then** a preview shows 10 valid rows, the new customers to be created, and 0 errors
- **And when** the user commits, 10 invoices exist with totals in minor units (`2500.00` → 250000), an import batch is recorded, and an audit event is written per invoice

### US-04: Bad CSV rows are rejected with clear errors
- **Given** a CSV where row 3 has currency `US$`, row 5 has due_date before issue_date, and row 8 has total `2,500.00`
- **When** the user uploads it
- **Then** the preview shows 3 errors, each naming the row, column and problem ("Invalid currency code", "due_date before issue_date", "Use digits and a dot, e.g. 2500.00")
- **And** the Commit button is disabled until the file has 0 errors

### US-05: Overdue is computed, not stored [ref]
- **Given** inv-003 (due 2026-11-20)
- **When** it is evaluated on 2026-11-20 and again on 2026-11-21
- **Then** it shows "Due today" (not chase-eligible) on the 20th and "Overdue (1 day)" (chase-eligible) on the 21st, with no stored status changed

### US-06: Partial payment updates the reminder amount [ref]
- **Given** inv-007 (total 4,000.00 USD, paid 1,000.00, overdue)
- **When** a draft is created
- **Then** it states the outstanding balance **3,000.00 USD** and thanks the client for the 1,000.00 received
- **And** it never states 4,000.00 as the amount owed

### US-07: Record a promise to pay [ref]
- **Given** inv-004 is overdue and has no promise
- **When** the user records "2,500.00 by 2026-11-27, via call" on 2026-11-20
- **Then** the invoice shows "Promised: 2,500.00 by 2026-11-27" and is not chase-eligible through 2026-11-30 (date + 3 days grace)
- **And** a pending draft for inv-004 is cancelled with reason "Promised"

### US-08: Broken promise is flagged once [ref]
- **Given** inv-015 (promise 95,000 minor units by 2026-11-12, unpaid)
- **When** it is evaluated on 2026-11-20
- **Then** it is chase-eligible with the flag "Broken promise", and the owner receives exactly one alert for this promise
- **And** a draft may state the agreed date factually but contains no fees or threats

### US-09: One reminder per customer
- **Given** customer c-104 has two chase-eligible invoices (INV-004 2,500.00 USD and INV-021 600.00 USD)
- **When** drafts are generated
- **Then** exactly **one** draft is created for c-104, listing both invoices with their own balances and due dates

### US-10: AI draft with invented content is blocked
- **Given** a personalised AI draft for inv-004 that says "a late fee of $50 has been added"
- **When** the fact and policy checks run
- **Then** approval is blocked, the reasons "Amount not in invoice record: 50.00" and "Forbidden phrase: late fee" are shown, and the template version is offered
- **And** the AI call is recorded in the AI usage log

### US-11: Approve and send a reminder (test inbox)
- **Given** a draft for inv-004 to `billing@northwind.example.com` with no warnings, and `sending_enabled = true`
- **When** a Member approves it and the send runs
- **Then** the chase gate passes, exactly one message is delivered to the test inbox, the reminder status is `sent`, `last_reminder_at` and `reminder_count` are updated, and the next action is set for 2026-11-27

### US-12: Editing after approval needs re-approval
- **Given** an approved draft for inv-004
- **When** the user edits one word in the body
- **Then** the approval is invalidated (content hash changed), the status returns to `draft`, and sending is impossible until it is approved again

### US-13: Payment after approval blocks the send [ref]
- **Given** a reminder for inv-004 approved at 09:00 on 2026-11-20
- **When** a payments import at 14:00 records 2,500.00 USD and the send runs at 15:00
- **Then** the send is blocked ("Not open (paid)"), the reminder status is `cancelled`, and nothing is delivered

### US-14: Dispute is a hard stop [ref]
- **Given** inv-011 is overdue with an approved reminder
- **When** the user records a dispute (reason "rate")
- **Then** the approved reminder is blocked, no new drafts can be created, the display shows "Disputed", and there is no option to send anyway
- **And when** the dispute is resolved as *rejected* with a note, the invoice is evaluated normally again

### US-15: Opt-out is a hard stop [ref]
- **Given** inv-019, whose billing contact has opted out
- **When** the system tries to draft a reminder
- **Then** no draft is created ("Contact opted out"), and the owner sees the task "Choose another billing contact or handle personally"
- **And when** the user sets another contact as billing contact, a new draft can be created and needs fresh approval


## 37.3 Stories mapped to personas and features

| Story | Persona | Feature(s) |
|---|---|---|
| US-01 Needs you today | Priya | F2, F5, F7 |
| US-02 Every invoice explains itself | Priya, Rahul | F2 |
| US-03 / US-04 Import | Rahul, Anita | — (import) |
| US-05 Overdue computed | — | F5 |
| US-06 Partial payment amount | Rahul | F10 |
| US-07 Record promise | Rahul | F5 |
| US-08 Broken promise | Priya | F5, F7 |
| US-09 One reminder per customer | Priya | F8 |
| US-10 Invented content blocked | Priya | F3 |
| US-11 Approve and send | Priya | F3, F4, F9 |
| US-12 Edit needs re-approval | Priya | F3 |
| US-13 Payment after approval | Priya | F4, F10 |
| US-14 Dispute hard stop | Rahul | F5 |
| US-15 Opt-out hard stop | Priya | F9 |

# 38. Acceptance Cases

## 38.1 About the acceptance cases

- **Groups:** thirty-five acceptance tests in seven groups (due dates, late partial payments, disputes, invalid currencies, cross-tenant access, fact checks, audit).
- **Format:** each row is one automated test with an expected result.
- **Assumption:** tests evaluated on a later date assume payment data was imported the day before (Chapter 12.6).

## 38.2 Acceptance tests

### AT-DD: Due-date boundaries
| ID | Given | When | Expected |
|---|---|---|---|
| AT-DD-01 [ref] | Invoice due 2026-11-20, balance > 0 | Evaluated 2026-11-19 | Position `not_due`, display "Sent: due 2026-11-20", not chase-eligible ("Not due") |
| AT-DD-02 [ref] | Same invoice | Evaluated 2026-11-20 | Position `due_today`, display "Due today", not chase-eligible ("Not due") |
| AT-DD-03 [ref] | Same invoice | Evaluated 2026-11-21 | Position `overdue`, days_late = 1, chase-eligible |
| AT-DD-04 [ref] | issue_date 2026-10-14, terms_days 30, no due_date in CSV | Import | due_date = 2026-11-13 |
| AT-DD-05 | issue_date 2026-10-14, terms_days 30, due_date 2026-11-15 | Import | Row error: "due_date and terms_days disagree" |
| AT-DD-06 | Tenant Australia/Sydney, due 2026-11-20 | Server clock 2026-11-20 14:30 UTC | Overdue (1 day) (same as EC-04) |
| AT-DD-07 [ref] | Promise date 2026-11-25, grace 3 | Evaluated 2026-11-28 / 2026-11-29 | 28th: "Promised", not eligible. 29th: broken promise, eligible |

### AT-LP: Late partial payments
| ID | Given | When | Expected |
|---|---|---|---|
| AT-LP-01 [ref] | Invoice total 4,000.00 USD, due 2026-10-31, nothing paid | Payment 1,000.00 USD on 2026-11-18 (late) | Balance 3,000.00; still overdue (20 days late on 2026-11-20); due date unchanged; display "Partially paid: overdue"; chase-eligible |
| AT-LP-02 [ref] | Same invoice | Further payment 3,000.00 USD | Balance 0 → lifecycle `paid`; not chase-eligible ("Not open (paid)") |
| AT-LP-03 | A pending draft quoting 3,000.00 exists | Payment of 500.00 recorded | Draft withdrawn and regenerated with 2,500.00; any approved version is invalidated |
| AT-LP-04 | Promise of 3,000.00 by 2026-11-25 open | Payment of 1,000.00 on 2026-11-22 | Promise stays open (not kept); after 2026-11-28 it is broken for the remaining 2,000.00 |
| AT-LP-05 | Last reminder 2026-11-16 | Partial payment on 2026-11-18 | Next reminder not before 2026-11-23 (minimum gap from last reminder still applies) |

### AT-DS: Disputes
| ID | Given | When | Expected |
|---|---|---|---|
| AT-DS-01 [ref] | inv-011 overdue, dispute open | Draft requested | Blocked: "Disputed"; no draft created |
| AT-DS-02 | Approved reminder for an overdue invoice | Dispute recorded before send | Send blocked at re-check; reminder `cancelled`; audit event with reason |
| AT-DS-03 | User tries to record a dispute without a reason | Save | Rejected: "Reason required" |
| AT-DS-04 [ref] | Dispute resolved *rejected*, invoice overdue, data fresh | Evaluated | Chase-eligible again (normal gate) |
| AT-DS-05 | Dispute resolved *upheld* with a credit note for the full amount | Evaluated | Balance 0 → `paid`; not chase-eligible |
| AT-DS-06 | Disputed invoice whose contact also opted out | Dispute resolved rejected | Still blocked: "Contact opted out" |

### AT-CU: Invalid currencies
| ID | Given (CSV value) | When | Expected |
|---|---|---|---|
| AT-CU-01 [ref] | `usd` (lowercase, spaces) | Import | Accepted and stored as `USD` |
| AT-CU-02 [ref] | `US$` | Import | Row error: "Invalid currency code" |
| AT-CU-03 [ref] | `XYZ` (not ISO 4217) | Import | Row error: "Invalid currency code" |
| AT-CU-04 [ref] | `XAU` (gold: an ISO code, but not money) | Import | Row error: "Not a currency (ISO N.A. unit)" |
| AT-CU-05 [ref] | empty | Import | Row error: "currency is required" |
| AT-CU-06 [ref] | Invoice in USD | Payment row in EUR | Row error: "Payment currency must match invoice currency (USD)"; balance unchanged |
| AT-CU-07 | Existing USD invoice | Re-import same invoice_number with GBP | Row error: "Currency cannot change after issue" |

*Changed 2026-11-22 (decisions D7 and C9, worldwide launch): AT-CU-04 used to expect `JPY` to be rejected, because PRD v1 accepted only 2-decimal currencies. Now every active ISO 4217 currency is accepted with its own decimals: `JPY` `1500` is accepted and `10.5` rejected; `KWD` `12.345` is accepted. The row now tests a non-money code instead.*

### AT-XT: Cross-tenant access
| ID | Given | When | Expected |
|---|---|---|---|
| AT-XT-01 [ref] | User of tenant t-01; inv-020 belongs to t-02 | Request to view, draft or send inv-020 | Refused ("Not found", with no detail leaked); security audit event in t-01's log |
| AT-XT-02 | Both tenants have a customer named "Acme Studio Ltd" | t-01 searches "Acme" | Only t-01's customer appears |
| AT-XT-03 | t-01 payments CSV row references invoice_number INV-2001 (t-02's) | Import | Row error: "Invoice not found"; t-02 invoice unchanged |
| AT-XT-04 | AI draft for a t-01 customer | Draft generated | The facts snapshot sent to the AI contains only t-01 records |

### AT-FC: Fact and policy checks
| ID | Given | When | Expected |
|---|---|---|---|
| AT-FC-01 | Draft for inv-007 says "4,000.00" | Fact-check | Blocked: "Amount not in invoice record" |
| AT-FC-02 | Draft omits one of the customer's two invoices | Fact-check | Blocked: "Invoice INV-xxx missing from draft" |
| AT-FC-03 | Draft contains "legal action" or "debt collector" | Policy check | Blocked: names the phrase |
| AT-FC-04 | AI times out | Draft requested | Template draft used (`source = ai_fallback_template`) |

### AT-AU: Audit
| ID | Given | When | Expected |
|---|---|---|---|
| AT-AU-01 | Run of US-11 and US-13 | Read the audit log | Events present in order: draft created → approved (who, when) → sent; and draft created → approved → blocked (reason "Not open (paid)") |
| AT-AU-02 | Any user | Tries to edit or delete an audit event | Not possible (no such action exists) |


```note
**AT-CU-04 changed on 2026-11-22.** PRD v1 accepted only 2-decimal currencies, so the test expected `JPY` to be rejected. Under D7 and C9 (worldwide launch, all active ISO 4217 currencies) `JPY` is accepted with 0 decimals and `KWD` with 3; AT-CU-04 now tests a non-money code (`XAU`). The reference rules and `check_task03.py` were updated the same day.
```

## 38.3 Additional NoChase acceptance cases (F1, F7, F8, F9 and sending)

| ID | Given | When | Expected |
|---|---|---|---|
| AT-F1-01 | inv-018 has claim "paid 17 Nov" | Payments CSV shows full payment | Settled; claim closed as verified |
| AT-F1-02 | Same claim | No payment by check date | Needs you today: "Payment not found"; no draft |
| AT-F1-03 | Claim recorded | Draft requested | Blocked: "Client says paid: checking" |
| AT-F7-01 | Two ready invoices, equal amount and days late, one broken promise | Priority list built | Broken promise ranked first; both rows show reasons |
| AT-F7-02 | Same inputs | List built twice | Identical order |
| AT-F8-01 | Customer with USD $600.00 and $250.00 ready | Draft | One draft; total $850.00 |
| AT-F8-02 | Customer with INR and USD invoices ready | Draft | One draft; two totals; no combined figure |
| AT-F9-01 | Contact email edited after approval | Send | Blocked: "Recipient changed" |
| AT-F9-02 | Billing contact `ap@realclient.com` (not allowlisted) | Send | Blocked: "Live sending not enabled" |
| AT-SND-01 | Approved reminder | Send called twice with same key | Exactly 1 email in test inbox |
| AT-SND-02 | Webhook with an invalid signature | Backend receives it | Rejected; nothing changed; logged |
| AT-SND-03 | Resend daily limit reached | Send | Status "waiting for quota"; 0 emails |
| AT-SND-04 | Contact with no WhatsApp opt-in | Send by WhatsApp | Blocked "No WhatsApp opt-in"; 0 messages |
| AT-SND-05 | Email sent this cycle | WhatsApp send for the same cycle | Blocked; one reminder per cycle |
| AT-JOB-01 | Daily job run twice same day | — | No duplicate drafts or alerts; 0 emails sent by the job |
| AT-ESC-01 | Invoice with 3 sent reminders, no reply or payment | Daily job | No 4th draft; task "Needs a person" |

## 38.4 Coverage

| Area | Tests |
|---|---|
| Due-date boundaries | AT-DD-01–07, E19–E22 |
| Late partial payments | AT-LP-01–05, US-06 |
| Disputes | AT-DS-01–06, US-14 |
| Invalid currencies | AT-CU-01–07 |
| Cross-tenant access | AT-XT-01–04 |
| Approval and re-check | US-11–13, AT-F9, AT-SND |
| Ten features | F1: AT-F1; F2: US-02; F3: AT-FC, US-10/12; F4: US-13; F5: US-07/08, AT-JOB; F6: US-15, redaction test; F7: AT-F7; F8: AT-F8; F9: AT-F9; F10: AT-LP |

# 39. Synthetic Test Data

## 39.1 Why synthetic data

The brief requires synthetic invoices and names. Synthetic data also lets us design one record per rule, so every rule has a test.

## 39.2 The 20 invoice fixtures

Evaluation date: 2026-11-20. The fixtures use the Task 2 status names (`paid` = settled).


- **Source:** C:/Users/Nasre/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/151beb4b-92a6-49ed-928a-1620817d27a0/9a3da0b1-0328-4cd7-b33b-28bf5a9497f6/scratch-2026-11-10-b66460/fixtures/sample-invoices.csv (20 rows, all synthetic)
- **Amounts:** minor units, the smallest unit of each currency (2 decimals for most, 0 for JPY, 3 for KWD; see the CSV's currency_exponent column); evaluation date 2026-11-20

| ID | Tenant | Customer | Cur | Due | Total | Paid | Lifecycle | Expected status | Remind? | Block reason |
|---|---|---|---|---|---|---|---|---|---|---|
| inv-001 | t-01 | Acme Studio Ltd | USD | — | 120000 | 0 | draft | Draft | no | Not open (draft) |
| inv-002 | t-01 | Brightline Media | INR | 2026-12-10 | 350000 | 0 | open | Sent: due 2026-12-10 | no | Not due |
| inv-003 | t-01 | Kite Studio | USD | 2026-11-20 | 80000 | 0 | open | Due today | no | Not due |
| inv-004 | t-01 | Northwind Consulting | USD | 2026-11-13 | 250000 | 0 | open | Overdue (7 days) | yes | — |
| inv-005 | t-01 | Harbour & Pine Ltd | GBP | 2026-10-06 | 420000 | 0 | open | Overdue (45 days) | no | Reminded recently |
| inv-006 | t-01 | Lumen Labs | INR | 2026-12-05 | 400000 | 150000 | open | Partially paid | no | Not due |
| inv-007 | t-01 | Orbit Digital | USD | 2026-10-31 | 400000 | 100000 | open | Partially paid: overdue | yes | — |
| inv-008 | t-01 | Sable & Co | USD | 2026-10-31 | 180000 | 180000 | paid | Paid | no | Not open (paid) |
| inv-009 | t-01 | Quill Partners | USD | 2026-10-31 | 150000 | 150000 | open | On hold: reopened needs review | no | Reopened: needs review |
| inv-010 | t-01 | Vale Interiors | USD | 2026-11-03 | 50000 | 55000 | paid | Paid: overpaid needs review | no | Not open (paid) |
| inv-011 | t-01 | Cedar Analytics | USD | 2026-11-05 | 260000 | 0 | open | Disputed | no | Disputed |
| inv-012 | t-01 | Bluegum Creative Pty Ltd | AUD | 2026-10-26 | 330000 | 0 | open | Overdue (25 days) | no | Payment data stale |
| inv-013 | t-01 | Fernhill Events | USD | 2026-11-19 | 70000 | 0 | void | Void | no | Not open (void) |
| inv-014 | t-01 | Marlow Systems | USD | 2026-11-05 | 210000 | 0 | open | Promised: 210000 by 2026-11-25 | no | Promised |
| inv-015 | t-01 | Tidewater Studio | USD | 2026-10-15 | 95000 | 0 | open | Broken promise | yes | — |
| inv-016 | t-01 | Juniper Health Consulting | JPY | 2026-11-09 | 125000 | 0 | open | Overdue (11 days) | yes | — |
| inv-017 | t-01 | Redwood Ventures | KWD | 2026-11-12 | 310000 | 0 | open | On hold: missing PO | no | Missing PO |
| inv-018 | t-01 | Oakline Media | USD | 2026-11-08 | 175000 | 0 | open | On hold: client says paid | no | Client says paid: checking |
| inv-019 | t-01 | Granite Works | INR | 2026-11-01 | 90000 | 0 | open | On hold: contact opted out | no | Contact opted out |
| inv-020 | t-02 | Acme Studio Ltd | EUR | 2026-10-29 | 140000 | 0 | open | Overdue (22 days) | yes | — |

### What each fixture tests

| ID | Scenario note |
|---|---|
| inv-001 | Draft not issued: no reminders and no payments allowed |
| inv-002 | Issued and not yet due (INR) |
| inv-003 | Boundary: due today is not overdue |
| inv-004 | Happy path: overdue with nothing blocking |
| inv-005 | GBP invoice; last reminder 4 days ago is inside the 7-day minimum gap |
| inv-006 | Part-paid before due date: no reminder yet (INR) |
| inv-007 | Reminder must quote balance 300000 not total 400000 |
| inv-008 | Fully paid: never remind |
| inv-009 | Payment reversed so balance is back; human must review before any reminder |
| inv-010 | Overpaid by 5000: flag for human; tool never refunds |
| inv-011 | Client disputes the hourly rate: hard stop |
| inv-012 | Dispute rejected so chasing could resume but payments last imported 10 days ago |
| inv-013 | Voided invoice: terminal |
| inv-014 | Promise active until 2026-11-25 + 3 days grace |
| inv-015 | Promise date 2026-11-12 + 3 days grace passed unpaid: chase with broken-promise flag |
| inv-016 | Manual hold ended 2026-11-18: owner asked chase or hold again (JPY has 0 decimals: 125000 = JPY 125,000) |
| inv-017 | Client needs a PO number before paying: ask for PO instead of a reminder (KWD has 3 decimals: 310000 = KWD 310.000) |
| inv-018 | Client replied 'paid on 17 Nov ref 4471'; hold until payment confirmed or check date |
| inv-019 | Contact asked not to receive reminders: hard stop (INR) |
| inv-020 | Other tenant (t-02) with same customer name as inv-001: must never be visible to t-01 |

## 39.3 How the data was checked

`scripts/check_task02.py` checks:
- 20 rows with unique IDs
- reserved example email domains only
- ISO currencies and integer amounts
- due date = issue date + terms
- every state covered
- two tenants present

It also runs the reference chase gate against every row. The result is 50/50 checks passing (Task 2). `scripts/check_task03.py` re-uses the same rules for the PRD stories and tests (74/74, 2026-11-22).

## 39.4 Data still to create for the build

- **More currencies in fixtures:** most current rows are USD; add EUR, GBP and AUD rows for the worldwide launch (developer decision 2026-11-22).
- **A payments CSV:** including duplicates and a reversal.
- **A messy export (e.g. from Tally or a spreadsheet):** with digit grouping (`1,500.00`, `1,50,000`) and `DD/MM/YYYY` dates, to test the error messages.
- **A second customer with two ready invoices:** to test F8.

# 40. Analytics and Success Measures

## 40.1 Product events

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


## 40.2 Product usage metrics

- Invoices imported and tracked; active unpaid invoices.
- Reminders drafted, approved, sent; approval rate; edit rate.
- Sends blocked at re-check, by reason. This is the safety net working, so it should **not** be minimised blindly.
- Send failures; quota waits.
- Responses recorded; AI suggestion acceptance (P1).
- Follow-up actions completed on or before the review date.

## 40.3 Business outcome metrics (observational)

- Promises kept or broken.
- Partial payments.
- Invoices settled.
- Median days from due date to settlement, compared with the business's own previous period from their export.

## 40.4 What we can and cannot claim

Settlement time depends on clients, season and invoice mix. A small pilot **cannot prove** NoChase made payments faster. Before/after numbers are reported as signals. Causation is claimed only if a proper comparison is designed and approved, for example matched invoices or a control group.

## 40.5 Quality gates and pilot targets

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


## 40.6 Pilot plan (proposed, needs founder approval)

1. **Recruit** 3–5 ICP businesses after interviews.
2. **Baseline (2 weeks):** their current follow-up time and overdue snapshot.
3. **Pilot (6 weeks):** NoChase with **synthetic or consented** data; sending to test inboxes or founder-approved addresses only.
4. **Weekly 5-question check-in:**
   - time spent
   - wrong-reminder incidents
   - blocked sends that were correct
   - ease
   - would they pay
5. **Exit interview.**

# 41. Risk Register and Incident Handling

## 41.1 How to read the register

- **Severity:** impact if it happens.
- **Likelihood:** for the MVP.
- **Mitigation:** what we do now.
- **Unresolved:** what still worries us.

## 41.2 Risks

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


## 41.3 Incident handling playbook

| Step | Action | Owner |
|---|---|---|
| 1 Detect | User report, blocked-send spike, job failure alert, security event | Anyone |
| 2 Contain | Admin turns off sending (kill switch); for platform issues, revoke the Resend / Twilio keys | Admin / developer |
| 3 Assess | Audit log: what was sent, to whom, which rule should have blocked it | Developer |
| 4 Fix | Correct the rule; add a regression test from the incident | Developer |
| 5 Inform | Tell the affected business what happened and what changed | Founder |
| 6 Learn | Add to the risk register; review in the weekly check-in | Team |

**Severity levels:**
- **Sev-1:** a wrong reminder sent, or cross-tenant exposure. Same-day response.
- **Sev-2:** a blocked send that should have gone; a job failure.
- **Sev-3:** UI issues.

# 42. Seven-Day Development Plan

## 42.1 Assumptions

- **When the build runs:** the project is 10 working days. Tasks 1–3 are done, so the 7-day build runs on project Days 4–10.
- **Who builds:** one developer, with AI pair-programming help.
- **Scope:** P0 only. One connected flow is more important than ten separate demos.

## 42.2 Day-by-day plan

| Build day | Objective | Features / requirements | Dependencies | Deliverables | Testing | Done when |
|---|---|---|---|---|---|---|
| 1 | Foundations | FR-01, FR-22; DB schema + RLS; Fastify skeleton; Supabase Auth; Render deploys | Supabase project, Render account (static site + free web service) | Login works; schema migrated; health endpoint | RLS cross-tenant test (2 users) | Two businesses cannot see each other's rows |
| 2 | Import + payments | FR-02, FR-03, FR-04, FR-05 (F10) | Day 1 | CSV preview/commit; payments import + manual entry; balances | Unit tests: validation rules, currencies, partial payments, duplicates | 20 Task-2 fixtures import; balances match |
| 3 | Rules engine + holds | FR-06, FR-07 (F2), FR-08 (F5), FR-09, FR-10 (F1), FR-18 | Day 2 | Status/reason/next step; holds; promises; claim; dispute/opt-out | All Task-2 and Task-3 reference tests ported to Jest/Vitest | 20/20 fixtures match expected results |
| 4 | Drafts + priority | FR-11 (F7, rule-based), FR-12 (F8 + F3 templates + fact/policy check), FR-13 (F9) | Day 3 | Priority list; combined drafts; fact-check | Seeded fact errors 100% caught; combined totals per currency | US-09/10 equivalents pass |
| 5 | Approval + re-check + sending | FR-14, FR-15 (F4), FR-16 (Resend email; WhatsApp via Twilio sandbox if time allows) | Resend account; Twilio trial | Approval flow; outbox; send to test inbox | Payment-after-approval, dispute-after-approval, hash change, replay, WhatsApp without opt-in, bad webhook | 1 approval = 1 email; 0 sends on any failed check |
| 6 | Responses, scheduling, audit, UI polish | FR-17 (manual categories), FR-19 (pg-boss + "Run daily job now"), FR-20, FR-21 | pg-boss in the backend | Needs you today; response form; daily job; audit view | Job idempotency; escalation after 3; audit sequence | Full flow S1–S4 works on synthetic data |
| 7 | Hardening + demo | Fix bugs; P1 only if time allows (AI paste-a-reply, AI wording); backup dump; demo script | All | Release checklist; demo | Full P0 acceptance suite; manual exploratory run | SC1–SC8 met; founder demo ready |


## 42.3 Daily test gate

A day counts as done only when:
1. Its tests pass.
2. All earlier tests still pass.
3. The flow so far runs on the synthetic fixtures.

If a day slips, P1 items are cut first, then UI polish. **Safety checks (F1, F3, F4, F9, F10) are never cut.**

## 42.4 Realism check

- **Achievable:** the rules engine, import, balances, holds, templates, approval, re-check, Resend sending to a test inbox, the pg-boss daily job and the audit log.
- **At risk:** AI paste-a-reply and AI wording (P1), UI polish, the WhatsApp sandbox demo, a sending domain (needs founder approval), and the depth of the accessibility audit.
- **Not claimed:** production-level reliability for any feature. The MVP is a tested demonstration on synthetic data.

## 42.5 What "MVP must / simplify / postpone / research" means here

| Category | Items |
|---|---|
| Must build | FR-01–FR-22 (P0) |
| Simplify for MVP | F6 manual categories (AI later); F7 rule-based (behaviour factor later); templates only (AI wording later); one business per user |
| Postpone | Own-Gmail OAuth; WhatsApp to real numbers; SMS; accounting-tool sync (e.g. Xero, QuickBooks, Zoho Books, Tally); employee assignment; payment-behaviour insight |
| Research / validate | Resend deliverability with a verified domain; WhatsApp template approval and per-business senders; legal questions for a lawyer in each launch region; which markets expect WhatsApp; default numbers |

# 43. Business Offerings and Future Roadmap

## 43.1 Business offerings (separate from the MVP build)

| Offering | What it is | Status |
|---|---|---|
| Free pilot of all plans | Customers try every plan before choosing | Business decision pending; abuse controls needed (one trial per domain, usage caps) |
| Wrong-Reminder Protection Policy | If our system sends a reminder that breaks a rule it should have enforced, we notify, help correct and give a service credit; excludes imported data errors, delivery and payment outcomes | Needs founder approval and legal wording |
| Flat subscription pricing | One monthly price; no commission; no per-email charges | Price not decided |
| Follow-Up Health Check | Upload a CSV and see invoices with no owner, holds without end dates, likely already-paid replies | Later; acquisition tool |

## 43.2 Dropped

**Key-Client Switch.** In a small business one person usually handles everything. It will not be reintroduced without explicit approval.

## 43.3 Roadmap after the MVP (proposals, not commitments)

| Phase | Candidates | Depends on |
|---|---|---|
| Next (P1) | AI reply suggestion with redaction; AI wording; employee assignment; payment-behaviour factor; AI usage allowance | P0 stable; OpenRouter key |
| Later (P2) | Own-Gmail OAuth; WhatsApp to real numbers; accounting-tool sync (e.g. Xero, QuickBooks, Zoho Books, Tally); multi-business access for bookkeepers | Google verification; Meta research and country rules for SMS/voice (e.g. TCPA in the US, TRAI in India); pilot evidence |
| Not planned | Payments, fees, collections, credit scoring, autonomous chasing | Against principles |

# 44. Assumptions and Open Questions

## 44.1 Market and customer assumptions

| ID | Assumption | How to test |
|---|---|---|
| A1 | Small B2B service businesses anywhere (agencies, consultancies, IT and professional services; roughly 3–50 people, 10–300 open invoices) feel the wrong-reminder and forgotten-promise pains | Interviews Q4–Q10 |
| A2 | They will export CSV from Xero, QuickBooks, Zoho Books, Tally or spreadsheets | Interviews; pilot onboarding |
| A3 | Email-only is acceptable for a pilot | Interviews; pilot feedback |
| A4 | They would pay for safety and clarity | Pilot exit question |

## 44.2 Competitor assumptions

| ID | Assumption | Caveat |
|---|---|---|
| C-A1 | No reviewed tool has a verify-before-settle claim state | Absence on pages read |
| C-A2 | The India-focused tools reviewed (Section 47.3) do not approve every message | Docs read; trials not done |

## 44.3 Product and rule assumptions

| ID | Assumption |
|---|---|
| P-A1 | Defaults (grace 3, gap 7, claim 5 business days, freshness 3, escalation after 3) suit most businesses |
| P-A2 | Users will paste replies |
| P-A3 | One draft per customer is preferred over one per invoice |
| P-A4 | A recorded payment is an acceptable definition of "verified" |

## 44.4 Technical assumptions

| ID | Assumption |
|---|---|
| T-A1 | Resend free (100/day) and the Twilio trial (100 messages) cover demo volume (≤ 50 sends/day) |
| T-A2 | Render free backend cold start ≤ 90 s; pg-boss catches up on wake; "Run daily job now" covers demos |
| T-A3 | Supabase asymmetric JWT keys are enabled |
| T-A4 | OpenRouter structured outputs work with the chosen free model (50 requests/day) |

## 44.5 Open questions

1. Which markets' buyers expect WhatsApp, and who pays per-message charges in a real pilot (each business's own approved sender)?
2. Pilot recruitment and authorisation for consented real data and real sending.
3. The legal questions for a lawyer in each launch region (Chapter 16.5).
4. Pricing and the free pilot of all plans.
5. Whether the Wrong-Reminder Protection Policy is offered, and its wording.
6. The AI model choice and monthly allowance.
7. Hosting region (D9): EU (Frankfurt) recommended for a worldwide launch, pending Razeen.

# 45. Customer Interview Plan

## 45.1 The rule

**Interviews are not run until the founder approves outreach.** Never write a finding that cites an interview that did not happen. Synthesis starts only after at least 5 completed interviews.

## 45.2 Questions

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


## 45.3 Extra questions for NoChase

18. Which tool do you invoice from (your accounting tool, e.g. Xero, QuickBooks, Zoho Books, Tally, or a spreadsheet)? Can you export a CSV?
19. Do clients usually reply by email or WhatsApp?
20. Has a client ever told you they paid when they had not, or the other way round? What happened?
21. Would you let software send a reminder you had approved, if it checked payments again just before sending?

# 46. Founder Approval Checklist and Blockers

## 46.1 Confirmed decisions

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


**Developer decision 2026-11-22:** the launch market is worldwide. Target customers are small B2B service businesses anywhere (agencies, consultancies, IT and professional services; roughly 3–50 people, 10–300 open invoices). This approves change request CR-09 parts CR-1 (worldwide market) and CR-2 (all currencies). The hosting region (D9) is still open: EU (Frankfurt) is recommended for a worldwide launch, pending Razeen.

## 46.2 Proposed decisions (need founder approval)

These are recommendations only. **None is treated as approved** until Razeen confirms it.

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


## 46.3 Additional approvals needed before build or pilot

| # | Approval | Recommendation |
|---|---|---|
| F-1 | Approve the scope table (Chapter 17) | Approve |
| F-2 | Approve the communication policies (Chapter 15) | Approve |
| F-3 | A verified sending domain (Resend) and WhatsApp senders per business | Approve before pilot |
| F-4 | Paid items for a pilot: Render Starter (always on), Supabase Pro (backups), a paid AI model with no data collection | Approve minimal spend before pilot; demo stays $0 |
| F-5 | Interviews and competitor trials (synthetic data) | Approve |
| F-6 | Legal review by a lawyer in each launch region before any real email there | Approve |

## 46.4 Unresolved blockers

1. **No interviews yet:** the pains are hypotheses.
2. **No legal review in any launch region:** live sending stays off.
3. **Unverified official pages:** some Indian sources were read only as search snippets.
4. **Stale terms in the Task 3 acceptance doc:** it still uses v1 terms (Australia/Sydney, "paid"); to be aligned after approval.

# 47. Sources

## 47.1 Market and regulation

- **Late-payment surveys:**
  - QuickBooks US Small Business Late Payments Report 2025: https://quickbooks.intuit.com/r/small-business-data/small-business-late-payments-report-2025/
  - QuickBooks UK report (published 31 Mar 2025): https://quickbooks.intuit.com/uk/blog/small-business-late-payments-report-2025/
  - Xero AU late payment guide (25 Aug 2026): https://www.xero.com/au/guides/late-payment-small-business-australia/
- **Regulation:** Task 2 researched five regions: US, UK, EU, Australia and India.
  - **US, UK, EU and Australia:** Chapter 16.4 and docs/research/02-safety-and-acceptance-cases.md.
  - **India (one of the five regions researched):**
    - Data protection: DPDP Act 2023 (MeitY): https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf
    - Data protection: DPDP Rules 2025 (PIB): https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190014
    - Payment law: MSMED Act (DC-MSME legal framework): https://www.dcmsme.gov.in/publications/LegalFramework.pdf
    - Records: CGST Act s36: https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter8/section36_v1.00.html
    - Telecom: TRAI TCCCPR 2018: https://www.trai.gov.in/sites/default/files/2024-09/RegulationUcc19072018.pdf

## 47.2 Pain-point and user evidence

- **QuickBooks community** (reminders to paid customers): https://quickbooks.intuit.com/learn-support/en-us/payments/qbo-sending-email-reminders-to-paid-customers/00/1304163
- **Xero product ideas:**
  - dispute flag: https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/44960557-sales-invoices-flag-as-in-dispute-query
  - reminder control: https://productideas.xero.com/forums/967130-contacts-files/suggestions/45625966-invoice-reminders-set-up-for-a-contact-group
- **InvoiceSherpa reviews** (snippets): https://g2.com/products/invoicesherpa/reviews

## 47.3 Competitor sources

- **Global:** docs/research/01-competitor-comparison.md (all URLs and dates), 07 and 08.
- **India (one of the regions researched):**
  - Zoho Books reminders: https://www.zoho.com/in/books/help/settings/reminders.html
  - Zoho Books pricing: https://www.zoho.com/in/books/pricing/
  - TallyPrime receivables: https://help.tallysolutions.com/managing-receivables-and-payables-in-tallyprime/
  - CredFlow listing: https://www.techjockey.com/detail/credflow
  - Vyapar reminders guide: https://vyaparapp.in/guides/how-to-send-payment-reminders-in-vyapar
  - Razorpay Payment Links reminders: https://razorpay.com/docs/payments/payment-links/reminders

## 47.4 Technical sources (official documentation, read 2026-11-19 to 2026-11-21)

- **Resend:** pricing and limits https://resend.com/pricing · idempotency keys https://resend.com/docs/dashboard/emails/idempotency-keys
- **Twilio WhatsApp:** sandbox https://www.twilio.com/docs/whatsapp/sandbox · free trial https://www.twilio.com/docs/usage/tutorials/how-to-use-your-free-trial-account · pricing https://www.twilio.com/en-us/whatsapp/pricing
- **Meta WhatsApp Business:** messaging policy https://business.whatsapp.com/policy · opt-in https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in
- **pg-boss:** https://github.com/timgit/pg-boss
- **Dinero.js:** https://v2.dinerojs.com/
- **Google OAuth and Gmail:**
  - Gmail API scopes: https://developers.google.com/workspace/gmail/api/auth/scopes
  - OAuth app verification: https://support.google.com/cloud/answer/13464321
  - Gmail sender guidelines: https://support.google.com/mail/answer/81126
- **Supabase:**
  - row-level security: https://supabase.com/docs/guides/database/postgres/row-level-security
  - JWTs: https://supabase.com/docs/guides/auth/jwts
  - free project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
  - backups: https://supabase.com/docs/guides/platform/backups
- **Render:**
  - free plan: https://render.com/docs/free
- **OpenRouter:**
  - limits: https://openrouter.ai/docs/api/reference/limits
  - data collection: https://openrouter.ai/docs/guides/privacy/data-collection
  - structured outputs: https://openrouter.ai/docs/guides/features/structured-outputs
- **Fastify** validation: https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/

# Appendix A. Document History

## A.1 Task 1 research documents

| Document | Content | Status |
|---|---|---|
| 01-buyer-and-workflow-research.md | Segment, W1–W5, H1–H5, metrics, 17 interview questions, facts/hypotheses/risks | Submitted |
| 01-competitor-comparison.md | Chaser, Paidnice, Upflow, Kolleno + finalised competitors (2026-11-19) | Submitted, updated |
| 02-verification-and-extended-competitors.md | Claim re-check; Xero correction; Paidnice Draft-mode note | Submitted |

## A.2 Follow-up research

The follow-up research documents are 03 (landscape and gaps), 04 (pains and MVP), 05 (core brief), 06 (frustrations), 07 (three concepts) and 08 (deep research and 7-day MVP). It also produced core-product-and-features.md, with the locked top 10 and the business promises.

## A.3 Task 2 and Task 3 documents

| Document | Content |
|---|---|
| 02-invoice-state-machine.md | 3-layer model, transitions, money and date rules, chase gate |
| 02-safety-and-acceptance-cases.md | Policies, regional rules, 12 legal questions, 15 scenarios |
| fixtures/sample-invoices.csv | 20 synthetic invoices |
| payments-mvp-prd-v1.md, payments-acceptance-criteria.md | Task 3 PRD and acceptance criteria |
| nochase-prd-v2.md | NoChase PRD v2 |

## A.4 Conflicts resolved by this document

| Conflict | Resolution |
|---|---|
| Status `paid` (Task 2–3) vs `settled` (NoChase) | `settled` is the NoChase term; fixtures keep `paid` until regenerated |
| Time zone Australia/Sydney (Task 3 tests) vs Asia/Kolkata (NoChase) | Asia/Kolkata default; rules unchanged |
| Currency lists differ (v1 vs v2) | v2 proposed list (D7) |
| 7-day vs 10-day build | 7-day build = project Days 4–10 |
| Paidnice "auto only" (Task 1 Part 4) vs Draft mode (later) | Dated correction note added; Draft mode recorded |
| Solido "approves every reminder" (early) vs rules can auto-send (2026-11-19) | Later reading used |
| Indian B2B launch market (earlier) vs worldwide launch (developer decision 2026-11-22, CR-09 parts CR-1 and CR-2) | Worldwide market and all currencies. No country default time zone (replaces the earlier default above): the business chooses its time zone at sign-up (suggested from the browser). Money display uses the business's locale; CSV input stays strict. Hosting region (D9): EU (Frankfurt) recommended, pending Razeen |

## A.5 Verification record

Results as of 2026-11-22.

| Check | Result |
|---|---|
| check_day01.py (Task 1 structure) | 19/19 |
| check_task02.py (fixtures + reference gate) | 50/50 |
| check_task03.py (PRD v1 + reference tests; currency rules updated 2026-11-22) | 74/74 |
| check_task04.py (Task 4 design + money rules) | 63/63 |
| check_nochase_prd.py (PRD v2 structure) | 46/46 |
| check_cr09.py (all ISO currencies) | 17/17 |

These checks test structure and rules as written. They do not test a running product.

# Appendix B. Traceability Matrix

| Pain | Feature | Requirement | Story / test | Workflow stage |
|---|---|---|---|---|
| P1 Paid client reminded | F1, F4 | FR-10, FR-15 | AT-F1-01..03, US-13 | 9, 11 |
| P2 Promises forgotten | F5 | FR-08, FR-09 | US-07, US-08, AT-DD-07 | 11, 13 |
| P3 No "why" | F2 | FR-07 | US-01, US-02 | 4 |
| P4 Forgotten pauses | F5 | FR-08, FR-19 | EC-08, AT-JOB-01 | 13 |
| P5 Wrong amounts | F10, F3 | FR-05, FR-12 | US-06, AT-LP-01..05, AT-FC-01 | 3, 6, 12 |
| P6 Unintended sends | F3, F4 | FR-14, FR-15, FR-16 | US-11, US-12, AT-SND-01..03 | 8, 9, 10 |
| P7 Collection feel | F3 | FR-12 | US-10, AT-FC-03 | 6 |
| P10 Too many emails | F8 | FR-12 | US-09, AT-F8-01..02 | 6 |
| Wrong recipient | F9 | FR-13 | AT-F9-01..02, EC-06 | 7, 9 |
| Disputes / opt-outs | — | FR-18 | US-14, US-15, AT-DS | 11 |
| Cross-tenant exposure | — | FR-01, NFR | AT-XT-01..04 | all |
| Invalid data | — | FR-02, FR-03 | US-03, US-04, AT-CU | 1, 2 |
