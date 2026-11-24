# UI redesign v7: implementation report

## What this is
This is a UI step between Milestone 4 and Milestone 5, asked for by Nasreen on 2026-11-24. It brings the approved **design v7** into the app and adds the data the new dashboard needs. It isn't a PRD milestone: it changes how existing features look and adds two **read-only** API routes. No sending, approval or database schema changes are involved.

- **Branch:** `design-v2-and-provider-access`
- **Audit:** `validation-report.md` (Prompt 2)

## Approvals (Nasreen, 2026-11-24)
- **Design v7:** approved, built on v4.
  - The "money received" chart is drawn as a wave.
  - The logo is idea **15B** (orange N with black fast-forward arrows, off-white in dark mode).
- **Changes made on Nasreen's feedback:**
  - **Light and dark:** light theme by default, with a light/dark switch.
  - **Orange:** softer, and used less.
  - **Day range:** a 7–90 day slider plus a hover line on the money chart.
  - **Sidebar numbers:** shown beside Invoices, Priority and Approvals, but not beside Dashboard.
  - **Payments:** an "Update" tag on Import payments when payment data is stale.
  - **Imports:** they are only in a highlighted **Import** section at the end of the sidebar. Each page imports one kind (invoices or payments), with no switching. The preview has "Cancel: nothing is saved".
  - **No repeated features:** the dashboard import buttons, the dashboard greeting box and the Invoices page "Import CSV" button were removed.
  - **Header:** it shows "Good morning/afternoon/evening" (no names), then business · role · today's date.
  - **"Where the invoices stand":** clicking a status lists the invoices in it.
  - **"Needs you today":** the list expands in place ("and N more" / "Show fewer"), with "Show all invoices" leading to the Invoices page.

## Built
| Area | Files |
|---|---|
| Theme tokens, light and dark (WCAG AA checked) | `apps/web/src/index.css`, `src/lib/theme.ts`, `public/theme-init.js`, `index.html` |
| Logo and favicon | `src/components/Logo.tsx`, `public/favicon.svg` |
| App shell: greeting, theme switch, sidebar counts, Import section | `src/components/AppShell.tsx` |
| Charts: donut, rings, sparkline, share ring, wave | `src/components/charts.tsx` |
| Dashboard | `src/pages/Dashboard.tsx` |
| Import pages, one kind each | `src/pages/Import.tsx`, `src/App.tsx` |
| `GET /dashboard/overview`: status counts and lists, average days late, money received per day | `apps/api/src/routes-dash.ts` |
| `GET /nav-counts`: invoices, ready clients, drafts, payment freshness | `apps/api/src/routes-dash.ts` |
| Tests | `apps/api/test/dash.test.ts`, `apps/web/src/pages/a11y.test.tsx` |
| Local preview with synthetic data (no sign-in, not in the build) | `apps/web/.preview/`, `.claude/launch.json` (`web-preview`) |

## Rules kept
- **Money:** bigint minor units in each currency. Nothing is converted or added across currencies; the money chart and the rings show one currency at a time.
- **"Money received":** payments minus reversals (bounced payments); credit notes aren't money received.
- **Today:** "today" comes from the business's time zone, and so do the header greeting and date.
- **Tenant isolation and roles:** both new routes are read-only, scoped to the caller's business, and open to admin, member and viewer. Viewers don't see the Import section.

## Not done
- **Dashboard cards** from the earlier approved mockup (PRD §8.1) aren't shown, because their data doesn't exist yet: **Paid after reminder**, **Reminders this week** and **Client replies** come with Milestones 5 and 6. See the validation report, open decision D39.
