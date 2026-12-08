# Dashboard, sidebar and notification sound: report (2026-12-08)

Branch `claude/dashboard-sidebar-sound`, from `main` after the 2026-12-05 rollout. The audit before the work, with
Nasreen's four decisions, is in `dashboard-sidebar-audit.md` next to this file.

Ground rules for this work:
- Synthetic data only.
- Checked against the TEST project.
- Nothing deployed, no migrations, nothing merged.

## 1. What changed

**Owed by age** (dashboard)
- A card with a title, a one-line explanation and the **total outstanding**. It says what is measured: the unpaid
  balance of issued invoices (not the invoice total), by how long ago the due date passed.
- **Four groups:** Not due yet (due today or later), 1–30, 31–60 and 60+ days overdue. 60+ means 61 days or more.
- Each group shows:
  - its amount, invoice count and share of the total;
  - what it means;
  - a tooltip, on hover or keyboard focus, with all of that.
- Each group and each part of the bar opens **Invoices filtered the same way** (`/invoices?age=not_due|d1_30|d31_60|d60_plus`).
- **Currency:**
  - When other currencies are converted, the card says "Total outstanding, in USD (converted)". It names the rates
    source and date, says the conversion is for an overview only, lists what has no rate, and shows each currency's own
    total beside it.
  - When the rates are missing or stale (the existing M8 rule), it says the amounts are in one currency only and never
    adds currencies together.
- The calculation is unchanged: `GET /dashboard/outstanding` (open invoices, balance > 0, days past the due date in
  the business's time zone).

**Key figures** (the five cards)
- Bold 14 px titles, larger values (up to 26 px), smaller notes in a muted colour, and the same height for all five.
- What each card opens:

  | Card | Opens |
  |---|---|
  | Money owed | open invoices |
  | Collected | scrolls to Cash in and focuses it |
  | Promised this week | `/invoices?view=promised` (invoices with a promise to pay); the note now says "next 7 days", which is what it counts |
  | Reminders sent | `/approvals` |
  | Average days late | `/invoices?view=overdue` |

- **Reminders sent** replaces "Paid after a reminder" (Nasreen's decision). It is the number of reminders sent in the
  chosen period, from `GET /dashboard/recent` → `counts.reminders_sent`. There's no percentage and no claim about what
  caused a payment.
- **Average days late** shows "–" and "Nothing is overdue, so there's no average" when nothing is overdue.

**Dashboard clean-up and links**
- **Insights removed:** every line repeated a figure from another card.
- **Kept:** Cash in (the only place showing what was collected), Expected, Invoice status, Approvals waiting, To do
  today, Who to remind next and Recent activity.
- **Expected, next 4 weeks:**
  - Each week is a button that lists its promises and invoices: who, which invoice, promised for or due on which day,
    and the amount in the invoice's own currency.
  - An amount without an exchange rate is marked "not in the total".
  - The API adds `coming_in.weeks[].items` to `GET /dashboard/overview`; the totals are unchanged.
- **Invoice status:** choosing a status lists its invoices, and "See all N" or "Open in Invoices" opens
  `/invoices?view=<group>` with the same status codes as the API's groups.
- **Invoices page:**
  - The `?view=` and `?age=` lists say what they show, with "Show all invoices" to clear them.
  - Choosing a status yourself also clears them.
  - It reads up to 500 invoices of that kind and says so if there are more.
- **Unchanged and checked:** To do today opens the invoice, Who to remind next opens the client or the draft, and
  Approvals waiting opens the draft.

**Side menu**
> Changed again later the same day (second brief): no System group or Activity Log entry, Settings at the bottom
> above Log out, Xero as its own page. See `xero-settings-report.md`.

- **Groups:**
  - Workspace: Dashboard, Invoices, Clients
  - Follow-up: Priority Queue, Approvals, Replies
  - Financial: Payments (Reports left out for now)
  - Integrations: Xero
  - System: Activity Log, Settings
- **Existing pages only:**
  - Xero opens Settings > Integrations (the accounting card).
  - Activity Log opens the audit log (`/settings/audit`).
- **One lit entry:** Settings isn't lit on Activity Log or Xero, and Invoices stays lit on an invoice.
- **Financial:** Payments opens the new payments list (below). It shows the "Update" badge when payment data is out of
  date. Reports is left out for now (Nasreen).
- **The Import box is gone from the menu.** The imports are in the title bar's Create menu and now also as buttons on
  the Invoices page. Routes and APIs are unchanged.
- **Laptops and tablets** keep the menu that folds to icons (remembered).
- **Phones:**
  - There's no rail. A menu button in the title bar opens the whole menu as a drawer from the left.
  - Focus moves in. Esc, a tap outside, the close button or a link closes it, and focus goes back to the button.
  - The page behind can't be scrolled or reached.
- Logo, theme switch, demo-mode note and Log out are in both. The account card stays at the top right.

**Payments list** (approved by the coordinator, 2026-12-08: Phase 2 plan step B2, read-only)
- **API:** `GET /payments` in a new file, `apps/api/src/routes-payments.ts`, registered from `app.ts` with one line.
  - Every role can read; RLS and the business filter keep each business to its own rows.
  - Filters: `from` and `to` (real ISO dates, from ≤ to), `q` (invoice number or client name, a bound parameter, with
    LIKE wildcards escaped), `kind`, `limit` 1–200 (default 50) and `offset` ≥ 0. Anything else is a 400.
  - Each row has `amount_minor` as text with the currency and its exponent, the `kind` (payment, credit note,
    reversal, credit note undone) and the `source` (manual, CSV or sync), so synced payments are labelled.
  - Ordered by paid on, then recorded, newest first. Gives the total count and per-currency totals for the filtered
    set (received = payments − reversals; credited = credit notes − undone ones), never added across currencies.
- **Page:** `/payments` (every role).
  - Search, paid from / to, kind, pages of 50 (Newer / Older).
  - Kind and source are in words. Bounced payments and undone credit notes show as minus amounts.
  - Totals per currency for the filters.
  - The dashboard's Cash in has "See these payments" for the chosen period.
- **Importing payments moved** from `/payments` to `/payments/import`. Every link in the app is updated: the Create
  menu, search, the bell, the Invoices page and the list's own button. A bookmark of the old address now opens the list,
  which has an "Import payments" button.

**Notification sound**
- **The sound:** a short, quiet two-note chime made with Web Audio. There's no audio file and no new origin, so it
  fits the CSP.
- **When it plays:** for a new client email, a new reminder draft to approve, a new To do item, or a failed accounting
  sync.
- **When it doesn't play:**
  - never before the person has clicked or typed on the page (browser autoplay rules);
  - at most once every 5 seconds;
  - not in a background tab.
- **No repeats:** each item is remembered by id, per business, in the browser. It never chimes twice, even after a
  reload or in another tab.
- **Checks:** the bell checks every **2 minutes** while the tab is visible, and when you come back to the tab.
- **Your own actions don't chime.** Opening the bell, refreshing or moving page reads the lists quietly, so a draft you
  just made yourself is not announced.
- **Without sound:** the bell's lists and count are the same with the sound off. A new **Alerts** part shows a failed
  accounting sync and stale payment data; the stale-payment line replaces the menu's old "Update" badge.
- **Settings > Appearance:**
  - "Play a sound", on by default and kept in this browser like the theme;
  - "Play a preview";
  - if the browser blocks sound or can't play it, a message says so and how to allow it.

## 2. Files

| Area | Files |
|---|---|
| Dashboard | `apps/web/src/pages/Dashboard.tsx`; `apps/api/src/routes-dash.ts` (Expected items), `apps/api/test/dash.test.ts` |
| Invoices | `apps/web/src/pages/Invoices.tsx` (`?view=`, `?age=`, import buttons) |
| Payments | `apps/api/src/routes-payments.ts` (new), one line in `apps/api/src/app.ts`, `apps/api/test/payments.test.ts` (new); `apps/web/src/pages/Payments.tsx` (new), `apps/web/src/App.tsx` (routes) |
| Side menu | `apps/web/src/components/AppShell.tsx`, `apps/web/src/index.css` (drawer slide-in) |
| Sound and bell | `apps/web/src/lib/sound.ts` (new), `apps/web/src/components/HeaderTools.tsx`, `apps/web/src/pages/Settings.tsx` |
| Tests | `apps/web/src/lib/sound.test.ts` (new), `HeaderTools.test.tsx`, `pages/a11y.test.tsx` |
| Docs | `dashboard-sidebar-audit.md`, this report |

No `package.json`, lockfile, migration or `_headers` changed. On the API side, only `routes-dash.ts`,
`routes-payments.ts` (new) and one line in `app.ts` changed. The `app.ts` line was approved by the coordinator; expect a
small merge with the Phase A branch, which also edits `app.ts`. My `routes-dash.ts` change doesn't touch
`RECENT_ACTIONS`. There's no new external origin.

## 3. Implemented, tested, verified

"Verified" means checked in Edge (Playwright) against the TEST project with synthetic data ("Lumen Studio (test)"),
on top of the automated tests below.

| Item | Built | Automated test | Verified in the browser |
|---|---|---|---|
| Owed by age: groups, total, explanation, tooltips, currency text | Yes | a11y.test (groups, links, tooltip text) | Yes: each group's count matches the filtered Invoices list |
| Owed by age: groups and bar open filtered Invoices (`?age=`) | Yes | a11y.test (Invoices `?age=`) | Yes |
| Key figures: titles, sizes, notes, same height | Yes | a11y.test (names and links) | Yes, at 375–1440 px |
| Key figures: destinations (Collected, Promised, Reminders sent, Average days late) | Yes | a11y.test | Yes: each opens the page in the table above |
| Reminders sent replaces Paid after a reminder | Yes | a11y.test | Yes |
| Average days late: empty state | Yes | Not covered | Not shown: the test business has overdue invoices. Checked in the code only |
| Insights removed | Yes | a11y.test (no Insights) | Yes |
| Expected: week buttons and their items | Yes | dash.test (API items), a11y.test | Yes |
| Invoice status: "See all N" / "Open in Invoices" (`?view=`) | Yes | a11y.test | Yes: counts match |
| Side menu: five groups, one lit entry per page | Yes | a11y.test | Yes: every menu link opens a real page with exactly one lit entry |
| Side menu: Import box removed; imports in Create menu and on Invoices | Yes | HeaderTools.test, a11y.test | Yes |
| Desktop menu folds to icons | Unchanged | Existing tests | Yes |
| Phone drawer: open, focus, Esc, tap outside, link closes, focus back | Yes | a11y.test (matchMedia stub) | Yes, at 375 px |
| Payments API (`GET /payments`) | Yes | payments.test (5 tests) | Yes, through the page |
| Payments page: filters, totals per currency, table and cards, paging | Yes | a11y.test | Yes, at 1440 and 375 px (8 USD payments, received $9,450.00) |
| `/payments/import` and every link to it | Yes | HeaderTools.test, a11y.test | Yes |
| Cash in → "See these payments" for the period | Yes | – | Yes |
| Sound setting and preview | Yes | sound.test, a11y.test | Yes: the preview said "Played" (I couldn't hear it from here) |
| Chime on new items; no repeats; no chime for your own actions | Yes | sound.test, HeaderTools.test (fake timers) | Partly: the logic is unit-tested; a real new reply arriving during a browser session wasn't staged |
| Bell Alerts (failed sync, stale payments) | Yes | HeaderTools.test | Stale payments: yes. Failed sync: unit test only (no failed run on TEST) |
| Browser blocks sound: explained | Yes | sound.test (the preview reports "blocked"); the message text isn't tested | Not staged in a real browser |
| Every page at 375, 768, 1100 and 1440 px (dark) and 375 and 1440 px (light): no sideways scrolling, no console errors | – | – | Yes: 17 pages × 6 = 102 screenshots, 0 problems (Dashboard, Invoices, New invoice, Clients, Priority Queue, Approvals, Replies, Payments, Import invoices, Import payments and the seven Settings pages) |

## 4. Test results

Run on 2026-12-08 in this worktree. The API tests ran against the TEST project only.

| Check | Result |
|---|---|
| Web unit and page tests (`apps/web`, `vitest run`) | 62 passed of 62, 9 files |
| API `test/dash.test.ts` | 9 passed of 9 |
| API `test/payments.test.ts` | 5 passed of 5 (list, totals, two-way isolation, viewer and outsider, filters and paging, 400s) |
| Web type check (`tsc -b`) | Clean |
| API type check (`tsc --noEmit`) | Clean |
| Production build (`vite build`) | Built. The existing "chunk larger than 500 kB" warning is unchanged |
| Edge function (`deno check index.ts`) | Clean |

Only the two API test files above were run; the TEST database is shared with other sessions. The rest of the API suite
was not run, because the only API files changed are `routes-dash.ts` (an addition to one query), the new
`routes-payments.ts` and one line in `app.ts`.

## 5. Not done, and why

- **Reports:** left out for now (Nasreen, 2026-12-08).
- **Naming:** the menu says "Activity Log" (as asked), while the Settings page and its links still say "Audit log"
  (about ten places). Renaming them is a small follow-up if wanted.
- **Date filters:** the period buttons change Collected, Reminders sent, Cash in and Recent activity. Money owed, Owed
  by age, Invoice status and Average days late are always "as of today", and Expected is always the next 4 weeks. Each
  card says so.

## 6. Risks

- **Sound on by default.** It only plays after a click or key press on the page, and only for something new, at most
  once every 5 s. If Razeen prefers off by default, that's a one-word change in `sound.ts`.
- **More reads:** each open, visible tab reads up to five lists every 2 minutes. Those are `/needs-you-today`,
  `/reminders`, `/mail/new`, `/accounting/connection` and `/nav-counts`, all existing read endpoints.
- **The `?age=` and `?view=` lists filter the loaded rows** (at most 500 of that kind). The page says when there are
  more.
- **"Seen" lists are per browser** (localStorage, at most 400 ids per business). Clearing site data makes the next check
  only record, never chime.
