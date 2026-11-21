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

![Desktop dashboard (1440 px wide): Needs you today, paid after reminder, reminders by channel, outstanding by age, explained priority list, client replies and invoice status](docs/design/ui/nochase-dashboard-desktop.png){height=120}

![Phone view, part 1 (390 px wide)](docs/design/ui/nochase-dashboard-mobile-1.png){height=118}
![Phone view, part 2: the cards stack in one column](docs/design/ui/nochase-dashboard-mobile-2.png){height=118}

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
