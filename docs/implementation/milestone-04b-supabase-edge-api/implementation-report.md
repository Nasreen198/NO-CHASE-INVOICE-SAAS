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

## Not done yet (needs Nasreen's login)
- Deploying to the test project and repeating the checks there: M4b-T05 CPU, T06 with the real client-IP header, T07 by pg_cron, T09, T10, T12.
- Then the demo project, switching the web app, and retiring the Render API: only after the gate and Nasreen's go.

## Decisions made while building (to confirm)
- **Job retries:** 3 attempts, 60 s apart (the visibility timeout); failures are kept in `private.job_failures`.
- **Local and Render runs:** the Node server polls the queue every 30 s.
- **`/jobs/run`:** answers 503 "jobs_off" when no secret is configured, which replaces the old "jobs starting" 503.
