# Architecture (architecture.md)

- **Status:** proposed current architecture, 2026-11-22.
- **Source of truth:** PRD v2.1 §9–§11. This file adds the platform details found in the planning audit and lists what in the Task 4 architecture is superseded (pending approval, CHG-04).

## Components
| Component | Technology | Responsibility | Never does |
|---|---|---|---|
| Web app | React + Vite + TS, Tailwind + shadcn/ui, **Cloudflare Pages** (D41) | Screens; reads lists and details directly from Supabase; calls the API for every action | Decide status, balance or sending |
| API + jobs | Node.js/Deno + Fastify as a **Supabase Edge Function** (D42, Milestone 4b; live since 2026-11-25); jobs on **pgmq + pg_cron** | Import, payments, rules, drafts, approval, final re-check, sending, replies, daily job, audit | Send without approval and re-check |
| Database | Supabase Postgres (session pooler for the API) | Data, RLS, `security_invoker` views for computed fields, pgmq queue `nochase_jobs`, `private.job_failures` | Expose views without RLS |
| Auth | Supabase Auth (password login; users created in the dashboard for the demo) | Identity, JWT (asymmetric keys) | Send invite emails to non-team addresses (built-in SMTP) |
| AI | OpenRouter free model | Reply category suggestion, wording suggestion (P1) | Receive real client text; decide anything |
| Email | Resend | Send approved emails to the account's own inbox and simulation addresses | Receive replies in the MVP |
| WhatsApp (back in M7, CHG-18) | Meta WhatsApp Cloud API, free test number (D50, to confirm) | Reminders to opted-in contacts (normal text inside the 24 h window; a template where allowed); incoming replies and delivery status by signed webhook to the Edge Function | Real number and paid templates (later decision) |

## Diagram
```mermaid
flowchart LR
    U[Browser] --> FE[React SPA<br/>Cloudflare Pages]
    FE -- login --> AUTH[Supabase Auth]
    FE -- reads: security_invoker views + RLS --> DB[(Supabase Postgres)]
    FE -- actions + JWT --> BE[Fastify in a Supabase Edge Function<br/>jobs: pgmq + pg_cron]
    BE -- session pooler 5432 --> DB
    BE -- redacted, capped --> OR[OpenRouter free]
    BE -- account inbox only --> RS[Resend]
    BE -- sandbox, 24 h window --> TW[Twilio]
    TW -. replies + status .-> BE
```

## Rules the build must follow (from the audit)
1. **Views:** every view is created `with (security_invoker = true)`; browser-callable functions are `security invoker`; RLS tests run through every table **and view** (CHG-05).
2. **Connections:** the Edge Function uses the Supabase **transaction pooler** (port 6543) with a pool of 2 per worker (D42). This is safe because `withUser` sets only transaction-local settings and `pg` sends unnamed statements; the pg-boss needs (advisory locks, LISTEN/NOTIFY) are gone. The Node server (local development, and Render until the switch) may keep using the session pooler (5432).
3. **Service role:** not used by the API. Jobs run through the restricted `nochase_api` login and three SECURITY DEFINER functions (`private.job_claim/job_done/job_failed`); job handlers that touch business data must filter by an explicit `business_id`. Never shipped to the browser.
4. **Sending allowlist:** the backend refuses every recipient that isn't the Resend account email, a Resend simulation address or a joined sandbox phone, even if the kill switch is on.
5. **Idempotency:** `draft_id:content_hash` on every provider call; pg-boss job keys `business-id:date`.
6. **AI:** redaction first; per-business cap (D15); templates and manual forms work with AI off.
7. **Composite references (2026-11-23):** every reference between tables includes `business_id`, so the database itself refuses cross-business links (audit V1-01).
8. **Restricted API login (D17, 2026-11-23):** the API logs in as `nochase_api`, which can only switch into `api_user`; the owner login is used only by pg-boss and migrations.
9. **Money and dates:** bigint minor units + ISO exponent; decimal strings in JSON; `date` / `timestamptz`; business time zone for "today".

## Data model (proposed, D13 / CHG-01)
Tables follow PRD §10:
- businesses, memberships, customers, contacts, invoices, payments
- holds, promises, disputes, customer_responses
- reminders and **reminder_invoices** (join table)
- approvals, deliveries, import_batches, audit_events, ai_calls
- **followup_tasks** (new; needed by FR-19)

No invoice_lines (outside PRD scope). pg-boss creates its own `pgboss` schema.

## Superseded parts of the Task 4 architecture (pending approval)
| Task 4 item | Replaced by |
|---|---|
| Apps Script + MailApp, HMAC to Apps Script (summary, diagram, components, sequence) | Resend via the API with idempotency keys |
| Render Cron Job | pg_cron (inside Supabase) + "Run daily job now" (D42) |
| ERD names (organizations, reminder_drafts, send_attempts, audit_logs, ai_usage) | PRD §10 names (D13) |
| A7, A8, A9, A10 | See `decisions.md` |
