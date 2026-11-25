# Milestone 4b: tests (test.md)

All tests use the **test** project and synthetic data. "Critical" tests must pass for the gate.

| ID | Test | Where | Critical |
|---|---|---|---|
| M4b-T01 | Full API suite (341+) passes under Node | `apps/api/test` | Yes |
| M4b-T02 | Deno smoke run of the function entry: health 200, real token 200, forged token 401 | `spikes/supabase-edge` → CI | Yes |
| M4b-T03 | Tenant probe through the function: B gets 404 on A's invoice, a security event is logged, B sees 0 of A's invoices | Deno smoke run, then the deployed test project | Yes |
| M4b-T04 | CORS through the function: allowed origin OK, foreign origin gets no permission | Deno smoke run, then deployed | Yes |
| M4b-T05 | CPU per request ≤ 1 s at 5,000 invoices (import preview and commit, overview, priority, needs-you, nav-counts) | Deployed function logs | Yes |
| M4b-T06 | Rate limit separates two clients or users; one client hitting the limit doesn't block another | Deployed | Yes |
| M4b-T07 | `POST /jobs/noop` queues a job; the pg_cron run processes it; a failing job retries, then is marked failed | Test project | Yes |
| M4b-T08 | The queue tables can't be read or written by `anon`, `authenticated` or `api_user` | DB test | Yes |
| M4b-T09 | The D17 guard: the function's database login can't bypass RLS (start-up check) | Deployed | Yes |
| M4b-T10 | The web app against the function (test project): sign-in, dashboard, import preview and commit, drafts | Local web + deployed function | Yes |
| M4b-T11 | No secrets in git, the bundle or the logs; the bundle stays under 5 MB | Scan + build | Yes |
| M4b-T12 | Cold start and warm latency measured and recorded | Deployed | No |
| M4b-T13 | Migrations: the new files apply cleanly to an empty project; the test and demo projects stay identical | Supabase | Yes |
| M4b-T14 | Web tests (12), Python checks (272), type-checks (Node and Deno), builds | CI | Yes |
