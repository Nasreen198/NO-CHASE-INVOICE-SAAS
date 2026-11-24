# Milestone Validation Report: UI redesign v7

## Milestone
**UI redesign v7**, a step between Milestone 4 and Milestone 5.

**Goal:** bring the approved design v7 into the app, with the follow-up changes Nasreen asked for (`implementation-report.md`). Two read-only API routes feed the new dashboard and the sidebar.

## Date
2026-11-24

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent, given the code and the product rules, not the builder's conclusions.
- **Fixes, tests and this report:** Claude (AI pair) with Nasreen Banu A.

## Executive Result
**The review found no P0 or P1 problems.**
- **Tenant scoping, role checks and money rules held in every new query.**
- **4 P2 issues were found and fixed:** focus-ring contrast, a loading state that read as "Nothing owed", the bounced-payment display, and two different "overdue" counts on one page.
- **The audit's own checks found one more P2,** which already exists on `main`: sideways scrolling on the Invoices page at 375 px.
- **Every finding that needed no product decision is fixed:** 15 of the 17 (V8-01 to V8-17). The other two are left as documented risks (V8-15, V8-17).
- **Two decisions are open, and neither blocks:**
  - **D39:** bring back the PRD §8.1 cards for Milestones 5 and 6.
  - **D40:** confirm the wording and groupings.

**Tests:**
- **API:** **341/341** in the final full run on the test project; the dashboard tests pass 4/4.
- **Web:** 12/12.
- **Python reference checks:** 272/272.
- **Type-checks and production build:** pass.

## Requirements Coverage
| Requirement | Location | Test / evidence | Status |
|---|---|---|---|
| D38 design v7: light default, light/dark switch, logo 15B, softer coral | `index.css`, `theme.ts`, `theme-init.js`, `Logo.tsx`, `AppShell.tsx` | Preview: every page, both themes | PASS |
| Dashboard: key figures, needs-you list that expands, donut with its invoices, expandable priority, age rings per currency, wave with 7–90 slider | `Dashboard.tsx`, `charts.tsx` | Preview; `a11y.test.tsx`; `dash.test.ts` | PASS |
| FR-05 / REQ money: per currency, never summed or converted | `routes-dash.ts`, `Dashboard.tsx` | `dash.test.ts` ("never mixing currencies"); review | PASS |
| FR-06 statuses grouped for the donut (D40) | `STATUS_GROUP` in `routes-dash.ts` | `dash.test.ts` (overdue, on hold, paid, draft) | PASS (wording open, D40) |
| FR-08 Needs you today: only those invoices, "and N more", "Show all invoices" | `Dashboard.tsx` | Preview (11 items, expand and fold) | PASS |
| FR-11 priority summary on the dashboard | `Dashboard.tsx` (from `/priority`) | Preview | PASS |
| FR-01 AC2: viewers can't import | `AppShell.tsx` (Import section hidden), `App.tsx` (redirect) | Review; code | PASS |
| FR-02/FR-04 import: one kind per page; cancel without saving | `Import.tsx`, `App.tsx` | `a11y.test.tsx`; preview | PASS |
| Sidebar counts (Invoices = the list's "All", Priority, Approvals, Payments "Update") | `/nav-counts`, `AppShell.tsx` | `dash.test.ts` (incl. another business's draft not counted) | PASS |
| REQ-UI: status never by colour alone; WCAG AA contrast; no sideways scroll at 375 px | all of the above | Contrast scan of 10 pages × 2 themes; width scan at 5 widths | PASS (after V8-01, V8-05) |
| PRD §8.1 cards: Paid after reminder, Reminders this week, Client replies | — | — | NOT SHOWN: data arrives in Milestones 5 and 6 (**D39 open**) |

## Functional Testing
- **API (`dash.test.ts`, test project):**
  - status counts, and the invoices listed in each group
  - average days late (on-hold invoices excluded)
  - money received per day: a bounced payment is netted on its day; payments older than 90 days and another business's payments are left out
  - the sidebar counts, including that another business's draft isn't counted
  - a user with no business is refused
- **Screens, checked in the local preview with synthetic data:**
  - Needs you today: expand and fold.
  - Donut: click a group to list its invoices, then Close.
  - Priority: rows expand.
  - Currency chips and the day slider.
  - Wave chart: hover line; the new "Show the payment days as a list" table.
  - Theme switch; Import pages for each kind; Cancel on the import preview.
- **Live site:** not changed and not deployed (the branch isn't merged).

## Implementation Testing
- **Type-checks:** API and web pass.
- **Production build:** passes, 609 kB JS / 174 kB gzip.
- **Bundle scan:**
  - The preview harness (`apps/web/.preview`) isn't in the bundle.
  - No secret key is in it. The only `sb_secret_` string is the Supabase library's own key-prefix check.

## Integration Testing
- **Supabase (test project):** both new routes run as `api_user` through `withUser`.
- **No new integrations.** Resend, Twilio and OpenRouter aren't touched.

## Regression Testing
- **API full suite:**
  - First run, done while the dashboard test was being edited: **336 passed, 1 failed, 4 skipped**.
    - The failure, M4 V4-08, timed out at 30 s; `dash.test.ts` couldn't be loaded mid-edit.
    - Afterwards, M4 ran **24/24** on its own and the dashboard tests ran **4/4**.
    - The test database had no stuck sessions and no lock waits.
  - **Second full run, after all fixes: 341/341 passed** (14 files, 0 failed, 0 skipped).
- **Web:** 12/12, including the axe accessibility checks on every screen.
- **Python reference checks, all passing:**

  | Script | Result |
  |---|---|
  | cr09 | 17/17 |
  | day01 | 19/19 |
  | nochase_prd | 52/52 |
  | task02 | 50/50 |
  | task03 | 74/74 |
  | task04 | 60/60 (run with `-X utf8` on Windows) |

## Database Validation
- **No schema change and no migration.**
- **The new SQL is read-only and filters on `business_id = $1`.**
- **The id array in `/nav-counts`** comes from the server's own evaluation, and the query also filters it by business.

## Migration Validation
Not applicable: there is no migration. The test and demo projects are unchanged (0100–1200).

## Security Review
**Checked:**
- **Tenant scoping:** every new query (review, plus a test with a second business's draft and payments).
- **Roles:** `requireRole` on both routes. There are no writes. Viewers don't see the Import section, and the import routes redirect them.
- **No secrets in the bundle.**
- **CSP:** the inline theme script was moved to a file (`/theme-init.js`) because the site's policy allows only `'self'` (V8-06).
- **Preview mock data:** a made-up person (V8-17).

**Not checked:** a new penetration test. No authentication or write paths changed.

## Performance Review
- **`/nav-counts` evaluates every invoice.**
  - It's now fetched only when the section changes or the tab gets focus, and not at all on phones, where the sidebar is hidden (V8-05).
  - A dashboard visit still runs about four full evaluations (overview, needs-you, priority, nav-counts).
  - That's fine at the demo's size. At 5,000 invoices it should become one shared evaluation per request, or a cached summary. Deferred: **R-UI-1**, Milestone 6 (dashboard job).
- **`/dashboard/overview` payload:** bounded, at most 50 invoices per group and 90 days per currency.

## Responsive Validation
The width scan covered 10 pages (Dashboard, Invoices, Invoice detail, Priority, Approvals, Reminder review, Import invoices, Import payments, Settings, Sign-in) at **375, 768, 1280, 1440 and 1920 px**:
- **Result:** no sideways scrolling anywhere after V8-05.
- **Small targets:**
  - The currency chips were raised to a 28 px height.
  - Inline links and row links meet the WCAG 2.5.8 spacing exception.

## UI/UX Comparison
- **Matches the approved v7 mockup.**
- **Differences, all on Nasreen's request:**
  - plain greeting, with no names
  - the slider sits on the money chart
  - imports are only in the sidebar
  - no badge beside Dashboard
- **Differences from the earlier approved mockup (D16, PRD §8.1):** three cards that need Milestone 5 and 6 data aren't shown (**D39**).

## Forecasted Testing
- **Zero- and three-decimal currencies:** JPY and KWD are covered in the preview data and the money formatting.
- **Long names:** truncated in lists, wrapped in the key figures.
- **Empty states:**
  - no invoices; nothing outstanding in the home currency ("Nothing owed in USD")
  - no payments in the window
  - payments and reversals cancelling out on a day: the chart still draws, and the tooltip says so
- **Failures:** a failed request shows an error, never "nothing to do".

## Code Quality Review
- **Removed:** dead code (an unused `needs_you_today` count, the name helpers), a stray blank line, and an unused import.
- **Inline styles:** used only for computed colours.
- **Untyped preview harness:** `apps/web/.preview` isn't type-checked and can drift from the app. It's a dev tool only, not shipped (R-UI-2).

## Documentation Review
- **Updated:** `decisions.md` (D38 decided; D39 and D40 open) and `changelog.md` (CHG-14).
- **New:** this folder (implementation and validation reports).
- **PRD §8.1:** still describes the earlier dashboard. It will be updated once D39 is decided.

## Unauthorized Assumptions
These were made while building, and **are not treated as approved**. Nasreen to confirm (D40):
1. **Role labels:** "Admin", "Accounts team", "Viewer (read-only)".
2. **Donut groups:**
   - Overdue: overdue, broken promise, part-paid overdue.
   - On hold: hold, dispute, promise.
   - Paid: includes overpaid.
   - Draft / void.
3. **"Received":** payments minus bounced payments; credit notes excluded.
4. **"Average days late":** counts only the Overdue group.
5. **Payments tag:** shows "Update" when payment data is older than the freshness setting.

## Issues Identified
| ID | Severity | Issue | Fix | Status |
|---|---|---|---|---|
| V8-01 | P2 | Focus ring and focused field border were 2.7–2.9:1 in light mode (WCAG 1.4.11) | `accent2` for both (5.6:1) | Fixed |
| V8-02 | P2 | Overdue card said "Nothing owed" while loading, after a failure, or when only other currencies were owed | Loading / error text; "Nothing owed in USD" | Fixed |
| V8-03 | P2 | A bounced payment could hide real payments ("No payments recorded"); negative days showed as "Nothing received" | Empty state uses "any payment rows"; negative days and net days explained; card notes "after bounced payments" | Fixed, tested |
| V8-04 | P2 | "Average days late" counted on-hold invoices that the donut doesn't call Overdue | Uses the Overdue group only | Fixed, tested (on-hold case added) |
| V8-05 | P2 | Invoices page scrolled sideways at 375 px: a hidden table label escaped the scroll box; the page column could grow to content width (**on `main` too**) | `relative` scroll boxes; `minmax(0,1fr)` page column | Fixed, verified at 5 widths |
| V8-06 | P3 | `/nav-counts` ran a full evaluation on every page change, also on phones | Only on section change or tab focus; skipped below 768 px | Fixed (R-UI-1 remains) |
| V8-07 | P3 | Inline theme script blocked by the CSP, so dark mode flashed light and sign-in was always light | `/theme-init.js` plus `main.tsx`; `theme-color` follows the theme | Fixed |
| V8-08 | P3 | Wave figures were for mouse and touch only | "Show the payment days as a list" table | Fixed |
| V8-09 | P4 | `aria-live` read out the whole status list | Only the heading line is announced | Fixed |
| V8-10 | P4 | Greeting used the browser's clock, the date used the business's | Both use the business time zone | Fixed |
| V8-11 | P4 | Comment said "latest first" | Corrected (most days late first) | Fixed |
| V8-12 | P4 | Unused `needs_you_today` in `/nav-counts` | Removed; test asserts it's gone | Fixed |
| V8-13 | P4 | Currency chips under 24 px | 28 px | Fixed |
| V8-14 | P4 | Stray blank line | Removed | Fixed |
| V8-15 | P4 | `/dashboard/overview` reads invoices twice | Left as is (cheap at current sizes); see R-UI-1 | Deferred |
| V8-16 | P4 | M4 V4-08 timed out at 30 s in two runs, then passed | Free test database latency; no code change involved | Watch (R-UI-3) |
| V8-17 | P4 | Preview mock data used a real-looking name and email | Replaced with "Sam Rivera" / sam.rivera@example.com | Fixed |

## Issues Fixed
V8-01 to V8-14 and V8-17: 15 of the 17 findings.

## Remaining Issues
| Item | Notes |
|---|---|
| V8-15 | Deferred, P4 |
| V8-16 | Watch, P4 |
| D39 | Open decision, non-blocking for now |
| D40 | Open decision, non-blocking |

## Risk Assessment
| ID | Risk | When it matters |
|---|---|---|
| R-UI-1 | Several full evaluations per dashboard visit | At 5,000+ invoices. Fold into the Milestone 6 dashboard job |
| R-UI-2 | The preview harness can drift from the app | Low: it's a dev tool |
| R-UI-3 | Flaky 30 s test timeouts on the free test database | Raise the timeout for the M4 suite if it repeats |

## Requirement Traceability Status
Complete for this step:

> D38 → `implementation-report.md` → code → `dash.test.ts` / `a11y.test.tsx` / preview checks → this report.

D39 and D40 are open and recorded.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED**

Every check passed and every fixable finding is fixed. It is not 🟢 only because two decisions are still open:
- **D39:** the PRD §8.1 cards. Needed by Milestones 5 and 6, so it doesn't block merging this UI.
- **D40:** confirming the wording and groupings (the unapproved assumptions above).

Neither blocks merging or Milestone 5.

## Permission to Proceed
**YES**, with the documented non-blocking issues:
- Merge to `main` and deploy once Nasreen says go.
- Settle D39 before the Milestone 5 and 6 dashboard work.
