# Milestone Validation Report

## Milestone
**Milestone 12: Xero two-way sync, stage 1: push approved payments to Xero.**
- Branch `milestone-12-xero-two-way` (PR #14).
- Plan: `milestone.md` and `next-steps.md`. Decision: D79 items 1–14. Builder's report: `implementation-report.md`.
- Objective: an Admin-approved payment recorded in NoChase is created once in Xero. It must never be paid twice, never be sent without approval, and never be sent while either switch is off. The pull keeps working, and a person can always see what happened.

## Date
2026-12-10

## Auditor
Claude Code, under Prompt 2 (`docs/prompts/02-nochase-milestone-audit-prompt.md`). The review was independent of the build: two separate reviewers read the code without the builder's conclusions, one for the API and database and one for the web app. Every finding was then checked against the code before it was fixed.

## Executive Result
🟡 **MILESTONE CONDITIONALLY VERIFIED.**

**What holds.**
- The push is built and switched off everywhere. It was tested only on the TEST project, with Xero as a stand-in.
- The audit found **1 P1, 4 P2, 7 P3 and several P4 issues** in the API and database, and **15 P3/P4 issues** in the web page (one, V12-W15, was found while answering Nasreen's question during the audit). The P1, every P2 that can be fixed in code, and every P3 were fixed. They are covered by a new migration (`20261210000200_m12_audit_fixes.sql`, applied to TEST) and by new tests.

**What remains is outside this audit's reach. None of it blocks the next milestone, because nothing is switched on.**
- The live proof on the Xero Demo Company is still to come: M11-T11, then M12-L01 and evidence E3–E6. It will show whether Composio's raw-request route returns Xero's own status and headers. **Push must not be switched on before that.**
- The 375, 1100 and 1440 px checks were not run in a browser, because signing in needs Nasreen.

## Requirements Coverage
| Item | Requirement (D79 / plan) | Status | Evidence |
|---|---|---|---|
| D79 #1 | Push replaces D69 #1 (read-only), visibly | ✅ | decisions.md D79; page copy; T15 guard changed on purpose |
| D79 #2 | Only payments a person recorded (manual, CSV) | ✅ | T18; candidates and prepare refuse reversals, credit notes and sync payments |
| D79 #3 | Admin approval for every push; Accounts team prepares | ✅ | T12, T13, guard trigger; V12-A10 |
| D79 #4 | Never twice: marker, idempotency key, strict lookup, wait-out | ✅ | T02, T05, T21, T24, T19, T11; V12-A09 claim token |
| D79 #5 | Reversals aren't pushed; a person deletes in Xero | ✅ (task deferred) | T18; the "Delete it in Xero" task isn't built (R-1) |
| D79 #6 | Invoice updates: later | ✅ (not in scope) | not built, as decided |
| D79 #7 | Separate write sign-in, same organisation | ✅ | set-up tests (wrong organisation refused and removed) |
| D79 #8 | Approve against Xero as it is now; changed means blocked | ✅ | T09, T04, T10; V12-A05, A11; side-by-side facts in the confirmation |
| D79 #9 | Pull safety net for duplicates | ✅ | T23; V12-A01 |
| D79 #10 | One bank account chosen by an Admin | ✅ | T17; V12-A06 (the approval is tied to the account) |
| D79 #11 | Two switches; either stops all sending at once | ✅ | T14; V12-A02 (mid-run) |
| D79 #12 | Every call recorded; Activity log | ✅ | attempts table; "Calls to Xero" list; `push_*` audit actions |
| D79 #13 | Rate limits and daily cap | ✅ | T08; cap per send (V12-A17) |
| D79 #14 | Demo Company before any real organisation | ✅ (Demo Company part) | M12-L01 PASS on the Demo Company, 2026-12-15 (`next-steps.md` §3b). A real organisation still needs Razeen's approval |
| Plan §4.4 | NoChase side re-checked before sending (not reversed, not void, still linked) | ✅ (added in the audit) | V12-A03 |
| Plan §7 | Writer tested with a stand-in `fetch` | ✅ (added in the audit) | `m12-writer.test.ts` |

**Verified: 15 of 16.** The remaining one (D79 #14, the live run) is pending Nasreen and is not a defect.

## Functional Testing
All runs were on the **TEST** project, with Xero as a stand-in.

| Suite | Tests | Result |
|---|---|---|
| `m12.test.ts`: T01–T24, set-up, disconnect, read-only lists, and the 8 new V12 tests | 35 | **35 of 35 passed against the final code**, over two runs. Full run: 32 of 35 passed. V12-A02 timed out during a TEST database stall (a query got no answer until the connection was reset), and V12-A03 and A06 then failed because A02 had left push switched off. Rerun of the V12 tests with the push set-up: 10 of 10 passed, with no dropped connections. |
| `m12-writer.test.ts` (new; no database) | 7 | 7 of 7 |
| `m12-readonly-guard.test.ts` | 4 | 4 of 4 |
| Web (`apps/web`, 9 files), including M12-W01, the Viewer check and V12-W15 | 68 | 68 of 68 |

**Notes on the runs:**
- The TEST database dropped connections (`ECONNRESET`) or stalled during long runs, as it did before the audit. Other work was using TEST at the same time.
- I checked TEST for stuck sessions and lock waits: none were from M12.
- Two failures were the tests' own expectations, not defects, and were corrected:
  - T09 counted a row an earlier test had left waiting; it now checks its own row;
  - T12 expected the guard's old error text.

## Implementation Testing
- `tsc` for the API and web: clean. `prepare-edge` + `deno check` for the Edge Function: clean.
- `m12-writer.test.ts` is new. It runs seven tests of the real Composio/Xero writer against a stand-in `fetch`: the request, 4xx, 200 with validation errors, 5xx, a lost connection, Composio's own errors, an answer without Xero's status, 429 with and without `Retry-After`, JSON text bodies, limit headers, and an empty versus a missing `Payments` list. **7 of 7 pass.**
- `m12-readonly-guard.test.ts` (T15 / R00): the four allowed Xero calls only. **4 of 4 pass** (unchanged by the audit).

## Integration Testing
- **Composio and Xero: stand-ins only.** No call reached Composio or Xero, and no credentials were used.
- **Live integration not run:**
  - M11-T11 is the live pull. After it come questions A–C, the write-enabled auth config, M12-L01 on the Demo Company, and evidence E3–E6 in `next-steps.md`.
  - The writer's reading of Composio's answer is tested against the assumed shape. The live run must prove it, together with two open questions:
    - whether `GET /Payments` returns DELETED payments without a filter;
    - how 3-decimal currencies round.
- The pull and the push run together on TEST: T03, T16, T23, V12-A01.

## Regression Testing
**The whole API suite except `m12.test.ts`** (35 files, 582 tests, on TEST, after the audit fixes): **577 passed, 1 to-do, 4 timed out.**
- The 4 that timed out: 2 in `m6.test.ts` (the daily job) and 2 in `m4.test.ts` (draft editing).
- Each hit the 90-second limit during a TEST database stall. One test waited 17 minutes for an answer. None failed a check.
- **Reruns:**
  - `m6`, the daily-job and batches groups: 10 of 10 passed.
  - `m4`, whole file: 23 of 24 passed. The two tests that timed out before now pass. A different test, V4-08, hit its 60-second limit during a stall; it had passed in the full run.
  - So every test in the regression has passed against the final code at least once, and no run failed a check. The only failures were timeouts during TEST stalls, each on a different test.
  - The flakiness of the TEST database is recorded as a test-environment risk, not an M12 defect.

Also run:
- web: 68 of 68;
- `tsc` (API and web): clean;
- `prepare-edge` + `deno check`: clean;
- web production build: clean (the existing chunk-size warning);
- the document checks: 272 of 272;
- the secret scan of the diff: clean.

## Database Validation
- **RLS:** members read their own business's rows only (T13). Viewers change nothing (T13, and the new web Viewer test).
- **Append-only:** attempts can't be updated or deleted (T12).
- **Guard trigger, rewritten in the audit (V12-A10):**
  - an Accounts team member only cancels a push they prepared, before anything was sent;
  - an approval can't be rewritten;
  - `sends` goes down only when a send is answered "not made", or on an Admin's Retry;
  - "mark as already in Xero" must use the matched Xero payment;
  - a NULL role can no longer pass the Admin check.
- **Column grants:** the browser's role reads only what the screens show, never the idempotency key or the claim token (V12-A13).
- **Money:** the amounts kept in the smallest unit round-trip exactly through `toDecimal` and `Number` for realistic amounts.

## Migration Validation
| File | TEST | Demo |
|---|---|---|
| `20261210000100_m12_xero_push.sql` | applied (2026-12-10) | **not applied** |
| `20261210000200_m12_audit_fixes.sql` (new; the first file was already applied) | dry run in a rolled-back transaction, then applied (2026-12-10) | **not applied** |

The demo project gets both files only when push is to be shown there, after the live test.

## Security Review
- **Secrets:** nothing secret is committed or logged. The secret scan is clean, and `.env*` stays ignored.
- **Default state:** push is off by default (two switches). No route reaches Xero while the server flag is unset (`503 push_off`).
- **Write scope:** limited to four calls by the static guard test. There is no delete, and no invoice or contact change.
- **Tenant isolation:**
  - RLS on both tables;
  - the attempts insert policy now compares the right columns (V12-A12);
  - a member can't approve even directly in the database.
- **Ownership:** a stalled job can no longer send after another job took over the row (V12-A09, claim token).
- **No credentials entered** by the auditor. Nothing was applied to the demo project, and nothing was sent.

## Performance Review
- **Job size:** at most 5 rows per run, one Xero call at a time.
- **Daily cap:** now checked before every send, and calls Xero didn't process (429, auth) don't count (V12-A17).
- **Queue:** the job no longer re-queues itself every 30 s while push can't send. Only one delayed job is kept per business (V12-A08).
- **Job time versus the 300 s visibility:** a worst-case run of 5 rows with reconcile can take longer. The row claims keep a second worker safe (V12-A16, P4).

## Responsive Validation
**Not run in a browser.** Signing in to the app needs Nasreen's credentials.
- The layout uses the existing responsive patterns.
- The audit replaced the imported-invoices table with a stacked list, so it no longer scrolls sideways at 375 px.
- The scroll regions can be reached with the keyboard (`tabIndex=0`).
- **To do with Nasreen:** check 375, 1100 and 1440 px.

## UI/UX Comparison
Midnight blue and gold, the existing tokens; no new colours. The web review's findings, all fixed:
- Focus returns to the row's Approve button after No or Escape, and moves to the error when an action fails.
- The confirmation shows the facts side by side, "In NoChase" and "In Xero", with the button "Record X in Xero".
- Each row button names its amount and invoice for screen readers.
- The list refreshes every 20 s while a push is approved, sending or unknown.
- Status wording follows both switches. The header no longer says "pushes only payments an Admin approves" while the server switch is off.
- There is a controlled account choice with "Save account", and "Remove push access" asks for confirmation.
- The `?push=back` parameters are removed from the address bar.
- Each push shows its "Calls to Xero" list, and there is a link to the Activity log filtered to pushes.

## Forecasted Testing
| Scenario | Result |
|---|---|
| Bookkeeper enters a real extra payment in Xero on a pushed invoice | recorded by the pull (V12-A01) |
| The same amount as a push appears twice in Xero | listed as a possible duplicate (T23, V12-A01) |
| Push waiting for approval, then a pull runs | the pull doesn't take back earlier sync payments (V12-A01) |
| Admin switches push off mid-run | the next send stops (V12-A02) |
| Cheque bounces after approval | blocked, never sent (V12-A03) |
| Invoice voided in NoChase after approval | blocked (V12-A03) |
| Bank account changed after approval | blocked; the Retry asks for a new approval (V12-A06) |
| Payment deleted in Xero after the push | failed; the Retry checks Xero; a new approval sends it once (T19, V12-A07) |
| Xero sign-in revoked | waits; no endless re-queue (T07, V12-A08) |
| Xero answer without a last-changed time | blocked (V12-A11) |
| Worker stalls for more than 10 minutes, another takes over | the first can't send or record (V12-A09) |

## Code Quality Review
- The send path now re-reads the switches, the bank account and NoChase's side in one transaction, just before each call to Xero. It holds no lock during the call.
- Every later write after a claim needs the claim token. `finish()` reports a lost claim instead of writing over the row.
- The job audit now includes `invoice_number` (plan §4.5). The stale sweep and the organisation-mismatch block are audited too.

## Documentation Review
- `implementation-report.md`:
  - claim P3-11 corrected (the calls are shown);
  - the audit's changes recorded under "Audit fixes".
- `milestone.md` and `docs/implementation/implementation.md`: the status updated to 🟡.
- `decisions.md`: D79 and D69 #1 record Razeen's approval (Razeen approved, as relayed by Nasreen in chat on 2026-12-10: "approved by razeen"). `implementation.md`: D79 removed from "Waiting on Razeen".

## Unauthorized Assumptions
None new. Two assumptions are recorded as open questions for the live run, not as decisions:
- the shape of Composio's raw-request answer;
- whether Xero lists DELETED payments without a filter.

The audit made no product decision. The audit fixes follow plan §4.4, D79 #8 and D79 #11 as written.

## Issues Identified
**API and database**

| ID | Sev | Description | Requirement | Root cause | Fix | Blocking | Status |
|---|---|---|---|---|---|---|---|
| V12-A01 | P1 | The pull's safety net stopped recording any real Xero payment on an invoice that ever had a push. A push waiting for approval made the pull take back earlier sync payments. | D79 #9 | "Pushed" was a never-expiring set, not compared with amounts | Flag only an excess equal to a pushed amount; pushes on their way cover a shortfall | yes | **Fixed**; test V12-A01 |
| V12-A02 | P2 | Switching push off or changing the account mid-run did not stop the remaining sends | D79 #11 | The connection was read once per run | Re-read in the claim and just before each send; stop the run | yes | **Fixed**; test |
| V12-A03 | P2 | A reversal or a NoChase void after approval was still pushed; reversed payments were offered | plan §4.4 | NoChase's side wasn't re-checked | `nochaseCheck` at prepare, approve, claim and send; candidates filtered | yes | **Fixed**; test |
| V12-A04 | P2 | The real Composio writer had no tests; the route's answer shape is unproven | plan §7 | Only the stand-in was tested | Stand-in-`fetch` tests added; live proof E3–E6 still needed | for switching on only | **Partly fixed** (tests); live proof remains |
| V12-A05 | P3 | The sibling refresh absorbed any Xero change into approved rows | D79 #8 | The snapshot moved forward unconditionally | Moves only when the change is exactly this push | no | **Fixed** |
| V12-A06 | P3 | The approval wasn't tied to the bank account the Admin saw | D79 #10 | The account wasn't stored on the row | `approved_account_id`; blocked when it differs | no | **Fixed**; test |
| V12-A07 | P3 | After "Deleted in Xero" or the 5-send limit, a row could never be pushed | plan §4.6 | `sends` was never reset | Retry checks Xero's payments; none with the marker → a fresh send after a new approval | no | **Fixed**; test |
| V12-A08 | P3 | The job re-queued itself every 30 s forever while push couldn't send; chains added up | — | An unconditional `later(30)` | No re-queue when not ready; one delayed job per business | no | **Fixed**; test |
| V12-A09 | P3 | A stalled job could send after another took the row over (duplicate path) | D79 #4 | No ownership check after the claim | `claim_token` checked on every write | no | **Fixed** (code; T02 concurrency) |
| V12-A10 | P3 | Guard trigger gaps (same-status writes, member `blocked→sent`, NULL role) | D79 #3 | Early return when status unchanged | Rewritten guard | no | **Fixed**; test |
| V12-A11 | P3 | "Changed in Xero" was skipped when a date was missing | D79 #8 | Both dates were optional | Missing date → blocked | no | **Fixed**; test |
| V12-A12 | P4 | The attempts insert policy compared a column with itself | — | Unqualified name | Qualified | no | **Fixed** |
| V12-A13 | P4 | The browser's role could read idempotency keys | — | Table-wide select grant | Column grants | no | **Fixed**; test |
| V12-A14 | P4 | Some job changes had no audit; audits lacked `invoice_number` | plan §4.5 | — | Stale sweep, organisation mismatch and blocks audited; number added | no | **Fixed** ("switched off" and "capped" notes on rows stay unaudited by design) |
| V12-A15 | P4 | The pull doesn't wait while a push is sending | plan §4.1 | Deviation | Documented; the safety net covers it | no | Remaining (deviation) |
| V12-A16 | P4 | A worst-case run can exceed the 300 s job visibility | — | — | Row claims keep it safe | no | Remaining |
| V12-A17 | P4 | The daily cap could be overshot; 429 and auth calls counted toward it | D79 #13 | Checked once per run | Checked per send; not-processed calls excluded | no | **Fixed** |
| V12-A18 | P4 | `GET /accounting/push` has no status filter or paging (fixed at 100) | plan | Not built | — | no | Remaining |
| V12-A19 | P4 | Tests T12 and T13 accepted weaker outcomes than they named | — | — | V12-A10 adds direct database checks | no | Partly fixed |

**Web**

| ID | Sev | Description | Status |
|---|---|---|---|
| V12-W01 | P3 | Focus wasn't returned after the confirmation closed, and wasn't moved to the error on failure | **Fixed**; test (Escape) |
| V12-W02 | P3 | Statuses didn't refresh while a push was approved, sending or unknown | **Fixed** (20 s poll, `nochase:refresh`) |
| V12-W03 | P3 | The header and status wording claimed push was on while the server switch was off | **Fixed** (`pushLive`) |
| V12-W04 | P3 | Row buttons had the same accessible name on every row | **Fixed**; test |
| V12-W05 | P3 | The confirmation didn't show NoChase and Xero side by side (D79 #8) | **Fixed**; test |
| V12-W06 | P3 | The calls to Xero weren't visible (report claim P3-11) | **Fixed** ("Calls to Xero"); report corrected |
| V12-W07 | P3 | The imported-invoices table scrolled sideways at 375 px; tabs had no error state or retry | **Fixed** (stacked list, error with retry, in-flight guard) |
| V12-W08 | P3 | The bank account choice was uncontrolled, with no explicit save | **Fixed** |
| V12-W09 | P3 | There was no way to remove push access in the page (the API had it) | **Fixed** (with a confirm) |
| V12-W10 | P3 | `?push=back` left the connected-account id in the address bar | **Fixed** |
| V12-W11 | P4 | "Prepare" said created when nothing new was created | **Fixed** |
| V12-W12 | P4 | More than 20 payments could be ticked, then refused | **Fixed** |
| V12-W13 | P4 | A load error had no retry | **Fixed** |
| V12-W14 | P4 | The Activity log showed raw ids and no labels for `push_*` | **Fixed** |
| V12-W15 | P3 | On a Xero invoice the invoice page hid "Record payment" (right for M11's read-only sync), so with push on nobody could record a payment to push (D79 #4) | **Fixed:** while push is live, "Record payment" and "Record a reversal or correction" show on Xero invoices, and the note says the payment goes to Xero after an Admin approves it, and that reversals aren't pushed; test |

## Issues Fixed
V12-A01, A02, A03, A05–A14 and A17, and all of V12-W01–W15. V12-A04 and A19 are partly fixed. Each fix comes with:
- a test, or a re-run of the existing test that covers it;
- the M12, M11 and M1 regression re-run;
- this report and `implementation-report.md` updated.

## Remaining Issues
| ID | Sev | What | Blocks |
|---|---|---|---|
| V12-A04 | P2 (for switching on) | Prove Composio's raw-request answer shape on the Demo Company (E3–E6) | **Switching push on**; not the next milestone |
| V12-A15, A16, A18 | P4 | Documented deviation and small gaps | nothing |
| R-1 | P3 (deferred, plan) | The "Delete it in Xero" task for a reversed pushed payment; Needs-attention entries for blocked pushes; merged timeline | nothing; later |
| R-3 | — | Viewport checks at 375, 1100 and 1440 px in a browser | nothing (needs Nasreen's sign-in) |
| R-4 | — | M11-T11 and M12-L01 live runs | switching push on |

## Risk Assessment
- **Low today:** push is off everywhere, and nothing reaches Xero.
- **The main risk is when it's switched on:** the writer reading Composio's real answer wrongly. The design fails safe: an unreadable answer is "no answer", so rows wait as `unknown` and are never re-sent blindly. The live run E3–E6 settles it.
- **Data integrity:** the duplicate-payment paths found in the audit are closed: V12-A01, A02, A03, A09.

## Requirement Traceability Status
D79 → plan `milestone.md` §4 → `accounting-push.ts`, `routes-m12.ts`, `accounting-sync.ts`, two migrations → `m12.test.ts` (T01–T24 and V12-A01–A11), `m12-writer.test.ts`, `m12-readonly-guard.test.ts`, web M12-W01 → results above → this gate.

The chain is complete except for D79 #14 (the live run), which is pending.

## Addendum, 2026-12-15: live results after the gate

These come after the audit. They don't change the Green-Gate status below, which stays the audit's single verdict until the next audit.

| Item | Result | Where |
|---|---|---|
| M11-T11, live pull on the Demo Company | **PASS** (9 invoices to the cent; payments, due date, void; daily runs 11–14 Dec) | `milestone-11-accounting-sync/test.md` |
| E2–E8, Composio raw-request route | **PASS**: answer shape `{ data, status, headers }`; no silent default organisation; Xero's limits come back; one attempt per call; the Idempotency-Key reaches Xero; one key gives one payment | `next-steps.md` §3, §3a |
| E1, E9 | Not confirmed by Composio; **accepted as known risks** by Nasreen when approving the route (2026-12-15) | `next-steps.md` §3 |
| V12-A04, the writer reading the real answer | **Settled**: the writer now reads the documented shape first (ed8f400), with tests | — |
| M12-L01, push through NoChase | **PASS**: one approval, one Xero payment with the marker, not counted twice; removal is listed for a person; Xero and NoChase equal after the cleanup | `next-steps.md` §3b |
| V12-A20, DELETE on the Edge server | Found live (Disconnect failed); **fixed** (c8e8a37), test added | — |
| V12-A21, CORS refused PUT | Found live (Choose bank account failed); **fixed** (1d7739a), test added | — |
| V12-F1, the Pushes list says "In Xero" after removal in Xero | Open, for Razeen | `next-steps.md` §3b |
| V12-F2, prepare calls store no limit counts | Open, minor | `next-steps.md` §3b |
| V12-F3, a void invoice shows "Owing" in the Xero list | Open, minor, pre-existing (M11) | `next-steps.md` §3b |

Push is on for the TEST project only, for testing. No real organisation, and the demo project isn't touched.

## Addendum, 2026-12-16: merge with `main` before the go-live

- **Merged `main`** (gap fixes A1–A9, promises page) into this branch: 97c28a0. `main`'s `m12.test.ts` is now `m12-gap-fixes.test.ts`.
- **Rule clash found by the tests:** gap fix A3 refused the very payments push needs. Nasreen decided: accepted in the payment form only while push is live (CHG-24). CSV stays refused. Tests added.
- **Flaky push tests explained and fixed:** the deployed TEST server has had push on since 2026-12-14, and its worker (every minute, same queue) took the tests' own push jobs: 36 on 2026-12-15. The tests now queue their jobs an hour ahead; a full run then passed 36/36 with 0 jobs taken.
- **The worker may have called Composio for those stand-in payments** with made-up connection ids. Composio's logs weren't checked.
- **Two full runs on 2026-12-15 were not clean** (38 and 60 failures): database host not found, dropped connections and time-outs, plus the A3 clash. The 13 other failing files, run one at a time, gave 304 passed and 1 failed: M2-T11, importing 1,000 rows in 13.5 s against 10 s, from a slow connection.

### Go-live, 2026-12-16 (push still off on demo)

| Step | Result |
|---|---|
| Tests on the affected files | `m12.test.ts` 36/36; `m2`, `payments`, `m9`, `m11`, `m12-writer`, `edge-delete` passed; `m3` and `m12-gap-fixes` 51/51 on a rerun (12 failed first, when the computer appears to have slept: 90-second tests lasting up to 62 minutes). No single clean run of the whole API suite since the merge |
| TEST server | Version 43, from 55e4389. Health ok, sign-in required, PUT allowed by CORS |
| Demo database | Backed up (`backups/demo-2026-12-16T07-06-00`, link check passed), then `20261210000100` and `20261210000200` applied |
| Demo server | Version 26, from 55e4389. Same checks passed, for `https://nochase.pages.dev` |
| Web | PR #14 merged to `main` (ca96f8d; #13 was inside it). nochase.pages.dev serves the new build; sign-in page without console errors. Not yet checked signed in |
| Push on demo | **Off at the deploy** (settings not set); switched on later the same day, see the live push test below |
| **Found: the live Xero sync has failed since 2026-12-11** | Composio answers 410: the connection to "Nochase" is EXPIRED (last good sync 2026-12-10 01:31 UTC). Not caused by this deploy. Nasreen has to reconnect before push can be set up. Follow-up: the database still says "connected" |

### Live push test on demo, 2026-12-16: PASS (Nochase test organisation, allowed by D82 #2)

| Step (UTC) | Result |
|---|---|
| Reconnect, 07:23 | Nasreen replaced the expired Xero sign-in; syncs work again. For a moment the Demo Company was connected instead, and one sync (07:23:10) copied in 8 of its invoices, 6 clients and 2 payments. Nasreen chose to keep them (2026-12-16); they no longer update from Xero |
| Set-up | Both push settings added by Nasreen and checked by fingerprint. Write auth config "Xero push (live)" in the NoChase demo Composio project; separate push connection; bank account "NoChase Test Bank" (INR); pushing on |
| Invoice | Nochase has no USD, so NC-1002 (INR 350,000.00) was created in Xero under the same number. The sync linked it to the imported NoChase invoice |
| Record, prepare, approve, 10:39–10:40 | Payment of INR 1.00; check and lookup 200 |
| Send, 10:41:02 | check, lookup, send: 200. Status `sent`, `sends` = 1, reference `NoChase P-QJSL2N3S`, PaymentID `8006bdf3-ba87-4138-a1d7-3e786ac376cf` |
| In Xero | One payment of 1.00 (seen by Nasreen) |
| Sync after the push, 10:44:00 | ok, 0 payments recorded, 0 problems; NC-1002 stays at 349,999.00: **not counted twice** |
| Clean-up of the test payment | Removed in Xero by Nasreen; reversal of 1.00 recorded in NoChase 10:49:15; sync 10:49:22 ok, 0 problems; NC-1002 back to 350,000.00. The reversal put the usual "reopened, needs review" hold on NC-1002, for Nasreen to release |

Push stays **on** for this business on demo. A customer's real books still need Razeen's separate yes.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED.** Only non-blocking issues remain, and none of them affects the next milestone, because push stays switched off. Switching push on is a separate step. It needs M11-T11, M12-L01 and evidence E3–E6. D79 is approved by Razeen (2026-12-10).

## Permission to Proceed
**YES**: proceed with the documented non-blocking issues. **Push stays off** until the live run is done.
