# Milestone 8: implementation report

Branch `milestone-08-design-currency-settings`. Scope: `milestone.md` (D56–D59, CHG-20). WhatsApp on hold (D55).

## What was built
**Exchange rates and conversion (CHG-20, D57)**
- Migration `20261128002400_m8_fx_rates.sql` (applied to the **test** project only):
  - `public.fx_rates`: shared reference data, read-only for signed-in users;
  - `private.fx_save`: validates and upserts a day's rates, keeps 30 days; only the worker login may call it;
  - `private.enqueue_fx_refresh`, and `private.enqueue_daily_jobs` now also queues one rates job.
- `apps/api/src/fx.ts`:
  - exact conversion: bigint minor units, rates scaled to 10^12, half-up rounding;
  - `loadRates` treats rates older than 7 days as stale;
  - `fetchOpenErApi`: 10 s limit, strict answer checks; only "USD" is sent.
- `apps/api/src/fx-home.ts`: a converter into the business's home currency.
- `jobs.ts`: `fx_refresh` handler (`makeFxRefresh`, fetcher injectable for tests).
- `GET /dashboard/outstanding` returns `converted`: total and buckets in home minor units, the rates' date, the source, `not_converted`. Each bucket is converted on its own, and the total is their sum.
- `GET /dashboard/overview` returns `received_converted` (per day). Without usable rates both return `available: false` and a reason.
- Nothing else is converted: invoices, balances, reminders, priority and imports stay in their own currency.

**Design (D56, D58)**
- `index.css`: colour set F in light and dark, with sidebar tokens. Text contrast was chosen for WCAG AA; the automated check doesn't measure colour contrast in jsdom.
- Logo 15B recoloured (same shape): midnight tile, gold N, light arrows; favicon and browser theme colour to match.
- `AppShell`:
  - midnight-blue sidebar, sticky full height;
  - a fold button shrinks it to icons; labels become tooltips and screen-reader names, and badges become dots;
  - the choice is remembered (`lib/nav.ts`);
  - Team, Audit log and Health leave the main menu.

**Dashboard (CHG-20)**
- "Outstanding (in INR) ≈ ₹…", with each currency's own amount as chips under it.
- Overdue, Received and the age rings in the home currency, with a line under the key figures giving the rates' date, "for an overview only" and the credit "Rates by Exchange Rate API".
- The currency switch is gone. It comes back only as a fallback when rates are missing or stale, with a note saying why.

**Settings area (D59)**
- `/settings/:section` with sections: Business, Reminder rules, Sending, Appearance (theme, folded menu), Team, Audit log, Integrations (what is coming), and NoChase health (staff only).
- `/settings`, `/audit`, `/team` and `/ops` redirect, keeping filters such as `?customer=`.

## Tests
- API `test/m8.test.ts`: 8/8. Covers maths including JPY, KWD, negatives and amounts beyond safe integers; INR + USD + EUR + KWD totals; no or stale rates; the rates job run twice and a bad answer; read-only rates for users.
- Web: 26/26, including the Settings sections in the accessibility checks and the sidebar fold test (M8-T08).
- Checked in the browser, locally, against the test project with a synthetic user and today's real rates:
  - converted figures, chips, rates line and credit;
  - the sidebar stays fixed while scrolling and folds to icons;
  - Settings sections;
  - dark theme;
  - no console errors.

## Deviations and choices to confirm (D61)
1. Converted figures use the latest rates for every day of the money-coming-in chart, not each day's own rate (simpler; marked "for an overview only").
2. Rates older than 7 days aren't used.
3. Lateness shades now run gold → red (they used to be shades of coral).
4. The logo keeps its shape; only its colours changed to set F.
5. "Needs you today" keeps a soft gold panel; urgent counts stay red.

## Remaining
- Migration 2400 and the new function aren't on demo yet: the M8 audit first, then the rollout. After deploying, queue one rates job (`select private.enqueue_fx_refresh()`) so the dashboard has rates straight away.
- M9 (create invoices), M10 (Composio mail), M11 (accounting sync) follow, each after its gate.
