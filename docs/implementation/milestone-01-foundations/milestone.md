# Milestone 1: Foundations (milestone.md)

- **Status:** Planned, not started. Starts only after the previous Green Gate is 🟢 (or 🟡) and the dependencies below are met.

## Goal
A deployed, secure skeleton: login, businesses and roles, the full schema with RLS and safe views, settings with the kill switch, the design system, and the health warm-up.

## Requirements
FR-01, FR-22, NFR-SEC, NFR-AUTHZ, NFR-TENANT, REQ-SEC-001, REQ-OPS-001, REQ-OPS-003, REQ-UI-001, REQ-UI-002

## Dependencies
M0 complete. Answered 2026-11-22: E1 (UI approved), E2 (worldwide), E7 (D13 PRD names), E8, E9 (D14 dashboard users). **Still open:** E3 (Razeen's sign-off on D5 pg-boss and D9 region); Supabase project and Render account created by you.

## Scope
- **In:** Repo layout (apps/web, apps/api, supabase/), CI, migrations for all PRD §10 tables, RLS policies, security_invoker views, Auth wiring, memberships and roles, settings + kill switch, app shell (sidebar, header, empty dashboard) in the approved design, `/health`, deploys to Render.
- **Out:** Import, rules, drafts, sending, AI, WhatsApp.

## Implementation tasks
| Area | Work |
|---|---|
| Frontend | App shell from the approved design (tokens in Tailwind + shadcn/ui); login page with `/health` warm-up; settings page (Admin only); loading placeholders; 375 px layout. |
| Backend | Fastify skeleton with JSON-schema validation, JWT verification via JWKS, membership lookup, role guard, error format `{code, message, details}`, rate limits on auth routes, `GET /health`, `GET /me`, `PATCH /settings`. |
| Database | All tables from PRD §10 + followup_tasks + reminder_invoices (D13); `business_id` everywhere; RLS policies with `(select auth.uid())`; computed-field views with `security_invoker = true`; constraints (currency code + exponent, totals > 0, unique invoice_number per business). |
| Integrations | Supabase (session pooler 5432 for the API); Render static site + web service. |
| Security | Service key only on the server; RLS + API filters; 404 for foreign IDs; audit of settings changes. |

## API routes
GET /health; GET /me; POST /businesses; PATCH /settings

## Assets required
AS-01, AS-02, AS-03, AS-04, AS-05 (see `../assets.md`)

## Acceptance criteria
1. A new user creates a business and becomes its Admin (FR-01 AC1).
2. A Viewer gets 403 on import, draft, approve and send routes (FR-01 AC2).
3. User A reads 0 rows of business B through every table **and every view**, and the API returns 404 (FR-01 AC3, REQ-SEC-001).
4. Settings changes are audited with before/after values; a Member gets 403; kill switch defaults to off (FR-22).
5. The login page wakes the backend; the app shell matches the approved design at 1440 px and 375 px with no sideways scroll.
6. pg-boss starts and runs a no-op job through the session pooler (REQ-OPS-003).

## Exit criteria (Green Gate)
- Every acceptance criterion above is PASS with evidence in `validation-report.md`.
- All tests in `test.md` that are marked critical are PASS; none is FAIL or BLOCKED.
- Regression suite and the existing Python checks pass.
- `requirements-traceability.md` updated; `implementation-report.md` written; docs match the build.

## Risks
R-01 (views), R-09 (data model), R-11 (cold start), R-14 (Auth email). (see `../risk-register.md`)

## Open questions
Supabase region (D9). Logo or text mark (AS-02).

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
