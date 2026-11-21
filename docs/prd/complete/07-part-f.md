# 42. Seven-Day Development Plan

## 42.1 Assumptions

- **When the build runs:** the project is 10 working days. Tasks 1–3 are done, so the 7-day build runs on project Days 4–10.
- **Who builds:** one developer, with AI pair-programming help.
- **Scope:** P0 only. One connected flow is more important than ten separate demos.

## 42.2 Day-by-day plan

{{include path="docs/prd/nochase-prd-v2.md" from="| Build day | Objective |" to="**Realism check:**"}}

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

{{include path="docs/research/01-buyer-and-workflow-research.md" from="**Context**" to="**Interview hygiene:**"}}

## 45.3 Extra questions for NoChase

18. Which tool do you invoice from (your accounting tool, e.g. Xero, QuickBooks, Zoho Books, Tally, or a spreadsheet)? Can you export a CSV?
19. Do clients usually reply by email or WhatsApp?
20. Has a client ever told you they paid when they had not, or the other way round? What happened?
21. Would you let software send a reminder you had approved, if it checked payments again just before sending?

# 46. Founder Approval Checklist and Blockers

## 46.1 Confirmed decisions

{{include path="docs/prd/nochase-prd-v2.md" from="| # | Decision | Source |" to="### 16.2"}}

**Developer decision 2026-11-22:** the launch market is worldwide. Target customers are small B2B service businesses anywhere (agencies, consultancies, IT and professional services; roughly 3–50 people, 10–300 open invoices). This approves change request CR-09 parts CR-1 (worldwide market) and CR-2 (all currencies). The hosting region (D9) is still open: EU (Frankfurt) is recommended for a worldwide launch, pending Razeen.

## 46.2 Proposed decisions (need founder approval)

These are recommendations only. **None is treated as approved** until Razeen confirms it.

{{include path="docs/prd/nochase-prd-v2.md" from="| # | Question | Why it matters |" to="### 16.3"}}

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
| check_nochase_prd.py (PRD v2 structure) | 52/52 |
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
