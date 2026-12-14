# Milestone 11 tests

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M11-T01 | REQ-ACC-001 | Admin connects (stand-in): link returned, confirm stores company and status; Member/Viewer 403 on connect and disconnect, can read status; one tool per business; reconnect keeps the working connection until confirmed | As described | PASS |
| M11-T02 | REQ-ACC-002 | First sync: customers, open invoices, payments and credit notes created with correct minor units and exponents (INR, USD, JPY, KWD); drafts and bills skipped | As described | PASS |
| M11-T03 | REQ-ACC-003 | A CSV invoice with the same number is linked (no duplicate, history kept); clients matched by name ignoring case; a second sync with no changes changes nothing | As described | PASS |
| M11-T04 | REQ-ACC-004 | Amount or due date change updates; full payment → settled and no reminder drafted; part payment → balance; voided or deleted → void; holds, notes and promises untouched | As described | PASS |
| M11-T05 | REQ-ACC-005 | Sync now by Admin and Accounts team; Viewer 403; a second sync while one runs → 409; daily job runs before the daily check; every run logged with counts | As described | PASS |
| M11-T06 | REQ-ACC-006 | Bad rows (unknown currency, missing due date, zero or negative total, due before issue) listed with reasons; the rest syncs; run status "partial" | As described | PASS |
| M11-T07 | REQ-ACC-007 | Read only: a test lists every Composio action the adapters use and checks none creates, updates or deletes | As described | PASS |
| M11-T08 | security | Tenant isolation (another business 404, logged); tool error or timeout → plain error, no database connection held; no tokens stored | As described | PASS |
| M11-T09 | UI | Accounting card, runs and problems list, invoice source badge, synced invoices not editable: accessibility checks; 375 px | Pass | PASS |
| M11-T10 | live | QuickBooks sandbox on the test project: connect, first sync, payment recorded there → settled here, void → void | As described | NOT RUN |
| M11-T11 | live | Xero Demo Company: the same | As described | PASS (2026-12-14; run notes below) (2026-12-10; see the run notes below) |
| M11-T12 | live | Zoho Books test organisation: the same | As described | NOT NEEDED (Nasreen 2026-12-04: Xero only) |
| M11-T13 | regression | Full API, web, browser and Python checks | All pass | PASS |
| M11-T14 | REQ-ACC-002, REQ-ACC-004 | Xero reader hardening (`m11-readers.test.ts`, no database, Composio stand-in): answers as JSON text and nested `data.data`, lower-case list names, organisations under any list name; `/Date(…)/` at the organisation's offset; missing optional fields (email, due date, amounts as text) and missing amounts listed plainly; paging by Xero's page count and page size, a repeated page and the cap listed as unfinished; an unreadable deletion look-up fails the sync instead of voiding; every call names the organisation; a tool refusal is a plain error | As described | PASS (8/8) |

## M11-T11 run notes (TEST project, 2026-12-10)
Steps as in `milestone-12-xero-two-way-sync/next-steps.md` §1 B. Data: Xero's own Demo Company (Global), synthetic.

| Step | Result |
|---|---|
| Set-up | TEST function runs branch `milestone-12-xero-two-way` (c8e8a37). Read-only Composio Xero auth config in project NOCHASE_TEST. Business "SVT Logistics", one synthetic Admin. Push off |
| Found on the way | V12-A20: "Disconnect" failed on the Edge server ("The request could not be read"). Fixed in c8e8a37 and confirmed by Nasreen's click (audit `books_disconnected` 15:39:24 UTC). The business was first connected to Nasreen's empty test organisation "Nochase" (first sync ok, 0 added); then reconnected to the Demo Company |
| 1 Baseline | Before the Demo Company sync: 4 invoices, 4 clients, 1 payment (none from Xero) |
| 3 Connect | `books_connected` 15:39:57 UTC; organisation "Demo Company (Global)" |
| 4 Sync now | Run `manual`, status **ok**, 15:40 UTC: 6 clients, 9 invoices and 1 payment added, 0 problems |
| 5 Compare | **PASS.** The 9 invoices (INV-0006, 0012, 0016, 0017, 0024, 0025, 0026, 0027, 0028; all USD, all open) checked by Nasreen against Xero's Awaiting Payment list: number, client, total, amount due and due date match to the cent. INV-0016 part-paid: total 838.94, due 270.63 (the 1 payment). No drafts. No voided invoices created (D71: a void NoChase never had is skipped). No paid invoices came in, so the Demo Company had none paid in the last 90 days |
| 6 Sync again, no changes | **PASS.** Run `manual` at 15:43:56 UTC, status ok, every count 0, no problems; the only new audit event is `books_synced` |
| 7 Part payment | **PASS, combined with step 8.** Nasreen recorded 100.00 and then 150.00 on INV-0006 in Xero before one sync, so NoChase saw the balance go from 250.00 to 0 in one run and recorded one `sync` payment of 250.00 (the sync follows the balance, not each Xero payment). A part balance on its own is shown live by INV-0016 (total 838.94, due 270.63, step 5) and covered by M11-T04 |
| 8 Paid in full | **PASS.** Run at 15:56:38 UTC, status ok: INV-0006 `settled`, due 0.00, audit `settled` and `recorded` (payment, 250.00, source sync). No reminder for it (0 rows in `reminder_invoices`) |
| 9 Due date and void | **PASS.** INV-0012 due date 2026-10-26 → 2026-10-31, audit `updated_by_sync` with before and after (`from: Xero`). INV-0017 → `void`, audit `updated_by_sync` status open → void. No reminder for it. Run counts: 1 updated, 1 voided, 1 payment, 0 problems |
| 9b Sync again | Run at 15:56:54 UTC: every count 0, no problems |
| 10 Daily run | **PASS.** A `daily` run every day at 01:34 UTC on 11, 12, 13 and 14 Dec, each status ok, 0 changes, 0 problems. That it runs before the daily check is covered by M11-T05 (automated), not timed here |
| 11 Disconnect | Disconnect works (checked 15:39:24, see "Found on the way"). The Demo Company stays connected for the M12 push test |
| 12 | This note. **M11-T11 PASS** |

## Forecasted tests
- An invoice renumbered in the books (same tool id, new number) → updated by id, not duplicated.
- The same number already used by a NoChase-created invoice (M9) → listed as a problem; nothing overwritten.
- A payment deleted in the books after it settled an invoice → a reversal; the invoice reopens.
- Disconnecting during a sync → the run ends "failed"; nothing half-applied (one transaction per page).
- Composio down → a "failed" run with a plain reason; the next daily sync tries again.
