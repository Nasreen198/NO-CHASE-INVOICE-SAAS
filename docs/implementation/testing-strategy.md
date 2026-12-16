# Testing Strategy (testing-strategy.md)

## Principles
1. **Golden data first.** `fixtures/sample-invoices.csv` (20 rows, 2 tenants, 7 currencies) and `scripts/reference_rules.py` are the reference. The TypeScript rules module must reproduce all 20 expected results (status + block reason).
2. **Existing IDs are used.**
   - AC-01–AC-15 (Task 2)
   - US-01–US-15 and the 35 AT tests in groups AT-DD, AT-LP, AT-DS, AT-CU, AT-XT, AT-FC, AT-AU (payments-acceptance-criteria.md)
   - AT-F1, AT-F7, AT-F8, AT-F9, AT-SND, AT-JOB and AT-ESC (Complete PRD chapter 38)
3. **Fake providers by default.** Resend, OpenRouter and Composio (mailbox and accounting tools) run behind interfaces, with stand-ins in unit, API and E2E tests. Live tests run only with test accounts: the account inbox and Resend simulation addresses, Nasreen's test Gmail or Outlook mailbox, and the QuickBooks sandbox, Xero Demo Company or Zoho Books test organisation. WhatsApp (Meta Cloud API, D79) runs behind an interface with a fake provider in tests; Kapso's sandbox (D88, tests and the demo only) has a faked address in tests; Twilio is dropped.
4. **Every claim is backed by output.** A test is PASS only with evidence (command output, screenshot or log).
5. **Statuses:** NOT RUN, PASS, FAIL, BLOCKED. A milestone cannot pass with a critical test that is FAIL or BLOCKED.

## Levels and tools
| Level | Tool | Scope |
|---|---|---|
| Unit | Vitest | Rules (G1–G11), money (parse, exponents, balances), dates (boundaries, time zones), redaction, fact-check, hashing |
| API | Vitest + Fastify `inject` | Routes, schemas, roles (403), foreign IDs (404), idempotency, error codes |
| Database / RLS | SQL tests against local Supabase | Two businesses, three roles; **every table and every view** returns 0 foreign rows |
| Integration | Vitest with fake providers; one smoke test per real provider | Send, webhook verification, timeouts, limits |
| End-to-end | Playwright (`apps/web/e2e`, Microsoft Edge) | Flows S1–S4 and the worked example at 1440 px and 375 px (`npm run e2e -w @nochase/web`) |
| Regression | All of the above on every milestone | Plus the existing Python checks (must stay green) |
| Accessibility | axe-core in Playwright + manual keyboard pass | WCAG 2.2 AA on core screens; status never colour-only |
| Performance | Scripted load on a seeded business | Dashboard ≤ 2 s at 1,000 invoices (warm); import 1,000 rows ≤ 10 s |

## Running API tests against the shared test database (added 2026-12-04)
The API tests run against the remote Supabase **test** project (`apps/api/.env.test`). Several sessions and browser checks may use it at the same time, so it can be slow.
- **One file at a time** is the normal way to verify a change: `cd apps/api; npx vitest run test/<file>.test.ts`. The whole suite runs its files one after another (`fileParallelism: false`).
- **Every database-backed file sets its own timeouts** with `vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 })` or more. The defaults in `vitest.config.ts` (30 s and 60 s) are kept for pure unit files.
- **No order between files.** Each file creates its own users (`<label>-<runId>@example.com`) and businesses in `beforeAll`, and `afterAll` closes only what was opened (`app?.close()`).
- **Shared reference data.** A few files touch data shared by the whole project:
  - `m8.test.ts` and `m8-audit.test.ts` replace `fx_rates` and purge the `nochase_jobs` queue;
  - `m1.test.ts` and `m6.test.ts` run queued jobs.
  These files are self-contained when run alone. Running them at the same time as another session's dashboard or job tests can disturb that other run.
- **Timing checks** (`m2.test.ts` 1,000-row import ≤ 10 s; `m6-perf.test.ts`) depend on the network to the test database. A failure there while the database is busy is re-run on its own before it counts (known as V2-01). The deployed function is the real performance measure (M6-T09).
- **Leftover test data** slows the nightly check. Remove it with `node scripts/cleanup-test-data.mjs`: a dry run by default, `--apply` to delete; only data older than 2 hours is touched.

## Cross-cutting must-haves
- **Tenant isolation:** user A sees 0 rows of business B through tables, views and API; a guessed URL returns 404.
- **Money:**
  - JPY (0 decimals) and KWD (3 decimals) round-trip
  - totals are never summed across currencies
  - amounts larger than JavaScript's safe integer range survive as strings
- **Dates:**
  - overdue starts the day after the due date
  - a promise date plus grace still holds
  - "today" follows the business's time zone
- **Approval and sending:**
  - any edit changes the hash
  - payment, dispute or opt-out after approval → 0 sends
  - replaying a send → 1 message
  - kill switch off → 0 sends
  - a recipient outside the allowlist → blocked
- **Jobs:**
  - running twice gives no duplicates
  - the job only drafts, never sends
  - after 3 unanswered reminders, a task is created, not a draft
- **AI (P1):**
  - redaction removes emails and phone numbers
  - instructions inside a pasted reply are ignored
  - AI down or capped → manual path works
- **Free tier:**
  - a cold start shows loading states
  - the Resend daily limit gives "Waiting for quota"
  - a paused Supabase project is covered by the demo checklist

## Forecasted scenarios
- **Scale:** 5,000 invoices in one business; two users approving the same draft at once.
- **Sessions:** an expired JWT mid-session.
- **Webhooks:** a duplicate or out-of-order webhook; a changed provider payload (schema rejects it and logs it).
- **CSV input:** formula-injection cells (`=`, `+`, `-`, `@`); an empty file; a 10,000-row file (rejected with a clear limit message).
- **User behaviour:** refreshing during a send; the browser back button after approval.
- **Platform:** the Supabase project restored after a pause; a Render restart mid-job.

## Test case format (used in every milestone's test.md)
`Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes`

## Green Gate per milestone
- 🟢 PASS: all required tests pass and the docs match the build.
- 🟡 PASS WITH NON-BLOCKING ISSUES: only low-severity items remain, each listed in issues.md.
- 🔴 FAIL: do not proceed to the next milestone.
