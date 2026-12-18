# Milestone Validation Report: Milestone 15, send invoices, WhatsApp invoice PDF, automatic sync

## Superseding sync update (2026-12-18)
Nasreen's current direction is one automatic Xero sync each morning for invoices and payments, before the daily check; manual Sync now remains; hourly and event-triggered syncs are removed. Read-only Supabase migration-history checks confirmed TEST has `20261218000100`–`20261218000400` applied, and demo/live has M13/M14 history through `20261217120000` with no M15 versions. TEST's stored `00400` is the older SQL: it deletes selected `sync_runs` and checks only `read_ct = 0` for duplicates. The revised local `00400` is not to be reapplied there. Local `00500` is the forward correction; TEST's remaining order is `00500`, then `00600`. Demo/live needs M15 `00100`–`00600` in order. None of these pending migrations was applied, and no deployment occurred.

Changes in this update: `00400` no longer deletes old `sync_runs` history and its legacy queue check includes leased as well as visible jobs. `00500` retires the hourly cron and any other cron entry invoking the daily enqueue function, installs exactly one `nochase-daily` at `30 1 * * *`, serializes concurrent per-business sync enqueues, prevents duplicate active sync messages, and keeps the 24-hour latest-failure back-off. The hourly enqueue function is made inert. Scheduled provider failures are recorded and not immediately retried by the queue. `00600` verifies the hourly cron and any already-running hourly enqueue have stopped, then archives only visible, unleased legacy `accounting_sync` messages with `payload.trigger = auto` for businesses without a running sync. It preserves other queue rows and PGMQ archive history. The invoice push path does not enqueue syncs; manual Sync now is unchanged.

Release checks on this dirty local snapshot: API and web typechecks passed; API production build passed; the 8-file targeted API suite passed (169 tests); all 12 web test files passed (107 tests); web production build passed to a temporary output directory; `git diff --check` passed. Deno Edge Function check was attempted but blocked before validation because Deno could not resolve `registry.npmjs.org` (DNS/network failure); this is blocked, not a code pass/fail. Database-backed M15 tests were not run because they write synthetic records. No migration was applied, no remote queue was inspected, and no deployment occurred. PostgreSQL execution, actual queue state and deployed Edge Function version remain unverified. Historical results below do not verify this update.

## Milestone
M15 (decision D89). Branch `milestone-15-send-invoice-auto-sync`, 4 commits on top of `main` (`ae85c66`); about 30 files changed. Goal: send an issued invoice to the client from NoChase (email with a PDF made on the server, or the PDF on WhatsApp), use a clearer WhatsApp reminder template and a new invoice template, and sync invoices and payments from the books automatically.

## Date
2026-12-17.

## Auditor
Claude. The code review was done by **one fresh reviewer agent**. It got the proposal, D89 and the code, but not the builder's conclusions. The builder then fixed every finding that needed no product decision and checked each fix with a test. The test runs, database checks and screen checks in this report were done by the builder.
*Independence note:* the fixes and this report were written by the builder session, not by the reviewer.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.** No P0, no P1 and no blocking P2. The safety rules for sending hold for invoices the same way they do for reminders:

This result and the coverage below are historical for the pre-update hourly implementation. They do not verify the morning-only sync change described above.
- each send is approved against its exact content, and every check runs again just before sending;
- the kill switch, the test-inbox and test-phone allowlist, the WhatsApp agreement and the one daily limit (now counting invoice sends too) all apply;
- a delivery row is written before the provider is called, and an unclear outcome is never sent again on its own.

Three non-blocking items remain (see Remaining Issues):
- V15-05: the PDF view must be checked on the deployed site.
- V15-10: wording when a client has several invoices needs a product decision.
- Razeen's confirmation of D89 is still to be relayed.

None of them affects the next milestone.

## Requirements Coverage
| ID | Requirement (D89) | Where | Test (`m15.test.ts`) | Status |
|---|---|---|---|---|
| M15-01 | Invoice PDF made on the server: valid file, characters the font lacks, many pages, line breaks in notes | `invoice-pdf.ts` | T01 (PDF, V15-06 pages) | PASS |
| M15-02 | `GET /invoices/:id/pdf`: any role of the business; other business 404 | `routes-m15.ts` | T01 | PASS |
| M15-03 | Email with the PDF attached; Admin and Member only; Viewer 403 | `invoice-send.ts`, `email.ts` | T02 | PASS |
| M15-04 | Every gate: draft, void, not made in NoChase, no contact, opted out, no email, not a test inbox, no reply-to, kill switch, not set up | `problem()` | T02 | PASS |
| M15-05 | Sent once; "send again" needs the latest send's id; changed content refused | `prepareInvoiceSend` | T02 (V15-07) | PASS |
| M15-06 | Refused = failed, unclear = unknown, never "not sent"; a stuck send becomes unknown after 10 minutes for anyone on the team | `markStalePending` | T02 (V15-01) | PASS |
| M15-07 | Invoice sends count in the one daily limit; simulation does not | migration `0100` `messages_sent_today` | T02, `m13-simulation` | PASS |
| M15-08 | WhatsApp: agreement, test phones, 24-hour window, approved invoice template with the uploaded PDF, failed upload, simulation mode | `deliverInvoice`, `whatsapp.ts` | T03 | PASS |
| M15-09 | The preview shows the same template wording that is sent | `invoiceMessage` | T03 (V15-02) | PASS |
| M15-10 | Clearer reminder template (5 parameters, client name), same four buttons | `templates.ts` | `m13`, `m13-unit` | PASS |
| M15-11 | One morning sync before the daily check for invoices and payments; manual sync remains; no hourly or event-triggered sync | migration `00500`, `accounting-sync.ts`, `invoice-push.ts` | M15-T04 (updated; not run) and source checks (2/2) | **PARTIAL: source checks pass; migration not applied and integration test not run** |
| M15-12 | A broken connection is backed off; no repeated automatic queue backlog | migration `0400` (legacy auto) and `00500` (morning) | T04 (updated; not run) | **PARTIAL: legacy back-off retained; morning back-off integration pending** |
| M15-13 | Legacy automatic queue entries remain safely handled; no sync is queued after a push | `accounting-sync.ts`, `invoice-push.ts` | M15-T04 (updated; not run) and source checks (2/2) | **PARTIAL: source checks pass; integration test pending** |
| M15-14 | Timeline lines for invoice sends | `routes-m3.ts` | `m3` | PASS |
| M15-15 | "Send to the client" card: both themes, history, send again, PDF view | `SendInvoice.tsx` | web tests; screen check | PASS (V15-05 on the live site pending) |

**Historical requirement completion:** 15 of 15 were reported verified for the previous hourly implementation. Current morning-sync requirements remain partially verified pending database integration.

## Functional Testing
All suites ran on the **test** project, one at a time. Running many at once overloads its connection pool and is not a code fault.

| File | Result |
|---|---|
| `m15` | 21/21 |
| `m13` | 19/19 |
| `m13-unit` | 15/15 |
| `m13-kapso` | 7/7 |
| `m13-simulation` | 11/11 |
| `m14` | 39/39 |
| `m11` | 15/15 |
| `m5` | 27/27 |
| `m3` | 32/32 |
| web (`apps/web`) | 107/107 |

Type checks pass for the API and the web app, and the web build succeeds.

## Implementation Testing
The three `m15` tests that first failed were real faults, now fixed:
1. Line breaks in notes were turned into "?" before the text was split, so long notes did not flow onto a second page.
2. Clearing a stuck send ran inside the same transaction as a later refusal, so the refusal undid it. It now runs on its own first.
3. The send route allowed 10 sends a minute per user, which was too tight for a team. It is now 30.

## Integration Testing
- No real provider was called. The tests use FakeEmail, FakeWhatsApp and FakeBooks.
- The live sandbox paths (Kapso) are covered by `m13-kapso` with fakes.
- Meta stays locked (131031). Nothing in M15 tries to get around it.

## Regression Testing
- Every earlier suite that touches sending, the queue, sync or the timeline was re-run (table above).
- Reminder emails are unchanged.
- The WhatsApp reminder wording changed on purpose (D89). `m13` was updated to the new wording.

## Database Validation
- `invoice_sends` has row-level security: members read their own business's rows; Admin and Member insert as themselves.
- After 10 minutes, any member of the business may close a stuck pending row.
- `sync_runs.trigger` allows `auto`.
- Clean-up keeps the latest good run for each business, provider and organisation, because the next sync reads "changes since" that run.

## Migration Validation
New files only:
- `20261218000100`: sends table, limit, auto sync.
- `20261218000200`: audit fixes.
- `20261218000300`: hourly sync.
- `20261218000400`: back-off for broken connections.
- `20261218000500`: remove hourly cron, retain the existing morning sync, and add morning queue/failure guards. **Created locally; not applied.**

All four were applied to the **test** project first, inside a transaction, by a script that refuses any other target. The demo/live project only gets them after this gate, as the release step.

## Security Review
- No secrets are in code, logs or the browser.
- The PDF route checks membership. The send routes check the role. The kill switch defaults to off. The allowlist applies.
- A client who opted out is never written to.
- The PDF opens as a blob in a new tab, and the site's content-security rules must allow that (V15-05).

## Performance Review
- PDF generation runs in memory, in about 100 ms for a normal invoice.
- The previous hourly implementation was estimated at about 2,200 Composio calls a month per connected business. That estimate no longer describes the intended morning-only schedule.
- **Found during this audit:** the test project held 43 made-up connections left by tests, so it queued 41 failing syncs an hour, clogged its one-job-a-minute worker and made two `m13` tests time out. The back-off (`0400`) fixes this. 422 stale test jobs were moved to the queue's archive (kept, not deleted).

## Responsive Validation
The card was checked at desktop and phone widths in light and dark, with made-up data. It stacks on narrow screens.

## UI/UX Comparison
Matches the invoice proposal: two buttons (email, WhatsApp), a preview of exactly what will be sent, the history as small labels, and a "Send it again" tick box. The Xero and Accounting pages now describe the morning sync and manual Sync now.

## Forecasted Testing
After the live deploy, check:
- the PDF view (V15-05);
- that only the morning job remains listed after the migration is applied in an authorized test environment;
- that a quiet hour leaves no audit entry.

## Code Quality Review
- The new code follows the reminder send pattern: phase 1 checks, the provider call outside the transaction, phase 3 records the outcome.
- No duplicated gates: email and WhatsApp share `problem()`.

## Documentation Review
- `implementation-report.md`, this report, the proposal and D89 in `decisions.md` record the morning-only direction.
- The proposal now records the decision.

## Unauthorized Assumptions
- None in the code.
- The earlier hourly interval is superseded by Nasreen's morning-only direction (2026-12-18).
- Razeen's confirmation of D89 is recorded as still to be relayed.

## Issues Identified
| ID | Severity | Issue |
|---|---|---|
| V15-01 | P2 | A send stuck as pending could only be cleared by the person who started it |
| V15-02 | P2 | Template wording in the preview differed from what was sent |
| V15-03 | P3 | Deploy note for the reminder template |
| V15-04 | P2 | An abandoned "running" sync blocked automatic syncs for ever |
| V15-05 | P3 | PDF view under the site's content-security rules |
| V15-06 | P3 | Long notes ran off the PDF page |
| V15-07 | P3 | A repeated "send again" request could send twice |
| V15-08 | P3 | Automatic sync could queue twice |
| V15-09 | P3 | Clean-up could delete the run "changes since" depends on |
| V15-10 | P4 | Wording when a client has several invoices |
| V15-11 | P2 | Broken connections were retried every hour (Composio calls, clogged queue) |
| V15-12 | P3 | The send limit of 10 a minute was too tight |

## Issues Fixed
V15-01, 02, 04, 06, 07, 08, 09, 11 and 12, each with a test. V15-03 needs no change, because live has no reminder template secret.

## Remaining Issues
- **V15-05:** check the PDF view on the deployed site. If it is blocked, fall back to downloading the file.
- **V15-10:** a product decision for Razeen.
- **D89:** Razeen's confirmation is to be relayed.

## Risk Assessment
Low:
- Sending stays behind the kill switch and allowlist, and Meta is locked.
- The main new outside cost is Composio calls, now about a fifth of the free plan for one business.

## Requirement Traceability Status
Complete: D89 → M15-01..15 → code → `m15` tests → this report.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED.** Only non-blocking issues remain, and they do not affect the next milestone.

**This status applies to the earlier implementation only. The morning-only sync update is not yet validated and must not be treated as a release approval.**

## Permission to Proceed
This was the prior review's recommendation for the earlier implementation. It does not authorize merging or releasing the morning-only update; that update remains unverified and no migration has been applied.
