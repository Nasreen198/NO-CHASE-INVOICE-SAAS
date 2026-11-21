# 02: Safety Policies, Regional Communication Rules and Acceptance Cases

- **Date:** 2026-11-19
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen Shaheed
- **Status:** Draft for review. **This is not legal advice.** It records what authoritative sources say and flags open questions; it does **not** state that the product is compliant anywhere.
- **Companion docs:** [02-invoice-state-machine.md](02-invoice-state-machine.md) · fixtures: `fixtures/sample-invoices.csv`

```callout
**In short.**
- **Ten sample policies:** no threats, no invented fees, no reminder on disputed/paid invoices, approval before send, facts only from the record, and five more.
- **Regional rules:** US, UK, EU, Australia and India, from primary or government sources only. Most debt-collection laws found are written for **consumer** debts, and whether they reach B2B reminders is **unclear**. Late-payment interest laws exist for B2B in the UK, the EU and India, but **our tool never adds fees**.
- **12 unresolved legal questions** need a lawyer before any real client email is sent.
- **15 acceptance scenarios** cover normal flow, failures and escalations, each linked to a fixture invoice.
```

## 1. Sample policies (draft)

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

**Forbidden phrase list for the first test suite** (case-insensitive):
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

This list is a starting point, not a legal standard.

## 2. Regional communication rules (authoritative sources only)

**Method:**
- **Sources counted as evidence:** legislation and regulator or government pages only. Law-firm and vendor articles were used only to find the primary source.
- **Researched:** 2026-11-19.
- **Blocked sites:**
  - **legislation.gov.uk and ico.org.uk** (bot protection): UK statute text was **not verified**. GOV.UK guidance was used and labelled as guidance.
  - **eur-lex:** the same Official Journal texts were read via the EU Publications Office.
  - **indiacode.nic.in:** the MSMED Act gazette scan on dcmsme.gov.in was used.

**"Applies to B2B?" values** say only what the source text indicates. They are not a legal conclusion.

### United States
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

### United Kingdom
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection (AJA 1970 s40) | **Not verified**: statute page could not be opened | Unclear | https://www.legislation.gov.uk/ukpga/1970/31/section/40 (blocked) |
| Misleading marketing to businesses | GOV.UK: advertising to businesses is covered by the Business Protection from Misleading Marketing Regulations 2008 | Yes (per guidance) | https://www.gov.uk/marketing-advertising-law (GOV.UK guidance); statute not opened |
| Email | GOV.UK: marketing emails to individual customers need permission and an opt-out. ICO "service message" guidance **not opened** (blocked) | Unclear | https://www.gov.uk/marketing-advertising-law |
| Late-payment interest | Between businesses: statutory interest "8% plus the Bank of England base rate"; fixed recovery sums £40/£70/£100; not if the contract sets another rate | Yes (B2B) | https://www.gov.uk/late-commercial-payments-interest-debt-recovery (GOV.UK guidance, updated 18 Nov 2026) |
| Data protection | Data must be used fairly, lawfully and transparently, kept accurate and not kept longer than necessary | Yes, for individuals' data | https://www.gov.uk/data-protection (updated 22 Jan 2025) |

### European Union
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection | No EU-level B2B collection conduct rule found in instruments reviewed; national law governs | Unclear | — |
| Misleading advertising | Directive 2006/114/EC aims "to protect traders against misleading advertising" | Yes (traders) | http://publications.europa.eu/resource/celex/32006L0114 (12 Dec 2006) |
| Email (ePrivacy) | Art 13: direct-marketing email needs consent (customer soft opt-in); legal-person subscribers left to Member States | Partly; national choice | http://publications.europa.eu/resource/celex/32002L0058 (2002 text, not consolidated) |
| Late payment | Directive 2011/7/EU: transactions "between undertakings"; interest due without a reminder; minimum fixed sum EUR 40 | Yes (B2B) | http://publications.europa.eu/resource/celex/32011L0007 (16 Feb 2011) |
| Data protection | GDPR covers natural persons; Recital 14: not data about legal persons incl. their contact details; Art 6(1)(b),(c) contract and legal-obligation bases | Yes, for named contacts and sole traders | http://publications.europa.eu/resource/celex/32016R0679 |

### Australia
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection (ACCC/ASIC guideline RG 96) | Written for individual debtors, but many principles "relevant to the collection of… small business debts"; covers creditors too | Partly / unclear | https://download.asic.gov.au/media/hw4nf11g/rg96-published-13-april-2021.pdf (13 Apr 2021) |
| Misleading conduct (ACL s18) | "A person must not, in trade or commerce, engage in conduct that is misleading or deceptive" | Yes (not limited to consumers on its face) | https://www.legislation.gov.au/C2004A00109/latest/text (compilation 27 Oct 2026) |
| Email (Spam Act 2003) | Commercial if "one of the purposes" is to promote; unsolicited commercial messages banned; factual-information messages exempted | Yes | https://www.legislation.gov.au/C2004A01214/latest/text (compilation 10 Mar 2016) |
| Late-payment interest | No general B2B statute found | — | Not found |
| Data protection | Small business (turnover $3,000,000 or less) generally excluded, with exceptions (s6D) | Depends on the business | https://www.legislation.gov.au/C2004A03712/latest/text (compilation 4 Jun 2026) |

### India
<!-- plain-table -->
| Topic | What the source says | Applies to B2B? | Source (date) |
|---|---|---|---|
| Debt collection / misleading B2B / email | No general statute found in the sources searched | Unclear | — |
| Late payment (MSMED Act 2006) | Buyer pays micro/small supplier within agreed period, max 45 days (s15); compound interest at three times the bank rate (s16) | Yes (buyer → registered MSE supplier) | https://www.dcmsme.gov.in/MSMED2006.pdf (gazette, 16 Jun 2006) |
| Data protection (DPDP Act 2023) | "Data Principal" is the individual the data relates to; Rules notified 14 Nov 2025 with 18-month phased compliance | Yes, for individuals' data | https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf ; https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf |
| SMS/calls (out of MVP) | TRAI regulations exclude transactional/service messages from unsolicited commercial communication (search only, not opened) | — | https://www.trai.gov.in/sites/default/files/2026-05/CA_21052026.pdf |

### What this means for the product (observations, not legal conclusions)
- **Keep reminders factual and non-promotional (P9).** In the US and Australia, factual or transactional messages are treated differently from commercial ones. Whether our reminders qualify is a legal question (Q3–Q5).
- **Late-payment interest laws exist for B2B (UK, EU, India), but adding or quoting them is a legal decision.** The tool never adds fees (P2).
- **Misleading-conduct rules reach business dealings in the UK, EU and Australia.** That is one more reason for P1, P5 and P6.
- **Client contacts are often named people**, so data-protection rules apply to them (UK/EU GDPR, DPDP, Australian Privacy Act where not exempt).

## 3. Unresolved legal questions (for a qualified lawyer, per region)

1. **Q1 Debt collection:** is a reminder sent for an agency "debt collection" under UK AJA 1970 s40 (text not verified), RG 96 or EU national laws? Could the SaaS provider count as a "collector"?
2. **Q2 Consumers:** when the client is a sole trader or individual, could the debt be consumer debt (FDCPA "personal, family or household")? Which consumer rules then apply?
3. **Q3 UK/EU email:** is a payment reminder a "service message" or "direct marketing" under PECR and each Member State's ePrivacy law? Does a logo, link or pay button change that?
4. **Q4 US email:** does a reminder fall under CAN-SPAM's transactional categories? What if it contains any promotional content (primary-purpose test)?
5. **Q5 Australia email:** does a reminder with a pay link have "one of the purposes" of promotion under the Spam Act? Is it a factual-information message?
6. **Q6 Statutory interest:** may reminder text mention statutory interest or fixed compensation (UK 1998 Act, EU Art 6, MSMED s16)? What is the misleading-conduct risk if the debt is not eligible?
7. **Q7 Data roles:** who is controller or processor (data fiduciary in India) for client contact and invoice data? What processing agreement is needed?
8. **Q8 Australian exemption:** is the agency exempt as a small business? Does the SaaS provider lose that exemption?
9. **Q9 Retention:** how long must invoices, reminder logs and approval records be kept (tax and accounting law not researched), and how does that fit with "not longer than necessary"?
10. **Q10 Cross-border:** for a UK agency emailing an EU client, which law governs: sender, recipient, or the Spam Act's "Australian link"? Which data-transfer mechanisms are needed?
11. **Q11 India timing:** when do DPDP obligations bind an agency (18-month phase-in)? Which notice rules apply to B2B contact data?
12. **Q12 Frequency and tone:** what reminder frequency or tone could count as harassment or unfair practice for business debtors (FTC Act s5, ACL, RG 96 principles)?

**Until these are answered: synthetic data only, test inboxes only, no real client emails.**

### Limitations of this research
- **Not legal advice; no compliance claim.** The tables record what sources say; whether the product complies anywhere is unanswered.
- **UK statutes not verified.** legislation.gov.uk and ico.org.uk blocked automated access, so the UK rows rest on GOV.UK guidance. A person should open AJA 1970 s40, the BPRs 2008, the Late Payment Act 1998 and PECR/ICO service-message guidance directly.
- **EU texts are original versions.** The ePrivacy and GDPR texts were read as published, not consolidated, and national Member State laws were not researched.
- **US state laws, Indian sector rules (RBI) and Australian ACMA guidance were not researched.** The OAIC and ACMA pages did not load.
- **Five regions only.** Other regions need their own review.
- **Email only.** Calls and SMS are out of the MVP and were covered in one line each.
- **The policies (P1–P10) and the forbidden-phrase list are product choices, not legal standards.** They make the product safer but do not prove compliance.
- **Default numbers are assumptions to test in interviews:** grace 3 days, check 5 business days, freshness 3 days, gap 7 days, 3-reminder escalation.

## 4. Acceptance scenarios (15)

**Conventions:**
- **Evaluation date:** 2026-11-20.
- **Defaults:** promise grace 3 days, claimed-paid check 5 business days, payment data freshness 3 days, minimum reminder gap 7 days.
- **Fixture IDs** refer to `fixtures/sample-invoices.csv`.
- **Type:** Normal, Failure (something must be blocked or rejected) or Escalation (a person must act).

### AC-01: Overdue invoice is drafted, approved and sent (Normal)
- **Fixture:** inv-004 (USD 2,500.00, 7 days overdue, nothing blocking)
- **Given** the invoice is open, overdue and passes the chase gate
- **When** the system drafts a reminder and the user approves it
- **Then** the re-check passes, it is sent to `billing@northwind.example.com` (test inbox), and the audit log records draft, approval (who/when) and send
- **And** the next action date is set 7 days later

### AC-02: Partial payment: reminder quotes the balance, not the total (Normal + Failure)
- **Fixture:** inv-007 (total 4,000.00, paid 1,000.00)
- **Given** a draft for inv-007
- **Then** the amount shown is **3,000.00 USD** and the wording thanks the client for the payment received
- **Failure:** if a draft (e.g. AI text) says 4,000.00, the fact-check fails, approval is blocked and the template version is offered

### AC-03: Nothing owed: never remind (Failure)
- **Fixtures:** inv-008 (paid), inv-010 (overpaid by 50.00), inv-013 (void), inv-001 (draft)
- **When** a reminder is requested for any of them
- **Then** it is blocked with "Not open (paid / void / draft)"; inv-010 also shows "Paid: overpaid, needs review" and **no refund or money action is offered**

### AC-04: Payment arrives after approval: send is blocked (Failure)
- **Fixture:** inv-004
- **Given** a reminder approved at 09:00
- **When** a payment import at 14:00 brings the balance to 0, and the scheduled send runs
- **Then** the pre-send re-check blocks it ("Not open (paid)"), the draft is cancelled, and the audit log shows why

### AC-05: Disputed invoice: hard stop (Failure)
- **Fixture:** inv-011 (dispute open, reason "rate")
- **Then** no draft is created and the display shows "Disputed"
- **And** if a dispute is raised **after** a reminder was approved, the send is blocked at re-check
- **When** the dispute is resolved as *rejected* with a note, the invoice returns to normal evaluation

### AC-06: Stale payment data blocks sending (Failure)
- **Fixture:** inv-012 (dispute rejected, but payments last imported 2026-11-10)
- **Then** approval shows the warning "Payments last imported 10 days ago", and the send is blocked with "Payment data stale"
- **When** the user re-imports payments (or explicitly confirms the data is current), the send is allowed and the confirmation is logged

### AC-07: Active promise waits; boundary at date + grace (Normal)
- **Fixture:** inv-014 (promise 2,100.00 by 2026-11-25)
- **Then** no reminder up to and including 2026-11-28 (25 Nov + 3 days grace); the first possible reminder is 2026-11-29. Display: "Promised: 2,100.00 by 2026-11-25"
- **When** a payment covering 2,100.00 arrives, the promise is marked *kept* and the invoice becomes paid

### AC-08: Broken promise: chase with a flag and alert the owner once (Escalation)
- **Fixture:** inv-015 (promise 2026-11-12, unpaid)
- **Then** the invoice is ready to chase with a "Broken promise" flag, and the owner gets one alert (not repeated daily)
- **And** the draft may say factually "On 12 Nov you mentioned payment would be made…" with **no threats or fees** (P1, P2)

### AC-09: Client says they already paid: hold and check (Escalation)
- **Fixture:** inv-018 (client replied "paid on 17 Nov, ref 4471"; claimed 2026-11-18)
- **Then** reminders stop; display "On hold: client says paid"
- **When** a later import shows the payment, the invoice becomes paid and the hold closes
- **When** no payment is found by the check date, the invoice goes back to the user ("Payment not found. Ask client?"). It is **never auto-chased**

### AC-10: Opted-out contact: hard stop (Failure + Escalation)
- **Fixture:** inv-019 (contact opted out)
- **Then** no draft for that contact; display "On hold: contact opted out"
- **And** the owner sees a task: "Choose another billing contact or handle personally"
- **And** changing the contact is logged

### AC-11: Manual hold ends: user decides (Escalation)
- **Fixture:** inv-016 (hold ended 2026-11-18)
- **Then** the invoice appears in "Needs you today" as "Hold ended: chase or hold again?"
- **And** a new hold cannot be saved without a reason **and** an end date

### AC-12: Missing PO: ask for the PO, not a payment reminder (Normal)
- **Fixture:** inv-017
- **Then** the payment reminder is blocked ("Missing PO") and a "request PO number" template is suggested instead
- **When** the user records the PO, the reason clears

### AC-13: Forbidden content in an AI draft is blocked (Failure)
- **Fixture:** inv-004
- **Given** an AI draft containing "a late fee of $50 will be applied" or "we may take legal action"
- **Then** the policy check blocks approval (P1/P2), names the phrase, and offers the template version
- **And** the AI usage log records the failed draft

### AC-14: Frequency limit and 3-reminder escalation (Escalation)
- **Fixture:** inv-005 (GBP, last reminder 2026-11-16)
- **Then** no new reminder until 2026-11-23 ("Reminded recently")
- **And** when an invoice has had 3 reminders with no reply or payment, a 4th is not drafted; the owner gets a task ("Call the client / check with account lead")
- **And** tone never becomes more aggressive automatically (P8)

### AC-15: Isolation and bad data are rejected (Failure)
- **Fixtures:** inv-020 (tenant t-02), inv-009 (payment reversed)
- **Then:**
  - **Tenant isolation:** a user of tenant t-01 cannot see or chase inv-020, even though the customer name "Acme Studio Ltd" matches inv-001. The attempt is refused and logged as a security event.
  - **Currency mismatch:** a payment in EUR against a USD invoice is rejected with an error. No conversion.
  - **Missing email:** a contact with no email blocks drafting ("Contact problem: no email").
  - **Bad dates:** a CSV row with a due date before the issue date is rejected with a row-level error.
  - **Payment reversal:** inv-009 reopens as "On hold: reopened needs review", with no automatic reminder.

### Coverage

| Area | Scenarios |
|---|---|
| Normal flow | AC-01, AC-02, AC-07, AC-12 |
| Failures / blocks | AC-02, AC-03, AC-04, AC-05, AC-06, AC-10, AC-13, AC-15 |
| Escalations to a person | AC-08, AC-09, AC-10, AC-11, AC-14 |
| Policies P1–P10 | P1/P2: AC-08, AC-13 · P3: AC-03, AC-05 · P4: AC-01, AC-04 · P5: AC-02 · P7: AC-10, AC-14 · P8: AC-14 · P10: AC-15 |
| Lifecycle states | draft, open, paid, void, overdue, partially paid, disputed, promised, broken promise, claimed paid, manual hold, opted out, reopened |
