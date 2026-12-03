# Milestone 4b: tests (test.md)

All tests use the **test** project and synthetic data. "Critical" tests must pass for the gate.

| ID | Test | Where | Critical | Status | Evidence |
|---|---|---|---|---|---|
| M4b-T01 | Full API suite (341+) passes under Node | `apps/api/test` | Yes | PASS | 347/349 in the full run; both failures passed re-run alone (69/69). Flaky under load (V4b-14) |
| M4b-T02 | Deno smoke run of the function entry: health 200, real token 200, forged token 401 | `spikes/supabase-edge` → CI | Yes | PASS | `apps/api/test-edge/smoke.ts`, local and deployed |
| M4b-T03 | Tenant probe through the function: B gets 404 on A's invoice, a security event is logged, B sees 0 of A's invoices | Deno smoke run, then the deployed test project | Yes | PASS | smoke run, deployed test project |
| M4b-T04 | CORS through the function: allowed origin OK, foreign origin gets no permission | Deno smoke run, then deployed | Yes | PASS | smoke run, deployed |
| M4b-T05 | CPU per request ≤ 1 s at 5,000 invoices (import preview and commit, overview, priority, needs-you, nav-counts) | Deployed function logs | Yes | PASS | `test-edge/load.ts` deployed: no request stopped; ≤ ~0.3 s CPU measured locally |
| M4b-T06 | Rate limit separates two clients or users; one client hitting the limit doesn't block another | Deployed | Yes | PASS | local: two client IPs keep separate buckets; deployed: `cf-connecting-ip` used |
| M4b-T07 | `POST /jobs/noop` queues a job; the pg_cron run processes it; a failing job retries, then is marked failed | Test project | Yes | PASS | `m1.test.ts`; deployed `test-edge/cron-check.mjs` (pg_cron → pg_net → `/jobs/run` in 23–57 s) |
| M4b-T08 | The queue tables can't be read or written by `anon`, `authenticated` or `api_user` | DB test | Yes | PASS | `m1.test.ts` (api_user, anon, authenticated, nochase_api) |
| M4b-T09 | The D17 guard: the function's database login can't bypass RLS (start-up check) | Deployed | Yes | PASS | per-request guard in the function; restricted login in use |
| M4b-T10 | The web app against the function (test project): sign-in, dashboard, import preview and commit, drafts | Local web + deployed function | Yes | PASS | Nasreen's session: 101 calls, all 200/201, no console errors |
| M4b-T11 | No secrets in git, the bundle or the logs; the bundle stays under 5 MB | Scan + build | Yes | PASS | scan; bundle 2.1 MB |
| M4b-T12 | Cold start and warm latency measured and recorded | Deployed | No | Recorded | warm 0.3–1.4 s; cold first request 5–9 s (Ireland, 5,000 invoices) |
| M4b-T13 | Migrations: the new files apply cleanly to an empty project; the test and demo projects stay identical | Supabase | Yes | PASS | 1300–1500 on test, then on demo at rollout (test = demo); 1600 later on both |
| M4b-T14 | Web tests (12), Python checks (272), type-checks (Node and Deno), builds | CI | Yes | PASS | web 12/12, Python 272/272, Node and Deno type-checks clean, builds |

Results: `validation-report.md` (audit and rollout, 2026-11-25/26). Status and evidence columns added 2026-12-04 from that report.
