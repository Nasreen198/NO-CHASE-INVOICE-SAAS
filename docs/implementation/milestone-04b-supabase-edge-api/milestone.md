# Milestone 4b: API on Supabase Edge Functions (milestone.md)

- **Status:** planned (2026-11-25). Starts on branch `milestone-04b-supabase-edge-api`, built on the spike branch `spike-supabase-edge`.
- **Decision:** D42, Razeen's decision, approved (relayed by Nasreen, 2026-11-25). Changelog: CHG-15.

## Goal
The NoChase API runs as a **Supabase Edge Function** instead of on Render, with the same routes, the same security and the same tests. Background jobs run inside Supabase: **pg_cron** for schedules and **Supabase Queues (pgmq)** for work items. The web app talks to the new address, and the Render API is retired only after the gate.

## Why now
Milestone 5 (sending) and Milestone 6 (daily job, replies) are built on the job system. Moving first means they're built once.

## Requirements kept (nothing in the product changes)
- NFR-SEC: tenant isolation, roles, RLS through `withUser` as `api_user`, logged 404 for cross-tenant ids.
- NFR-PERF: requests well under the Edge limits (2 s CPU, 150 s wall clock on the free plan).
- REQ-OPS-001: health check and warm-up.
- REQ-SEC: JWT via JWKS; no secrets in git, logs or the browser; CORS lists exact origins; per-client rate limits.
- Every M1–M4 and UI v7 behaviour, proven by the existing test suites.

## Dependencies
- The UI v7 gate is 🟡 (done).
- The spike passed (`../proposals/supabase-edge-api.md`).
- **Nasreen:** a Supabase CLI login (access token) for the **test** project first, then the demo project, and to set the function secrets. Agents never sign in or type credentials.

## Scope
**In:**
1. **Edge function `api`** (`supabase/functions/api`): the existing Fastify app behind `Deno.serve` via `app.inject`, with `verify_jwt = false` (the app verifies tokens itself).
2. **Shared code:** `apps/api/src` stays the single source. A Deno import map (`deno.json`) is added, including the `@types/pg` types so it type-checks under Deno.
3. **Database connection:** the restricted `nochase_api` login through Supabase's **transaction pooler**, with a small pool per worker. The D17 guard (no RLS bypass) runs at start-up.
4. **Client IP for rate limits:** find which header Supabase's edge sets and use it (it's never X-Forwarded-For from clients, V1R-01). If there's no trustworthy header, rate-limit by user id for signed-in routes.
5. **Jobs:**
   - pg-boss is replaced by a `jobs` schema using **pgmq** queues and **pg_cron** schedules, in **new** migrations.
   - The existing `noop` job and `POST /jobs/noop` keep their behaviour, so later milestones have a working pattern.
   - A worker function (or a route on `api`) processes the queue when pg_cron calls it through pg_net, using a secret kept in Vault.
6. **Web app:** `VITE_API_URL` → `https://<ref>.supabase.co/functions/v1/api`, and the CSP `connect-src` is updated in `render.yaml`, and in `_headers` if Cloudflare Pages (D41) goes ahead.
7. **Deploy steps:** `supabase functions deploy api` plus secrets, documented for Nasreen. **Test project first, demo project only after the tests pass** (CLAUDE.md).
8. **Docs:** `integration.md`, `architecture.md` and the README run instructions. Render's API service is removed from `render.yaml` **after** the gate and Nasreen's go.

**Out:** product features (that's Milestone 5); WhatsApp (on hold); moving the web app (D41, separate).

## Implementation tasks
| Area | Work |
|---|---|
| Edge | `supabase/functions/api/index.ts` (from the spike), `deno.json` (import map plus types), `supabase/config.toml` `[functions.api] verify_jwt = false` |
| Backend | Config from `Deno.env` / `process.env`; client-IP header; jobs adapter (pgmq send/read/archive) replacing `jobs.ts` |
| Database | New migration: `create extension pgmq, pg_cron, pg_net`; queue `nochase_jobs`; cron schedule; grants so only the owner and job role can touch queues; no access for `anon`/`authenticated` |
| Web | `VITE_API_URL`, CSP `connect-src` |
| CI | Run the API suite under Node (as today) **and** a Deno smoke run of the function entry (health, auth, tenant probe) against the test project |
| Docs | integration.md, architecture.md, README, deploy guide |

## Acceptance criteria
1. The full API suite (currently 341 tests) passes under Node, and the Deno smoke suite passes against the function running locally.
2. Deployed to the **test** project, these return the same results as the Render API:
   - health
   - sign-in (a real token accepted, a forged one refused)
   - a cross-tenant probe (404 plus a security event)
   - a 5,000-row import, the dashboard and the priority list
3. CPU per request stays ≤ 1 s at 5,000 invoices (limit 2 s), measured in the deployed function's logs.
4. Rate limiting separates two clients (or two users) correctly.
5. A queued `noop` job is processed by the scheduled run. A failing job is retried and then marked failed, with nothing lost.
6. The web app works end to end against the function on the test project (sign-in, dashboard, import, drafts).
7. No secret is in git, the bundle or the logs. CORS refuses foreign origins.
8. Only after 1–7, and with Nasreen's go: deploy to the demo project, switch the web app, re-check live (read-only), then retire the Render API.

## Exit criteria (Green Gate)
- Prompt 2 audit with `validation-report.md` and exactly one gate status.
- No P0/P1 open.
- The test and demo projects have identical migrations.

## Risks
| Risk | Mitigation |
|---|---|
| Edge cold start of a 2 MB bundle | Measure; keep the warm-up call on the sign-in page |
| Connection limits on the free pooler with many workers | Pool of 2 per worker; transaction pooler |
| pg_cron/pg_net/pgmq availability on the free plan | Check first on the test project; fallback: a scheduled call from GitHub Actions to a protected job route |
| Free project pauses after 7 days unused | Known (same as today) |
| Two runtimes (Node for tests, Deno for production) | The Deno smoke suite in CI; same source files |

## Open questions
- **Q1:** Does Razeen also want the web app on Cloudflare Pages now (D41, prepared and parked)? It's independent of this milestone.

## Definition of done
Built, tested, verified with evidence, documented, traced and through the Green Gate. Nothing is switched in production without Nasreen's go.
