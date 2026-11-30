# Milestone 11 implementation report: accounting sync (QuickBooks first)

Branch `milestone-11-accounting-sync`. Decisions D69 (Nasreen's answers), D70 (Outlook set aside), D71 (#7 QuickBooks first, Nasreen; the rest built as recommended, to confirm).

## What was built
- **Database** (new files only, test project first):
  - `20261130003200_m11_accounting_sync.sql`:
    - `accounting_connections`: one per business, Admin writes;
    - `sync_runs`: one running per business, with counts and problems;
    - links on invoices and customers (`external_provider`, `external_id`);
    - `invoice_source` gains `sync`, payments' source gains `sync`;
    - the nightly sync is queued **before** each business's daily check.
  - `20261130003300_m11_audit_fixes.sql`:
    - the company id on the connection and on each run;
    - the browser can read the connection status but not Composio's ids.
- **API:**
  - `accounting.ts`:
    - the `BooksAdapter` interface;
    - QuickBooks through Composio, with **read tools only**: `QUICKBOOKS_GET_COMPANY_INFO`, `QUICKBOOKS_QUERY_ENTITIES`;
    - a stand-in for tests.
  - `accounting-sync.ts`:
    - reads the books with no database connection held, then writes in one transaction;
    - links every record as `<company>:<id>`;
    - matching, payments and problems (see the header of the file).
  - `routes-m11.ts`:
    - `GET /accounting/connection` (all roles);
    - `POST /accounting/connect`, `/accounting/connection/confirm` and `DELETE /accounting/connection` (Admin);
    - `POST /accounting/sync` (Admin, Accounts team).
  - Jobs:
    - `accounting_sync` job, acting as the earliest Admin;
    - the daily check waits while a sync runs;
    - one sync per job tick.
  - Secrets: `COMPOSIO_API_KEY` (existing), `COMPOSIO_QUICKBOOKS_AUTH_CONFIG_ID`, `WEB_APP_URL`. Without them accounting is off.
- **Website:**
  - **Settings → Integrations → Accounting** card:
    - connect (Admin), and "I've signed in: check again";
    - status, company, last sync, **Sync now**;
    - problems (dated), recent syncs, and disconnect with confirm.
  - Invoice page: "From QuickBooks" note. For synced or linked invoices, payments are recorded in the books (Record payment hidden).
- **Phones:** the side menu now sits flush against the edge (Nasreen, shipped to main separately).

## How the sync decides (summary)
- **Invoices:**
  - matched by the tool's id, else by number: a CSV invoice gets linked and keeps its history;
  - a NoChase-made invoice's number is listed as a problem, never changed;
  - the books win for amount, dates and client;
  - voided or deleted there → void here;
  - a person's void in NoChase isn't reopened.
- **Payments:**
  - when the books show more received than NoChase, one "sync" payment is recorded, dated with the books' last payment date (never in the future);
  - when the books show less, only the sync's own payments are taken back, and the hold says the books now show less paid;
  - payments a person recorded in NoChase are never undone: the gap is listed.
- **Clients:** matched by the tool's id, else by name (the database compares the names); a billing email is added only when the client has none.

## Tests
- API `m11.test.ts`: 13/13 against the stand-in, on the test project. It covers:
  - helpers;
  - problems with reasons;
  - read-only tools;
  - connect and roles;
  - first sync;
  - a repeat sync with no change;
  - changes, voids and deletions;
  - one sync at a time;
  - failures;
  - the nightly job;
  - the review cases (manual payments, letter case, voided copies, another company);
  - disconnect.
- Website: 37/37, including the accessibility check on the Accounting card.
- The live test with a QuickBooks sandbox is **not run yet**. It needs Nasreen's Intuit developer account, which is in progress, and it will run on the live demo after the rollout (Nasreen's choice).

## Open
- Live QuickBooks test (M11-T10). Whether Composio's sign-in needs a sandbox setting is found out then.
- Xero (M11-T11) and Zoho Books (M11-T12): not built; their adapters plug into the same interface.
- D71 #1–#6 and #8 to confirm.
