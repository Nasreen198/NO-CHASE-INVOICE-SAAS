# Payment Follow-Up: Architecture (Task 4)

- **Date:** 2026-11-19
- **Developer:** Nasreen Banu A · **Reviewer / approver:** Razeen Shaheed
- **Status:** Design for review. **No feature code has been written. Implementation starts only after the founder approves this design (§14).**
- **Companion files:**
  - wireframes: docs/design/payment-wireframes.md
  - ERD: docs/architecture/payments-erd.mmd
  - main sequence: docs/architecture/payments-sequence.mmd
- **Builds on:** NoChase PRD v2 and the Complete PRD (stack, rules, ten features). Proposed decisions D1–D9 there are still **proposed**.

```callout
**In short.**
- **Stack:** React SPA → Fastify API → Supabase Postgres with row-level security. Google Apps Script sends email (test inboxes only). A Render Cron Job runs the daily follow-up job. OpenRouter is optional AI under a budget.
- **Money:** `bigint` minor units plus a fixed ISO currency per invoice; payments must match it; totals are never summed across currencies.
- **Dates:** due dates are `date`; events are `timestamptz` (UTC); "today" is always the organisation's local date.
- **Safety:** every send needs an approval bound to a content hash and passes a final re-check. Sends are idempotent, so a retry can never send twice.
```

---

## 1. Scope and design decisions carried forward

| Carried from PRD | Status |
|---|---|
| Stack: React + Vite + TS, Tailwind, Node + Fastify, Supabase Postgres + Auth, OpenRouter, Apps Script + MailApp, Render | Proposed by founder brief; email path provisional (D1) |
| Test inboxes only; kill switch off by default | Confirmed (C6) |
| Rules in code, AI optional; AI never confirms payments, approves or sends | Confirmed principle |
| India launch; default time zone Asia/Kolkata; Mumbai region | C5 confirmed; D9 proposed |
| Defaults: grace 3, gap 7, claim check 5 business days, freshness 3, escalation after 3 | Proposed (D6) |

### 1.1 Changes from the PRD data model (flagged, not silent)

The brief for this task names specific tables. Where they differ from the PRD v2 model, the change is listed here for approval:

| PRD v2 | This design | Why |
|---|---|---|
| `businesses` | `organizations` | Brief's naming |
| `reminders` | `reminder_drafts` (+ `reminder_draft_invoices` join) | Brief's naming; one draft covers several invoices (F8) |
| `contacts` table | Billing contact fields on `customers` | MVP needs exactly one billing contact per customer; fewer tables |
| `holds` + `disputes` | One `invoice_holds` table with `type` (dispute is a type) | One place for every stop/hold condition; same status rules |
| `email_deliveries` | `send_attempts` | Clearer name; stores the idempotency key |
| — | `followup_tasks` (new, from brief) | Review dates, ended holds, broken promises, escalations, claim checks become explicit tasks for "Needs you today" |
| `customer_responses` | Not a table in the MVP: a confirmed reply writes a promise, hold or task, plus an audit log entry with the redacted text | Fewer entities; the audit log keeps the evidence |
| `invoice_lines` | Minimal (description, amount) | Brief asks for minimal lines; NoChase does not do tax or accounting |

## 2. System overview

```mermaid
flowchart LR
    U[Browser] --> FE[React SPA<br/>Render Static Site]
    FE -- login --> AUTH[Supabase Auth]
    FE -- HTTPS + JWT --> API[Fastify API<br/>Render Web Service]
    API -- verify JWT via JWKS --> AUTH
    API -- SQL as user, RLS --> DB[(Postgres<br/>Mumbai)]
    CRON[Render Cron<br/>08:00 IST] -- signed --> API
    API -- redacted text, budget-checked --> OR[OpenRouter]
    API -- HMAC + idempotency key --> GAS[Apps Script]
    GAS --> MAIL[MailApp → test inbox]
```

| Component | Responsibility | Never does |
|---|---|---|
| SPA | Screens W1–W12, input forms, shows results | Calculate balances, decide eligibility, hold secrets |
| API | Auth, validation, rules engine, drafts, approvals, final re-check, send orchestration, audit | Trust org IDs from the browser |
| Postgres | Data, constraints, RLS, append-only audit | — |
| Apps Script | Verify signature, enforce allowlist and quota, send, remember idempotency keys | Decide what to send |
| Cron | Wake the API daily | Send email directly |
| OpenRouter | Suggest wording and reply categories | See unredacted text or other orgs' data |

## 3. Authentication and authorisation

### 3.1 Authentication
- **Login:** Supabase Auth (email and password, or magic link). The SPA holds the session and sends `Authorization: Bearer <JWT>` to the API.
- **Token check:** the API verifies every JWT against `https://<project>.supabase.co/auth/v1/.well-known/jwks.json` (asymmetric signing keys enabled), checking expiry, audience and issuer. **Supabase recommends against verifying with the legacy shared secret.**
- **Membership lookup:** the API loads the user's `memberships` row. In the MVP there is one organisation per user, so the API gets `organization_id` and `role` from there. **The browser never supplies `organization_id`.**

### 3.2 Authorisation (roles)

| Capability | admin | member | viewer |
|---|---|---|---|
| Read invoices, timeline, audit | ✓ | ✓ | ✓ |
| Import, record payments/replies/promises/holds | ✓ | ✓ | — |
| Draft, edit draft | ✓ | ✓ | — |
| Approve | ✓ | ✓ unless `admin_only_approval` | — |
| Send / retry | ✓ | ✓ | — |
| Settings, kill switch, team, change billing contact after opt-out | ✓ | — | — |

Roles are checked in the API (route guard) **and** enforced by RLS policies (§4) as a second layer.

## 4. Tenant isolation

### 4.1 Rules
1. **Every table except `organizations` has `organization_id`.** The child tables `invoice_lines` and `reminder_draft_invoices` are reached only through a parent that has it.
2. **RLS is enabled on every table.** No table has a policy for the `anon` role.
3. **User requests use the user's JWT,** so RLS applies. The service-role key (which bypasses RLS) is used **only** by the daily job and the send worker. That code must filter by `organization_id` explicitly and is code-reviewed.
4. **An ID from another organisation returns `404 Not found`,** never 403, so nothing leaks. The attempt is logged as a security event.
5. **AI calls receive only the current organisation's redacted facts.**

### 4.2 RLS policy pattern (design; written as SQL for clarity, not yet applied)

```sql
-- helper: organisations the signed-in user belongs to
create function app.user_org_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select organization_id from public.memberships
  where user_id = (select auth.uid())
$$;

alter table public.invoices enable row level security;

create policy invoices_select on public.invoices for select to authenticated
  using (organization_id in (select app.user_org_ids()));

create policy invoices_write on public.invoices for insert to authenticated
  with check (organization_id in (
    select organization_id from public.memberships
    where user_id = (select auth.uid()) and role in ('admin','member')));

-- audit_logs: insert + select only; no update/delete policy => immutable for users
create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id in (select app.user_org_ids()));
```

### 4.3 Isolation tests (planned)

| Test | Expected |
|---|---|
| User A (org 1) selects invoices | Only org 1 rows |
| User A requests `/invoices/<org-2-id>` | 404; security event in org 1's audit log |
| User A imports a payment for an org 2 invoice number | Row error "Invoice not found"; org 2 unchanged |
| Two orgs with customer "Acme Studio Ltd" | Each sees only its own |
| Daily job (service role) | Every query has an explicit `organization_id` filter (code review + test with 2 orgs) |
| AI request payload | Contains only the current org's facts (unit test on payload builder) |

## 5. Data model

The full ERD is in `payments-erd.mmd` (rendered below).

```mermaid
erDiagram
    organizations ||--o{ memberships : has
    organizations ||--o{ customers : owns
    customers ||--o{ invoices : billed
    invoices ||--o{ invoice_lines : contains
    invoices ||--o{ payments : receives
    invoices ||--o{ promises : has
    invoices ||--o{ invoice_holds : has
    invoices ||--o{ followup_tasks : needs
    customers ||--o{ reminder_drafts : addressed
    reminder_drafts ||--o{ reminder_draft_invoices : covers
    invoices ||--o{ reminder_draft_invoices : included
    reminder_drafts ||--o{ approvals : approved_by
    reminder_drafts ||--o{ send_attempts : sent_via
    organizations ||--o{ audit_logs : records
    organizations ||--o{ import_batches : receives
    organizations ||--o{ ai_usage : tracks
```

### 5.1 Tables

| Table | Purpose | Key constraints |
|---|---|---|
| organizations | Tenant + settings | `time_zone` valid IANA; `sending_enabled default false` |
| memberships | User ↔ org + role | unique (user_id) in MVP; role check |
| customers | Client + billing contact + opt-out | unique (organization_id, lower(name)) |
| invoices | Invoice header | unique (organization_id, invoice_number); `total_minor > 0`; currency check; `due_date >= issue_date` |
| invoice_lines | Minimal lines | sum may differ from total (display only; total is authoritative) |
| payments | Payments, credit notes, reversals | `amount_minor > 0`; currency = invoice currency (trigger); unique (organization_id, dedupe_key) |
| promises | Promise to pay | partial unique: one `open` per invoice; amount ≤ balance at insert (API) |
| invoice_holds | Disputes and all holds | partial unique: one active dispute per invoice; manual hold requires `until_date` |
| reminder_drafts | One draft per customer per cycle | status check; `content_hash` not null when approved |
| reminder_draft_invoices | Invoices covered and their balance at draft time | PK (draft, invoice) |
| approvals | Approval bound to hash | partial unique: one active approval per draft |
| send_attempts | Sending log | unique (idempotency_key) |
| followup_tasks | "Needs you today" items | unique (organization_id, dedupe_key) |
| import_batches | Import record + file hash | unique (organization_id, type, file_sha256) warns on re-import |
| audit_logs | Append-only history | no update/delete grants |
| ai_usage | AI cost log | — |

### 5.2 Computed, never stored
- `balance_minor`
- position (`not_due` / `due_today` / `overdue`)
- `days_late`
- partially paid
- display status
- reason
- chase-gate result

These are produced by the rules module (pure functions) or SQL views. Storing them would let them go stale.

## 6. Money representation

### 6.1 Decision: integer minor units (`bigint`)

| Option | Pros | Cons | Decision |
|---|---|---|---|
| `bigint` minor units (paise/cents) | Exact; fast; same type in DB, API and JS (`number` is safe to 2^53, far above any invoice) | Need the currency's decimal places to convert | **Chosen** |
| `numeric(14,2)` | Exact in DB | JS has no decimal type; values become strings or floats in the API | Not chosen |
| Float (`double`, JS number with decimals) | — | Rounding errors (0.1 + 0.2) | **Never** |

### 6.2 Rules
1. **Paise, not rupees:** the API and DB carry `{ amount_minor: 6000000, currency: "INR" }`, never `60000.00` as a number.
2. **Supported currencies (D7, proposed):** INR, USD, GBP, EUR, AUD, SGD, AED, all with **2** decimal places. Others (e.g. JPY, KWD) are rejected in the MVP.
3. **Parsing from CSV:** exact string rule `^\d+(\.\d{1,2})?$`, converted with integer arithmetic (`"2500.5"` → 250050). No commas, no symbols, no negatives.
4. **Display:** INR uses Indian grouping (₹1,00,000.00); others use their usual format. This is display only.
5. **Arithmetic:** add and subtract integers only. Percentages and FX do not exist in the MVP.
6. **Balance** = total − Σ payments − Σ credit notes + Σ reversals (integers, same currency).

### 6.3 Currency isolation
- **Fixed currency:** `invoices.currency` is fixed after issue; changing it is rejected.
- **Matching payments:** a payment or credit with a different currency is rejected. A trigger enforces this in the DB and the API checks it first.
- **No cross-currency sums:**
  - totals in the dashboard and reminders are grouped **by currency**, never summed across currencies
  - the combined reminder (F8) shows one total per currency
- **AI cost budgets** are kept in the organisation's currency field `ai_monthly_budget_minor`. The cost estimate is converted from the OpenRouter USD price at a **fixed configured rate** for budgeting only. This is labelled as an estimate and never used for invoices.

### 6.4 Money test plan

| ID | Test | Expected |
|---|---|---|
| M-01 | Parse `"100000.00"` | 10000000 |
| M-02 | Parse `"2500.5"` | 250050 |
| M-03 | Parse `"1,00,000"`, `"₹500"`, `"-5"`, `"1.234"` | Rejected with format message |
| M-04 | 0.10 + 0.20 in minor units | 30 exactly |
| M-05 | Balance 100000.00 − 40000.00 | 6000000 (₹60,000.00) |
| M-06 | Overpayment 500.00 − 550.00 | −5000; settled + review flag |
| M-07 | Totals for INR and USD invoices | Two separate totals; no combined number |
| M-08 | EUR payment on INR invoice | Rejected; balance unchanged |
| M-09 | Format 6000000 INR | "₹60,000.00" (Indian grouping) |
| M-10 | Currency `" usd "` | Normalised to USD; `"JPY"` rejected as unsupported; `"US$"` invalid |

**Already executed today:** the reference check script (§13) implements M-01 to M-05, M-07, M-09 and M-10 and passes. M-06 and M-08 are covered by the Task 2/3 reference tests.

## 7. Date and time handling

### 7.1 Types

| Data | Type | Example | Why |
|---|---|---|---|
| issue_date, due_date, paid_on, promised_date, until_date, review_date | `date` (no time) | 2026-10-31 | Calendar dates in the business's world; no time zone shift |
| created_at, approved_at, attempted_at, audit `at` | `timestamptz` (stored UTC) | 2026-11-20T05:32:00Z | Exact moments |
| Organisation time zone | IANA text | Asia/Kolkata | Converts moments to local dates |

### 7.2 "Today"
- **Definition:** `today(org) = (now() at time zone org.time_zone)::date`.
- **Computed by:** the API (with `Intl` or `Temporal`) or SQL. **Every rule uses the organisation's today, never the server's date** (servers run in UTC).

### 7.3 Rules
- **Positions:** `not_due` if today < due; `due_today` if today = due; `overdue` if today > due. `days_late` = today − due.
- **Due date from terms:** due = issue + terms (calendar days). Due dates are not moved for weekends or holidays.
- **Grace and gap:** promise grace and the minimum reminder gap are calendar days. The claim check is **business days** (Mon–Fri; holidays not modelled in the MVP).
- **Sends** are scheduled for business days. A review date falling on a weekend is surfaced on the next business day.
- **Timeline display:** in the organisation's time zone with its abbreviation (IST). Audit exports carry UTC plus the zone.
- **DST:** Asia/Kolkata has none. Other zones are handled correctly because conversion uses the IANA database.

### 7.4 Date test plan

| ID | Test | Expected |
|---|---|---|
| D-01 | Due 2026-11-20, today 2026-11-19 / 20 / 21 (IST) | not_due / due_today / overdue (1 day) |
| D-02 | UTC 2026-11-20 20:00 → Asia/Kolkata | 2026-11-21 (overdue by 1 for due 11-20) |
| D-03 | UTC 2026-11-20 18:00 → Asia/Kolkata | 2026-11-20 23:30 → due_today |
| D-04 | Issue 2026-10-14 + 30 days | 2026-11-13 |
| D-05 | Claim 2026-11-24 (Tue) + 5 business days | 2026-12-01 |
| D-06 | Hold until Sat 2026-11-21 | Eligible Sun 22; send scheduled Mon 23 |
| D-07 | Promise 2026-11-25 + grace 3 | Held through 28th; broken on 29th |
| D-08 | `DD/MM/YYYY` in CSV | Rejected with example |

**Already executed today:** D-01 to D-07 run in the reference check script and pass.

## 8. Workflows: state diagrams

### 8.1 Invoice lifecycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> open : issue / import as open
    draft --> void : discard
    open --> settled : balance reaches 0
    settled --> open : payment reversed
    open --> void : void (no payments)
    void --> [*]
```

### 8.2 Reminder draft

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> blocked : fact / policy / gate fails
    blocked --> draft : regenerated
    draft --> approved : approve (hash stored)
    approved --> draft : edited or facts changed
    approved --> cancelled : approval expired
    approved --> queued : send requested
    queued --> blocked : final re-check fails
    queued --> sent : Apps Script sent
    queued --> queued : quota wait (next day)
    queued --> failed : send error
    failed --> queued : user retries (re-check runs)
    draft --> cancelled : dispute / opt-out / settled
    sent --> [*]
    cancelled --> [*]
```

### 8.3 Holds (including disputes and claimed paid)

```mermaid
stateDiagram-v2
    [*] --> active
    active --> released : until_date reached or user releases
    active --> resolved_upheld : dispute upheld (credit note / void)
    active --> resolved_rejected : dispute rejected (note)
    active --> verified : claimed paid, balance reached 0
    active --> not_found : claim check date passed
    released --> [*]
    resolved_upheld --> [*]
    resolved_rejected --> [*]
    verified --> [*]
    not_found --> [*]
```

### 8.4 Promise and follow-up task

```mermaid
stateDiagram-v2
    state Promise {
        [*] --> open
        open --> kept : payments since promise >= amount
        open --> broken : today > date + grace and not kept
        open --> cancelled : replaced or dispute opened
    }
    state Task {
        [*] --> todo
        todo --> done : user completes
        todo --> dismissed : user dismisses with note
    }
```

## 9. Workflows: sequence diagrams

### 9.1 Approve and send (main sequence, also in `payments-sequence.mmd`)

```mermaid
sequenceDiagram
    autonumber
    actor U as Approver
    participant API as Fastify API
    participant DB as Postgres (RLS)
    participant GAS as Apps Script
    U->>API: POST /reminder-drafts/D/approve (JWT)
    API->>DB: load draft, invoices (org-scoped)
    API->>API: fact + policy checks, chase gate
    API->>DB: insert approval (content_hash, expires_at)
    U->>API: POST /reminder-drafts/D/send
    API->>DB: lock draft FOR UPDATE
    API->>API: final re-check (hash, gate, balances, recipient, kill switch, allowlist)
    API->>DB: insert send_attempt (idempotency key), commit
    API->>GAS: signed POST (HMAC, key)
    GAS->>GAS: verify, allowlist, quota, key seen before?
    GAS-->>API: sent / quota_wait / duplicate (stored result)
    API->>DB: update draft, invoices, audit_logs
```

### 9.2 CSV import

```mermaid
sequenceDiagram
    autonumber
    actor U as Member
    participant API as Fastify API
    participant DB as Postgres
    U->>API: POST /imports/invoices (file)
    API->>API: sha256(file), parse, validate every row
    API->>DB: check existing invoice numbers, file hash
    API-->>U: preview (new, changes, errors), import_batch draft
    U->>API: POST /imports/{id}/commit
    alt errors > 0
        API-->>U: 422 fix errors first
    else 0 errors
        API->>DB: BEGIN, insert customers, invoices, lines, batch, audit, COMMIT
        API-->>U: committed (counts)
    end
```

### 9.3 Paste a client reply (AI, P1)

```mermaid
sequenceDiagram
    autonumber
    actor U as Member
    participant API as Fastify API
    participant DB as Postgres
    participant OR as OpenRouter
    U->>API: POST /replies/suggest (text, invoice ids)
    API->>API: redact emails, phones, account-like, PAN/GSTIN-like, UPI
    API->>DB: check AI budget (ai_usage this month)
    alt budget reached or AI off
        API-->>U: manual form (no AI)
    else within budget
        API->>OR: JSON-schema request, data_collection deny, max_tokens
        OR-->>API: category, date, amount, quote
        API->>API: validate schema, amount only if stated
        API->>DB: insert ai_usage
        API-->>U: suggestion (nothing changed yet)
    end
    U->>API: POST /replies/confirm (category, fields)
    API->>DB: create promise / hold / task, audit_logs (redacted text)
```

### 9.4 Daily job

```mermaid
sequenceDiagram
    autonumber
    participant CRON as Render Cron 08:00 IST
    participant API as Fastify /jobs/daily
    participant DB as Postgres (service role)
    CRON->>API: POST /jobs/daily (secret)
    loop each organization
        API->>DB: load settings, today(org)
        API->>API: evaluate open invoices (rules)
        API->>DB: upsert followup_tasks by dedupe_key (broken promise, hold ended, claim check, escalation)
        API->>DB: create drafts for ready customers (never send)
        API->>DB: re-queue quota_wait sends (each re-checked at send)
    end
    API-->>CRON: summary (evaluated, drafted, tasks, failed)
```

## 10. Approval checks

### 10.1 Content hash
`content_hash = sha256(canonical_json({subject, body, recipient_email, facts_snapshot}))`, with keys sorted and whitespace in the body preserved. The facts snapshot holds the invoice numbers, currencies, balance_minor values and due dates.

### 10.2 Invalidation triggers
An approval is invalidated (`invalidated_at` set, draft back to `draft`) when any of these happens:
- the subject, body or recipient is edited
- any covered invoice's balance or status changes
- the customer's billing email changes or the contact opts out
- `expires_at` passes (48 h, proposed D4)
- the approver's membership is removed

### 10.3 At send time
The send is refused unless all of these hold:
- an active approval exists
- the approval hash equals the draft's current hash
- the approver still has an approving role
- the final re-check passes

Bulk approval creates one approval row per draft and is offered only for drafts with no warnings.

## 11. Idempotency and retries

### 11.1 Idempotency keys

| Operation | Key | Effect of repeat |
|---|---|---|
| CSV import commit | `import_batches(org, type, file_sha256)` + batch id | Warning "already imported"; commit of same batch id is a no-op |
| Payment row | `dedupe_key = sha256(org, invoice_number, amount_minor, paid_on, reference)` | Rejected as duplicate |
| Send | `idempotency_key = draft_id + ":" + content_hash` | API returns stored result; Apps Script returns stored result without sending |
| Daily job tasks | `followup_tasks.dedupe_key = type + invoice_id + date` | No duplicate tasks or alerts |
| Daily job drafts | One open draft per customer | Existing draft reused |

### 11.2 Retry policy

| Call | Retries | Why |
|---|---|---|
| Apps Script send: **network timeout or 5xx** (outcome unknown) | 1 retry with the **same idempotency key** after 30 s | Safe: the script keeps processed keys (PropertiesService, 7 days) and returns the stored result instead of re-sending |
| Apps Script send: returned `failed` (script error) | **No automatic retry**; user sees "Send failed: retry?"; retry re-runs the final re-check | A person decides; nothing is sent twice |
| Apps Script quota_wait | Re-queued by the next daily job; re-checked before sending | Quota resets daily |
| OpenRouter 429/503 | 1 retry honouring `Retry-After`, then fall back | Bounded cost and latency |
| OpenRouter 402 / budget reached | No retry; templates or manual form | Cost control |
| DB serialization / deadlock | Up to 3 retries of the whole transaction | Standard safe retry |
| Daily job failure | Next run catches up; founder alerted | Job is idempotent |

### 11.3 Error handling contract
- **API errors:** `{ code, message, details }`.
  - 400 validation; 401 not signed in; 403 role.
  - 404 not found (including other organisations' IDs).
  - 409 conflict (blocked, approval invalid, duplicate).
  - 422 import has errors; 429 rate limited.
  - 502 upstream failure.
- **User messages** always say what happened and what to do next.

## 12. Model cost controls

| Control | Design |
|---|---|
| AI is optional | Every AI feature has a non-AI path (templates, manual reply form). AI off = product still complete |
| Per-organisation monthly budget | `organizations.ai_monthly_budget_minor` (default ₹500.00, proposed); checked **before** each call against `ai_usage` this month |
| Per-call limits | `max_tokens` (e.g. 400 for classification, 700 for wording); input capped (reply text truncated to 4,000 characters after redaction) |
| Platform cap | OpenRouter API key with a credit limit |
| Model choice | One small, low-cost model with a `models` fallback list; choice confirmed at build (open question) |
| Logging | `ai_usage`: purpose, model, tokens in/out, cost estimate, status |
| Circuit breaker | 5 consecutive AI failures in an organisation → AI suggestions paused for 1 hour; templates and manual forms used |
| No AI in loops | The daily job never calls AI; AI runs only on a user action |
| Privacy routing | `provider.data_collection: "deny"`; redaction before sending |

## 13. Test plan and what was run today

| Area | Tests | Run today? |
|---|---|---|
| Money | M-01 to M-10 (§6.4) | M-01–05, 07, 09, 10 in `scripts/check_task04.py`; M-06, M-08 in Task 2/3 scripts |
| Dates | D-01 to D-08 (§7.4) | D-01–07 in `scripts/check_task04.py` |
| Content hash | Edit changes hash; key order does not | In `scripts/check_task04.py` |
| Idempotency key | Same draft + hash → same key | In `scripts/check_task04.py` |
| Tenant isolation | §4.3 | Planned (needs DB); reference gate covers wrong-tenant (Task 3) |
| Approval invalidation | §10.2 | Planned (needs API) |
| Retries | §11.2 | Planned (needs Apps Script stub) |
| Diagrams | ERD and sequence render without errors | In `scripts/check_task04.py` (mermaid-cli) |

## 14. Founder approval request (before any implementation)

**Request to Razeen Shaheed:** please approve or change the items below. **No feature code will be written until this is approved in writing.**

| # | Item to approve | Recommendation |
|---|---|---|
| A1 | Wireframes W1–W12 as the MVP screen set | Approve |
| A2 | Data model in this document, including the changes in §1.1 (organizations naming, `invoice_holds` for disputes and holds, billing contact on customers, `send_attempts`, `followup_tasks`, no `customer_responses` table) | Approve |
| A3 | Money as `bigint` minor units, 2-decimal currency list (D7), no FX | Approve |
| A4 | Dates as `date` + `timestamptz`, organisation time zone, Asia/Kolkata default | Approve |
| A5 | Tenant isolation: RLS on every table, service role only in job/worker with explicit filters | Approve |
| A6 | Approval bound to content hash, 48 h expiry (D4), invalidation triggers | Approve |
| A7 | Idempotency keys and retry policy (§11), including one safe retry to Apps Script with the same key | Approve |
| A8 | AI cost controls (§12) and default monthly budget (₹500.00 per org, proposed) | Approve or set the amount |
| A9 | Provisional email path (Apps Script on a Workspace account), test inboxes only (D1) | Approve as provisional |
| A10 | Scheduler: Render Cron (≥ $1/month) (D5) | Approve spend |

## 15. Open questions

1. **Approval rights:** should Members approve by default, or Admins only (D2)?
2. **Partial CSV commit:** allow committing only the valid rows, or keep "0 errors only" (D8)?
3. **Holidays:** model Indian public holidays in the claim check, or keep Mon–Fri only?
4. **Idempotency key storage:** Apps Script PropertiesService has size limits. At MVP volume it is fine; later this may need a different store or provider.
5. **AI model:** which specific model and price, so the budget can be set realistically?
