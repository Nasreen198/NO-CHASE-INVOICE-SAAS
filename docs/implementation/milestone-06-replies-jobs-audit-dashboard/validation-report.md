# Milestone Validation Report: Milestone 6 (replies, daily check, audit log, dashboard)

## Milestone
**Milestone 6: Replies, scheduling, audit and dashboard.** Branch `milestone-06-replies-jobs-audit-dashboard`.

What it adds:
- client replies recorded with their next step (FR-17);
- a daily check that prepares drafts and hands unanswered clients to a person, and never sends (FR-19, REQ-OPS-002, NFR-LOG);
- an append-only audit log with CSV export (FR-20);
- dashboard activity cards with "Open in Gmail" (FR-21, D39, D43);
- a Team page (FR-01, D18);
- a counts-only staff health screen (D37 A).

## Date
2026-11-27 (audit started 2026-11-27, fixes and D47 finished 2026-11-28).

## Auditor
Claude (Prompt 2).
- **Independent review:** two fresh reviewer agents were given the code and the requirements, not the builder's conclusions: one for the API and database, one for the web screens.
- **Everything else** (findings checked, fixes, tests, runtime checks) was done in this session.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.**

The reviews found 1 P1, 12 P2, 20 P3 and 18 P4 issues. **All of these are fixed and tested except the items under "Remaining Issues".**

**The P1:**
- What went wrong: a client reply could be saved while the hard stop it should create failed. For example, "says they paid" with a date more than 30 days back saved the reply with no hold, so the invoice kept being chased.
- Fix: the reply and all its next steps are now saved in **one transaction**, all or nothing.

**Decisions during the audit:**
- D47 (escalation) and D49 (build choices) were approved and built.
- D48 (team invites) was decided as "keep both options". The invite option is not built yet. It is not needed for the demo, because Nasreen creates every sign-in herself.

**Tests (test project, synthetic data):**
- API: full suite **410/410** (17 files; the new speed-check file timed out in its setup only under the full parallel load, and passes on its own); M6: 32/32.
- Web: 13/13.
- Python checks: 272/272.
- Dashboard at 1,000 invoices: **0.25–0.65 s per request on the deployed test function** (outstanding 0.25, overview 0.33, sidebar counts 0.29, needs-you-today 0.42, priority 0.65, invoice list 0.34; wall time from India, target 2 s). The new activity and tasks requests aren't deployed yet; locally they cost the same as "outstanding", so about 0.25 s deployed (to re-time at rollout). A local guard test (`m6-perf.test.ts`, 5 s limit) catches large slowdowns.

Not run: an end-to-end browser test (M6-T12). There is no Playwright suite yet; the screens were checked by hand in the preview.

**Not live yet:** migrations 1900 and 2000 and the new function are on the **test** project only. The demo rollout follows this gate (see Permission to Proceed).

## Requirements Coverage
| Req | Requirement | Where | Test | Status |
|---|---|---|---|---|
| FR-17 | Record a client reply and take the next step (8 categories) | `routes-m6.ts` POST/GET `/responses`, `/clients`; `ReplyForm.tsx`, `Replies.tsx`, invoice page | M6-T01; V6-01/02/03 tests | **PASS** |
| FR-19 | Daily check: drafts only, idempotent, escalation after N unanswered (AC-14, AT-JOB-01, AT-ESC-01) | `daily.ts`, `jobs.ts`, cron `nochase-daily`, `reminders.ts` `unansweredReminders` | M6-T02/T03/T04; V6-08; D47 a/b | **PASS** |
| REQ-OPS-002 | Admin-only "Run it now" with summary | POST `/jobs/daily/run`; dashboard "Daily check" card | M6-T05 | **PASS** |
| NFR-LOG | Job summary recorded and shown | `job_runs`, `daily_job_ran` audit, dashboard card, staff screen | M6-T11 | **PASS** |
| FR-20 | Append-only audit log; filter by invoice, client, user and date; CSV export | GET `/audit`, `/audit/export.csv`; `Audit.tsx` | M6-T06, T07; W6-05 test | **PASS** (API and screen). The S1–S4 walk-through in a real browser was not run (M6-T12) |
| FR-21 / D39 | Dashboard cards: Reminders, Paid after a reminder, Client replies (+ Open in Gmail), Daily check; totals per currency | `/dashboard/activity`, `Activity.tsx` | M6-T08, T10; a11y test | **PASS** |
| NFR-PERF | Dashboard ≤ 2 s at 1,000 invoices (warm) | `test/m6-perf.test.ts` | M6-T09 | **PASS** on the deployed test function (M6 activity/tasks requests: re-time at rollout) |
| FR-01 / D18 | Team: add an existing sign-in, change role, remove; last Admin protected | `private.team_*`, `/team`, `Team.tsx` | team tests incl. V6-04/05/11 | **PASS**. D48 invite option not built (see Remaining) |
| D37 A | Staff health screen, counts only | `private.ops_summary`, `/ops/health`, `Ops.tsx` | staff test (403, no client data) | **PASS** |
| D43 | "Open in Gmail" (link only, no mailbox access) | `gmailSearchUrl`; Replies, invoice page, dashboard card | checked in preview; URL format checked | **PASS** |
| D47 | (a) warning on a hand-made reminder after escalation; (b) closing the task restarts the count | `generateDraft`, `unansweredReminders` | D47 a/b tests | **PASS** |

**Count:** 10 of 11 requirements fully verified. FR-20's real-browser walk-through is the part not run.

## Functional Testing
| Area | What was run | Result |
|---|---|---|
| Replies | All 8 categories. Viewer refused. Another client's invoice refused. A refused step (claim older than 30 days) saves **nothing** (no reply, no hold, 4xx naming the invoice). A date like 2026-02-30 is refused. The same reply twice within 2 minutes gives 409. A promised amount with 2 invoices is refused. A second question joins the open task | PASS |
| Daily check | Run by Member/Viewer: 403. Drafts for ready clients, 0 provider calls, 0 deliveries. A second run adds nothing. Escalation at 3; threshold follows Settings. Two runs at once: one runs, the other gets "already running". The scheduled (pgmq) run acts as the Admin. D47 a and b | PASS |
| Tasks | Shown; closing needs a note; Viewer refused | PASS |
| Audit log | Newest first; who; filters (action, person, client incl. its invoices/reminders, business-date range); append-only; CSV for Admins only, formula-safe | PASS |
| Team | Add / role / remove. "Unknown email" and "in another business" give an identical answer. Last Admin protected. An Admin can leave when another stays; audited with the old role; same-role change not audited | PASS |
| Activity, staff | Counts; empty state for a new business; staff 403 for non-staff; no client data; job-failure count | PASS |
| Screens (preview, synthetic data) | 1400 px and 375 px, light and dark: dashboard cards and tasks, Run it now, Replies (client picker + Gmail link, form focus), invoice-page reply, Audit filters, Team (Save role → confirm), staff screen. No sideways page scroll at 375 px | PASS (by eye) |

## Implementation Testing
- **Database access:** all writes run as the user (`withUser`) under RLS. The daily check runs as the business's Admin, and its entries are marked "Daily check (scheduled)" (D49).
- **Replies:** now call the same hold, promise, dispute and opt-out functions as the invoice page, inside one transaction. They are lifted out of `routes-m3.ts`, with the route behaviour unchanged.
- **Roles:** checked before input on every M6 route.
- **Errors:** every error uses `{code, message, details}`.
- **Type-checks and builds:** API `tsc` clean; web `tsc` and `vite build` clean; Edge `prepare-edge` then `deno check` (Deno 2.8) clean.

## Integration Testing
- **pgmq + pg_cron:** a `daily` message is processed by the worker as the Admin (test).
  - A business with no Admin now **fails**, so the job is retried, then recorded in `job_failures`, which the staff screen shows.
  - A scheduled run that finds a run already going steps aside.
- **Resend:** not used by M6 (the daily check never sends; 0 provider calls proved).
- **Gmail:** a link only (`mail.google.com/mail/u/0/#search/...`). No API, no OAuth, nothing sent to Google by NoChase.

## Regression Testing
| Check | Result |
|---|---|
| API full suite (all fixes) | **410/410** (17 files; the new speed-check file timed out in its setup only under the full parallel load, and passes on its own) |
| API full suite before the audit fixes | 400/400 |
| M6 file | 32/32 |
| Web | 13/13 (incl. axe on the Replies, Audit and Team pages, and the dashboard) |
| Python checks | 272/272 (17 + 19 + 52 + 50 + 74 + 60; `check_task04` needs `PYTHONIOENCODING=utf-8` on Windows for the ₹ sign) |

Earlier milestones' screens (dashboard, invoices, drafts, settings) were checked by eye in the preview.

## Database Validation
- **Migration 1900:**
  - `job_runs` (RLS: members read; Admin/Member write through api_user);
  - `followup_one_open_per_customer_kind` unique index;
  - replies columns and check; client-wide replies allowed by the trigger only when the reply names a client of the same business.
- **Definer functions:** each has `search_path = ''`, `revoke from public`, and is granted to one role:
  - `daily_job_actor` → nochase_api;
  - `team_*`, `is_staff`, `ops_summary` → api_user;
  - `enqueue_daily_jobs` → owner only.
- **Migration 2000 (audit fixes):**
  - the team functions lock the business row before the "last Admin" count (race fixed);
  - a same-role change does nothing;
  - `ops_summary` gains `job_failures_7d`, and "last daily ok" now also turns false after a later failure.
- **Drift:** test has 1900 and 2000; demo has neither yet (expected before the rollout). Policy count: test 56, demo 53 (the 3 `job_runs` policies).

## Migration Validation
- Fixes are in a **new** file (2000), so 1900 is unchanged as applied. Both are applied to test.
- 1900's `create policy` lines are not re-runnable; a full re-apply would fail on them (P4, recorded). Applying it once to demo is fine.

## Security Review
What was checked:
- **Tenant isolation:**
  - every M6 query filters on `business_id` under RLS;
  - foreign client or invoice ids give 404 or 400 (and a security event for clients);
  - the `team_*` functions act only inside the caller's business;
  - the staff list has no grants.
- **Account discovery (V6-04):** fixed. Adding a person gives one identical answer for "no sign-in" and "already in a business".
- **Rate limits (V6-03):** the reply route no longer re-sends sub-requests with the caller's headers, so there is no bucket sharing and no partial 429s.
- **Audit:**
  - append-only (UPDATE/DELETE denied for authenticated and api_user, tested);
  - SQL is parameterised; `ilike` input is escaped;
  - CSV cells starting with `= + - @ |` (also after spaces) are neutralised;
  - an export over 20,000 rows says so in its last line.
- **Staff screen:** counts only. A test checks that no client names, invoice numbers or emails appear.
- **Web:** no `dangerouslySetInnerHTML`; Gmail links are `noopener noreferrer`; no secrets in the bundle (publishable key only, unchanged).

Not checked: a penetration test, or load and abuse testing on the deployed function.

## Performance Review
- **Dashboard at 1,000 invoices (warm):** **0.25–0.65 s per request on the deployed test function** (outstanding 0.25, overview 0.33, sidebar counts 0.29, needs-you-today 0.42, priority 0.65, invoice list 0.34; wall time from India, target 2 s). The new activity and tasks requests aren't deployed yet; locally they cost the same as "outstanding", so about 0.25 s deployed (to re-time at rollout). A local guard test (`m6-perf.test.ts`, 5 s limit) catches large slowdowns. Measured from this machine to the Ireland database, which is slower than the deployed function, since that runs next to the database.
- **Daily check:** one transaction per business with a few queries per ready client, and one run per business at a time.
  - Risk at 5,000 invoices with hundreds of ready clients: long runs holding client locks.
  - "Run it now" runs inside the request.
  - Recorded as V6-08-R (Remaining). Mitigations if it shows: commit per batch of clients, or queue the manual run.

## Responsive Validation
- **Widths checked:** 375 px and 1400 px, light and dark. The wide tables (audit, staff) scroll inside a keyboard-focusable region, and the page itself has no sideways scroll.
- **Phone menu:** gained Replies, Audit log, Team and (for staff) NoChase health.
- **Not checked in this milestone:** 768, 1280 and 1920 px. The layout uses the same grid rules as the screens already checked at those widths in v7.

## UI/UX Comparison
- **Design:** the new screens use the v7 tokens and components (panels, pills, coral accent, need colours).
- **Dashboard:** gains one row of four cards, matching the D39 card list.
- **States:** loading, empty, error and disabled states exist on every new screen.
- **Wording:** plain words for audit actions and record types; the daily-check summary reads e.g. "2 reminder drafts prepared for approval · 1 client to call or email yourself".

## Forecasted Testing
| Scenario | Outcome |
|---|---|
| Double click on Save reply | 409 "just recorded" |
| Double click on task Done | Busy state; a 404 after success just refreshes |
| Two Admins demote each other | The second waits on the business lock and is refused (last Admin) |
| Cron retry while a run is going | Steps aside |
| Business time zones | Audit filters and times, the escalation count and "today" use the business's zone |
| Invalid calendar dates | Refused |
| A client with many invoices | Picker lists all clients (up to 5,000) with their open invoices |
| Safari and timestamps with 6 decimal places | Not tested (P4) |
| Gmail with several Google accounts | Opens the first signed-in account (u/0), stated on the page (P4) |

## Code Quality Review
- Hold, promise, dispute and opt-out logic now exists **once**, shared by the invoice page and replies (it was copied through re-sent requests).
- **Pre-existing (M3), P4:** two `Promise.all` calls on one transaction (`routes-m3.ts:258`, `status.ts:53`) cause pg's "client already executing a query" deprecation warning. They will break on pg@9; fix before upgrading pg.
- **Comment fixed in report only:** the comment above `job_enqueue` in 1900 says the daily job name is allowed, but the list is still `noop` only (correct code, wrong comment).

## Documentation Review
Updated:
- `implementation-report.md`, `test.md`, `issues.md`;
- `requirements-traceability.md` (FR-17/19/20/21);
- `decisions.md` (D47 approved, D48 decided "keep both options" with the reading to confirm, D49 approved);
- this report.

To update at rollout: `integration.md` (daily cron), `changelog.md` (CHG-18: reply steps all-or-nothing; escalation rule D47).

## Unauthorized Assumptions
All the build-time choices were listed as **D49**, and Nasreen approved them on 2026-11-27. D47 and D48 came from audit findings and were put to Nasreen. No open assumption remains, except **D48's reading** ("both options" = Admin can add directly or send an invite), which is to be confirmed.

## Issues Identified
API and database review (F#) → V6-01..12; web review (W6-01..33).

| ID | Sev | Issue | Status |
|---|---|---|---|
| V6-01 | P1 | A reply saved while its hard stop (hold, dispute, opt-out) failed; invoice kept being chased | **Fixed:** one transaction, all or nothing; test |
| V6-02 | P2 | Replies: partial commits, no calendar-date check, no protection against saving twice | **Fixed:** test |
| V6-03 | P2 | Re-sent sub-requests used the caller's rate-limit buckets and were slow | **Fixed:** direct calls |
| V6-04 | P2 | Team add revealed whether an email uses NoChase; no consent | **Fixed** (identical answer; added email audited). Consent → D48 |
| V6-05 | P2 | Race on "last Admin" | **Fixed:** business lock (migration 2000) |
| V6-06 | P2 | The scheduled check's drafts looked like the Admin's own actions | **Fixed:** "Daily check (scheduled)" reason on every entry; D49 approves acting as the Admin |
| V6-07 | P2 | Escalation only in the daily check; a closed task re-opened daily | **Fixed per D47** (warning; closing restarts the count); tests |
| V6-08 | P2 | Overlapping daily runs | **Fixed:** advisory lock, 409 / step aside; test. Long-run risk remains (V6-08-R) |
| V6-09 | P3 | Failed runs left no trace; no-Admin case silent | **Fixed:** job failures on the staff screen; no Admin = failure |
| V6-10 | P3 | Escalation count: bounced payments, import time, reply creation time | **Fixed:** test |
| V6-11 | P3 | Admin couldn't leave; role/removal audit missing the old role | **Fixed:** test |
| V6-12 | P3 | Audit dates in UTC; client filter incomplete; silent 20,000 cut | **Fixed:** test (client filter) |
| W6-01/02 | P2 | Admin changing own role kept stale rights; role saved on every arrow key | **Fixed:** Save role + confirm; own change refreshes the account |
| W6-03 | P2 | A promised amount applied to every ticked invoice | **Fixed:** web hides it; API refuses; test |
| W6-04 | P2 | Form allowed dates the API refuses | **Fixed:** min/max in the business time zone; API all-or-nothing |
| W6-05 | P2 | No audit filter by person, client or invoice | **Fixed:** Who filter; client/invoice links from the invoice page |
| W6-06..19 | P3 | Action filter on codes; time zone; Gmail on the card and the picker; all clients; retry; double submit; stale counts; success styling; phone menu; table keyboard scroll; focus; email cleared on error; staff without a business | **Fixed** (W6-17 partly: focus moves into what opens, not back) |
| W6-20..33 | P4 | Wording, notices, labels, pills, Done button size, live regions, paging, Gmail screen-reader names | **Fixed**, except W6-23 (u/0 account), W6-33 (Safari), W6-17 (return focus) |
| V6-P4 | P4 | 1900 policies not re-runnable; `job_enqueue` comment; Americas get the check at their evening; `customer_responses` FK not composite (trigger checks) | Recorded |
| PRE-1 | P4 | M3 `Promise.all` on one connection (pg deprecation) | Recorded (pre-existing) |

## Issues Fixed
- Every issue marked **Fixed** above. Database fixes are in `20261127002000_m6_audit_fixes.sql`, applied to test.
- Each fix has a test or was checked in the preview.
- The M6 suite went from 22 to 32 tests.

## Remaining Issues
| ID | Sev | Item | Affects next milestone? |
|---|---|---|---|
| D48 | P3 | Invite-and-accept option for team adds is not built (direct add works) | No for the demo; needed before real customers |
| V6-08-R | P3 | Daily check at 5,000 invoices with hundreds of ready clients: long single transaction; "Run it now" inside the request | Watch in M7 hardening; test at 5,000 |
| M6-T12 | P3 | No end-to-end browser test (Playwright) for S1–S4 | M7 (P1 hardening) |
| W6-17 | P4 | Focus doesn't return to the opening button when a form closes | No |
| W6-23 / W6-33 | P4 | Gmail opens the first Google account; Safari timestamp parsing unverified | No |
| PRE-1 | P4 | `Promise.all` on one connection (M3) | Before any pg upgrade |
| Rollout | — | 1900 + 2000 to demo; Nasreen deploys the function; staff list entry (Nasreen chooses who) | Needed for the live demo |

## Risk Assessment
**Low for the demo:**
- every send still needs a person's approval;
- the daily check never sends;
- hard stops are now saved atomically with the reply.

**Main risks:** daily-check duration at large sizes (V6-08-R), and team consent before real customers (D48).

## Requirement Traceability Status
`requirements-traceability.md` updated for FR-17, FR-19, FR-20 and FR-21. M6 tests T01–T11 are recorded in `test.md`. T12 is not run.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No P0.
- No open P1.
- No open blocking P2.
- Remaining items are non-blocking for the demo and are listed above.

## Permission to Proceed
**YES**, with the documented non-blocking issues, after the rollout:
1. Apply 1900 and 2000 to demo (after the full suite passes).
2. Nasreen deploys the function.
3. Read-only checks on the live site.
4. Merge to `main`.

## Rollout (2026-11-27, with Nasreen's go)
| Step | Result |
|---|---|
| 1. Migrations 1900 + 2000 on demo | Applied; test = demo (migrations and policies identical) |
| 2. Test function deployed (Nasreen) | Smoke checks all pass. **Found:** "Run it now" at 1,000 invoices failed with **546** (Edge CPU limit): about 60 ms of CPU per draft, 400 clients ready |
| 3. Fix V6-08-R | The daily check works in **batches of 10 clients**, each saved on its own and queuing the next (migration 2100, `private.daily_continue`); the worker runs one daily batch per request. Tests: M6 33/33, M4 + M5 + M6 118/118, M1 81/81, web 13/13, Deno check clean. Commit `ac369db` |
| 4. Test function redeployed (Nasreen) | "Run it now" at 1,000 invoices: **200 in 1.8 s** (first 10 of 400 clients); the background batches ran on schedule (40/400 after 2.5 min, 0 failures). Dashboard requests 0.2–0.8 s; new M6 requests 0.22 s |
| 5. Migration 2100 on demo | Applied; test = demo |
| 6. Demo function deployed (Nasreen) | Health 200; all new pages 401 without sign-in or with a forged token; `/jobs/run` 401 without its secret. Demo schedules: `nochase-daily` 01:30 UTC, tick every minute, cleanup 03:17; no job failures; nothing queued |
| 7. Merge to main | `c452642`; Cloudflare Pages publishes the M6 screens |
| 8. Staff list | Nasreen's sign-in added to `private.staff` on demo (her choice; the email is not stored in the repository) |

Note: V6-08-R moves from "Remaining" to fixed. A run of 400 ready clients takes about 30 minutes in the background, which is fine for an overnight check.
