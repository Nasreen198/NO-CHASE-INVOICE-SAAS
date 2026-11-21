# 09: Change Request: Email + WhatsApp, Global Launch, All Currencies, Tech Stack

- **Date:** 2026-11-20
- **Developer:** Nasreen Banu A · **Reviewer / approver:** Razeen Shaheed
- **Status:** **Proposed.** These changes override earlier decisions (C5 India launch, email-only MVP, D7 currency list, the Apps Script email path). Nothing in the PRD, architecture or wireframes has been changed yet. **They are updated only after this request is approved.**
- **Research:** official documentation and primary sources read 2026-11-20 (sources in §9). Not legal advice.

```callout
**In short.**
- **CR-1 WhatsApp + email:** possible and useful, but WhatsApp has strict rules.
  - Meta bans "debt collection", though its own template library lists *payment overdue* as an allowed utility use.
  - Every contact must **opt in** to WhatsApp from that business.
  - Every customer business needs **its own WhatsApp account and number**.
  - Messages are charged per message.
- **CR-2 Global launch:** data-protection law applies wherever contacts are named people (GDPR, UK GDPR, LGPD, DPDP and others). Reminders must stay purely factual to remain "transactional", and data residency must be designed in.
- **CR-3 All currencies:** store every ISO 4217 currency with **its own exponent** (0, 2, 3 or 4 decimals) and reject non-money codes. Send amounts as **strings** in the API, because some currencies exceed JavaScript's safe integer range.
- **CR-4 Tech stack:** keep React + Vite, Fastify, Supabase, OpenRouter and Render. Change these:
  - **Email:** Apps Script → **Resend** now, **Amazon SES** later.
  - **WhatsApp:** add the **Meta Cloud API**.
  - **Jobs:** cron-only → **pg-boss** on an always-on $7 Render service.
  - **Money:** add **Dinero.js v2**.
```

---

## 1. The four changes

| # | Change | Replaces | Status |
|---|---|---|---|
| CR-1 | Reminders by **email and WhatsApp** | Email-only MVP; WhatsApp was P2 | Proposed |
| CR-2 | Launch market: **worldwide** | C5: India only | Proposed |
| CR-3 | Accept **all ISO 4217 currencies** used by clients | D7: 7 two-decimal currencies | Proposed |
| CR-4 | Revised **tech stack** after comparing options | Founder brief stack (Apps Script email, cron scheduler) | Proposed |

**Unchanged:**
- **The product boundary:** non-collecting; no payments, fees or threats.
- **Approval and safety:** per-message approval and the final re-check.
- **Stop conditions:** disputes and opt-outs.
- **Data:** synthetic data and test recipients only in the MVP.

## 2. CR-1: WhatsApp as a reminder channel

### 2.1 What the official sources say

| Topic | Finding | Source |
|---|---|---|
| API | Cloud API is the only option; the On-Premises API expired on 23 Oct 2025 | Meta developers: on-premises sunset |
| Multi-tenant model | As a "Tech Provider", each customer business connects through **Embedded Signup**. The business owns its WhatsApp account (WABA) and phone number; our app gets access | Meta: embedded signup, tech providers |
| Onboarding cap | Up to 10 new business accounts per rolling 7 days; 200 after business verification, app review and access verification | Meta: embedded signup |
| Messages we start | Must use **pre-approved templates**. `PAYMENT_DUE_REMINDER` and `PAYMENT_OVERDUE` are listed as **utility** use cases | Meta: template library |
| Category risk | A template with any promotional content is classified as marketing; Meta can re-categorise templates | Meta: template guidelines |
| 24-hour window | After a contact messages the business, free-form replies are allowed for 24 h; outside it, templates only (error 131047) | Meta: send messages |
| Opt-in | Contact only people who "have given you their mobile phone number" and opted in; respect all opt-out requests, on or off WhatsApp | WhatsApp Business Messaging Policy |
| **Prohibited** | Policy lists "debt collection" among prohibited businesses, regardless of licences. "Debt collection" is not defined. A seller reminding its own client of its own invoice appears allowed (payment-overdue is a utility use case). This is **our reading, not a Meta statement** | WhatsApp Business Policy |
| Limits | New portfolios: 250 unique recipients per 24 h, then 2,000 → 10,000 → 100,000 → unlimited; 2 phone numbers until verified | Meta: messaging limits, phone numbers |
| Pricing | Per delivered message, by category and recipient country. **Utility messages are charged even inside the 24 h window from 1 Oct 2026**; 1,000 free service messages per number per month | Meta: pricing |
| Replies | Inbound messages and delivery statuses (sent, delivered, read, failed) arrive by webhook | Meta: webhooks |
| MVP testing | Meta's test number can message a small number of verified recipient numbers (reported as 5; not confirmed on the live page) | Meta: get started |

### 2.2 Product rules for WhatsApp (proposed)

1. **Email stays the default.** WhatsApp is used for a contact **only** if a recorded opt-in exists. The record holds the source, date, who recorded it and the wording shown.
2. **One reminder per client per cycle across both channels.** The minimum gap (7 days) counts both channels together, so a client never gets email and WhatsApp on the same day *(design choice)*.
3. **Templates only for reminders.** Each business gets NoChase's approved utility templates (first reminder, follow-up, partial payment, broken promise, PO request).
   - Wording is purely factual.
   - **No pay links, discounts, promotions, fees, threats or legal terms**, which also keeps them "utility".
4. **Fact-check, approval and final re-check apply exactly as for email.** The approval hash also covers the channel and the template variables.
5. **Opt-out on WhatsApp ("STOP", "don't message me") is a hard stop for that channel.** Email can continue unless the contact opted out of all reminders.
6. **Inbound WhatsApp replies:**
   - are shown in "Record a reply" (F6) as a suggestion
   - **never change status automatically**: a person confirms
   - "I've paid" still triggers the F1 hold-and-verify
7. **Delivery failures** (e.g. 131026, not on WhatsApp) mark the WhatsApp channel unusable for that contact, and the next reminder suggests email.
8. **Terms of service** must forbid collection agencies and debt buyers as customers (Meta policy plus our boundary).

### 2.3 MVP scope for WhatsApp (proposed)
- **Build:** the WhatsApp Cloud API through a provider-neutral `MessagingChannel` interface. The demo uses **Meta's test number** and verified test recipients only.
- **Start on build day 1 (outside the code):** Meta business verification and app review for Tech Provider access. **This is the slowest step and may take longer than 7 days.**
- **Fallback:** if verification stalls before a pilot, use a Meta Solution Partner (e.g. Twilio, +$0.005 per message on top of Meta fees).

## 3. CR-2: Global launch

### 3.1 Compliance overview (official or primary sources; not legal advice)

| Regime | What it means for reminders | B2B covered? |
|---|---|---|
| EU GDPR + ePrivacy | GDPR applies to named contacts' data. ePrivacy consent rules target *direct marketing*; a neutral reminder is not marketing, but promotional content makes it marketing | GDPR: yes. ePrivacy: varies by member state |
| UK GDPR + PECR | ICO: service messages are not direct marketing; any marketing element makes them marketing. Sole traders count as individuals | Yes |
| US CAN-SPAM | "No exception for business-to-business email"; transactional messages are exempt from most rules but need truthful headers; mixed messages are judged by primary purpose | Yes |
| US TCPA | Texts to mobiles need prior consent. **Whether WhatsApp counts was not found** | Unclear |
| Canada CASL | Messages that *solely* facilitate or confirm a transaction are exempt from consent but need sender ID and unsubscribe (practitioner reading; CRTC page not reachable) | Yes |
| Australia Spam Act | Applies to commercial messages; purely factual reminders are likely outside it | If commercial |
| Brazil LGPD | Legal bases include contract performance and credit protection; international transfers need ANPD standard clauses | Yes (contacts) |
| Singapore PDPA / Spam Control Act | Some transaction messages excluded; B2B marketing outside DNC rules (exact current wording not verified) | Partly |
| UAE PDPL | Enforcement depends on Executive Regulations; **status not confirmed** | Unclear |
| India DPDP | Most duties from ~May 2027; transfers allowed unless a country is restricted | Yes (contacts) |
| WhatsApp platform rules | Opt-in, approved templates, utility only if non-promotional | All |

### 3.2 Product consequences
1. **Keep every reminder purely factual and transactional,** with no promotion, links to offers, fees or threats. This is the common thread across CAN-SPAM, CASL, the Spam Act, PECR and WhatsApp utility rules.
2. **Every email includes** the sender business's identity and an easy way to stop reminders (CASL, CAN-SPAM).
3. **NoChase is likely a data processor** for client contacts. It needs a data processing agreement and standard contractual clauses per region (lawyer).
4. **Data residency:**
   - Supabase regions exist in the US, EU and India (Mumbai).
   - **Proposal:** one region for the MVP (EU, Frankfurt, as a neutral default for GDPR), and region-pinned projects later.
   - The subprocessor list (Supabase, Render, Resend/SES, Meta, OpenRouter) must be published.
5. **Time zones:** already per organisation (Task 4). Global launch makes this essential.

### 3.3 Open legal questions (global)
1. Is a polite overdue reminder a "transactional" message in every regime? Does a "pay now" link or late-fee wording change that? (We include neither.)
2. Controller vs processor: which DPAs and transfer clauses are needed per region?
3. Does the TCPA or local SMS law apply to WhatsApp messages to business mobiles, and what counts as valid opt-in evidence?
4. How must opt-outs be honoured per channel?
5. Can first-party B2B reminders sent through a SaaS ever fall under debt-collection laws (EU, Brazil, others)?
6. UAE PDPL status and transfer rules.
7. Sole traders and freelancers as individuals (PECR, LGPD, DPDP): which rules apply?
8. Where must data be stored for customers in regions with residency expectations?

## 4. CR-3: All currencies

### 4.1 Facts (ISO 4217 List One, published 2026-09-17; CLDR; Node Intl checks)

| Exponent (decimal places) | Count | Examples |
|---|---|---|
| 2 | 139 | USD, EUR, INR, GBP, IDR, IRR, LBP, HUF |
| 0 | 17 | JPY, KRW, VND, CLP, ISK, UGX, XAF, XOF |
| 3 | 7 | BHD, IQD, JOD, KWD, LYD, OMR, TND |
| 4 | 2 | CLF, UYW (inflation-indexed fund units) |
| N.A. (not money) | 13 | XAU, XAG, XDR, XTS, XXX … |

**What else the sources show:**
- **The list changes.** For example, ZWG was added in 2024, HRK withdrawn in 2023, and ANG replaced by XCG in 2025.
- **CLDR and Intl show some currencies with fewer decimals than ISO.** HUF, IDR and IRR display with 0 decimals although ISO says 2.
- **Payment processors differ again** (e.g. Stripe treats ISK and UGX as 2-decimal), so we use **ISO, not a processor's table**.

### 4.2 Rules (proposed, replacing D7)
1. **Storage:** `amount_minor bigint` plus `currency char(3)`, plus the currency's **ISO exponent stored on the invoice** (so a future list change cannot reinterpret old amounts).
2. **Accept** every active ISO 4217 currency with exponent 0, 2 or 3.
   - **Reject** the N.A. codes (XAU, XDR, XTS, XXX …) and fund/accounting units (BOV, CHE, CHW, COU, MXV, USN, UYI, XAD).
   - **CLF and UYW (4 decimals)** are rejected in the MVP unless the founder decides otherwise.
3. **Parsing:** the amount must have at most the currency's exponent in decimals.
   - `JPY "1500"` is OK; `"1500.5"` is rejected.
   - `KWD "12.345"` → 12345.
   - `USD "12.5"` → 1250.
4. **Display:** `Intl.NumberFormat` (CLDR rules), showing stored fractions when they are not zero, so nothing that is on the invoice is hidden.
5. **The API sends amounts as decimal strings,** for example `{ "amount": "60000.00", "currency": "INR" }`. Code uses **BigInt or Dinero.js v2** for arithmetic.
   - **Why:** IRR invoices above ~USD 81 million exceed JavaScript's safe integer. The Postgres `bigint` is safe for any realistic invoice.
6. **Currency isolation is unchanged:** one currency per invoice, payments must match, totals per currency, no FX.
7. **A currency table job** compares our table with the official ISO list monthly. Withdrawn codes stay valid for existing invoices and are blocked for new ones after the withdrawal date.

### 4.3 Reference tests run today
`scripts/check_cr09.py` checks the parsing rule for 0, 2 and 3-decimal currencies, the rejection of non-money codes, and the JavaScript safe-integer limit (§10).

## 5. CR-4: Tech stack: options compared

**Prices** are from official pricing pages read 2026-11-20. "Not found" means the page did not state it.

### 5.1 Email

| Option | Free tier | Paid entry | Multi-tenant fit | Verdict |
|---|---|---|---|---|
| Apps Script MailApp (previous) | 100/day (Gmail) or 1,500/day (Workspace) | Workspace seat | Poor: one platform sender, no per-tenant domain, no bounce webhooks, no inbound | **Replace** |
| Gmail API per business (OAuth) | Free | Free | Sends from each business's Gmail; `gmail.send` needs Google verification | Later option |
| **Resend** | 3,000/mo (100/day), 3 domains, inbound included | $20/mo for 50k, 10 domains | Good for MVP; domain cap limits growth | **MVP choice** |
| **Amazon SES** | AWS new-account credits | $0.10 per 1,000; "Tenants" isolate reputation per customer and can pause one | Best at scale | **Growth choice** |
| Postmark | 100/mo | $15/mo for 10k | Good; inbound on Pro+ | Alternative |
| Mailgun | 100/day | Foundation $35/mo: 1,000 domains, inbound | Good | Alternative |
| SendGrid | 60-day trial | From $19.95 | Subusers on Pro ($89.95) | Not chosen |

**Recommendation:**
1. **MVP:** use **Resend**, sending from a NoChase subdomain (for example `reminders@notify.nochase.example`), with Reply-To set to the business. Inbound replies arrive by webhook.
2. **Later:** let businesses verify their own domains.
3. **Abstraction:** keep sending behind an `EmailProvider` interface.
4. **Growth:** move to **SES with Tenants**, for per-customer reputation isolation and about 9× lower cost per email.

### 5.2 WhatsApp

| Option | Fees | Multi-tenant onboarding | Verdict |
|---|---|---|---|
| **Meta Cloud API direct (Tech Provider)** | Meta per-message fees only (customer pays Meta) | Embedded Signup; cap 10/week until verified, then 200 | **Choice** |
| Twilio | +$0.005 per message on top of Meta | Not stated on the pricing page | Fallback |
| 360dialog | €49 per number/month, no markup on Meta fees | Managed/self onboarding | Alternative |

### 5.3 Background jobs and scheduling

| Option | Cost | Retries / idempotency | Verdict |
|---|---|---|---|
| In-process cron on Render free | Free | Manual; **does not run while the service sleeps** | Rejected |
| Render Cron Job (previous) | $1/mo minimum | Manual | Only as a trigger |
| Supabase Cron (pg_cron) | Included | Manual; ≤ 8 concurrent jobs | Alternative |
| **pg-boss** (Postgres queue) | Free, uses our Postgres | Retries with backoff, dead-letter, cron, singleton keys | **Choice** |
| BullMQ + Redis | Redis from $10/mo | Strong | Extra datastore |
| Inngest / Trigger.dev | Free tiers, then $10–99/mo | Built in | Vendor lock-in |

### 5.4 Hosting

| Option | Free tier | Paid entry | Verdict |
|---|---|---|---|
| **Render** | Static sites free; web services sleep after 15 min | **Starter $7/mo always-on**; Hobby workspace $0 | **Keep**: static site + $7 always-on service (needed for webhooks and pg-boss) |
| Railway | $1 credit; sleeps | $5/mo | Alternative |
| Fly.io | No free tier for new orgs | ~$2/mo machines | Alternative |
| Vercel | Hobby free (commercial-use terms to check) | $20/seat | Possible for the SPA only |

### 5.5 Database and auth

| Option | Free | Paid entry | Verdict |
|---|---|---|---|
| **Supabase** (Postgres + Auth + RLS) | 500 MB, 50k MAU, pauses after 1 week idle | Pro $25/mo: daily backups (7 days) | **Keep**; move to Pro before the first customer |
| Neon + Clerk | Generous free tiers | Clerk B2B orgs add-on $100/mo past 100 orgs | Two vendors; more plumbing |
| Firebase | Free tier | Pay-as-you-go | NoSQL is a poor fit for ledgers and audit |

### 5.6 Backend, frontend, AI, money

| Layer | Options | Choice | Why |
|---|---|---|---|
| Backend | Fastify / Express / NestJS / FastAPI | **Fastify + TypeBox or Zod** | Built-in JSON-schema validation; schemas double as CSV contracts; same language as the frontend |
| Frontend | React + Vite SPA / Next.js | **React + Vite SPA** | A signed-in dashboard needs no SEO or server rendering; free static hosting |
| AI gateway | OpenRouter / direct provider | **OpenRouter with zero data retention enforced** | Model choice and fallbacks; 5.5% fee on credits is small at MVP volume; OpenAI-compatible client keeps switching easy |
| Money | Dinero.js v2 / currency.js / big.js / Intl | **Dinero.js v2 + Intl.NumberFormat** | Integer minor units with ISO currency objects; currency.js uses floats |

### 5.7 Recommended stack

| Layer | Choice | MVP cost/month | Migration path |
|---|---|---|---|
| Frontend | React + Vite + TS + Tailwind (Render static site) | $0 | Next.js only for a marketing site |
| API + worker | Fastify on Render Starter (always on) | $7 | Any Node host (Railway, Fly.io) |
| Database + Auth | Supabase (EU region for MVP; Pro before customers) | $0 → $25 | Postgres dump; auth migration is the harder part |
| Jobs | pg-boss on Supabase Postgres | $0 | Inngest or Trigger.dev if workflows grow |
| Email | Resend → Amazon SES with Tenants | $0 → $20 | `EmailProvider` interface |
| WhatsApp | Meta Cloud API (Tech Provider, Embedded Signup) | Meta per-message fees (paid by each business) | Twilio as fallback |
| AI | OpenRouter (ZDR) | Usage + 5.5% | Direct provider via OpenAI-compatible client |
| Money | Dinero.js v2 + Intl | $0 | — |

**Estimated platform cost at MVP:** about **$7–52 per month** plus usage.

## 6. Impact on the 7-day plan

| Build day | Was | Proposed |
|---|---|---|
| Before day 1 | — | **Start Meta business verification and app review**; create the Resend account and a sending subdomain (needs founder approval and a domain) |
| 1 | Foundations | Same; Supabase in the EU region; pg-boss set up |
| 2 | Import + payments | Same, with the **ISO currency table** and string amounts in the API |
| 3 | Rules engine + holds | Same, plus **channel opt-in and opt-out** per contact |
| 4 | Drafts + priority | Same, plus **WhatsApp template variables** for the same draft |
| 5 | Approval + re-check + sending | Email via **Resend** (test addresses); **WhatsApp via Meta test number** |
| 6 | Responses, scheduling, audit | Daily job via **pg-boss**; **inbound webhooks** (Resend, WhatsApp) feed "Record a reply" |
| 7 | Hardening + demo | Same |

**Realism:** WhatsApp adds real work (templates, webhooks, opt-in records). The 7-day MVP can **demonstrate** WhatsApp only with Meta's test number. Real WhatsApp for real businesses depends on Meta's verification, which **may take longer than the build**. If time runs short, WhatsApp sending is the first item to move to after the MVP; the safety rules are not cut.

## 7. Documents that will change after approval

| Document | Changes |
|---|---|
| NoChase PRD v2 and the Complete PRD | Launch market, channels, currency rules, stack, risks, decision register (C5, D1, D5, D7 superseded) |
| Architecture (Task 4) | §6 money (all exponents, strings in API, BigInt/Dinero), §2/§11 email and WhatsApp providers, pg-boss jobs, webhooks, data residency |
| ERD | `currencies` table (code, exponent, active_from, withdrawn_on); `invoices.currency_exponent`; contact channel fields (`whatsapp_number`, `whatsapp_opt_in_at`, `whatsapp_opt_in_source`, per-channel opt-out); `reminder_drafts.channel`; `send_attempts.provider`, `provider_message_id`; `inbound_messages` table |
| Wireframes | Channel choice and opt-in status in W4, W6, W7; opt-in capture form; WhatsApp template preview |
| Policies | Opt-in, opt-out per channel, template wording rules, terms forbidding collection agencies |

## 8. Approval request

**Request to Razeen Shaheed:** please approve or change:

| # | Item | Recommendation |
|---|---|---|
| CR-1 | Add WhatsApp (Meta Cloud API, opt-in only, utility templates, one reminder per cycle across channels) | Approve; MVP demo on test number |
| CR-2 | Worldwide launch; EU region for MVP; legal review per target region before real use | Approve |
| CR-3 | All active ISO 4217 currencies with exponents 0/2/3; reject non-money codes; CLF/UYW excluded | Approve |
| CR-4 | Stack changes: Resend → SES, Meta Cloud API, pg-boss on Render Starter ($7), Supabase Pro before customers, Dinero.js | Approve, including spend |
| CR-5 | Start Meta business verification and register a sending domain (company accounts) | Approve |

## 9. Sources (accessed 2026-11-20)

**WhatsApp (Meta):**
- developers.facebook.com/docs/whatsapp/pricing
- developers.facebook.com/docs/whatsapp/messaging-limits
- developers.facebook.com/docs/whatsapp/embedded-signup
- developers.facebook.com/docs/whatsapp/on-premises/sunset
- developers.facebook.com/docs/whatsapp/solution-providers/get-started-for-tech-providers
- developers.facebook.com/docs/whatsapp/cloud-api/guides/send-messages
- developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
- developers.facebook.com/docs/whatsapp/cloud-api/webhooks/payload-examples
- developers.facebook.com/docs/whatsapp/cloud-api/phone-numbers
- developers.facebook.com/docs/whatsapp/updates-to-pricing/new-template-guidelines
- template library and template categorisation pages
- whatsappbusiness.com/policy/
- twilio.com/en-us/whatsapp/pricing
- 360dialog.com/pricing

**Currencies:**
- SIX ISO 4217 List One and List Three: https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml
- Unicode CLDR `currencyData.json`: https://github.com/unicode-org/cldr-json
- Stripe currencies: https://docs.stripe.com/currencies
- MDN `Intl.NumberFormat`: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat
- PostgreSQL numeric types: https://www.postgresql.org/docs/current/datatype-numeric.html
- Dinero.js: https://www.dinerojs.com/docs

**Compliance:**
- GDPR: https://eur-lex.europa.eu/eli/reg/2016/679/oj
- ePrivacy: https://eur-lex.europa.eu/eli/dir/2002/58/oj
- ICO direct-marketing guidance: https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/
- FTC CAN-SPAM guide: https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business
- FCC robocalls and texts: https://www.fcc.gov/consumers/guides/stop-unwanted-robocalls-and-texts
- Canada CASL (statute): https://laws-lois.justice.gc.ca/eng/acts/E-1.6/
- Australia Spam Act: https://www.legislation.gov.au/C2004A01214/latest
- Brazil LGPD: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm
- Singapore PDPA: https://sso.agc.gov.sg/Act/PDPA2012
- India DPDP: see Task 2 and PRD sources

**Stack:**
- **Email:**
  - https://aws.amazon.com/ses/pricing/
  - https://docs.aws.amazon.com/ses/latest/dg/tenants.html
  - https://resend.com/pricing
  - https://postmarkapp.com/pricing
  - https://www.mailgun.com/pricing/
  - https://www.twilio.com/en-us/products/email-api/pricing
- **Hosting:**
  - https://render.com/pricing
  - https://render.com/docs/free
  - https://railway.com/pricing
  - https://docs.fly.io/about/pricing
  - https://vercel.com/pricing
- **Database and auth:**
  - https://supabase.com/pricing
  - https://neon.com/pricing
  - https://clerk.com/pricing
- **Jobs:**
  - https://www.inngest.com/pricing
  - https://trigger.dev/pricing
  - https://github.com/timgit/pg-boss
- **Other:**
  - https://openrouter.ai/docs/faq
  - https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/

## 10. Reference test output

```text
﻿[PASS] USD '12.5' -> 1250 (2 decimals)
[PASS] JPY '1500' -> 1500 (0 decimals)
[PASS] JPY '1500.5' rejected (no decimals allowed)
[PASS] KWD '12.345' -> 12345 (3 decimals)
[PASS] KWD '12.3456' rejected (max 3 decimals)
[PASS] lowercase ' bhd ' accepted
[PASS] XAU (gold) rejected as not money
[PASS] XTS (testing code) rejected
[PASS] CLF rejected in MVP (4-decimal fund unit)
[PASS] HRK rejected for new invoices (withdrawn 2023-01)
[PASS] unknown 'ABC' rejected
[PASS] round-trip KWD 12345 -> '12.345'
[PASS] round-trip JPY 1500 -> '1500'
[PASS] round-trip USD 1250 -> '12.50'
[PASS] IRR invoice of ~USD 100M exceeds JS Number safe integer (so API uses strings)
[PASS] ...but fits in Postgres bigint
[PASS] string transport keeps it exact

17/17 checks passed
exit code: 0
```
