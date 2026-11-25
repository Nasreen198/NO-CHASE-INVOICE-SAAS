# Milestone Validation Report: Milestone 4b (API on Supabase Edge Functions)

## Milestone
**Milestone 4b.** The NoChase API runs as a Supabase Edge Function. Background jobs run on pgmq + pg_cron instead of pg-boss (decision D42, Razeen's, approved).

## Date
2026-11-25

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent, given the code and the requirements.
- **Deployed checks:** run against the **test** project after Nasreen deployed the function.
- **Fixes, tests and this report:** Claude (AI pair) with Nasreen Banu A.

## Executive Result
**The review found 1 P1 (jobs could run twice) and 4 P2s:**
- a poison job retried forever
- merging would change the live Render API before the demo database is ready
- rate limits would collapse to one bucket without the client-IP header
- `pg_net` open to app roles

**All fixable findings are fixed and tested.**
- The P1 is resolved by design: one claim at a time, with the queue documented and enforced as **at-least-once** and handlers required to be idempotent.
- The merge-order P2 is handled by the switch plan below.
- `pg_net` access is a **Supabase platform grant** that we can't revoke (recorded risk V4b-11).

**Deployed checks on the test project all pass:**
- smoke 12/12
- pg_cron runs a job by itself
- 5,000-invoice import and dashboards all succeed
- the real web app made 101 calls, all OK

**Gate:** see the end of this report.

## Requirements Coverage
| Test | Requirement | Evidence | Status |
|---|---|---|---|
| M4b-T01 | Full API suite under Node | 347/349 in the full run; both failures pass when re-run alone (69/69); see Regression Testing | PASS (flaky under load, V4b-14) |
| M4b-T02 | Health, real token, forged token 401 through the function | `test-edge/smoke.ts` local and **deployed** | PASS |
| M4b-T03 | Tenant probe: 404, security event, 0 of A's invoices | smoke, deployed | PASS |
| M4b-T04 | CORS: allowed origin; a foreign origin gets no permission | smoke, deployed | PASS |
| M4b-T05 | CPU at 5,000 invoices within the Edge limit (2 s) | `test-edge/load.ts` deployed: every request completed. Exact CPU can't be read inside the Edge Runtime; measured locally at ≤ ~0.3 s | PASS (target "≤ 1 s measured" met locally; the deployed proof is "no request stopped") |
| M4b-T06 | Rate limit per client | Local: two client IPs keep separate buckets. Deployed: the `cf-connecting-ip` header is present and is now the default | PASS (deployed separation by header; one source IP can't show two clients) |
| M4b-T07 | Queued job runs; retries, then fails safely | `m1.test.ts`; deployed `test-edge/cron-check.mjs`: pg_cron → pg_net → `/jobs/run` in 23–57 s; cron runs succeeded, pg_net 200 | PASS |
| M4b-T08 | Queue closed to app roles | `m1.test.ts`: api_user, anon and authenticated, **plus nochase_api** (V4b-08) | PASS |
| M4b-T09 | D17 guard | Per-request guard in the function; restricted login in use | PASS |
| M4b-T10 | Web app end to end against the function | Nasreen's session: 101 calls, all 200/201, 0 to Render, no console errors | PASS |
| M4b-T11 | No secrets in git, bundle or logs; bundle < 5 MB | Scan; bundle 2.1 MB; secrets only in git-ignored `.env.edge-test`, function secrets and Vault | PASS |
| M4b-T12 | Cold and warm latency | Ireland, 5,000 invoices: warm 0.3–1.4 s; cold first request 5–9 s | Recorded |
| M4b-T13 | Migrations apply cleanly; test = demo | 1300, 1400, 1500 on **test**; 1300 re-runs idempotently. Demo: after the gate, before the merge (see Permission) | PASS on test; demo pending by design |
| M4b-T14 | Web, Python, type-checks (Node and Deno), builds | Web 12/12, Python 272/272 + currency check, Node and Deno type-checks clean, builds | PASS |

## Functional Testing
- **Locally under Deno 2.8** (function as a real server): 14/14.
- **Deployed:** 12/12 smoke checks, the cron check, the 5,000-invoice load test and the web app session.
- **Deno 2.1** (the Edge Runtime's version): reproduced the `app.inject` empty-body bug and proved the listening-server fix.

## Implementation Testing
- **Type-checks:** Node `tsc` and Deno `deno check` (no node_modules) are clean.
- **Bundle:** 2.1 MB.
- **CI:** now type-checks and bundles the function on every push.

## Integration Testing
| Integration | Checked |
|---|---|
| Supabase Edge Runtime | deploy, secrets, `verify_jwt=false`, region pin (x-region / forceFunctionRegion) |
| Supavisor | transaction pooler as `nochase_api` |
| pgmq, pg_cron, pg_net | queue, schedule and web calls |
| Vault | job URL and secret |
| Render | still serves the live demo, unchanged until the switch |

## Regression Testing
| Run | Result |
|---|---|
| API full suite (final, all fixes) | **347/349**. The 2 failures (V2-01 at 10.6 s; M4 V4-08 30 s timeout, known flaky) pass on their own: **M2 + M4 69/69**. Cause: the free test database under full parallel load, with about 35,000 synthetic load-test invoices (V4b-14) |
| M1 suites after the fixes | 80/80 |
| Dashboard and M2–M4 suites | in the full run |
| Web | 12/12 |
| Python checks | 272/272 |

## Database Validation
- **Privileges:** checked per role (anon, authenticated, api_user, nochase_api). Each job function is executable only by its one intended role.
- **SECURITY DEFINER functions:** all run with `search_path=''`. `nochase_api` can reach only `job_claim`, `job_done` and `job_failed` in `private`.
- **Cron jobs:** `nochase-jobs-tick` (every minute) and `nochase-jobs-cleanup` (daily, 03:17).
- **Retention:** finished jobs and the cron log are kept 14 days; failures are kept 90 days.

## Migration Validation
- **New files:** 1300, 1400 and 1500, all new; none of the applied migrations was edited.
- **Applied to:** the test project only.
- **Idempotency:** 1300 re-runs cleanly in a rolled-back transaction.
- **Demo:** before the merge, apply 1300–1500 to demo (see Permission).

## Security Review
**Checked:**
- **Token checks:** JWKS verification on the deployed function (a forged token gets 401).
- **Data access:** tenant isolation and RLS through the restricted login (D17 guard).
- **Cross-origin and rate limits:** CORS, and rate limits keyed on `cf-connecting-ip`.
- **`/jobs/run`:** SHA-256 plus `timingSafeEqual` on the shared secret; 503 when no secret is set; 30/min.
- **Queue:** grants on the queue and the failures table.
- **Secrets:** handling of the env file, Vault and function secrets; no secrets in the bundle.

**Platform risk V4b-11:**
- **The grant:** Supabase grants `pg_net` (schema `net`) to PUBLIC, anon and authenticated, through `supabase_admin`. Our owner can't revoke it, so the revokes in 1400 do nothing.
- **Why it's contained:** `net` isn't exposed through the Data API, and our app roles only run our own fixed SQL.
- **The real exposure:** a SQL-injection bug in our API could make outbound requests or read queued request headers. Parameterised queries everywhere make that unlikely.

**Not checked:** a penetration test of the Supabase platform itself.

## Performance Review
- **Region pin:** Supabase runs functions near the user by default (Mumbai), far from the EU database: 4–5× slower, up to 10 s per page. Fixed by pinning **eu-west-1** (`VITE_API_REGION`, `?forceFunctionRegion`).
- **Latency at 5,000 invoices:** warm 0.3–1.4 s; cold 5–9 s for the first request on a new worker. Render free takes up to ~60 s to wake.
- **Cold-start connections:** two intermittent 503s came from a cold worker's first pooler connection taking more than 10 s. The connect timeout is now 25 s, and the guard no longer crashes the worker.

## Responsive Validation
Not applicable: no UI change except one header added to API calls.

## UI/UX Comparison
No change.

## Forecasted Testing
| Scenario | Outcome |
|---|---|
| A job's worker dies mid-run | Retired after 3 attempts (test) |
| Two runners at once (Render poller and pg_cron during the switch) | At-least-once: the M5 sending must be idempotent (recorded for M5) |
| Missing client-IP secret | Defaults to `cf-connecting-ip` |
| Slow cold connection | 503 "Starting up", then retried |
| Supabase project paused after 7 days | Unchanged risk (same as before) |

## Code Quality Review
- **Removed:** the headers-probe function and its config; Render's unused `JOBS_DATABASE_URL` owner secret; pg-boss.
- **Copy step:** rewrites imports recursively, and is checked in CI.
- **Left as is:** the comment in migration 0600 still mentions pg-boss, because applied migrations aren't edited.

## Documentation Review
- **Updated:** `implementation-report.md`, `deploy-guide.md`, `integration.md`, `architecture.md`, README, `decisions.md` (D42) and `changelog.md` (CHG-15).
- **Follow-up:** the PRD still names pg-boss, and `check_nochase_prd.py` expects it. Update both together when the PRD gets its next revision (CHG-15 already records the change).

## Unauthorized Assumptions
These are to confirm with Nasreen. None changes product behaviour.
1. **Job retries:** 3 attempts, a 120 s visibility timeout, and failures kept 90 days.
2. **Retention:** finished jobs and the cron log are kept 14 days.
3. **Region:** the API is pinned to eu-west-1, the database's region.

## Issues Identified
| ID | Severity | Issue | Fix | Status |
|---|---|---|---|---|
| V4b-01 | P1 | Jobs could run twice (a batch outliving the visibility timeout; done failing after the handler) | One claim at a time, 120 s; documented and enforced **at-least-once**; handlers must be idempotent (M5 sending: unique "sent" record) | Fixed (design) |
| V4b-02 | P2 | Poison job retried forever if the worker died | `job_claim` retires jobs read ≥ 3 times into `job_failures` (migration 1400); tested | Fixed |
| V4b-03 | P2 | Merging to main would change the live Render API before the demo database has the queue | Order: apply 1300–1500 to demo → merge → deploy the function to demo → switch the web app → retire Render. Render's unused owner secret removed | Fixed (plan + config) |
| V4b-04 | P2 | Without `CLIENT_IP_HEADER`, all callers share one rate-limit bucket | Defaults to `cf-connecting-ip` | Fixed |
| V4b-05 | P3 | Unbounded archive and cron log; raw error text | Daily cleanup cron; error text trimmed to its first line, 300 characters | Fixed |
| V4b-06 | P3 | Jobs not tied to a tenant | Every job is stamped with the queuing user's business (1400/1500); `ctx.businessId`; tested | Fixed |
| V4b-07 | P3 | Worker queries had no time limit; shutdown didn't wait | 15 s per statement; shutdown awaits the in-flight run | Fixed |
| V4b-08 | P3 | Tests could pass on the owner login; nochase_api negatives missing | `apiLoginConfigured` asserted; nochase_api negatives added | Fixed |
| V4b-09 | P4 | `/api?x` lost its leading slash | Fixed and tested | Fixed |
| V4b-10 | P4 | A D17-guard query failing on a cold start crashed the worker | Guard runs per request and retries | Fixed |
| V4b-11 | P3 | `pg_net` open to app roles (platform grant) | Can't be revoked by us; contained (not exposed; fixed SQL only) | Accepted risk |
| V4b-12 | P4 | Leftovers (headers-probe, the comment in 0600, PRD wording) | Probe removed; 0600 left as applied; PRD at its next revision | Partly fixed |
| V4b-13 | P4 | `cron-check` failed when queuing as the owner (no claims) | The script sets an empty claims context | Fixed |
| V4b-14 | P4 | Two older tests (V2-01, V4-08) time out only in the full parallel run | Pass alone; free test database load and about 35,000 synthetic invoices. Next: clear the load-test data and raise those two tests' timeouts | Watch |

## Issues Fixed
V4b-01 to V4b-10, plus V4b-13. V4b-12 is partly fixed.

## Remaining Issues
- **V4b-14:** flaky under load (watch).
- **V4b-11:** accepted platform risk.
- **V4b-12:** the PRD wording follow-up.
- **The demo rollout steps:** pending, by design.

## Risk Assessment
| Risk | Notes |
|---|---|
| R-M4b-1 | At-least-once delivery: **Milestone 5 must make sending idempotent** (unique delivery per reminder and approval) |
| R-M4b-2 | Cold starts of 5–9 s on the first request after idle |
| R-M4b-3 | The test database now holds about 35,000 synthetic invoices from load tests. That's harmless, but suites run slower |
| R-M4b-4 | Platform grant on `pg_net` (V4b-11) |

## Requirement Traceability Status
D42 → milestone.md / test.md (T01–T14) → code → tests and deployed checks → this report.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED**

Every Milestone 4b requirement passes on the test project, and every fixable finding is fixed. It's 🟡, not 🟢, because of non-blocking items:
- **V4b-11:** platform grant, accepted risk.
- **V4b-14:** two older tests are flaky under load.
- **Assumptions:** the three listed above, for Nasreen to confirm.
- **Demo rollout:** done by design only after this gate.

None of these blocks Milestone 5. **Milestone 5 must make sending idempotent** (R-M4b-1).

## Permission to Proceed
**YES**, with Nasreen's go, **in this order** (V4b-03):
1. Apply migrations 1300, 1400 and 1500 to the **demo** project.
2. Deploy the function and its secrets to demo (deploy guide, with demo values; Vault on demo).
3. Merge the branch to `main`. Render redeploys the old API without pg-boss; its poller now works against the queue.
4. Point the web app at the function: Render env `VITE_API_URL` and `VITE_API_REGION=eu-west-1`, plus the CSP `connect-src`.
5. Check the live site, read-only.
6. Retire the Render API service.

## Rollout (2026-11-25, with Nasreen's go)
| Step | Result |
|---|---|
| 1. Migrations 1300–1500 on demo | Applied; test = demo |
| 2. Function + secrets + Vault on demo | Deployed by Nasreen. Checked read-only: health 200, forged token 401, live origin allowed, foreign origin refused, `/jobs/run` 401 without the secret, 200 with it (eu-west-1, 0 jobs) |
| 3. Merge to main | `9ae3ee7` |
| 4. Web app switched | Live bundle calls `ikaavqmrfbjlokujauag.supabase.co/functions/v1/api` with region eu-west-1; the CSP no longer allows the Render API |
| 5. Live check (Nasreen's session, read-only) | 18 calls, all 200, median 370 ms, 0 calls to Render, no console errors |
| 6. Render API retired | Suspended by Nasreen; removed from `render.yaml`; pg-boss schema dropped (migration 1600, test, then demo with Nasreen's explicit OK); test = demo (16 migrations) |

