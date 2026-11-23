# Architecture (architecture.md)

- **Status:** proposed current architecture, 2026-11-22.
- **Source of truth:** PRD v2.1 §9–§11. This file adds the platform details found in the planning audit and lists what in the Task 4 architecture is superseded (pending approval, CHG-04).

## Components
| Component | Technology | Responsibility | Never does |
|---|---|---|---|
| Web app | React + Vite + TS, Tailwind + shadcn/ui, Render static site | Screens; reads lists and details directly from Supabase; calls the API for every action | Decide status, balance or sending |
| API + jobs | Node.js + Fastify + pg-boss, Render free web service | Import, payments, rules, drafts, approval, final re-check, sending, replies, daily job, audit | Send without approval and re-check |
| Database | Supabase Postgres (session pooler for the API) | Data, RLS, `security_invoker` views for computed fields, pg-boss tables | Expose views without RLS |
| Auth | Supabase Auth (password login; users created in the dashboard for the demo) | Identity, JWT (asymmetric keys) | Send invite emails to non-team addresses (built-in SMTP) |
| AI | OpenRouter free model | Reply category suggestion, wording suggestion (P1) | Receive real client text; decide anything |
| Email | Resend | Send approved emails to the account's own inbox and simulation addresses | Receive replies in the MVP |
| WhatsApp (**on hold**, CHG-11) | Twilio sandbox | Free-form demo messages to joined testers within the 24 h window; status and reply webhooks | Use custom templates (sandbox limitation) |

## Diagram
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

## Rules the build must follow (from the audit)
1. **Views:** every view is created `with (security_invoker = true)`; browser-callable functions are `security invoker`; RLS tests run through every table **and view** (CHG-05).
2. **Connections:** the API and pg-boss use the Supabase **session pooler** (port 5432). The transaction pooler (6543) is not used, because it drops advisory locks, LISTEN/NOTIFY and prepared statements. Whether Render could use the IPv6-only direct connection is **unverified** and not needed.
3. **Service role:** only inside pg-boss jobs, always with an explicit `business_id` filter, and never shipped to the browser.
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
| Render Cron Job | pg-boss + "Run daily job now" |
| ERD names (organizations, reminder_drafts, send_attempts, audit_logs, ai_usage) | PRD §10 names (D13) |
| A7, A8, A9, A10 | See `decisions.md` |
