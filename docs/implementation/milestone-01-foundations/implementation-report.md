# Milestone 1: Foundations (implementation-report.md)

- **Date:** 2026-11-22 · **Branch:** `milestone-01-foundations`
- **Built by:** Claude (AI pair) with Nasreen Banu A · **Approver:** Razeen Shaheed

## What was implemented
| Area | Result |
|---|---|
| Workspace | npm workspaces: `apps/api` (Node 24, Fastify 5, pg, pg-boss 12, jose) and `apps/web` (React 19, Vite 8, Tailwind 4, React Router 7, supabase-js). TypeScript 7 for type-checking |
| Database | `supabase/migrations/`: 3 migrations. All PRD §10 tables with D13 names (incl. `reminder_invoices` join table and `followup_tasks`), enums, constraints (currency code + exponent 0/2/3, totals > 0, unique invoice number per business, one open promise, one billing contact, one active approval), payment-currency trigger, `invoice_balances` view |
| Security | RLS on every table. Browser role `authenticated`: SELECT only, own business. API role `api_user` (via `set local role` + JWT claims): writes with role checks (viewers never write; settings admin-only). Audit table append-only. View is `security_invoker`. Helper `private.current_user_id()` reads the JWT claims (works locally and in the cloud) |
| API | `GET /health`, `GET /me`, `POST /businesses`, `GET/PATCH /settings` (range-checked, admin-only, audited before/after), `GET /invoices/:id` (404 + security event for foreign IDs), role guard on later-milestone routes (501 for allowed roles), `POST /jobs/noop` (Admin), pg-boss no-op queue. JWT verified against JWKS (ES256), issuer and audience checked. Errors `{code, message, details}`. Rate limit on business creation. TLS to the cloud database |
| Web | Login (email + password; calls `/health` to wake the server), onboarding step 1 (time zone suggested from the browser, home currency), app shell (sidebar, header, phone nav with log out), dashboard with honest empty states, settings with kill switch (Admin edits; others read-only). Approved design tokens from the mockup in `index.css` |
| Tests | API: 47 tests against the cloud test project. Web: 5 tests incl. axe-core accessibility on four screens |
| Tooling | Supabase CLI (npm), `.claude/launch.json` for local preview, `apps/api/env.test.example` |

## Deviations from the plan (and why)
| Plan | What happened | Why | Approval |
|---|---|---|---|
| Local Supabase in Docker for tests | Tests run against a separate free cloud project `nochase-test` | Docker Desktop would not start on this PC; you chose to continue without it (2026-11-22) | You, in chat |
| Region EU (Frankfurt) | West EU (Ireland) `eu-west-1` | The demo project was created there; same EU reasoning (D9, still provisional) | Recorded in decisions.md; Razeen to confirm |
| `auth.uid()` in policies | `private.current_user_id()` | The API role may not access Supabase's internal `auth` schema in the cloud | Engineering detail within the approved design |
| Settings stored as listed in PRD §10 | Added `home_currency` (C9) and `escalation_after` (D6 default) columns on `businesses` | Needed by onboarding (C9) and FR-19 later | Follows existing decisions |
| shadcn/ui CLI | shadcn-style components written by hand (`components/ui.tsx`) | Only a few primitives were needed; same conventions (Tailwind + `cn`) | — |
| Render deploys | **Not done** | No Render account yet | Blocked on you |

## Problems found and fixed
1. **Policy recursion (42P17):** the "creator becomes admin" policy read `memberships` inside a policy on `memberships`. Fixed with a `security definer` helper (migration `…0200`).
2. **Browser roles had write privileges:** Supabase's default privileges grant ALL on new tables to `anon`/`authenticated`. RLS already blocked the writes, but privileges are now revoked too (migration `…0300`), so there are two layers as planned.
3. **Security event lost:** the cross-tenant audit event was rolled back with the 404 error. The route now replies 404 without throwing, so the event is committed.
4. **Job test assumption:** with a second worker running, another process completed the job. The test now checks the job state in the database (correct "runs once" behaviour).
5. **No log-out on phones:** added to the phone menu.
6. **API crash on a dropped idle connection (ECONNRESET):** the cloud pooler closes idle connections; without a pool error handler Node exits. Fixed (error handler, keep-alive, idle timeout) with a regression test.
7. **Colour contrast:** three mockup colours failed WCAG AA for small text. Fixed with your approval (dim `#82828b`, near-black `#111` on orange); mockup file updated to match.
8. **"Failed to fetch" message:** replaced with a plain explanation when the server can't be reached.

## Remaining issues
See `issues.md`: Render deploy (blocked), request latency from India to the EU database during local development, database CA certificate not yet configured.

## Audit fixes (2026-11-23)
After the independent audit (Prompt 2), fixed on branch `audit/m1-fixes`:
- **Database (migration 0400):** composite foreign keys, fail-closed currency trigger, response invoice check, view join, indexes, audit restrict, privilege hardening.
- **API:** in-transaction ownership lookup, connection and statement timeouts, working rate limits with proxy trust, one error shape, strict validation, precise audit, token rules, start-up order, bounded job list, shutdown, security headers.
- **Web:** sign-in dead ends, full time-zone and currency lists, field borders 3:1, focus ring, "Soon" labels, heading order, build guard.
- **Deploy:** Render build fix; CI.

Tests: API 75/75, web 5/5. See `validation-report.md` and `issues.md`.
