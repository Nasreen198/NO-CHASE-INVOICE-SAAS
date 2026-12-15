# Task 8: follow-up workflow and promises

- **Developer:** Nasreen Banu A · **Approver:** Razeen Shaheed
- **Phase:** Build (Task 8 of 10)
- **Written:** 2026-12-08

## How to read this document

The follow-up workflow was built earlier:
- **Milestone 3:** holds, promises and disputes.
- **Milestone 5:** approval and sending safety.
- **Milestone 6:** the daily check, follow-up tasks, the audit history and activity.
- **Milestone 8, and the gap fixes:** the dashboard, and broken promises saved by the daily check.

This document maps each Task 8 requirement to the code that meets it, explains the workflow, and records the checks run **today, 2026-12-08**. It changes no approved decision. Added today:
- `apps/api/test/task08.test.ts`: 20 workflow tests;
- **the Promises page** (§5a): `apps/api/src/routes-promises.ts` (`GET /promises`), `apps/web/src/pages/Promises.tsx`, and `apps/api/test/task08-promises.test.ts` (7 tests);
- this document.

## 1. Scope map

| Task 8 requirement | Where it is | Status |
|---|---|---|
| Scheduled follow-up tasks | The **daily check** (`apps/api/src/daily.ts`), every day at 01:30 UTC through the job queue and on demand ("Run it now", Admin). It prepares drafts and "needs a person" tasks | Built (M6) |
| Reminders-due list | **Priority** page (`GET /priority`): clients with invoices ready to chase, ranked, each with its reason | Built (M4) |
| Manual review queue | **Approvals** page (`GET /reminders`, drafts to approve) and the task list on the **Dashboard** (`GET /tasks`: "needs a person", overpayment review, questions) | Built (M5, M6) |
| Promise-to-pay tracking | `POST /invoices/:id/promises`; the invoice's "Holds and promises" panel and timeline; the client page's promises; broken promises saved by the daily check; kept when paid; **the Promises page** (`GET /promises`): every promise in one list | Built (M3, M6, gap fix A4/A8); Promises page **new today** |
| Audit event history | **Settings → Audit** (`GET /audit`, filters, CSV export for Admins); append-only | Built (M1, M6) |
| Idempotent job states for reminder preparation only, with retry and error visibility | `job_runs` (start, finish, counts including `failed`); a lock per business; one open draft per client and one open task per client and kind, enforced by the database; queue retries 3 times, then `job_failures` | Built (M1, M6) |
| Do not send outbound emails | The daily check never approves or sends. Sending is a separate, per-message action by a person, refused unless approved; the kill switch is off by default; test inboxes only | Built (M5, M6) |
| Move follow-ups to hold when paid, disputed or opted out | A payment, dispute or opt-out re-checks the client's open drafts at once: they are cancelled or rebuilt, and the chase gate keeps the invoice out of the next daily check and the Priority list | Built (M3, M4) |
| Dashboard counts with clear currency handling | `GET /dashboard/outstanding` (per currency, never added together), `GET /dashboard/overview` (status counts, money coming in with promised amounts) | Built (M2, M8) |
| `day-08-workflow-tests.md` | This document (named `task-08-…` as asked) | Done |

## 2. The daily check: prepares, never sends

Each run (`runDaily`):
1. **Takes a lock** for the business (`pg_try_advisory_xact_lock`). A second run at the same moment gets **409 `already_running`**.
2. **Saves broken promises:** an open promise past its date plus the grace days, on an invoice still owing, is marked broken and audited.
3. **Re-evaluates every invoice** with the rules engine and finds the clients with invoices ready to chase.
4. **For each ready client** (in batches of 10, so a large business doesn't time out):
   - **an open reminder already exists:** skip it (`skipped_open`), and leave it for the person;
   - **3 or more reminders sent with no reply or payment** (setting "Escalate after"): create **one** "needs a person" task instead of another draft;
   - **otherwise:** prepare **one draft**, which a person must approve.
5. **Records the run** in `job_runs`: evaluated, ready clients, drafted, escalated, skipped and failed. When the last batch finishes, it writes one `daily_job_ran` audit event.

It never approves, never sends and never changes an invoice.

## 3. Retries never create duplicates

Three layers stop a retry (the job queue redelivering a message, a person pressing "Run it now" twice, or a crash and restart) from making a second pending item:

| Layer | What it guarantees |
|---|---|
| The run itself | It skips a client who already has an open reminder, so a second run the same day adds nothing |
| A lock per business | Two runs at the same moment: one runs, the other is refused |
| The database | Unique index `one_open_draft_per_customer`: at most one open (draft or blocked) reminder per client. Unique index `followup_one_open_per_customer_kind`: at most one open task of a kind per client. The escalation insert uses `on conflict do nothing` |

**Errors are visible:**
- a draft that fails for one client is rolled back to a savepoint and counted as `failed`; the other clients carry on;
- the last 5 runs and their counts are on `GET /jobs/daily/last`, shown on the Dashboard;
- a queue job that fails 3 times is recorded in `job_failures`.

## 4. Automatic pause: paid, disputed, opted out

- **Paid in full:** recording the payment re-checks the client's open drafts. With nothing left to chase, the draft is **cancelled** ("This client has no open invoices").
- **Part payment:** the draft is rebuilt with the new balance.
- **Dispute opened, or contact opted out:** the open draft is cancelled.
- **The chase gate** (G1 not open, G4 disputed, G8 opted out) keeps the invoice out of the Priority list and the next daily check.
- **An approved reminder** waiting to be sent is stopped at the final re-check before sending (Task 7).

## 5. Promises to pay

| Step | What happens |
|---|---|
| Record | `POST /invoices/:id/promises` with a date, an optional amount and a channel. The invoice shows "Promised: … by …", and chasing stops until the date plus the grace days |
| Kept | A payment covering the promised amount closes it as **kept** |
| Broken | The daily check saves it as **broken** after the date plus the grace days. The invoice shows "Broken promise" and goes first in Priority. Still only a draft is prepared |
| Timeline | The invoice page lists the promise under "Holds and promises" and in the timeline (from the audit log). The client page lists the client's promises |
| Dashboard | "Coming in": the promised amounts per week, in the home currency (converted for display only, marked approximate) |
| Log | The **Promises** page (new today, §5a) lists them all |

## 5a. The Promises page (new today)

**Promises** in the side menu (`/promises`) lists every promise to pay in the business:
- **Columns:** client, invoice, promised amount (or "Full balance" when no amount was given), date, status, and when (the business's own day), by whom and how it was recorded.
- **Status, in words:**
  - **Open**: the date is not reached; not chased until the date plus the grace days;
  - **Open: date passed**: within the grace days;
  - **Open: grace over**: the next daily check saves it as broken;
  - **Kept**: paid;
  - **Broken**: not paid by the date plus the grace days;
  - **Replaced or cancelled**: a newer promise or a change on the invoice closed it.
- **Order:** open promises first, soonest date first; then the rest, newest date first.
- **Filters:** All, Open, Broken, Kept, Replaced or cancelled, each with its count. The API also filters by client (`?customer=`).
- **Totals:** the open promises per currency, never added across currencies.
- **Read-only:** promises are still recorded on the invoice. The page writes nothing, audits nothing and sends nothing. Every role can read it, and it shows only the user's own business.
- **API:** `GET /promises?status=open|kept|broken|cancelled|all&customer=<id>`, up to 500 rows.

## 6. Manual approval for every message

- A draft can't be sent until a person approves it: **409 `not_approved`**.
- The approval is tied to the exact content (content hash). Any edit voids it.
- Sending is one reminder at a time, by a person pressing **Send**. There is no automatic or bulk send. Bulk approve only covers drafts with no warnings, and still sends nothing.
- **Sending is off** for every new business (kill switch `sending_enabled` = false). Even with it on, email goes only to addresses on the test-inbox allowlist (`EMAIL_ALLOWLIST`). With no allowlist, nothing is sent at all.
- Today's tests use `FakeEmail`, so nothing can reach a real inbox.

## 7. No real invoices, collections or payment rails

- Every invoice, client and email in the tests is synthetic (`*.example.com`).
- NoChase records payments a person enters or imports. It **never takes, holds or moves money**, and no payment-processing or bank SDK is among its dependencies (test T8-20).
- There are no collection-agency features, fees or legal wording; the policy check blocks them (Task 7).

## 8. How to try it in the app (test project)

1. Import a few overdue synthetic invoices and confirm payments are up to date.
2. **Dashboard → Run it now** (Admin). The run line shows how many drafts were prepared; **Approvals** lists them; nothing is sent.
3. Press **Run it now** again. It prepares 0 drafts and skips the clients that already have a draft.
4. Record a full payment on one client's invoice. Its draft disappears from Approvals.
5. On another invoice, **Promise**: a date next week and an amount. The invoice shows "Promised", it leaves Priority, and the Dashboard's "coming in" shows the amount.
6. **Promises** (side menu): the promise from step 5 is listed as Open, with its amount and date. Pay that invoice in full and it shows as Kept.
7. **Settings → Audit**: every step is listed, newest first, with who did it.

## 9. Verification run today (2026-12-08)

All runs used the **test** project with `FakeEmail`. Caveat: this checkout also holds uncommitted Phase A changes from another work session (including `daily.ts`, `reminders.ts`, `sending.ts`), and the tests ran with them in place.

```
cd apps/api
npx vitest run test/task08.test.ts --reporter=verbose
```

**Result:** `Tests  20 passed (20)`, Duration 139.71s. Lines from the output:

```
[task08] first daily run: {"ready":7,"drafted":7,"failed":0}
[task08] two runs at once: 200, 409
[task08] Gamma's draft after payment: cancelled (This client has no open invoices)
[task08] Foxtrot timeline entries: 2
[task08] dashboard promised this week: USD 100000 from 1 client(s)
[task08] Foxtrot promise after the payment: kept
[task08] open tasks: overpaid_review:T8-GOLF
[task08] outstanding: [["USD","390000",4],["INR","8500050",1]]
[task08] status counts: {"overdue":3,"not_due":0,"on_hold":2,"paid":2,"draft_void":0}
[task08] send with the kill switch off: 200 {"id":"…","status":"queued","message":"Sending is switched off (Settings). Nothing was sent: …
```

Existing workflow, hold and promise tests (`m3`, `m6`): **65 passed**.
- **First run:** `m3` passed (32 tests). In `m6`, the network dropped (`ECONNRESET`) while a client's reply was being recorded, and two later tests that need that reply failed too (3 failed, 62 passed).
- **Re-run of `m6`:** `Tests  33 passed (33)`.

**Promises page:** `npx vitest run test/task08-promises.test.ts --reporter=verbose`.
- **First run:** the network dropped while the test data was being set up (`ECONNRESET`), so the 7 tests were skipped.
- **Second run:** `Tests  7 passed (7)`.
- **Third run,** after a fix to the "Recorded" date (now the business's own day, not the server's): `Tests  7 passed (7)`.
- **In the browser** (test project): the empty page, a filter, and a filled list of 5 promises (open, replaced, kept, broken; INR and USD) were checked.

## 10. Open items

1. **The Promises page is new UI** (built at the developer's request today). The founder still has to confirm it.
2. **A sent reminder can't be "paused".** The pause covers drafts and approved reminders waiting to be sent; a reminder already sent stays in the history, as it should.
3. **Test data:** each run adds synthetic businesses to the test project. Run `node scripts/cleanup-test-data.mjs` (dry run, then `--apply`) before long test sessions.
