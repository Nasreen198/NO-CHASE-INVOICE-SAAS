# NoChase: PRD Analysis and Implementation Plan

- **Prepared by:** Claude (AI pair) for Nasreen Banu A, following Prompt 1 (`docs/prompts/01-nochase-prd-to-implementation-planning-prompt.md`)
- **Date:** 2026-11-22 · updated the same day: launch market decided as **worldwide** (E2 answered)
- **Reviewer / approver:** Razeen Shaheed
- **Status:** Planning only. **No code has been written.** Nothing in this document is approved until you (and Razeen, where marked) decide.
- **Readiness:** 🔴 **BLOCKED for Milestone 1** (UI design gate and four blocking decisions). Planning is complete.

```callout
**What was checked, and how.**
- **Read in full:** PRD v2.1 (now v2.2), Complete PRD v1.1 (now v1.2), the Task 2 state machine and safety cases, the acceptance criteria, the Task 4 architecture, ERD and sequence, the wireframes, the dashboard mockup, CR-09 and the fixtures.
- **Checked against official provider pages on 2026-11-22:** Resend pricing and docs, Supabase Auth SMTP, connections, RLS and pausing docs, and the Twilio WhatsApp sandbox and key-concepts docs.
- **Not checked:** whether Render's free web service can reach Supabase's IPv6-only direct connection (Render docs not read). It is listed as an open technical question, not as a fact.
```

---

## A. Executive understanding

**What we are building:** NoChase, a non-collecting invoice follow-up assistant for small B2B service businesses. It does not collect money, create invoices or keep accounts. It makes sure the right reminder goes to the right person at the right time, and that **no wrong reminder is ever sent**.

**How the system works (one connected workflow):**
1. **Import:** the business uploads invoices and payments from a CSV export (Tally, Zoho). Strict validation; the whole file is blocked if any row is wrong (D8 proposed).
2. **Calculate:** code computes each invoice's balance after partial payments, credit notes and reversals, in its own currency (bigint minor units, ISO exponent 0/2/3).
3. **Decide:** a rules engine gives every invoice a status, a reason ("Why unpaid") and a next step. The chase gate G1–G11 decides whether a reminder is allowed today. Holds (promise, dispute, "client says paid", missing PO, manual) stop reminders.
4. **Prioritise:** a ranked list explains why each client is first (F7).
5. **Draft:** one combined reminder per client from templates (AI wording is P1), fact-checked against a snapshot of the facts (F8, F3).
6. **Check the recipient** (F9), then **a person approves** the exact content (content hash).
7. **Final re-check** just before sending (F4): the gate runs again with today's data.
8. **Send** by email (Resend) or WhatsApp (Twilio, opted-in contacts only), to test inboxes and sandbox phones only, with an idempotency key.
9. **Track** replies (manual categories; AI suggestion P1) and payments; **schedule** the next action; escalate to a person after 3 unanswered reminders; **settle** when the balance is 0.

**Who uses it:** a business owner (Admin) and optionally employees (Member, Viewer). The invoice's client only receives messages.

**Stack (developer-confirmed 2026-11-21):** React + Vite + TS + Tailwind + shadcn/ui on a Render static site; Fastify + pg-boss on a Render free web service; Supabase Postgres + Auth with RLS (screens read directly from Supabase); OpenRouter free models; Resend; Twilio. $0/month.

## B. PRD health check

| Area | Assessment |
|---|---|
| Product definition | **Strong.** Clear purpose, one workflow, ten features mapped to stages, clear non-goals |
| Business rules | **Strong.** Chase gate, holds, money and date rules are precise and already executable in `reference_rules.py` (checks pass: 50/50, 74/74) |
| P0 requirements | **Strong.** FR-01 to FR-22 all have description, behaviour, acceptance criteria, dependencies and edge cases |
| P1/P2 requirements | **Weak.** FR-23 to FR-27 are outline only (no acceptance criteria), yet WhatsApp (FR-27) is now in the demo scope |
| Tests | **Strong.** AC-01–AC-15, US-01–US-15, 35 AT tests in 7 groups, AT-F1/F7/F8/F9/SND/JOB/ESC, 20 fixtures |
| Architecture docs | **Inconsistent.** The Task 4 architecture, ERD and sequence still describe the replaced stack, and use different table names from PRD §10 |
| Integrations | **Partly wrong.** Three provider facts in the PRD do not hold on the free tiers (Resend recipients, Twilio sandbox templates, Supabase Auth email). See C |
| Security | **Good intent, one hole.** The direct-read design needs `security_invoker` views, which the PRD does not state |
| Design | **Partial.** High-fidelity dashboard only; 11 screens are wireframes |
| Decisions | **Mostly open.** D1–D9 are "Proposed"; the launch market is now decided (worldwide, C9, 2026-11-22); Task 4 approvals A1–A10 unanswered |

**Overall:** the product logic is ready to build. The **platform details are not**: several free-tier facts change how email, WhatsApp, login and screen reads must work. These need decisions before Milestone 1.

## C. Anomalies

Each item: the problem → why it matters → if ignored → recommendation → decision needed?

### CRITICAL

**C1. Database views ignore row-level security by default.**
- **Problem:** the confirmed design has screens reading **directly from Supabase**, and FR-21 says computed fields (balance, status, reason) come from views or functions. Supabase docs: "Views bypass RLS by default because they are usually created with the `postgres` user."
- **Why it matters:** tenant isolation is a core promise (FR-01, AC-15).
- **If ignored:** any user could read every business's invoices through a view. A cross-tenant data leak.
- **Recommendation:** every view is created `with (security_invoker = true)` (Postgres 15+); functions exposed to the browser are `security invoker`; a CI test checks that user A sees 0 rows of business B **through every view**. Add as REQ-SEC-001.
- **Decision needed:** no (it implements an approved rule), but you should know it changes the schema work in Milestone 1.

### HIGH

**H1. Resend can only email the account's own address without a verified domain.**
- **Problem:** Resend's docs: the `resend.dev` testing domain "can only send emails to the email address associated with your Resend account." Sending anywhere else needs a verified domain. The PRD says "test inboxes" (plural) and "$0".
- **Why it matters:** FR-16 tests and the demo need at least one inbox; multi-inbox tests (wrong recipient, two clients) need more.
- **If ignored:** sends fail with HTTP 403 in Milestone 5.
- **Recommendation:** for the demo, use **only the Resend account's own email** as the test inbox, and the Resend simulation addresses (`delivered@`, `bounced@`, `complained@resend.dev`) for automated tests. A real domain (about $10–15/year) is a paid item for later.
- **Decision needed:** **yes** (E4).

**H2. Twilio's WhatsApp sandbox cannot use our own message templates.**
- **Problem:** Twilio docs: "You can't use custom message templates with the Sandbox." Business-initiated messages may only use the sandbox's pre-approved templates (appointment reminders, order notifications, verification codes). Free-form messages are allowed only within 24 hours after the tester messages the sandbox. The PRD (§9.7, FR-16, FR-27) says reminders use "approved utility templates".
- **Why it matters:** the WhatsApp reminder as specified cannot be demoed for free.
- **If ignored:** Milestone 5/7 WhatsApp work fails or quietly becomes something else.
- **Recommendation:** keep WhatsApp **P1**. In the demo, send the reminder as a free-form message inside the 24-hour window that opens when the tester sends `join <code>`, and label it "demo only". Real template approval needs a registered WhatsApp sender (Meta approval), which is a pilot-phase item. The sandbox session also expires 3 days after joining; the sandbox sends at most 1 message every 3 seconds; and per Twilio it is "for testing and discovery purposes only".
- **Decision needed:** **yes** (E5).

**H3. Reply capture contradicts itself.**
- **Problem:** PRD §9.7 sets **Reply-To = the business's email** and also says "inbound replies arrive by webhook and appear in Record a reply". If Reply-To is the business's own inbox, the reply never reaches NoChase. Resend inbound works only at a verified domain or the account's `<id>.resend.app` address.
- **Why it matters:** F6 (paste a reply) and the response flow.
- **If ignored:** a feature is promised that cannot work as written.
- **Recommendation:** for the MVP keep **Reply-To = business email** (businesses see replies in their own inbox, which is what they expect) and keep **manual recording / paste a reply** (FR-17 P0). Remove "inbound webhook" from the MVP and move it to a later phase. WhatsApp replies **do** reach NoChase by Twilio webhook, so keep that path.
- **Decision needed:** **yes** (E6).

**H4. The Task 4 architecture still describes the old stack.**
- **Problem:** `payments-architecture.md` (summary, diagram, components table), `payments-sequence.mmd` and approval items A7, A9, A10 refer to Apps Script, MailApp, HMAC to Apps Script and Render Cron, which were replaced on 2026-11-21. A8 sets an AI budget of ₹500 per organisation, which no longer applies to free models.
- **If ignored:** whoever builds from the architecture builds the wrong thing.
- **Recommendation:** `docs/implementation/architecture.md` records the current architecture; mark A7/A9/A10 as superseded and A8 as replaced by a per-business daily AI request cap. Update the Task 4 file itself only after Razeen decides (never silently).
- **Decision needed:** **yes** (E8).

**H5. The ERD and the PRD data model disagree.**
- **Problem:**

| Item | PRD §10 (v2.1) | ERD (Task 4) |
|---|---|---|
| Tenant table | businesses | organizations |
| Drafts | reminders (invoice_ids[] array) | reminder_drafts + reminder_draft_invoices |
| Sends | deliveries (email + WhatsApp) | send_attempts (email only) |
| Audit | audit_events | audit_logs |
| AI log | ai_calls | ai_usage |
| Line items | **"Not added"** | invoice_lines **present** |
| Contacts | contacts table (phone, WhatsApp opt-in) | billing contact on customers |
| Disputes, responses | disputes, customer_responses tables | inside invoice_holds; no responses table |
| Escalation tasks | **no table** (FR-19 needs one) | followup_tasks |

- **If ignored:** migrations, RLS policies and tests are written twice or wrongly.
- **Recommendation:** use **PRD §10 names** (newer, includes WhatsApp), keep the ERD's **join table** for draft↔invoice (safer than an array for constraints), **add followup_tasks**, **drop invoice_lines** (PRD scope), keep contacts as a table. Record as change CHG-01.
- **Decision needed:** **yes** (E7).

**H6. Launch market: India (PRD) vs worldwide (CR-09). ✅ Resolved 2026-11-22.**
- **Problem:** PRD C5 says India; CR-09 (unapproved) says worldwide. D7 (all ISO currencies) already follows CR-09. The default time zone (Asia/Kolkata), Indian number formatting, the legal list (DPDP, MSMED) and the hosting region (D9) all depend on this.
- **Recommendation:** decide CR-09 first. The build can support all currencies either way (it is already designed for it); the main effect is on defaults, legal notes and the region.
- **Decision needed:** answered. **You decided worldwide on 2026-11-22**: small B2B businesses anywhere (decision C9). PRD v2.2 and Complete PRD v1.2 were updated: no country default for time zone or number format, USD examples, five-region legal items, EU (Frankfurt) recommended for hosting (D9, still Razeen's call).

### MEDIUM

**M1. Supabase Auth's built-in email only reaches team members.**
- **Problem:** Supabase docs: without custom SMTP, Auth sends only to the project's team members, about **2 messages per hour**. FR-01 "invite users" and magic links won't work for other addresses.
- **Recommendation:** demo users are created in the Supabase dashboard (auto-confirmed) or use team-member emails; password login for the demo. Custom SMTP through Resend needs a domain (see H1).
- **Decision needed:** yes (E9).

**M2. pg-boss needs a session-capable database connection.**
- **Problem:** on the free plan the direct connection is **IPv6-only**; the transaction pooler (port 6543) drops session features (advisory locks, LISTEN/NOTIFY, prepared statements) that job queues rely on.
- **Recommendation:** connect the backend through the **session pooler** (port 5432, IPv4). Verify in Milestone 1 with a real pg-boss job. Whether Render can use the IPv6 direct connection is **unverified**.
- **Decision needed:** no (engineering detail inside the approved stack).

**M3. The free backend can stop mid-job.** Render's free service sleeps after 15 minutes without incoming requests, so a long daily job may be interrupted, and the 08:00 schedule only runs when the service is awake.
- **Recommendation:** jobs are idempotent (already required); keep each job small (per business); the "Run daily job now" button keeps the request open while it runs; the result is shown on the dashboard.
- **Decision needed:** no.

**M4. The OpenRouter free quota is shared by all businesses.** 50 requests/day per **account**, not per business.
- **Recommendation:** add a per-business daily AI cap (e.g. 10) and a global stop at 45. This replaces A8 (the per-organisation AI budget).
- **Decision needed:** yes (part of E10).

**M5. WhatsApp is in the demo scope but FR-27 has no acceptance criteria.** P1/P2 items are "outline level".
- **Recommendation:** write full acceptance criteria for WhatsApp before Milestone 7 (draft in the Milestone 7 plan).
- **Decision needed:** no (will be presented for approval with Milestone 7).

**M6. The acceptance-criteria document uses PRD v1 terms.** "paid" vs "settled", a 2-decimal currency list, and **Australia/Sydney** as the test time zone.
- **Recommendation:** keep the expected results (they match `reference_rules.py`) but map the terms in the traceability file. Do not rewrite the Task 3 document without approval.
- **Decision needed:** no.

**M7. Only the dashboard has a high-fidelity design.** See the UI gate (E1).

**M9. The reference rules still rejected JPY. ✅ Fixed 2026-11-22.**
- **Problem:** `reference_rules.py` (Task 3) has a v1 list of unsupported currencies (JPY, KWD, …), and `check_task03.py` asserts AT-CU-04 "JPY not supported". D7 and C9 accept all active ISO currencies, and the fixtures already contain JPY and KWD rows.
- **Recommendation:** the build follows D7/C9. Fixture parity (REQ-DATA-001) covers the chase gate, balances and statuses, **not** the v1 currency list. AT-CU-04 is marked superseded in the Complete PRD. The Task 3 script stays unchanged as the Task 3 record unless you want it updated.
- **Resolution (2026-11-22, at your request):** `reference_rules.py` now accepts every listed ISO currency with its own decimals (JPY 0, KWD 3) and rejects non-money, fund and withdrawn codes. AT-CU-04 now tests `XAU`. `check_task03.py` passes 74/74; all other checks still pass.

**M8. Resend: the PRD says "inbound included" but inbound mail counts towards the 3,000/month quota.** Minor, but the quota note must say so if inbound is used later.

### LOW

**L1. The 3-day freshness rule blocks demos.** If the payments CSV is older than 3 days, every send is blocked (correctly). Before each demo, re-import payments or move the evaluation date. Add a demo checklist item.

**L2. Supabase free projects pause after 7 days with low activity.** Restore is one click within a year. Add to the demo checklist.

**L3. Approval expiry (48 h) vs a send waiting for the daily limit.** A queued send may outlive its approval; it then needs re-approval. This is acceptable and safe, but the UI must say why.

**L4. The founder alert email (NFR logging) can only go to the Resend account's own address** under H1.

**L5. Backups:** "nightly db dump" has no scheduler on the free plan. Use a manual dump before demos.

### RECOMMENDATIONS

- **R1.** Reuse `reference_rules.py` and the fixtures as the golden test set: the TypeScript rules module must produce the same 20 results.
- **R2.** Add a demo-mode banner and an allowlist check in the backend (already in PRD); show the allowlist in Settings.
- **R3.** Generate API types from the Fastify schemas, and database types from Supabase, to keep the browser and the API in sync.

## D. Missing information

Only what blocks or materially changes the work:
1. The approved UI design prompt and reference, and how the 11 non-dashboard screens should look (E1).
2. ~~CR-09 decision: India or worldwide (E2)~~ answered: worldwide (2026-11-22).
3. Founder sign-off on the stack decisions D1, D5, D7, D9 (E3).
4. The test inbox address and the sandbox tester phone number(s) (assets).
5. Accounts: Supabase, Render, Resend, Twilio, OpenRouter (you create them; I never handle the keys).

## E. Decisions required from you

| # | Question | Why it matters | Recommendation | Alternatives | Blocks |
|---|---|---|---|---|---|
| E1 | **UI gate:** do you approve the dashboard mockup (dark, orange accent #FF4D1A, Inter) as the design system, and should the other 11 screens follow it using the wireframes W1–W12? | Milestone 1 cannot start without it (hard gate) | Approve; the other screens follow the same tokens, one screen mockup per milestone for your review before its UI is built | Provide your own references per screen | **Milestone 1** |
| E2 | ✅ **Answered 2026-11-22: worldwide** (small B2B businesses anywhere) | Defaults, legal notes, region | Done: PRDs updated; inform Razeen | Keep India; worldwide later | Milestone 1 (defaults) |
| E3 | **Founder sign-off** on D1 (Resend + Twilio), D5 (pg-boss), D7 (all ISO currencies), D9 (region) (Razeen) | They are "pending" | Approve as confirmed by you on 2026-11-21; D9 = EU (Frankfurt) for the worldwide launch | — | **Milestone 1** (D5, D9), Milestone 5 (D1) |
| E4 | **Email test recipients** (H1) | Resend only sends to the account's own email without a domain | Account's own email + Resend simulation addresses; no domain in the demo | Buy a domain (~$10–15/yr, Razeen approval) | Milestone 5 |
| E5 | **WhatsApp in the demo** (H2) | Sandbox can't use our template | P1; free-form inside the 24-hour window, labelled demo-only | Postpone WhatsApp to after the MVP; or register a real sender (Meta approval, pilot phase) | Milestone 7 |
| E6 | **Reply capture** (H3) | Reply-To vs inbound webhook | Reply-To = business; manual / paste a reply; WhatsApp replies by webhook | Reply-To = NoChase inbound address (business no longer sees replies directly) | Milestone 6 |
| E7 | **Data model names** (H5) | One schema for migrations, RLS and tests | PRD §10 names + join table + followup_tasks; no invoice_lines | ERD names | **Milestone 1** |
| E8 | **Task 4 approvals A1–A10** (H4) | Pending since Task 4 | Approve A1–A6; mark A7, A9, A10 superseded; replace A8 with the AI cap (E10) | — | Milestone 1 (A2, A5) |
| E9 | **Demo login** (M1) | Supabase email only reaches team members | Users created in the dashboard, password login | Custom SMTP (needs a domain) | Milestone 1 |
| E10 | **Defaults:** D2 any Admin/Member approves; D3 recorded payment = verified; D4 48 h expiry; D6 grace 3 / gap 7 / claim 5 business days / freshness 3 / escalation 3; D8 block whole CSV; AI cap 10 per business per day | Behaviour of the rules engine | Accept all as proposed | Change any value | Milestones 2–5 |

## F. Asset requirements

Everything below comes from you (or Razeen). I will not create substitutes. Full list: `assets.md`.

| Asset | Needed for | Blocks |
|---|---|---|
| Approved UI design prompt + reference (E1) | All UI | **Milestone 1** |
| Logo / brand mark (or approval to use the text logo "N NoChase" from the mockup) | App header, login | Milestone 1 (UI) |
| Supabase project URL + anon key + service key (you enter them in Render) | Database, auth | **Milestone 1** |
| Render account with the GitHub repo connected | Deploys | **Milestone 1** |
| Demo user emails (team members) and roles | Login tests | Milestone 1 |
| Reminder template wording: first, follow-up, partial, broken promise, PO request | Drafts | Milestone 4 |
| Resend API key; the account's own email as test inbox | Email | Milestone 5 |
| Twilio trial account, sandbox code, tester phone numbers who joined | WhatsApp | Milestone 7 |
| OpenRouter API key and chosen free model | AI (P1) | Milestone 7 |
| Privacy notice / demo disclaimer wording | Login page | Milestone 7 |

## G. Proposed architecture

The confirmed stack, with the platform details this audit adds. Full write-up: `architecture.md`.

```mermaid
flowchart LR
    U[Browser] --> FE[React SPA<br/>Render static]
    FE -- login --> AUTH[Supabase Auth]
    FE -- reads: security_invoker views + RLS --> DB[(Supabase Postgres)]
    FE -- actions + JWT --> BE[Fastify + pg-boss<br/>Render free]
    BE -- session pooler 5432 --> DB
    BE -- redacted, capped --> OR[OpenRouter free]
    BE -- account inbox only --> RS[Resend]
    BE -- sandbox, 24 h window --> TW[Twilio]
    TW -. replies + status .-> BE
```

**Additions to the PRD architecture:**
1. Views with `security_invoker = true`; no `security definer` functions exposed to the browser (C1).
2. Backend → database through the Supabase **session pooler** (M2).
3. Email recipients limited to the Resend account's own address plus simulation addresses (H1).
4. No Resend inbound in the MVP; Twilio webhooks for WhatsApp replies and status (H3).
5. A per-business AI request cap (M4).

## H. Milestone game plan

Based on PRD §15, validated. Changes from §15: an explicit Milestone 0 (decisions and design gate), WhatsApp and AI moved together into Milestone 7, and the dashboard split so each milestone shows something working.

| # | Milestone | Requirements | Exit criteria (summary) |
|---|---|---|---|
| M0 | **Decisions and design gate** (now) | E1–E10, assets | All blocking decisions answered; UI approved; accounts ready |
| M1 | **Foundations** | FR-01, FR-22, NFR security/tenancy, REQ-SEC-001, REQ-OPS-001 | Login works; schema + RLS + views migrated; cross-tenant tests pass (0 rows through every table and view); `/health` deployed; design tokens in Tailwind |
| M2 | **Import and payments** | FR-02, FR-03, FR-04, FR-05 (F10) | 20 fixtures import; balances match; all CSV rejection rules pass; JPY/KWD round-trip |
| M3 | **Rules engine and holds** | FR-06, FR-07 (F2), FR-08 (F5), FR-09, FR-10 (F1), FR-18 | Rules module gives 20/20 fixture results identical to `reference_rules.py`; holds, promises, disputes, opt-outs work |
| M4 | **Priority and drafts** | FR-11 (F7), FR-12 (F8, F3 templates), FR-13 (F9) | Explained priority list; one draft per client; seeded fact errors 100 % caught |
| M5 | **Approval, final re-check and email sending** | FR-14, FR-15 (F4), FR-16 (email) | 1 approval = 1 email to the test inbox; 0 sends on every failed check; replay sends nothing; kill switch works |
| M6 | **Replies, scheduling, audit and dashboard** | FR-17 (manual), FR-19 (pg-boss + button), FR-20, FR-21 | Full flow S1–S4 on synthetic data; job idempotent; escalation after 3; audit trail complete; dashboard matches the approved design |
| M7 | **P1 extras, hardening and demo** | FR-27 WhatsApp (sandbox), FR-17 AI suggestion, FR-12 AI wording, FR-23 AI cap | Only if M1–M6 are 🟢. WhatsApp and AI acceptance criteria approved first; full regression; demo checklist |

**Never cut:** F1, F3, F4, F9, F10 and tenant isolation. **Cut first if time runs out:** M7 items.

## I. Dependency map

```mermaid
flowchart LR
    M0[M0 Decisions + design gate] --> M1[M1 Foundations]
    M1 --> M2[M2 Import + payments]
    M2 --> M3[M3 Rules + holds]
    M3 --> M4[M4 Priority + drafts]
    M4 --> M5[M5 Approval + re-check + email]
    M3 --> M6[M6 Replies, jobs, audit, dashboard]
    M5 --> M6
    M6 --> M7[M7 WhatsApp, AI, hardening, demo]
```

| Milestone | Needs from you | External dependency | Data dependency |
|---|---|---|---|
| M1 | E1, E3 (D5, D9), E7, E8, E9; Supabase + Render accounts | Supabase project, Render services | — |
| M2 | E10 (D8) | — | Fixtures |
| M3 | E10 (D3, D6) | — | M2 balances |
| M4 | Template wording | — | M3 statuses |
| M5 | E3 (D1), E4, E10 (D2, D4); Resend key | Resend | M4 drafts |
| M6 | E6 | pg-boss on the session pooler | M3, M5 |
| M7 | E5, AI model, Twilio and OpenRouter keys, testers joined | Twilio sandbox, OpenRouter | M6 |

**Parallel work:** inside a milestone, frontend screens can be built against the API schema while the backend is finished. Across milestones nothing runs in parallel, because each depends on the previous Green Gate.

## J. Documentation and file structure

Created now in `docs/implementation/`:

```text
docs/implementation/
├── 00-planning-report.md          this document (A–M)
├── implementation.md              master roadmap
├── architecture.md                current architecture (supersedes the Task 4 stack parts, once approved)
├── integration.md                 Supabase, Render, OpenRouter, Resend, Twilio
├── migration.md                   not applicable
├── decisions.md                   C1–C8, D1–D9 + D10–D16 (new)
├── requirements-traceability.md   FR / NFR / REQ → milestone → tests
├── risk-register.md
├── assets.md
├── testing-strategy.md
├── changelog.md                   CHG-01 to CHG-04 (proposed)
└── milestone-01-foundations/ … milestone-07-p1-hardening-demo/
    ├── milestone.md
    ├── test.md
    └── issues.md
```

`implementation-report.md` and `validation-report.md` are created **when each milestone is built and verified**, not before; empty files would be misleading.

## K. Risks

| Type | Risk | Level | Mitigation |
|---|---|---|---|
| Security | Views leak other tenants' rows (C1) | Critical | security_invoker views; tests through every view |
| Integration | Resend recipient limit (H1) | High | Account inbox + simulation addresses |
| Integration | WhatsApp sandbox limits (H2) | High | P1, free-form in 24 h window, demo-only label |
| Product | Reply capture design (H3) | High | Manual / paste a reply; Twilio webhook only |
| Execution | Architecture and data model drift (H4, H5) | High | Decide E7/E8 before M1; one schema |
| Product | Market decision (H6) | Closed | Decided: worldwide (2026-11-22) |
| Platform | Render cold start, sleep mid-job (M3) | Medium | Idempotent small jobs; warm-up; button |
| Platform | Supabase pause, no backups (L2, L5) | Low | Demo checklist; manual dump |
| Free tier | Shared AI quota (M4) | Medium | Per-business cap; templates fallback |
| Legal | Data protection, late-payment wording and retention unanswered in each launch region | Medium | Synthetic data only; no fees or interest text; no compliance claims |
| Execution | Seven build days, one developer | High | P0 first; M7 optional; Green Gates prevent hidden breakage |
| Execution | Mistaking developer confirmation for founder approval | Medium | Every decision records who decided it |

Full register: `risk-register.md`.

## L. Readiness status

| Item | Status |
|---|---|
| PRD analysis and plan | 🟢 Complete |
| Blocking decisions (E1, E3, E7, E8, E9) | 🔴 Open (E2 answered: worldwide) |
| UI design gate | 🔴 Waiting for approval |
| Accounts (Supabase, Render) | 🔴 Not created |
| **Overall for Milestone 1** | 🔴 **BLOCKED** |

## M. Next required action

1. **Answer E1** (UI design approval). This is the hard gate.
2. **Answer E7, E8, E9 and E10** yourself or with Razeen (E2 is done: worldwide).
3. **Ask Razeen** to sign off E3 (D1, D5, D7, D9), and tell him the market is now worldwide (C9).
4. **Create the Supabase project and Render account** (you enter all keys; send me only the project URL and the names you used).
5. Then I start **Milestone 1** and report against its Green Gate.

> "Please provide the approved UI design prompt and the reference image/design reference. Milestone 1 cannot begin until these are available."
