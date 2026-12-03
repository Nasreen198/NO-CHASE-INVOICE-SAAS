# Milestone 11: accounting sync (Xero, QuickBooks, Zoho Books)

Branch `milestone-11-accounting-sync`. Source: Razeen's list (D54 #6), plan order D60, Nasreen's answers D69.
Depends on M10 (live). Outlook is set aside (D70); WhatsApp stays on hold (D55).

## Goal
A business connects its accounting tool once. NoChase then brings in its clients, invoices and payments every day
(and on "Sync now"), so the follow-up list is always current without CSV exports. A payment recorded in the books
stops the reminders for that invoice. NoChase **never writes** to the books.

## Decisions this plan follows (D69, Nasreen 2026-11-30)
1. **Read only:** clients, invoices and payments come in; nothing is pushed back (M9 invoices stay in NoChase).
2. **Through Composio**, like Gmail. Xero and Zoho Books need our own developer apps registered in Composio; QuickBooks may use Composio's own.
3. **Daily + Sync now:** automatically once a day **before** the daily reminder check, plus "Sync now" for Admins and the Accounts team.
4. **Match by invoice number:** an existing invoice (CSV import) with the same number is linked and kept up to date; its reminder history stays. New numbers are added.

## To confirm (developer recommendations, D71)
1. **One accounting tool per business** at a time (switching = disconnect, then connect the other).
2. **What comes in:** customers (name, billing email), **sales invoices that are approved or sent** (not drafts, not bills), and payments and credit notes applied to those invoices.
3. **The books win** for synced invoices: amount, due date, client and status follow the accounting tool. NoChase's own items (holds, notes, promises, reminder history) stay.
4. **Voided or deleted in the books → void in NoChase** (reminders stop; history kept).
5. **First sync:** all open invoices plus invoices paid in the last 90 days.
6. **Clients matched by name** (same rule as CSV import, ignoring case). A new billing email is added as a contact, never replacing one a person set.
7. **Build order:** QuickBooks (free sandbox, Composio-managed sign-in) → Xero (free Demo Company) → Zoho Books (free plan). Each tool ships only after its own live test.
8. **CSV import stays** for businesses without a connected tool. With a tool connected, imports of the same numbers are matched, never duplicated.

## Scope and requirements
| ID | What | Source |
|---|---|---|
| REQ-ACC-001 | Settings → Integrations: an Admin connects **one** accounting tool (QuickBooks, Xero or Zoho Books) through Composio; shows the company name, status, last sync and its result; disconnect. Others see the status | D69 #2, D71 #1 |
| REQ-ACC-002 | Sync brings customers, open sales invoices and their payments and credit notes into NoChase's existing tables (minor units, ISO currency, exponent checked) | D69 #1, D71 #2 |
| REQ-ACC-003 | Matching: invoices by number (then by the tool's id once linked), clients by name; a repeat sync with no changes changes nothing | D69 #4, D71 #6 |
| REQ-ACC-004 | Changes in the books flow in: amount, due date and status updates; paid → settled (reminders stop); voided or deleted → void. NoChase's own data stays | D71 #3, #4 |
| REQ-ACC-005 | Daily sync before the daily check (pg_cron), plus "Sync now" (Admin and Accounts team); one sync at a time per business; every sync logged with counts and problems | D69 #3 |
| REQ-ACC-006 | Problems are shown, not guessed: rows that can't come in (unknown currency, missing due date, zero or negative total…) are listed with the reason; the rest still syncs | Prompt 1, zero-assumption |
| REQ-ACC-007 | Read only: the code has no call that creates, changes or deletes anything in the accounting tool (checked by a test) | D69 #1 |

## Database (new migration)
- `public.accounting_connections`: `business_id` (PK, one per business), `provider` (quickbooks / xero / zoho_books), `connected_account_id` (Composio's id, unique), `pending_account_id`, `org_name`, `status` (pending / connected / failed / disconnected), `connected_by`, `connected_at`, `last_sync_at`, `last_sync_status`. RLS by business; written only by the API.
- `public.sync_runs`: `business_id`, `provider`, `started_at`, `finished_at`, `trigger` (daily / manual), `status` (running / ok / partial / failed), counts (customers, invoices added, updated and voided, payments), `problems` (list of kind, invoice number or tool reference, reason). Only one `running` per business.
- `invoices`: `source` gains `sync`; new `external_provider` and `external_id` (unique per business when set). Matched CSV invoices get them.
- `customers`: `external_id` (unique per business and provider when set).
- `payments`: `source` gains `sync`; `external_id` (unique per business when set), so repeat syncs never duplicate payments.
- A pg_cron job that queues each connected business's sync before the daily check.

## API
- `GET /accounting/connection` (all roles); `POST /accounting/connect` (Admin, with the tool) → Composio link; `POST /accounting/connection/confirm` (Admin); `DELETE /accounting/connection` (Admin).
- `POST /accounting/sync` (Admin, Accounts team): starts a sync (409 while one runs); `GET /accounting/syncs` (all roles): recent runs with counts and problems.
- `accounting.ts`: an `AccountingProvider` interface (`listCustomers`, `listInvoices`, `listPayments`) with one adapter per tool over Composio's REST API (read actions only), plus a stand-in for tests. Paging and rate limits handled; 15 s per call; no database connection held during calls (as V10-A1).
- The sync reuses the import rules (validation, `syncLifecycle`), so synced and imported invoices behave the same.
- Secrets: the existing `COMPOSIO_API_KEY`; new `COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID`, `COMPOSIO_XERO_AUTH_CONFIG_ID`, `COMPOSIO_ZOHO_BOOKS_AUTH_CONFIG_ID`. A tool without its setting simply isn't offered.

## Web
- **Settings → Integrations:** an "Accounting" card: choose QuickBooks, Xero or Zoho Books; Connect (Admin); company name, status, last sync; **Sync now**; Disconnect; recent runs with counts and a problems list.
- **Invoices:** a source badge (Imported / Created / From QuickBooks…). Synced invoices can't be edited in NoChase; changes are made in the books.
- **Dashboard and Import page:** a "Last synced …" line when a tool is connected.

## Safety and privacy
- Synthetic data only: the QuickBooks sandbox, Xero's Demo Company and a Zoho Books test organisation.
- Read only. Tokens stay at Composio; NoChase stores only the connection id and the same business data it already stores for CSV imports.
- Financial data passes through Composio (SOC 2 Type II; "Don't store data" on). Recorded in `integration.md`.
- Every connect, disconnect and sync is in the audit log.

## Acceptance
- An Admin connects the QuickBooks sandbox and Settings shows the company. A Member sees the status and can press Sync now; a Viewer can't.
- The first sync brings in the sandbox's clients, open invoices and payments; totals match the tool exactly.
- A second sync with no changes changes nothing. A payment recorded in the sandbox, then a sync, settles the invoice and stops its reminders. Voiding it there voids it here.
- A CSV-imported invoice with the same number is linked, not duplicated, and keeps its reminder history.
- A row with a problem is listed with its reason; the rest syncs.
- The same for Xero and Zoho Books once each is built.
- All earlier tests pass; accessibility checks and no sideways scrolling at 375 px.

## Needs from Nasreen (one tool at a time)
1. **QuickBooks:** an Intuit developer account and its free sandbox company; a QuickBooks auth config in Composio (test and demo projects).
2. **Xero:** a Xero developer app (with the redirect address Composio gives) and the free Demo Company; a Xero auth config in Composio with that app's id and secret.
3. ~~**Zoho Books:** a Zoho API Console app and a Zoho Books test organisation.~~ Not needed (Nasreen, 2026-12-04).
4. The auth config ids as function secrets, test first, then demo.

## Risks
- **Composio's accounting actions differ per tool or change:** each adapter is tested against its live sandbox; errors are shown plainly and the rest of NoChase keeps working.
- **No Composio-managed sign-in for Xero or Zoho Books:** our own developer apps (planned above).
- **Rate limits** (Xero about 60 calls a minute): paging with pauses.
- **Money and currencies:** amounts converted to minor units with the ISO exponent; any mismatch is a listed problem, never a guess.
- **Large books:** the first sync is limited to open invoices plus the last 90 days.

## Xero (built 2026-12-01)
Nasreen chose Xero for the live test (its free Demo Company comes with sample invoices and payments; QuickBooks needs a QuickBooks Online login).
- Composio has no managed Xero app: the "NoChase demo" Composio project uses our own free Xero developer app (Web app, created instantly, no review).
- Read tools only: `XERO_GET_CONNECTIONS` (the organisation), `XERO_LIST_INVOICES` (sales invoices: approved and changed since the last sync; open ones looked up by id), `XERO_LIST_PAYMENTS` (payment dates). Every call names the organisation.
- Same sync rules as QuickBooks; links are `<organisation id>:<invoice id>`; bills (ACCPAY) and drafts are skipped; voided or deleted → void.
- Secret: `COMPOSIO_XERO_AUTH_CONFIG_ID`. Tests: `m11-xero.test.ts` 3/3 (stand-in); the live test is still to run.

## Zoho Books and other tools: not needed (Nasreen, 2026-12-04)
Nasreen: Xero is connected; Zoho Books and other accounting tools aren't needed. No Zoho Books connector was built
(`zoho_books` stays allowed in the database and the provider list, but without `COMPOSIO_ZOHO_BOOKS_AUTH_CONFIG_ID`
it is never offered). The QuickBooks connector stays as built; it is offered only when its setting is there.
To record in `decisions.md` (the coordinator's file).

## Xero reader hardening (2026-12-04)
Composio doesn't document the wrapping around a tool's answer, and sometimes sends it as JSON text. The Xero reader
now reads, without changing any sync rule:
- answers (or parts of them) sent as JSON text, nested `data.data`, list names in another letter case
  (`invoices`), and organisations under any list name (bare list, `connections`, `data`, `items`…);
- Xero's `/Date(ms+HHMM)/` dates at the organisation's own offset (before, the UTC day was used: an invoice dated in
  New Zealand could show the day before);
- paging by Xero's own `pagination` (page count, page size) when it is sent, else a page shorter than its size; a page
  that comes back twice (the page number was ignored) or the cap stops the read and is listed as "more invoices than
  one sync reads"; an answer with no list ends the read instead of looping;
- the look-up of open invoices by id (to notice deletions) fails the sync when its answer can't be read, instead of
  treating every asked invoice as deleted and voiding it;
- an invoice whose total or amount due is missing is listed as "The total / amount due can't be read" (before: the
  misleading "Amounts don't fit …").
Tests: `m11-readers.test.ts` (no database, Composio as a stand-in `fetch`). See `validation-note-xero-readers.md`.
