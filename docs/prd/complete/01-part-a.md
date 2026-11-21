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

{{include path="docs/research/01-competitor-comparison.md" from="| Dimension | Chaser | Paidnice" to="---"}}

## 8.3 The finalised closest competitors

Viktor was removed because it is a general AI assistant, not an invoice tool.

{{include path="docs/research/01-competitor-comparison.md" from="| Dimension | CollectLean" to="### Sources (accessed 2026-11-19)"}}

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
