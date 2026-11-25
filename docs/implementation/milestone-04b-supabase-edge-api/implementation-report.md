# Milestone 4b: implementation report

**Decision:** D42, Razeen's, approved. **Branch:** `milestone-04b-supabase-edge-api`. **Builder:** Claude (AI pair) with Nasreen. **Date:** 2026-11-25.

## Built
| Area | What | Files |
|---|---|---|
| Edge Function | The existing Fastify API behind `Deno.serve` via `app.inject`. Start-up D17 guard: refuses to serve if the database login could bypass RLS. Secrets come from `Deno.env` | `supabase/functions/api/index.ts`, `deno.json` (import map plus `@types/pg`), `supabase/config.toml` (`verify_jwt = false`) |
| Single source | `apps/api/src` stays the only API code; `scripts/prepare-edge.mjs` copies it next to the function before serving or deploying (the copy is git-ignored) | `scripts/prepare-edge.mjs`, `.gitignore` |
| Jobs | pg-boss is replaced by pgmq + pg_cron. Only listed job names can be queued (`noop` for now). A job runs once; a failure retries and is recorded in `private.job_failures` after 3 attempts. pg_cron calls `POST /jobs/run` every minute with a secret from Vault, and does nothing until the secrets exist | migration `20261125001300_jobs_pgmq.sql`, `apps/api/src/jobs.ts`, `app.ts` (`/jobs/noop`, `/jobs/run`), `server.ts` (local poller) |
| Permissions | The queue schema is closed to `anon`, `authenticated` and `api_user`. Each job function is granted to exactly one role: enqueue → `api_user` (inside the user's request); claim, done and failed → `nochase_api` | migration 1300 |
| Dependency | `pg-boss` removed. Its old `pgboss` schema stays until the Render API is retired, because the live API still uses it | `apps/api/package.json` |
| Tests | Job tests rewritten for pgmq: runs once, admin only, secret required, retry then recorded, permissions. Deno smoke suite through the function over HTTP | `test/m1.test.ts`, `test/m1-audit.test.ts`, `test-edge/smoke.ts` |
| CI | Deno type-check and bundle of the function, checked to be under 5 MB | `.github/workflows/ci.yml` |
| Deploy | Step-by-step for Nasreen (test project first); a one-off probe to find the client-IP header (returns header names only) | `deploy-guide.md`, `supabase/functions/headers-probe` |

## Database
- **Migration 1300:** applied to the **test** project only. The demo project waits for the gate, as the rules require.

## Tests run (test project)
- **M1 suites:** 76/76, including the new job tests.
- **Deno smoke suite through the function:** 14/14.
  - health; forged token refused; real sign-in
  - tenant separation (404 plus a logged security event)
  - CORS
  - per-client rate limit
  - `/jobs/run` secret required; a queued job runs once
- **Function under Deno:** type-check clean; bundle 2.1 MB.
- **Also passing:** web 12/12, Python checks 272/272, Node type-checks and builds.
- **Full API suite:** 344/344 (14 files) on the test project.

## Deployed to the TEST project (2026-11-25, by Nasreen with `deploy-guide.md`)
| Check | Result |
|---|---|
| T02–T04 smoke through the deployed function | **12/12 PASS**: health, forged token 401, sign-in, tenant 404 plus security event, CORS, `/jobs/run` secret, queued job runs |
| T07 pg_cron by itself | **PASS**: a job queued in the database was run by pg_cron → pg_net → `/jobs/run` in 23 s (Mumbai) and 57 s (Ireland); cron runs "succeeded", pg_net 200 |
| T09 D17 guard | Runs at start-up (the restricted login is in use; the function serves) |
| Client-IP header | Supabase sets `cf-connecting-ip` (Cloudflare; callers can't forge it). Set as `CLIENT_IP_HEADER` |
| T05 CPU at 5,000 invoices | Every request completed (Supabase stops any request over 2 s CPU). Exact CPU can't be read inside the Edge Runtime (`process.cpuUsage` returns 0); measured under Deno locally at ≤ ~0.3 s |
| Region | By default Supabase ran the function in **Mumbai**, far from the EU database (up to 10 s per page). Pinned to **eu-west-1**: the web app sends `x-region` (`VITE_API_REGION`) and the job URL uses `?forceFunctionRegion=eu-west-1`. About 4–5× faster |
| T12 latency, 5,000 invoices, Ireland | Warm: 0.3–1 s per page (one 1.9 s). Cold worker: 5–7 s for the first request. Render free: up to ~60 s after sleeping |
| Cold-start database connection | Two intermittent 503s when a cold worker's first pooler connection took more than 10 s. The function now allows 25 s to connect |

**Found on deploy and fixed:**
- **Imports:** Supabase's bundler needs real `.ts` import names, so `prepare-edge.mjs` rewrites them.
- **Response bodies:** `app.inject` loses response bodies on the Edge Runtime's Deno (2.1), so the app now listens as a normal server with a URL prefix strip.
- **Region:** the region pin above.
- **Cold starts:** the connect timeout above.

| T10 web app against the deployed function | **PASS** (Nasreen signed in with her own test login, 2026-11-25). The local web app (`web-edge-test` launch config) with `VITE_API_URL` = the test function and `VITE_API_REGION` = eu-west-1 made **101 API calls, all 200/201**, with **0 calls to Render**. Covered: create business, import invoices and payments (`fixtures/demo/01–02`), dashboard, invoices, priority, approvals, sidebar counts. Median 1.05 s; slowest 13.7 s (a cold start). No console errors |

## Not done yet
- The Prompt 2 audit and gate.
- Then, with Nasreen's go: the demo project (migration 1300, function, secrets, Vault), switching the web app to the function, a read-only live check, and retiring the Render API.
- Then the demo project, switching the web app, and retiring the Render API: only after the gate and Nasreen's go.

## Decisions made while building (to confirm)
- **Job retries:** 3 attempts, 60 s apart (the visibility timeout); failures are kept in `private.job_failures`.
- **Local and Render runs:** the Node server polls the queue every 30 s.
- **`/jobs/run`:** answers 503 "jobs_off" when no secret is configured, which replaces the old "jobs starting" 503.
