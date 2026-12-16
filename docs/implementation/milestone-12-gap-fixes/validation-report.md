# Milestone Validation Report

## Milestone
Milestone 12: gap fixes, Phase A (branch `milestone-12-gap-fixes`). Scope: items A1–A9 of the Phase 2 plan in the "NoChase gap report: Phase 1 audit" doc. Nasreen said "Start Phase A" on 2026-12-04.

## Date
2026-12-07 (review and fixes); 2026-12-10 (full regression run, V12-22 and the gate)

## Auditor
Claude (Prompt 2). An independent reviewer read the whole diff without the builder's conclusions and listed 14 findings. The same reviewer then re-checked the fixes (see "Issues Fixed"). A second pass on 2026-12-10 re-ran every test file on the final code and found one more defect (V12-22), which is fixed.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED**
- All nine items are built and tested on the test project.
- The reviewer's one P1 and four P2s (one found at the re-check) are fixed and tested. So are the P3/P4 findings that needed no product decision.
- Two points wait for Razeen (V12-08, V12-12). Neither blocks the next milestone.
- The second pass found **V12-22** (P1, from the M2 import code, not caused by M12): an import could void an invoice at the same moment a payment was recorded. Fixed in `imports.ts`, with a test that forces the race.
- Regression: all 36 API test files pass on the final code (682 tests: 681 passed, 1 todo), with clean type-checks, web tests, production build, edge bundle and the five Python reference checks.
- Deployed on 2026-12-10: the API to test and demo (with `main` merged in) and the web from `main`. Not yet checked in a browser by a person: Nasreen signs in and checks the screens.

## Requirements Coverage
| Item | Requirement | Where | Test | Status |
|---|---|---|---|---|
| A1 | Approved reminders pause when the reply address or mailbox changes | `sending.ts`, `app.ts`, `routes-m10.ts`, `routes-m4.ts`, `reminders.ts` | `m12.test.ts` A1 (6) | **PASS** |
| A2 | A CSV can't change an invoice from the connected tool | `imports.ts` | A2 | **PASS** |
| A3 | No typed or CSV payment on such an invoice while connected | `imports.ts`, `routes-m2.ts` | A3 | **PASS** (reversals: V12-08) |
| A4 | "Latest promise" reads recorded promises | `routes-m7.ts`, `Clients.tsx` | A4 | **PASS** |
| A5 | "Not now" holds are audited | `sending.ts` | A5 | **PASS** |
| A6 | The AI's reading of a reply is stored | `routes-m6.ts`, `ReplyForm.tsx` | A6 (2) | **PASS** (source: V12-12) |
| A7 | Uncertain AI dates are flagged and must be ticked as checked | `ai.ts`, `AiHelp.tsx`, `ReplyForm.tsx` | A7 (2) | **PASS** |
| A8 | The daily check saves broken promises | `daily.ts`, `status.ts`, `reminders.ts`, `routes-m3.ts`, `routes-m4.ts`, `imports.ts` | A8 (3) | **PASS** |
| A9 | WhatsApp "Coming soon"; Zoho Books can't be chosen | `routes-m11.ts`, `Settings.tsx`, `Accounting.tsx` | A9 | **PASS** |

9 / 9 verified by tests on the test project. None verified in a browser yet.

## Functional Testing
`apps/api/test/m12.test.ts`: **19/19 passed** on the test project (synthetic data, FakeEmail, FakeMail, FakeBooks; nothing reached Resend, Composio or a mailbox).
- **A1:**
  - a new accounts email pauses; a rename doesn't; sending needs a new approval;
  - first mailbox and same mailbox pause nothing; a different mailbox and a disconnect do;
  - a reminder with an unknown send keeps its status, loses its approval (the reason says so), can't be edited (also as a draft), and isn't rebuilt with new text when a payment comes in;
  - a first accounts email or a letter-case change pauses nothing;
  - a different mailbox after a failed connection pauses;
  - disconnecting a mailbox whose connection failed pauses.
- **A2/A3:** a Xero invoice refuses CSV changes and payments; other invoices still take payments; after disconnecting, NoChase handles it again.
- **A4–A6:** latest promise with invoice and status; "Not now" audit and timeline; AI record stored, with what the person chose, junk dropped.
- **A7:** sure only with the model's word, the day and the month by name in the client's own words; "5/12", "the 5th", "next Monday" and a wrong month are not sure.
- **A8:**
  - saved once, after the grace days, only while money is owed; nothing is sent; shown on the detail, timeline and Priority;
  - more grace days reopen it; fewer make it broken again, and the daily check saves it again;
  - a late payment of the promised amount marks it kept.
- **A9:** Zoho refused; Xero still offered.
- **V12-22 (second pass):** `V2-01b` holds an invoice lock with an uncommitted payment, starts the import commit, waits until the commit is really blocked on that lock, then commits the payment. The import is now refused (409) and the invoice stays open with its payment. On the old code it answered 200 and left a void invoice with a payment.

## Implementation Testing
| Check | Result |
|---|---|
| API unit tests without a database (`m2-unit`, `m3-rules`, `m4-unit`, `m7-unit`, `m11-readers`) | 150/150 passed |
| API `tsc --noEmit` | Clean |
| Web `tsc --noEmit` | Clean |
| Web vitest | 48/48 passed |
| Web `vite build` | Built (the 500 kB chunk warning was already there) |
| `node scripts/prepare-edge.mjs`, `deno check supabase/functions/api/index.ts` | Clean |

## Integration Testing
- **Composio mail and accounting:** stand-ins only (FakeMail, FakeBooks). The changes are in NoChase's own handling of their answers; no call to Composio changed.
- **AI:** `parseSuggestion` is tested with model-shaped answers. No live AI call (AI stays off until the OpenRouter key is added).
- **Email:** no change to sending. The pause only withdraws approvals.

## Regression Testing
Run on 2026-12-10 against the TEST project with the final code (after the V12-22 fix). Each API test file ran in its own process, so one stalled connection can't break the files after it.

| Area | Result |
|---|---|
| API test files | **36 / 36 pass.** 682 tests: 681 passed, 1 todo |
| API `tsc --noEmit`, web `tsc -b --noEmit` | Clean |
| Web vitest | 48/48 passed |
| Web `vite build` | Built (the 500 kB chunk warning was already there) |
| `node scripts/prepare-edge.mjs`, `deno check supabase/functions/api/index.ts` | Clean (re-run after the V12-22 fix) |
| Python reference checks | `check_task02` 50/50, `check_task03` 74/74, `check_task04` 60/60, `check_nochase_prd` 52/52, `check_cr09` 17/17 (`check_task04` prints a ₹ sign and needs `python -X utf8` on Windows) |

**Runs that failed, and why.** One full run (36 files, 68 minutes) ended with 8 failed tests in 5 files, and later runs had more. Each was explained, then passed on a re-run:
- **Connection resets and computer sleep, not code:** `task06`, `task07`, `m6-perf`, `m10b`, `m6`, `m9`, `m11-xero`, `m3` (`V3-02`) and `security-2026-12` timed out or got 500/503 answers while the connection was reset or paused. Windows' power log shows the computer entering standby during the runs. For example `V3-02` reported 18 minutes, which matches a standby from 17:37 to 17:55. With the computer kept awake, `m6` passed 33/33 (its three slowest tests took 46 s, 6 s and 32 s) and both `V3-02` tests passed in about 23 s each. `m3` ended 30 passed in its last full run plus 2 passed on re-run (32/32), and it passed 32/32 in one earlier clean run.
- **One timing miss:** the 1,000-row import (limit 10 s) took 10,008 ms once on a slow connection. It passed in the later `m2` runs (46/46).
- **One real defect:** `m2` `V2-01` failed once with no connection errors. An import had voided an invoice that had just received a payment. This is V12-22 (below). It is fixed, and `V2-01` and the new `V2-01b` pass.

How to run it: one file per process, computer awake and plugged in, for example `npx vitest run test/m2.test.ts`.

**After merging `main` (2026-12-10 evening).** `main` had 17 newer commits (top-menu redesign, payments list, dashboard, a database-connection fix) that this branch lacked. They were merged with 4 small web conflicts; the Promises page is in the Follow-up menu (D80). Web: type-check clean, 66/66 tests, build OK. API: all 38 test files (two new: `db-reset`, `payments`) pass in their own processes. `m7` and `task07` first failed only because repeated runs had pushed the test project's daily AI counter (cap 45) to 46; they passed after those synthetic rows were deleted with Nasreen's yes. `m2`'s 1,000-row timing test took 11.0 s once on a slow connection and passes alone (3/3). Smoke test of the deployed test function: 9/9, including `GET /payments`.

## Database Validation
- No schema change. The fixes use values that already exist: `promise_status 'broken'`, `customer_responses.ai_suggestion`, `holds`, `audit_events`.
- Promises: at most one open per invoice still holds. A broken promise reopens only when no other promise is open and it is the newest.
- Every new state change is audited: `reminder_paused`, `hold_added` (Not now), `promise_broken`, `promise_reopened` (grace days), `promise_kept` (late payment).

## Migration Validation
No migration. Demo needs only the API and web deploy.

## Security Review
- Tenant isolation: every new query is filtered by `business_id`, and runs as `api_user` under RLS. The new client-page promise list joins on the business too.
- Roles unchanged: settings and mailbox are Admin-only; replies are Member and Admin.
- No automatic sending: the fixes only take approvals away. A reminder with an unknown send can no longer be edited, nor rebuilt with new text by a re-check, which closes two paths to a duplicate email (V12-01, V12-17).
- AI: its output still changes nothing without a person. An unsure date must now be ticked as checked.
- No secrets touched or logged.
- **Data integrity under concurrency (V12-22):** an import commit and a payment on the same invoice could leave a void invoice with a payment. Fixed (below). Also checked: the accounting sync already locks before it reads balances (V11-A9), and the other row-locking queries read only the locked row, so they don't have the problem.

## Performance Review
- The pause runs one small query per approved reminder of one business, inside the settings or mailbox request. That is a handful of rows in practice.
- `markBrokenPromises` is one update per business in the first daily batch. `reopenPromisesForGrace` runs only when the grace days change.
- The status queries read one promise per invoice, as before.

## Responsive Validation
Not checked in a browser (see Executive Result). The new pieces are a notice line, a pill and a tick box, in the existing layouts. Web tests (including `a11y.test.tsx`) pass.

## UI/UX Comparison
- Words follow the house style: "Back for review: …", "Coming soon", "Broken promise", "I checked this date against the client's email".
- Status is never shown by colour alone: every pill has its word.
- Not compared on screen yet: to do after the deploy to test.

## Forecasted Testing
- Two admins changing settings at once: the business row is locked, so the before/after values are exact.
- A send starting while a pause runs: both lock the reminder row, and the pause reads deliveries afresh after its lock.
- A send started before the pause: its approval is withdrawn, so a retry stops at "No valid approval". An email that already went out is recorded as sent.
- A promise made, broken, paid late, then the money bounces: it is kept, then opens again (existing rule), then the daily check saves it as broken again.
- Grace days lowered: the date rule shows it broken at once; the next daily check saves it.
- An import commit and a payment on the same invoice at the same moment: tested in both orders (`V2-01`, timing; `V2-01b`, forced). The payment wins in either order.
- A computer that sleeps or loses its connection during a long test run: tests report minutes or hours and fail on a dead connection (seen several times on 2026-12-10). Run one file per process and keep the computer awake.

## Code Quality Review
- The changes stay in the existing modules and patterns (`writeAudit`, `asUser`, plan/commit imports).
- Each fix carries a short comment that names the gap-report item or the review point.
- No new dependency.

## Documentation Review
- `implementation-report.md` describes the build, including the review fixes.
- `requirements-traceability.md` has a new "Gap report Phase A" table.
- No PRD text changed: these items come from the gap report.
- The second pass added the V12-22 note to `implementation-report.md`.
- `decisions.md` (D79) and `changelog.md` (CHG-22) were added on 2026-12-09 for the WhatsApp route. They are not part of M12's scope.

## Unauthorized Assumptions
- **Removed:** the first build kept a saved broken promise broken after the grace days were raised. That changed behaviour without approval. The date rule is back, and raising the grace days reopens the promise.
- **Open, for Razeen:** V12-08 and V12-12 below. Both are built in the safer way until he decides.
- **Second pass (2026-12-10):** no new unapproved behaviour found. The V12-22 fix changes no rule: it only makes an existing rule (an invoice with payments can't be voided by import) hold when two requests arrive together.

## Issues Identified
| ID | Severity | Description | Blocking |
|---|---|---|---|
| V12-01 | P1 | Pausing a failed reminder with an unknown send made it an editable draft. New text gets a new key, so a second email was possible. | Yes |
| V12-02 | P2 | Reminders with a send in progress were skipped entirely (approval kept). The "no pending send" check ran on an old snapshot. | Yes |
| V12-03 | P2 | Another mailbox signed in after a failed connection paused nothing (the old mailbox address was wiped). | Yes |
| V12-04 | P2 | A payment reaching a broken promise's amount late no longer marked it kept. | Yes |
| V12-05 | P3 | A saved broken promise ignored a later rise in grace days (unapproved behaviour change). | No |
| V12-06 | P3 | The client page showed the promise date one day early in time zones behind UTC. | No |
| V12-07 | P3 | "Date is sure" checked only the day; "5/12" was taken as sure. | No |
| V12-08 | P3 | A3 also blocks reversals (bounced payments) on synced invoices while connected. | No (decision) |
| V12-09 | P3 | The accounts-email pause compared letter case, and paused reminders waiting for a first address. | No |
| V12-10 | P3 | Test gaps (unknown sends, failed-then-reconnect, late part payment, A9 availability). | No |
| V12-11 | P4 | An older Zoho connection would show "undefined" on the website. | No |
| V12-12 | P4 | `ai_suggestion` is what the browser sends; the API doesn't check it against the AI call. | No (decision) |
| V12-13 | P4 | The invoice page hid a saved broken promise. | No |
| V12-14 | P4 | The unsure-date flag was only a hint. | No |
| V12-15 | P2 | (Re-check) Disconnecting a mailbox whose connection had failed paused nothing, and a new mailbox after that paused nothing either. | Yes |
| V12-16 | P3 | (Re-check) Reminders kept as they were (unknown or in-progress send) were counted as "paused", but can't be approved from Approvals, and their reason didn't mention it. | No |
| V12-17 | P3 | (Re-check, older code now reached more often) A draft with an unknown send could be cancelled and rebuilt by a re-check, with new text and a new key: a second email was possible after approval. | No |
| V12-18 | P3 | (Re-check) A mailbox that couldn't be identified (no address) never paused. | No |
| V12-19 | P4 | (Re-check) Stale comments; an unused `broken` field. | No |
| V12-20 | P4 | (Re-check) Between the end of the grace days and the next daily check, the invoice page said "Promise" while the status said "Broken promise". | No |
| V12-21 | P4 | (Re-check) Grace days raised then lowered gives a second `promise_broken` entry for the same promise. | No |
| V12-22 | P1 | (Second pass) The invoice import locked the invoices and counted their payments in one statement. A payment committed while the import waited for the lock was missed, so the import voided an invoice that had just received a payment. Older than M12 (the M2 fix for V2-01 was incomplete); M12's extra query in the payment route holds the lock longer and makes it likelier. | Yes (fixed) |

## Issues Fixed
- **V12-01:** a reminder with a pending or unknown send keeps its status and only loses its approval. Editing is refused while any send's outcome is unknown, whatever the status. Tested.
- **V12-02:** all approved/queued/failed reminders are locked; every approval is withdrawn; deliveries are read afresh per reminder. Tested.
- **V12-03:** the mailbox that last worked is read from the audit trail; a different one pauses. A connection after a disconnect doesn't pause again. Tested.
- **V12-04:** the newest broken promise (with none open) can become kept. Tested.
- **V12-05:** the date rule is restored; raising the grace days reopens the promise (audited). Tested.
- **V12-06:** uses the date-only formatter.
- **V12-07:** the month by name is also required. Tested.
- **V12-09:** case-insensitive, and no pause for a first address. Tested.
- **V12-10:** five new tests.
- **V12-11:** the Zoho Books name stays for display.
- **V12-13:** the invoice page shows "Broken promise". Tested through the API.
- **V12-14:** saving needs the "I checked this date" tick.

**Re-check.** The same reviewer re-read the fixed code and confirmed V12-01 to V12-14. It found V12-15 to V12-21, fixed as follows:
- **V12-15:** a disconnect pauses when the mailbox was connected, or when the last mailbox event was a connection (so also after a failure). Tested.
- **V12-16:** `paused_reminders` counts only reminders sent back to draft. The others keep their status, with "Approval withdrawn: …" added to their reason. Tested.
- **V12-17:** the draft re-check skips reminders with an unknown send; the person checks the inbox and discards it. Tested.
- **V12-18:** a mailbox that can't be identified counts as a different one.
- **V12-19:** comments updated; the unused field removed.
- **V12-20:** the pill also follows the status.
- **V12-21:** accepted. Each entry is a real event (the promise was broken, reopened, then broken again). Dashboard figures don't count these entries.

**Second pass (2026-12-10).**
- **V12-22:** `planInvoiceImport` takes the row locks in a statement of their own, then reads the payment counts in a new statement that sees any payment committed while it waited. New test `V2-01b` forces the order; it failed before the fix (commit 200, invoice void with a payment) and passes after it. `V2-01`, all of `m2` (46/46), and every file that imports invoices pass on the final code. No database change.

## Remaining Issues
- **V12-08 (P3, Razeen):** should a bounced payment be recordable in NoChase while Xero or QuickBooks is connected? Built: no. It is recorded in the tool and comes in at the next sync.
- **V12-12 (P4, Razeen):** is the browser's copy of the AI suggestion good enough for the record, or should the API keep the suggestion it returned? Built: the browser's copy, cut to known fields. It is a record only and changes nothing.
- **Browser check** after the deploy to test.
- **Deploy (done 2026-12-10):** API on test (function version 36) and demo (version 25); web published from `main` at `44894c8`. A first deploy from the branch before merging `main` removed `GET /payments` and the connection fix from demo for about 5 minutes; it was fixed by redeploying `main`'s code, then merging. Lesson: before any deploy, check the branch contains `main` (`git merge-base --is-ancestor origin/main HEAD`).
- **Timing-sensitive tests on the remote test project (P4):** the 1,000-row import (limit 10 s) missed by 8 ms once on a slow connection and passes on a normal one; the "Escalate after" test used 46 s of its 90 s budget. Nothing changed. Watch them if the suite grows.
- **Running the suite on a laptop:** sleep makes tests look hung or failed. Use one file per process and keep the computer awake.
- **Not tested:** a test that a saved broken promise ranks *first* in Priority. The ranking code is unchanged and still reads `broken_promise_date`, which is tested.

## Risk Assessment
- **Low:** the fixes only withdraw approvals, refuse edits or save statuses the rules already worked out. None can send anything.
- **Main risk:** a busy business sees many reminders paused after an email change. That is intended: the notice links to Approvals.
- **Closed during the audit:** V12-22 (a void invoice with a payment, from an import and a payment at the same moment). It needed two requests within a fraction of a second on one invoice, and is now covered by a forced-order test.

## Requirement Traceability Status
Complete for A1–A9: gap report → item → this milestone → code → `m12.test.ts` → this report (`requirements-traceability.md`, "Gap report Phase A").

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED**

Only non-blocking items remain: V12-08 and V12-12 (Razeen's answers; both built the safer way), and the browser check on the live site by Nasreen (the deploy is done). None of them affects the next milestone (WhatsApp, M13).

## Permission to Proceed
**YES** (🟡: with the non-blocking items above). The next milestone may start on its own branch. The M12 deploy and browser check can run alongside it.
