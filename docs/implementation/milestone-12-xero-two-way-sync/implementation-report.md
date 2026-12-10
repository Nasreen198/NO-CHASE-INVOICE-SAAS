# Milestone 12 implementation report: push approved payments to Xero

Branch `milestone-12-xero-two-way`. Built 2026-12-10. Plan: `milestone.md`. Checklist: `next-steps.md`.

**Decision.** D79 items 1–14 were approved as recommended by Nasreen (developer) on 2026-12-10: "i approve it. build it
tho. ill change if he tells me anything to change". **Razeen approved, as relayed by Nasreen in chat on 2026-12-10: "approved by razeen"** (after the build and audit; no changes asked). D79 and D69 #1 record it.

**State.**
- Built and switched off: the server flag `ACCOUNTING_PUSH_ENABLED` is unset everywhere, and no business has push switched on.
- Tested on the **TEST** project only, with Xero as a stand-in. Nothing reached Composio or Xero.
- Nothing was applied to the demo project.
- The live test (M12-L01) waits on Nasreen: M11-T11 first, then a write-enabled Composio auth config on the Xero Demo Company.

## What was built

### Database: `20261210000100_m12_xero_push.sql` (applied to TEST only)

**Push settings on `accounting_connections`.**
- New columns:
  - `push_enabled` (default false);
  - the write connection's ids (`push_connected_account_id`, `push_pending_account_id`), which the browser can't read;
  - `push_status`;
  - the chosen bank account (id, name, currency);
  - who switched push on, and when.
- Push can be switched on only with a write connection and a bank account.
- The trigger `push_follows_connection` switches push off when Xero is disconnected or reconnected to another organisation.

**`accounting_push_items`: one row per payment to push.**
- What was prepared can't change afterwards: the payment, the invoice, the amount, the currency, the date and the code. The update grant covers only the status columns and the picture of Xero.
- A partial unique index allows only one push per payment (cancelled rows aside). Another unique index makes sure one Xero payment is linked only once.
- A trigger checks that the row matches its payment, and that the payment is a payment (not a credit note or reversal).
- The guard trigger `push_items_guard` enforces the allowed status changes in the database as well as in the API:
  - only an Admin approves, and only as themself;
  - a row with any send attempt can never be cancelled;
  - a Retry clears the approval;
  - a finished row can't change.
- RLS:
  - members read their own business's rows;
  - an Admin or an Accounts team member prepares, as themself only;
  - Viewers change nothing.

**`accounting_push_attempts`: every call to Xero for a push.**
- It records the step (check, lookup or send), the HTTP status, the outcome, a short detail, and Xero's remaining limits.
- It is append-only: no update or delete grant for anyone through the API.

**Jobs.**
- `private.job_enqueue` now also allows `accounting_push`.
- `private.job_enqueue_later` queues the next try of `accounting_push` only, at most an hour ahead.

### API

**`accounting-push.ts`**

The writer:
- `ComposioXeroWriter` calls Xero through Composio's raw-request route (`POST /api/v3.1/tools/execute/proxy`). Only that route carries Xero's `Idempotency-Key` header and returns Xero's rate-limit headers.
- It may make four calls, and the guard test fails on any other:
  - `GET /Invoices/{id}`
  - `GET /Payments?where=Invoice.InvoiceID==guid(...)` (strict: an answer without a `Payments` list is "no answer", never "none")
  - `GET /Accounts`
  - `PUT /Payments` with `Idempotency-Key`
- There is no delete and no invoice, contact or other change.
- Answers are sorted into ok, refused, not found, rate limited (with `Retry-After` and the limit hit), auth, or no answer.
- Composio's wrapping of Xero's answer isn't documented. The writer looks for Xero's status, headers and body in a few likely places; anything it can't read counts as "no answer", the safe side. Evidence E3–E6 in `next-steps.md` check this on the Demo Company.

The checks, `checkAgainstXero`, run before Approve and again before any new send. A push is blocked when:
- the invoice in Xero isn't AUTHORISED;
- the currency differs, or the chosen bank account's currency doesn't fit;
- Xero shows the invoice changed since it was prepared;
- Xero shows less owing than the payment (it would overpay).

It also reads the invoice's payments in Xero:
- a payment carrying this push's marker is adopted, never sent again;
- a payment of the same amount and date without a marker blocks the push as "Xero may already have this payment".

The job, `runPushJob` (`accounting_push`):
- It runs as the business's job Admin, as the daily check does. The audit names who approved each push.
- It marks a stale `sending` row (worker stopped mid-call) as `unknown`.
- It waits while a pull runs, and stops at a daily cap of 100 sends (`ACCOUNTING_PUSH_DAILY_CAP`).
- It takes up to 5 due rows, one send at a time per row (`update … where status in ('approved','unknown') returning`).
- The key and the attempt count are saved **before** the call, so a crash still shows "may exist in Xero".
- Then the reconcile rules from plan §4.6:
  - the same key within 5 minutes;
  - no send until 7 minutes after the last send;
  - a strict lookup by invoice: the marker found → adopt; found but deleted → `failed`; more than one → `failed`; Xero's amount paid rose by exactly this amount with no marker → `blocked`;
  - at most 5 sends;
  - otherwise the checks, then a new key.
- A rate limit or an auth refusal means Xero didn't process the call. The row keeps its state and the call doesn't count as a send. An auth refusal also marks the push access "failed", so an Admin reconnects it.
- A clear refusal from Xero (400) makes the row `failed` without counting as a send. It needs a Retry and a new approval.
- After a send, other pushes waiting on the same invoice take the new picture of Xero, so NoChase's own payment doesn't block them.
- The job queues its own next try when a row waits for a time.

Stand-ins: `FakeXeroWriter` (Xero in memory, with the 6-minute idempotency cache and failures on request) and `FakePushConnector`.

**`routes-m12.ts`**

| Endpoint | Who |
|---|---|
| `GET /accounting/push`, `GET /accounting/push/candidates` | all roles |
| `POST /accounting/push` (prepare; reads each invoice in Xero once; 1–20 payments) | Admin, Accounts team |
| `POST /accounting/push/:id/approve` (Xero read live; blocked rows are saved and answered 409 `push_blocked`) | Admin |
| `POST /accounting/push/:id/cancel` | Admin, or who prepared it; never after a send attempt |
| `POST /accounting/push/:id/retry` (back to approval with a new picture of Xero) | Admin |
| `POST /accounting/push/:id/mark-in-xero` (link the matching Xero payment; nothing sent) | Admin |
| `POST /accounting/push/connect`, `/connect/confirm` (separate write sign-in; must be the same organisation) | Admin |
| `DELETE /accounting/push/connection` | Admin |
| `GET /accounting/xero/accounts`, `PUT /accounting/push/settings` | Admin |
| `GET /accounting/imported/invoices`, `/imported/contacts` (read only) | all roles |

Every route that reaches Xero answers **503 `push_off`** unless the server flag is set. No Composio call is made while a database connection is held.

**Changed files**
- `routes-m11.ts`:
  - `GET /accounting/connection` now includes `push` (available, enabled, status, account);
  - disconnecting Xero also removes the push access and switches push off.
- `accounting-sync.ts`: the **pull safety net**. On an invoice NoChase pushed to, when Xero shows more received than NoChase, the pull lists "Possible duplicate payment in Xero…" and records no sync payment.
- `jobs.ts`: one `accounting_push` job per request.
- `app.ts`: wires the routes and the job.
- `server.ts` and `supabase/functions/api/index.ts`: `withPushFromEnv` sets push up only when `ACCOUNTING_PUSH_ENABLED=true` and `COMPOSIO_XERO_WRITE_AUTH_CONFIG_ID` is set. Neither is set anywhere.

### Web: the Xero page (midnight blue and gold, the existing tokens)

`components/XeroPush.tsx` (`XeroPushPanel`) replaces the locked "Push to Xero" panel.

While push is off, the panel says nothing is pushed and has no buttons, as before.

When it's on, the panel shows:
- **Set-up** (Admin): the push sign-in, the bank account from Xero, and switching pushing on or off.
- **Payments that can be pushed**, with checkboxes and "Prepare for approval".
- **Waiting for approval**. Approve opens a confirmation that names the amount, the invoice, the date, the bank account and the marker. Focus moves to "Yes, approve" and Escape closes it.
- **Pushes**, with status, Xero's reason and the next try:
  - Retry, Mark as already in Xero, and Cancel appear only where allowed;
  - an uncertain push says it can't be paid twice and can't be cancelled.

`ImportedPanel` adds a read-only "From Xero" panel with Invoices and Contacts tabs; the arrow keys move between them.

The page header and the Settings card say "Pushes only payments an Admin approves" only while push is on.

## Tests

**API (TEST project): `m12.test.ts`, 27 tests.**

| Test | What it checks |
|---|---|
| T01 | success |
| T02 | duplicates: prepare twice, approve twice at once, two jobs at once |
| T03 / R02 | partial push, then pull with nothing new |
| T04 | overpayment blocked |
| T05 / T21 | lost answer: same key; after the key expired, the marker found with the person's own reference |
| T06 | locked period → failed → Retry and re-approval |
| T07 | auth → reconnect → sent once |
| T08 | minute and day rate limits |
| T09 | changed or voided in Xero |
| T10 | typed into Xero by hand → Mark as already in Xero |
| T11 | stale `sending` |
| T12 | append-only, and guard triggers on direct database writes |
| T13 | roles and RLS |
| T14 | switches: off, then mid-way |
| T16 | push waits for a pull |
| T17 | bank account currency |
| T18 | reversals and sync payments aren't pushed |
| T19 | marker payment deleted in Xero |
| T20 | unreadable lookup |
| T22 | no cancel after a send |
| T23 | pull safety net |
| T24 | wait-out rule |

Also covered: set-up (wrong organisation refused and removed), disconnect, and the read-only lists.

**Static: `m12-readonly-guard.test.ts` (M12-T15 / R00), changed on purpose in the same commit as the push code.**
- Every Composio tool slug in the API is still a read tool.
- The raw-request route and Xero's API appear only in `accounting-push.ts`, and only for the four calls above.
- Push routes exist only in `routes-m12.ts`.
- Push is off unless both settings are present.

**Web: `a11y.test.tsx` M12-W01.**
- The push panel with sample data: candidates, the approve confirmation (focus and Escape), the actions per status, and the tabs with arrow keys.
- axe-core finds no violations.
- M11-T09 (push off: no buttons) still passes.

**Results:** see "Results" below. The audit added tests; see "Audit fixes".

## What differs from the plan, and why

- **The pull doesn't wait for a push.** Only the push waits for a pull. The payment being pushed is already in NoChase, and a row counts as "pushed" for the pull's safety net from its first send attempt. So a pull during a send can't record it twice.
- **Foreign currency (T17).** A push is blocked when the chosen bank account's currency differs from the invoice's. Sending `CurrencyRate` or `BankAmount` was left out: D79 #10 chose one bank account, and the Demo Company test will show what Xero needs.
- **Reversal of a pushed payment (T18).** Reversals aren't pushed (D79 #5). The "Delete it in Xero" reminder task from the plan isn't built yet. Today the pull records the reversal once the payment is deleted in Xero.
- **Merged activity.** Pushes keep their own list on the Xero page, with each call to Xero. They aren't merged into "Sync activity". Each step is also in the Activity log (`push_*` actions).
- **Invoice updates (D79 #6)** were not built: "later".
- **The job's actor.** The job acts as the business's job Admin, not as the approver, so a push doesn't fail if the approver leaves. The audit's `after.approved_by` names the approver.
- **Viewports.** The 375, 1100 and 1440 px checks were not run in a browser. Signing in to the app needs Nasreen's credentials. The layout uses the existing responsive patterns (single column under `sm`/`lg`, wrapping action rows).

## Audit fixes (Prompt 2, 2026-12-10)

The audit (`validation-report.md`, 🟡) changed the build. Issue ids are V12-nn.

**Migration `20261210000200_m12_audit_fixes.sql`** (a new file; applied to TEST only):
- `claim_token`: a job owns the row it claimed;
- `approved_account_id`: the approval is tied to the bank account;
- a rewritten guard trigger;
- column grants: the browser can't read idempotency keys;
- the attempts policy fixed;
- one delayed push job per business.

**Job and routes.**
- **V12-A02:** the switches are re-read in the claim and again just before each send.
- **V12-A03:** NoChase's side is checked at prepare, approve, claim and send (not reversed, not void, still linked).
- **V12-A05:** the sibling refresh moves a snapshot only when the change is exactly NoChase's push.
- **V12-A06:** a changed bank account blocks the send.
- **V12-A07:** Retry checks Xero's payments; when no payment has the marker, the next approval sends afresh.
- **V12-A08:** no re-queue while push can't send.
- **V12-A11:** a missing last-changed time blocks.
- **V12-A17:** the daily cap is checked per send.
- **V12-A14:** audits for the stale sweep and the organisation mismatch, with `invoice_number`.

**Pull (V12-A01).**
- Only an excess equal to a pushed amount is listed as a possible duplicate. A real later payment entered in Xero is recorded.
- Pushes still on their way cover a shortfall, so an earlier sync payment isn't taken back.

**Web (V12-W01–W15).**
- Focus returns after the confirmation, and moves to the error on failure.
- The list refreshes while a push is under way.
- Wording follows both switches (`pushLive`).
- Row buttons have their own names.
- The confirmation shows NoChase and Xero side by side.
- Each push shows its "Calls to Xero", with a link to the Activity log.
- The imported invoices are a stacked list.
- Account choice has an explicit save, and push access can be removed.
- Smaller fixes: the address bar is cleaned, and so on.
- **V12-W15:** while push is live, a Xero invoice offers "Record payment" again, saying it goes to Xero after an Admin approves it. Before, the button was hidden, so no payment could be recorded to push.

**New tests.**
- `m12.test.ts`: "audit fixes (V12)", 8 tests.
- `m12-writer.test.ts`: the real writer against a stand-in `fetch`, 7 tests.
- Web M12-W01: the side-by-side facts, focus after Escape, row names, and a Viewer sees no actions.

**Corrected claim.** "Pushes keep their own list … with each call to Xero" was not true at build time: the calls weren't shown. They are now (V12-W06).

## What needs Nasreen and Razeen

- **Razeen:** D79 approved on 2026-12-10 (relayed by Nasreen). Nothing more needed for M12.
- **Nasreen, in this order:**
  1. M11-T11, the live pull on the Xero Demo Company.
  2. Questions A–C in `next-steps.md`.
  3. Create the write-enabled Composio auth config (`accounting.payments`, `accounting.settings.read`) on the test project only.
  4. Then M12-L01 with `ACCOUNTING_PUSH_ENABLED=true` on the test project.
- Until then nothing is switched on, and the demo project gets neither the migration nor the code.

## Results (2026-12-10, TEST project)
| Suite | Result |
|---|---|
| `m12.test.ts` (API, 27) | All pass against the final code. The TEST database dropped connections (`ECONNRESET`) during the long full runs, so no single full run is clean: run 2 passed 24 of 27 (T07 and T08 failed on a dropped connection, and T09 failed because T07's row was left behind). A separate run of the set-up tests with T07, T08 and T09 passed 5 of 5. No stuck sessions were found on TEST. |
| `m1`, `m11`, `m11-xero`, `m11-readers`, `m12-readonly-guard` (regression) | 82 of 82 pass |
| Web (`apps/web`, all 9 files) | 67 of 67 pass, including M12-W01 and M11-T09 |
| `tsc` (API and web) | Clean |
| `prepare-edge` + `deno check` (Edge function) | Clean |

**Not run:** the other 30 API test files as one full run. They don't touch accounting, but they share `jobs.ts` (one line changed) and the migration. The audit (Prompt 2) should run the whole API suite when the TEST database is steady.
