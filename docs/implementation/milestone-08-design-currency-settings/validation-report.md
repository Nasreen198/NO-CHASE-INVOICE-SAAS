# Milestone Validation Report

## Milestone
Milestone 8: design, currency conversion and Settings (branch `milestone-08-design-currency-settings`). Scope: `milestone.md`, decisions D56–D59, change CHG-20, plus Nasreen's on-screen requests of 2026-11-29.

## Date
2026-11-29

## Auditor
Claude (Prompt 2), with two independent reviewers (API/database and website) who read the diff without the builder's conclusions.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No P0 or P1 issues.
- Both P2s (contrast) and the other P2 (rates job not on the staff health screen) are fixed and tested.
- Remaining items are non-blocking and listed below.
- The milestone isn't live yet: migrations 2400 and 2500 are on the **test** project only.

## Requirements Coverage
| ID | Requirement | Where | Test | Status |
|---|---|---|---|---|
| REQ-UI-010 | Colour set F, light and dark, AA contrast | `index.css`, `Logo.tsx`, favicon | Contrast computed for every token pair (below); a11y checks; screens | **PASS** (after V8-W1, V8-W2) |
| REQ-UI-011 | Sidebar fixed, foldable, remembered; on phones too (Nasreen's change) | `AppShell.tsx`, `lib/nav.ts` | M8-T08; browser test at 375 and 1440; manual phone checks | **PASS** |
| REQ-FX-001 | Daily rates in `fx_rates`, written only by the job | migrations 2400, 2500; `fx.ts`; `jobs.ts` | M8-T05, T06; audit tests (answers, queue, write protection) | **PASS** |
| REQ-FX-002 | Dashboard converted into the home currency, per-currency amounts, no switch | `routes-m2.ts`, `routes-dash.ts`, `fx-home.ts`, `Dashboard.tsx` | M8-T01, T02, T07, T10 | **PASS** |
| REQ-FX-003 | Fallback without usable rates; nothing else converted | same | M8-T03, T04, T10; `home_not_listed` test | **PASS** |
| REQ-SET-001 | Settings area with sections; old links work | `Settings.tsx`, `App.tsx` | M8-T09 (a11y on each section); redirects checked | **PASS** |
| (on-screen) | Account card (name and email), Profile name, greeting with first name, Light/Dark in the menu, bolder titles, aligned boxes | `AppShell.tsx`, `Settings.tsx`, `ui.tsx`, `Dashboard.tsx` | manual checks; web tests; browser test | **PASS**; to record as D62 |

**6 of 6 planned requirements verified, plus the on-screen additions.**

## Functional Testing
- **API (test project, synthetic data):**
  - `m8.test.ts` 8/8;
  - `m8-audit.test.ts` 13/13;
  - covers exact maths (JPY, KWD, negatives, amounts beyond safe integers), INR + USD + EUR + KWD totals, no, stale and exactly-7-day rates, home currency missing, the rates job run twice and with a bad answer, the source's answers (error, wrong base, no date, too few currencies, oversized, not JSON), the nightly queue (one rates job plus one daily job per business), the staff-only rates line, and write protection for the browser role and the API's own login.
- **Website:** 28/28. Includes the Settings sections, the sidebar fold, converted and stale-rates dashboard states, and accessibility checks (axe) on Dashboard and Settings.
- **Browser (Edge, S1–S4)** at 1440 and 375 px: 2/2 on the last clean run.
- **Manual checks**, locally against the test project with a synthetic user and real rates:
  - converted figures, chips, rates line and credit;
  - the fold and the phone menu, which slides over the page and folds on a link, Esc or a tap outside, with the page behind inert;
  - the theme switch in the menu;
  - the account card;
  - Profile name and greeting;
  - dark theme;
  - no console errors.

## Implementation Testing
- Type checks clean (API, web); `deno check` clean; web production build clean.
- The rates job uses the worker's timed query helper (V8-A8).
- Every exchange-rate figure is display-only: nothing outside the two dashboard routes reads `fx_rates`.

## Integration Testing
- **ExchangeRate-API open access** (new, D57): called once to load real rates on the **test** project (166 currencies, dated 2026-11-28). Only "USD" is sent.
- In the tests, the fetch is stubbed. Answers it refuses: errors, a wrong base, a missing date, fewer than 100 currencies, more than 1 MB, or anything that isn't JSON.
- **Supabase Auth:** Profile saves the person's own `user_metadata.full_name` with their own token. The API never reads it, so it can't affect roles.
- `integration.md` updated with the rates source.

## Regression Testing
| Check | Result |
|---|---|
| API, every file run on its own | **458/459** across 21 files (20 files all pass). The one failure is M2's speed test, "1,000 invoices imported within 10 s": 10.4 s and 18.5 s from this PC (each query travels to the test database in Ireland); the same file passed 45/45 earlier today. Known environment issue V2-01; M8 doesn't touch imports. Two test faults were found and fixed during the run: M7's dates used the database clock (UTC) instead of the business's time zone (off by one day after midnight in India), and an audit test called the staff-only function as a non-staff login |
| Web | 28/28 |
| Browser S1–S4 (1440 and 375) | 2/2 |
| Python reference checks | 272/272 (17 + 19 + 52 + 50 + 74 + 60) |
| Deno check, web build | Clean |

## Database Validation
- **`public.fx_rates`:** shared reference data, no `business_id`, like `public.currencies`. RLS is on: `select` for `authenticated` and `api_user`, no writes for either. Tested.
- **`private.fx_save`:** security definer, `search_path = ''`, only `nochase_api` may call it. Validates codes, numbers (type checked before the number is read, V8-A9), day range and source. Upsert, so repeats change nothing; keeps 30 days.
- **`private.fx_status`:** staff only (checked inside the function as well as in the route).
- **`private.enqueue_daily_jobs`:** adds one rates job; daily jobs unchanged (tested).

## Migration Validation
- New files only: `20261128002400_m8_fx_rates.sql` and `20261129002500_m8_audit_fixes.sql`. Both applied to **test**.
- Demo will differ by these two until the rollout (expected).

## Security Review
**Checked:**
- tenant isolation of the new routes (business from the signed-in user only);
- write protection of `fx_rates` and the new functions;
- SQL in the migration (no dynamic SQL);
- the provider answer: size, shape, numbers, codes;
- names shown as escaped text (no `dangerouslySetInnerHTML`);
- Profile can only change the person's own metadata;
- redirects keep only the query string;
- no secrets in code, logs or the bundle.

**Not checked:** a penetration test; the provider's TLS chain beyond the platform default.

## Performance Review
- Each dashboard request adds two small indexed queries for the rates (~160 rows).
- Web bundle: 689 kB (194 kB gzip), about the same as M7.

## Responsive Validation
- No sideways scrolling at **375, 768, 1280, 1440 and 1920 px** on every main page and every Settings section (measured in the browser).
- Fixes made along the way:
  - grids could stretch;
  - long status labels;
  - the days slider;
  - the Settings section bar.
- The sidebar stays in place while scrolling (measured `top = 10px` after scrolling).

## UI/UX Comparison
- Matches D56 (colour set F) and D58 (sidebar).
- Changes from `milestone.md`, all Nasreen's on-screen requests:
  - phones get the folded side menu instead of the top menu;
  - Light/Dark lives in the side menu;
  - the account card shows name and email;
  - Profile name and greeting;
  - bolder titles.
- Recorded for confirmation as D62.

**Contrast, light theme:**
- side text 8.65:1, side gold 9.52:1, gold text on white 6.46:1, dim text 5.75:1;
- rank number on the 90+ dot now 6.5:1 (was 3.21:1, V8-W1);
- sidebar focus ring now 9.5:1 (was 2.47:1, V8-W2).

**Dark theme:** all text 5.1:1 or higher.

## Forecasted Testing
- **Rates source down for days:** the dashboard falls back to per-currency figures with a note, and the staff health screen shows failed runs (V8-A1).
- **Source returns a thin answer:** refused, so yesterday's rates stay (V8-A2).
- **Home currency without a rate:** fallback with a reason (V8-A3).
- **A business behind UTC:** rates dated "tomorrow" are accepted, up to one day ahead.
- **Long or non-Latin names, very long amounts at 375 px:** checked.

## Code Quality Review
- Leftover "coral" comments fixed.
- The unused `NavItem.ready` flag is kept (harmless).
- No TODOs or debug code added.

## Documentation Review
Updated: `milestone.md` (phone menu, Profile), `implementation-report.md`, `test.md`, `integration.md`, `decisions.md` (D61, D62), this report.

## Unauthorized Assumptions
To confirm as **D61** (choices made while building):
1. The money-coming-in chart uses the latest day's rates for every day.
2. Rates older than 7 days aren't used.
3. Lateness shades run gold → red.
4. The logo keeps its shape; only its colours changed.
5. "Needs you today" uses a gold panel.

To confirm as **D62** (Nasreen's on-screen requests, to be confirmed by Razeen per CLAUDE.md):
1. Phones get the folded side menu.
2. Light/Dark moves into the side menu.
3. The account card shows name and email.
4. An optional Profile name, used in the greeting.
5. Bolder titles with a gold marker.

## Issues Identified
| ID | Sev | Issue | Status |
|---|---|---|---|
| V8-W1 | P2 | 90+ days rank number 3.21:1 in light theme | **Fixed:** own token, 6.5:1 |
| V8-W2 | P2 | Focus ring 2.47:1 on the sidebar | **Fixed:** gold ring on the sidebar, 9.5:1 |
| V8-A1 | P2 | Rates-job failures invisible to staff | **Fixed:** `fx_status`, a line on the health screen; tests |
| V8-A2 | P3 | A thin "success" answer could replace good rates | **Fixed:** fewer than 100 currencies refused; test |
| V8-A3 | P3 | Home currency missing from the rates gave no reason | **Fixed:** `home_not_listed`; dashboard note; test |
| V8-W3 | P3 | Page behind the phone menu reachable and scrollable | **Fixed:** inert and no scroll while open |
| V8-W4 | P3 | Received in an unconverted currency dropped silently | **Fixed:** named in the note |
| V8-W5 | P3 | "≈ 0.00" when nothing could be converted | **Fixed:** fallback |
| V8-W6 | P3 | Received label and amounts could disagree | **Fixed:** one source |
| V8-W7 | P3 | Folded badge dots told apart by colour only | **Fixed:** a dot only when something waits |
| V8-A4 | P3 | Test gaps | **Fixed:** `m8-audit.test.ts`; two dashboard tests |
| V8-W8..W15 | P4 | Shared form state between sections; older Safari; menu not folding on the current page; `100vh` on phones; popup role; Appearance note; old audit links; comments | **Fixed** |
| V8-A7..A9 | P4 | No size cap on the answer; statement limit; fx_save error message | **Fixed** |
| V8-A5 | P4 | A home-currency-only business sees "rates out of date" instead of nothing | **Open:** harmless (nothing to convert; the note only shows with two or more currencies) |
| V8-A6 | P4 | Converted buckets can differ by a few minor units from converting each total | **Open:** by design; marked ≈ |
| V8-A10 | P4 | Two small rate queries per dashboard load | **Open:** acceptable |
| V8-W16 | P4 | The `.grid` base rule: a centred child wider than its track overflows both sides | **Open:** not seen; watch on very narrow screens |
| V8-W18 | P4 | No automated test for Profile save or the phone overlay | **Open:** checked by hand |
| V2-01 | P4 | 1,000-row import timing over 10 s from this PC (remote database) | **Known; environment** |

## Issues Fixed
V8-W1 to W15, V8-A1 to A4 and A7 to A9, plus the responsive fixes found while building (Settings bar, client page labels, grids, slider).

## Remaining Issues
V8-A5, A6, A10, W16, W18 (P4) and V2-01 (known). D61 and D62 to confirm. None blocks M9.

## Risk Assessment
- **Low.** Conversion is display-only.
- The new outside service is optional: the dashboard works without it.
- The main risk is the rates source changing; it is now visible to staff.

## Requirement Traceability Status
`test.md` updated (M8-T01..T13 with results); REQ-UI-010/011, REQ-FX-001..003, REQ-SET-001 → code → tests → this report.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No P0 or P1; all P2 fixed.
- Remaining items are P4.
- D61 and D62 to confirm.
- Not live until the rollout.

## Permission to Proceed
**YES**, with the documented non-blocking issues, after the rollout:
1. Apply migrations 2400 and 2500 to demo.
2. Nasreen deploys the function (test, then demo).
3. Queue one rates job on demo (`select private.enqueue_fx_refresh()`) and check the dashboard shows converted totals.
4. Merge to `main`.

## Rollout (2026-11-29)
Milestone 8 is live.
1. **Backup of demo** before any change: 333 rows; restore check PASS (39 links).
2. **Migrations 2400 and 2500 applied to demo.** Demo and test have identical migrations and policy counts.
3. **Function deployed by Nasreen:** test, then demo. On test, a queued rates job was run by the deployed server itself (166 currencies, 2026-11-29).
4. **Rates loaded on demo** the same way (166 currencies). Read-only check: all 8 currencies of the demo business (AUD, EUR, GBP, INR, JPY, KWD, SGD, USD) have a rate; home currency USD. Health 200; dashboard routes need sign-in (401).
5. **Merged to `main`** (ab34584). Cloudflare Pages served the new build about a minute later.

D61 and D62 approved by Nasreen (2026-11-29); D62 still to be confirmed by Razeen. M9 to plan next.
