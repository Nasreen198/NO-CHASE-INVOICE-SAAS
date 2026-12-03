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
| M11-T11 | live | Xero Demo Company: the same | As described | NOT RUN |
| M11-T12 | live | Zoho Books test organisation: the same | As described | NOT NEEDED (Nasreen 2026-12-04: Xero only) |
| M11-T13 | regression | Full API, web, browser and Python checks | All pass | PASS |
| M11-T14 | REQ-ACC-002, REQ-ACC-004 | Xero reader hardening (`m11-readers.test.ts`, no database, Composio stand-in): answers as JSON text and nested `data.data`, lower-case list names, organisations under any list name; `/Date(…)/` at the organisation's offset; missing optional fields (email, due date, amounts as text) and missing amounts listed plainly; paging by Xero's page count and page size, a repeated page and the cap listed as unfinished; an unreadable deletion look-up fails the sync instead of voiding; every call names the organisation; a tool refusal is a plain error | As described | PASS (8/8) |

## Forecasted tests
- An invoice renumbered in the books (same tool id, new number) → updated by id, not duplicated.
- The same number already used by a NoChase-created invoice (M9) → listed as a problem; nothing overwritten.
- A payment deleted in the books after it settled an invoice → a reversal; the invoice reopens.
- Disconnecting during a sync → the run ends "failed"; nothing half-applied (one transaction per page).
- Composio down → a "failed" run with a plain reason; the next daily sync tries again.
