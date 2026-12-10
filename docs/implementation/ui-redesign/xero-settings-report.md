# Side menu, Activity log and the Xero page: report (2026-12-08)

Branch `claude/dashboard-sidebar-sound` (PR #8), after the dashboard, side menu and sound work in
`dashboard-sidebar-report.md`. This is Nasreen's second brief of the day, "Sidebar and Xero Integration UI
Improvements".

Ground rules for this work:
- Synthetic data only, checked against the TEST project.
- No backend, migration or `_headers` change.
- Nothing deployed and nothing merged.

## 1. What I found first

- **The menu** had a System group with Activity Log (the audit log, a Settings section) and Settings. Xero opened
  Settings > Integrations.
- **The audit log** was the "Audit log" section of Settings (`/settings/audit`). `/audit` already redirected there,
  keeping its filters.
- **The Xero integration** (M11, D69/D71) is **read only towards the books**. It goes through Composio. Its
  endpoints:

  | Endpoint | Who | What it does |
  |---|---|---|
  | `GET /accounting/connection` | Every role | Status and the last 5 syncs |
  | `POST /accounting/connect` | Admin | Starts the sign-in on Xero's own page |
  | `POST /accounting/connection/confirm` | Admin | Confirms the connection or checks it |
  | `DELETE /accounting/connection` | Admin | Disconnects |
  | `POST /accounting/sync` | Admin and Accounts team | Sync now |

  A daily job syncs every connected business before the morning check.
- **One sync reads everything at once:**
  - **Sales invoices:** new, changed, voided or deleted.
  - **Clients:** matched by Xero's id or by name, or added. A billing email comes in only when the client has none.
  - **Payments:** Xero's "received" (total − amount due) against NoChase's. The difference is recorded once, as a
    sync payment. A person's own payments are never undone, and a gap is listed instead.
  - **Credit notes:** there is no separate read. A credit note applied in Xero lowers the invoice's amount due, and the
    sync follows that, so it arrives as part of the payment difference.
- **Missing pieces:** there is no sync of one kind on its own, and no endpoint writes to Xero.

## 2. What changed

**Side menu**
- **Groups:**
  - Workspace: Dashboard, Invoices, Clients
  - Follow-up: Priority Queue, Approvals, Replies
  - Financial: Payments
  - Integrations: Xero
- **Activity Log** is no longer a menu entry, and the System group is gone.
- **Settings** is the last entry, directly above Log out, below the theme switch and the demo-mode note. It's lit on
  every Settings section, the Activity log included.
- **Xero** stays under Integrations and opens the new Xero page (`/integrations/xero`). `/integrations` opens it too.
- Icons, styling, folding to icons and the phone drawer are unchanged.

**Activity log (was Audit log)**
- **Where:** a section of Settings at `/settings/activity`, titled "Activity log", with a one-line explanation:
  important actions and changes, who and when, kept for good.
- **Old addresses still work, with their filters:** `/settings/audit?…` and `/audit?…` open `/settings/activity?…`.
- **Unchanged:** records, filters, dates, client and invoice views, paging and CSV export. Nothing is reset or
  deleted, and the API and its data are the same.
- **Renamed everywhere in the app:**
  - the dashboard's Recent activity link;
  - the client page ("Activity log for this client");
  - the invoice history links;
  - the void reason hint;
  - the Replies page.
- **Accounting entries** now have plain names: "Accounting sync", "Accounting connected", "Added by an accounting
  sync" and so on.
- **`?action=`** opens the log already filtered (used by the Xero page).
- **Exception:** the CSV file from Download CSV is still named `nochase-audit-log.csv`. That name is set by the API,
  which this work doesn't change.

**The Xero page** (`/integrations/xero`, every role; the actions follow the role)
- **Connection:**
  - status (Connected, Waiting for sign-in, Needs reconnecting, Not connected, or Not set up yet);
  - organisation, connected since, last sync, and the automatic sync ("every morning, before the daily check");
  - for an Admin: Connect / Reconnect, Check the connection, and Disconnect (asks first);
  - Sync now for an Admin or the Accounts team.
  - Signing in stays on Xero's own page through Composio. The page says NoChase never asks for or stores Xero
    passwords or keys. No secrets or scopes are shown.
- **At a glance** (after a sync):
  - last successful sync;
  - changes in that sync;
  - items needing attention;
  - failed syncs among the last ones.
- **Pull from Xero (Xero → NoChase):** Invoices, Contacts, Payments and Credit notes.
  - Each row says exactly what the sync does with it, including how Xero wins and what NoChase never overwrites. It
    also shows what the last sync did for that kind.
  - All four are marked "In every sync". There's one "Sync all from Xero" button, because the API has no
    single-kind sync.
- **Push to Xero (NoChase → Xero):** Approved invoice changes and Recorded payments, both "Not available", with no
  buttons. It's a separate, dashed panel. It explains that NoChase only reads the books (D69) and what to do instead.
- **Needs attention:** what the last sync couldn't bring in, with its reason, and how it gets fixed (in Xero, then the
  next sync).
- **Sync activity:** the last syncs (the API returns 5).
  - Each shows when it ran, how (daily or Sync now), the result, what it changed, and how many items need checking.
  - A failed sync shows Xero's error. When the latest sync failed, a "Try again" button runs Sync now.
  - A link opens the Activity log filtered to accounting syncs.
- **Settings > Integrations** keeps the mailbox, WhatsApp and exchange-rate cards. The accounting card is now a short
  status line with "Open the Xero page".
- **Back from the sign-in:** the API still sends people to `/settings/integrations?accounting=back`, and that now
  forwards to the Xero page, which confirms the connection. The API is unchanged.

## 3. Xero operations: what is real

| Operation | State | Tested |
|---|---|---|
| Connect / reconnect (Admin) | Implemented (existing API) | API: `m11.test.ts`, `m11-xero.test.ts` (TEST, fake Xero). UI: page test. Not run against real Xero: that needs Nasreen's sign-in, and this local API has no Composio keys |
| Check the connection, disconnect (Admin) | Implemented (existing API) | API tests; UI: disconnect asks first (page test) |
| Sync now / Sync all, and the daily sync | Implemented (existing API): invoices, contacts, payments and credit notes (through the amount due) together | API tests on TEST with stand-ins for Xero and Composio. Covered: the first sync (clients, invoices, payments; a CSV invoice gets linked; an invoice made in NoChase is protected); a second sync with no changes changes nothing; changes flow in (paid → settled, amount and due date, void, deleted, reversal); one sync at a time; failures are recorded; a person's payments are never undone; another organisation's ids never match; only read tools are called. Not tested on their own here: reminders stopping after a payment from a sync. That uses the same code as imports |
| Pull one kind only (e.g. only payments) | **Not available.** The API has no such option, so the page doesn't offer it | – |
| Push approved invoice changes to Xero | **Not available.** No backend; against decision D69 (read only). Needs a product decision (Razeen) and new work | – |
| Push recorded payments to Xero | **Not available.** Same as above | – |
| Sync activity, needs attention, retry | Implemented (existing data: the last 5 syncs and their problems) | Page test; Edge with synthetic sync rows on TEST |
| Automatic sync settings (on/off, time) | **Not available.** The daily sync always runs for a connected business; the page states it and offers no setting | – |

## 4. Checks

Run on 2026-12-08 in this worktree, against the TEST project only.

| Check | Result |
|---|---|
| Web unit and page tests (`vitest run`, all files) | 65 passed of 65, 9 files |
| New and updated page tests | The menu (groups, order, Settings directly above Log out, one lit entry, no Activity entry); the Activity log in Settings (old address, filter kept, no "Audit log" text); the sign-in return forwards to the Xero page; the Xero page (connection, at a glance, four pull kinds, push not available with no buttons, needs attention, sync activity, disconnect asks first, no axe violations); Settings > Integrations links to it; the bell's failed-sync alert opens it |
| API accounting tests (`m11.test.ts`, `m11-readers.test.ts`, `m11-xero.test.ts`) | 26 passed, 1 skipped (the first attempt hit network drops; all passed when run again) |
| Web type check (`tsc -b`) | Clean |
| Production build (`vite build`) | Built. The existing "chunk larger than 500 kB" warning is unchanged |
| Edge (Playwright), TEST project | Menu: Dashboard, Invoices, Clients, Priority Queue, Approvals, Replies, Payments, Xero, Settings. Theme switch above Settings, Log out below it. The Activity log is lit as Settings and titled "Activity log". `/settings/audit?action=…` and `/audit` open `/settings/activity` with the filter kept. The Xero page is lit as Xero, both as it really is locally ("Not set up yet") and with a synthetic connection and two syncs, at 1440, 1100, 768 and 375 px. No push buttons |
| Screenshot sweep of 18 pages (dark, 375 and 1440 px), the Activity log and Xero page included | 36 screenshots, no sideways scrolling, no console errors |

Not checked: a real Xero sign-in and a real sync. That needs Nasreen's Xero login and the Composio keys, which this
local API doesn't have. The hosted demo has them, so try it there after the deploy.

## 5. Issues and follow-ups

- **The local API server stopped once** during the earlier screenshot runs, after about 75 minutes. A database
  connection that was in use was reset (`ECONNRESET`), and the error had no handler, so Node exited. The pool has an
  error handler; a checked-out client doesn't. This is a backend robustness issue outside this work, possibly also on
  the hosted API. It needs a small fix in the API's database code.
- **Network drops during the API test run:** the first run of the accounting tests failed with `ENOTFOUND` for the
  database host. One file then failed on an already-created test user, because the retried sign-up had in fact
  succeeded. Both passed when run again (section 4).
- **The menu says "Xero" even if another tool is connected.** The page itself names the connected tool (QuickBooks
  or Zoho Books).
- **When the accounting service isn't switched on** (no Composio keys), the page says "Not set up yet" and offers no
  actions. Existing syncs still show.
- **The Xero reference screenshot** wasn't available in this session. The layout follows the written brief.
