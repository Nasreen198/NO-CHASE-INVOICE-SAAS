# Milestone Validation Report

## Milestone
Milestone 11: accounting sync, **QuickBooks first** (branch `milestone-11-accounting-sync`). Scope: `milestone.md`, decisions D69, D71 (#7 QuickBooks first). Xero and Zoho Books follow on the same interface.

## Date
2026-11-30

## Auditor
Claude (Prompt 2), with two independent reviewers who read the diff without the builder's conclusions: one for the API and database, one for the website.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED** for QuickBooks.
- No open P0 or P1. The reviewers' two P1s and all P2s are fixed and tested.
- Not yet verified against a real QuickBooks company: the live test (M11-T10) waits for Nasreen's Intuit login. By Nasreen's choice it runs on the live demo after the rollout.
- Xero and Zoho Books are not built (planned).
- D71 #1–#6 and #8 are built as recommended and wait for confirmation.

## Requirements Coverage
| ID | Requirement | Where | Test | Status |
|---|---|---|---|---|
| REQ-ACC-001 | One accounting tool; Admin connects, confirms, checks and disconnects; others see the status | `routes-m11.ts`, `AccountingCard` | M11-T01, another-company test | **PASS** (stand-in) |
| REQ-ACC-002 | Clients, open invoices, payments come in (minor units, exponents) | `accounting-sync.ts` | M11-T02 (USD, JPY, KWD) | **PASS** (stand-in) |
| REQ-ACC-003 | Matching by the tool's id, else number; clients by name; repeat sync changes nothing | `applySnapshot` | M11-T03, letter-case test | **PASS** |
| REQ-ACC-004 | Books win: amounts, dates, paid → settled, void, deleted; NoChase's own items stay | `applySnapshot` | M11-T04, person's-void test | **PASS** |
| REQ-ACC-005 | Daily before the check, Sync now, one at a time, logged | migration 3200, jobs, routes | M11-T05, nightly-job test | **PASS** |
| REQ-ACC-006 | Problems listed with reasons; the rest syncs | `checkBookInvoice` | M11-T06 | **PASS** |
| REQ-ACC-007 | Read only | `READ_TOOLS` | M11-T07 | **PASS** |
| Live | Real QuickBooks company through Composio | — | M11-T10 | **NOT RUN** (Intuit login pending) |
| Xero, Zoho Books | — | — | M11-T11/T12 | **NOT IMPLEMENTED** (planned) |

## Functional Testing
- **API `m11.test.ts`:** 13/13 (stand-in for Composio and QuickBooks). It covers:
  - helpers and money;
  - problems with reasons;
  - read-only tools;
  - connect and roles, off without settings;
  - first sync with a CSV invoice linked and a NoChase-made invoice protected;
  - a repeat sync with no change;
  - paid, part-paid, amount and due date, voided, deleted, payment taken back;
  - one sync at a time and stale runs;
  - failures recorded plainly;
  - tenant isolation;
  - the nightly job;
  - manual payments never undone;
  - letter-case client names;
  - a live invoice winning over a voided copy;
  - a person's void kept;
  - another company's ids never matching;
  - disconnect.
- **Web:** 37/37, including an accessibility check on the Accounting card.

## Regression Testing
| Check | Result |
|---|---|
| API, every file on its own | **517/517** across 25 files (the M2 1,000-invoice timing test passed this time) |
| Web | 37/37 |
| Python reference checks | 253/253 (5 files) + currency list check |
| Web build, `deno check` | Clean |

## Database Validation
- **`accounting_connections`:**
  - one per business; Admin-only writes;
  - the company id (`org_id`);
  - the browser can read the status columns only.
- **`sync_runs`:**
  - one running per business (unique partial index);
  - counts and problems (references and reasons only, at most 200).
- **Links:** `external_provider` + `external_id` (`<company>:<id>`), unique per business, on invoices and customers.
- **Sources:** payments' source `sync`; invoices' source `sync`.

## Migration Validation
- New files only: 3200 and 3300, both on **test**. Demo gets them at the rollout, after a backup.
- `ADD VALUE` isn't used in the same transaction; the payments check name is confirmed.

## Security Review
- **Read only:** two Composio tools (company info, query), checked by a test against the source.
- **Roles before any work:**
  - Admin: connect, confirm, disconnect;
  - Admin and Accounts team: Sync now;
  - Viewer: read only.
- **Tenant isolation.**
- **Query text:** built only from server values (dates stripped to digits and separators, ids digits only).
- **Errors:** Composio's own short reason (at most 200 characters) is shown; no data.
- **Connection ids:** no longer readable from the browser (V11-A12).
- **Not checked:** a penetration test; Composio's handling of financial data ("Don't store data" on).

## Issues Identified and Fixed
| ID | Sev | Issue | Status |
|---|---|---|---|
| V11-A1 | P1 | Another QuickBooks company's ids could overwrite the first company's linked invoices | **Fixed:** links carry the company id; runs and "since" are per company; test |
| V11-A2 | P1 | Payments recorded in NoChase before the books caught up were reversed as "bounced" | **Fixed:** only the sync's own payments are taken back; the gap is listed; the hold says the books show less; test |
| V11-A3 | P2 | Client names differing only in letter case could stop the whole sync | **Fixed:** compared by the database; one client per name; `on conflict do nothing`; test |
| V11-A4 | P2 | A voided copy could win over the live invoice; void numbers blocked re-issues | **Fixed:** live wins; a void linked invoice gives its number on; test |
| V11-A5 | P2 | Deletions could be missed for good (30-day look-back, silent failure) | **Fixed:** NoChase's open linked invoices are looked up by id each sync; a failed look-up fails the sync |
| V11-A6 | P2 | Long syncs vs the job timeout; the daily check could run during a sync | **Fixed:** one sync per tick; 300 s visibility; the daily check waits; batched updates |
| V11-A7 | P2 | Unordered paging; silent 10,000-row cap | **Fixed:** `ORDERBY Id`; the cap is listed as a problem |
| V11-A8 | P3 | A stale-run takeover could be overwritten | **Fixed:** 30 minutes; the write checks the run is still running |
| V11-A9 | P3 | Balances read before locking | **Fixed:** lock, then read |
| V11-A10 | P3 | The books reopened an invoice a person voided | **Fixed:** listed instead |
| V11-A12 | P4 | Composio ids readable from the browser | **Fixed:** column grants |
| V11-W1 | P2 | "Reconnect Xero" could start QuickBooks | **Fixed** |
| V11-W2 | P2 | No retry after a failed confirmation | **Fixed:** "I've signed in: check again" |
| V11-W3 | P2 | Synced invoices still offered Record payment | **Fixed:** recorded in the books; the note says so |
| V11-W4 | P2 | Failures shown in green | **Fixed** |
| V11-W5..W10 | P3/P4 | Failed sync not called failed; old problems; focus; announcements; runs of another tool; header; Escape | **Fixed** |
| V11-A11 | P3 | Two different book clients with the same name share one NoChase client | **Accepted:** same rule as CSV import (D71 #6) |
| V11-A13 | P4 | The nightly handler is registered globally (the last app built wins) | **Accepted:** one app per process |
| M11-T10 | — | Live QuickBooks test | **Not run:** Intuit login pending |

## Unauthorized Assumptions (to confirm with D71)
1. Invoices without a number come in as `QB-<id>`.
2. A credit note in QuickBooks shows only as a lower balance (one "sync" payment), not as a separate credit note.
3. The disconnect confirm says synced invoices stay but stop updating; nothing is deleted.
4. The sync's payment reference reads "QuickBooks sync".

## Risk Assessment
- **Medium.** The logic is tested against a stand-in only. The real QuickBooks answer shapes (through Composio) and the sandbox sign-in are unverified until M11-T10.
- Read only, so the books can't be harmed. In NoChase every change is audited and void or reversal, never a deletion.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED** for QuickBooks.
- No open P0 or P1.
- Remaining items (live test, Xero and Zoho Books, D71) are non-blocking.

## Permission to Proceed
**YES**, with the documented non-blocking issues, for the rollout:
1. Back up demo.
2. Apply 3200 and 3300 to demo.
3. Deploy the function (test, then demo).
4. Merge.

Then the live QuickBooks test on the demo:
1. Nasreen adds `COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID` on the demo project, from the "NoChase demo" Composio project.
2. Nasreen connects with an Intuit login.
3. Sync now, then a read-only check of the results.

## Rollout (2026-11-30)
M11 (QuickBooks sync, read only) and D72 (Nasreen's UI and client-detail changes) are live.
1. **Backups of demo** before each change: 681 rows each time; restore checks PASS.
2. **Migrations 3200, 3300 and 3400 applied to demo.** Demo and test have identical migrations.
3. **D72 after the audit** (bigger dashboard titles, red outstanding, greeting only on the dashboard, Settings menu, softer dark mode, new-client fields, Services list). Tests: API d72 3/3, m9 21/21, m9-audit 13/13, m11 13/13; web 37/37; phone and laptop screenshots, no sideways scrolling.
4. **Fix found while testing D72:** the Accounting card sent the chosen tool double-encoded, so Connect would have been refused.
5. **Function deployed by Nasreen:** test (v28), then demo (v14), the same bundle. Read-only checks: health 200 on both; `/services`, `/accounting/connection` and `/mail/connection` ask for sign-in.
6. **Merged to `main`.**

Still to do:
- The live QuickBooks test: Nasreen's Intuit login, a Composio QuickBooks auth config (managed sign-in, accounting only), and `COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID` on the demo project.
- Outlook (D72 #7).
