# Milestone Validation Report

## Milestone
**Milestone 1: Foundations.** A deployed, secure skeleton: login, businesses and roles, the full schema with row-level security and safe views, settings with the kill switch, the design system and the health warm-up. Audited with Prompt 2 (`docs/prompts/02-nochase-milestone-audit-prompt.md`).

## Date
2026-11-23

## Auditor
- **Code, security and requirements review:** an independent reviewer agent. It was given the code and requirements but not the builder's conclusions, and made no changes (findings V1-01 to V1-21).
- **Runtime, deploy and screen checks, fixes and this report:** Claude (AI pair) with Nasreen Banu A.
- **Approver:** Razeen Shaheed.

## Executive Result
**🔴 MILESTONE FAILED: DO NOT PROCEED** (for now), with only two items left:
1. **One decision is needed (D17 / V1-05):** how the API logs in to the database. This decides how every Milestone 2 write route is built.
2. **One live sign-in by Nasreen** with a demo user, to confirm the full sign-in flow on the deployed site.

**The live deploy is now verified (V1-03 fixed, 2026-11-23).** After the fixes were merged, Render rebuilt the API, and it answered within about 60 seconds. The live website shows "Server ready". Anonymous live checks pass: 401 with the agreed error shape, CORS allows only the real site, clean 404s, rate-limit headers, and API security headers.

Everything else that needed no decision is fixed and tested: the cross-business database links (P1), the pool deadlock (P1) and the broken rate limits (P2) among them. Once the redeploy answers and V1-05 is decided, a short re-audit is expected to reach 🟡.

## Requirements Coverage
| Requirement | Implementation | Test | Status | Evidence |
|---|---|---|---|---|
| FR-01 AC1: new user creates a business and becomes Admin | `app.ts` POST /businesses; `Onboarding.tsx`; membership policy (migration 0200) | M1-T01 | PASS | API suite 75/75; UI sign-in and onboarding on local preview |
| FR-01 AC2: Viewer gets 403 on import/draft/approve/send | Route role guard; RLS role checks | M1-T02 | PASS | 403 ×4; reviewer probe: a Viewer's insert is rejected by RLS |
| FR-01 AC3: A cannot read or touch B's data; foreign ID gives 404 | RLS; composite foreign keys (migration 0400); `/invoices/:id` | M1-T03..T05, `m1-audit` V1-01 tests | PASS (after fix) | Reads: 0 foreign rows in all tables and the view. Writes: 9 cross-business link attempts refused by the database. 404 plus security event |
| FR-01: invite users, assign roles; edge cases (two businesses, last Admin) | Not built (demo users are created in the dashboard, D14) | — | NOT IMPLEMENTED | Needs a decision on when (V1-09) |
| FR-22 AC1: settings changes audited before/after | PATCH /settings, `audit.ts` | FR-22 test, V1-11 tests | PASS | Only changed fields recorded, using stored values; saves with no change write nothing |
| FR-22 AC2: kill switch off → 0 sends | Column default `false` | M1-T08 | PASS (default) / BLOCKED (sending is built in M5) | Default verified |
| FR-22 AC3: Member gets 403 on settings | `requireRole(['admin'])` on PATCH | M1-T07 | PARTIAL | Changes give 403; Members and Viewers can *view* settings read-only. Needs a decision (V1-17) |
| FR-22 ranges (grace 0–14, gap 3–30, freshness 1–7) | Schema plus database checks | M1-T06 | PASS | 400 with field message; nothing saved |
| NFR-SEC | `auth.ts`, rate limits, validation, headers | M1-T09, auth.test.ts, V1-04/07 tests | PASS (after fixes) | Token rules (expired, anonymous, other role, HS256, key-server outage → 503); 429 on limits; strict input |
| NFR-AUTHZ | `requireRole` plus RLS `my_role()` | M1-T02/T07 | PASS | Probes and tests |
| NFR-TENANT | business_id, RLS, composite foreign keys, `security_invoker` view | M1-T03/T04, V1-01 tests | PASS (after fix) | See FR-01 AC3 |
| REQ-SEC-001: views `security_invoker`; RLS through views | `invoice_balances` | M1-T04 | PASS | Catalog check; view join now also checks business_id |
| REQ-OPS-001: `/health`, warm-up, loading states | `/health` (no database, no rate limit), `Login.tsx` | M1-T10 | PASS (live) | Live `/health` 200; live login page shows "Server ready" (2026-11-23) |
| REQ-OPS-003: session pooler, pg-boss | `jobs.ts`, `db.ts` | M1-T11 | PASS | Job completes once with two workers running |
| REQ-UI-001: tokens in Tailwind / shadcn | `index.css` @theme, `ui.tsx` | — | PARTIAL | Tokens match; hand-written primitives instead of shadcn/ui CLI (needs approval, see assumptions) |
| REQ-UI-002: text labels; no sideways scroll at 375 px | Pills, "Soon" labels, layouts | M1-T12/T13 | PASS | Five viewport widths checked; status never shown by colour alone |
| Milestone scope: CI | `.github/workflows/ci.yml` | — | PASS (after fix) | Reproduces Render's install and build; runs tests that need no database secrets |
| Milestone scope: deploy to Render | `render.yaml` | — | PASS (anonymous checks) / sign-in pending | API and website live; signed-in live flow needs Nasreen's demo login |

**Summary:** 15 of 18 PASS (5 of them after fixes), 2 PARTIAL (pending decisions D19 and the shadcn/dependency approval D21), 1 NOT IMPLEMENTED (pending decision D18). The live sign-in check is still to do.

## Functional Testing
- **API:** 75/75 tests (47 original, 20 audit regressions, 7 token rules, 1 pool robustness), run against the test project.
- **Web:** 5/5, including axe-core on login, onboarding, dashboard and settings.
- **Runtime on the local preview:** sign in, create a business, save settings, the network-error message, sign out on phone.
- **Negative paths covered:** invalid JSON; unknown route; malformed ID; blank name; string numbers; bad email; unknown currency (`ZZZ`) and non-money currency (`XAU`); foreign IDs; forged, tampered, expired and anonymous tokens; rate-limit overflow; 8 parallel unknown-invoice lookups on a pool of 2.

## Implementation Testing
- **Fixed:**
  - a pool deadlock caused by a second connection inside a transaction (V1-02)
  - rate-limit plugin registered after routes (V1-04)
  - no proxy trust (V1-04)
  - 500s for client errors (V1-07)
  - an imprecise and racy audit "before" (V1-11)
  - an unbounded job list (V1-19)
  - the job queue able to block start-up (V1-19)
  - shutdown with no time limit (V1-19)
  - the dev server listening on the whole local network (V1-19)
  - silent localhost fallback in production builds, now refused, as is a secret key (V1-20)
- **Improved:** one fewer database round trip per request (V1-15). Further reduction is possible later.

## Integration Testing
- **Supabase Auth:** JWKS (ES256), issuer, audience, algorithms allowlist, clock tolerance; a key-server outage is reported as 503.
- **Supabase database:** through the session pooler with TLS. The server certificate is **not yet verified**, because `DATABASE_CA_CERT` isn't set (I-1-05).
- **pg-boss:** runs exactly once across workers; starts after the API is listening, with retries.
- **Render:**
  - Both services are live: the static site (security headers, SPA routing) and the API (health, CORS restricted to the site, rate limits, security headers).
  - The build fix (V1-03) is verified live.
  - The Blueprint's internal-hostname mistake was found and fixed on 2026-11-22.
- **Docs:** `integration.md` updated with the Render facts.

## Regression Testing
- **Python checks:** 50/50, 74/74, 60/60 (diagram rendering skipped without MMDC), 52/52, 17/17.
- **Type-checks and production builds:** pass.
- **Earlier screens:** re-checked after the fixes.

## Database Validation
- **Tables:** 18, all with RLS.
- **Composite foreign keys:** every cross-table reference now includes `business_id`, so the database refuses cross-business links.
- **Trigger:** the payment-currency trigger fails closed.
- **Customer responses:** their invoice list is checked.
- **Indexes:** on `business_id` and every reference.
- **Audit trail:** survives business deletion (`on delete restrict`).
- **Browser roles:** no write, MAINTAIN or default function privileges.
- **Projects:** test and demo have identical migrations (0100–0400) and 52 policies.

**Open:** the database does not yet check that an invoice's currency and exponent agree (e.g. JPY with exponent 2). That moves to Milestone 2 (import), as its first task (V1-06).

## Migration Validation
- **Legacy data:** none (`migration.md`).
- **Schema migrations:** fixes are new files only; test first, then demo.
- **Migration 0100** was edited once before it had been applied anywhere; the first apply anywhere was after that edit, on 2026-11-22.

## Security Review
**Checked:**
- tenant isolation for reads and writes, by role (`anon`, `authenticated`, `api_user`, owner), in rolled-back transactions
- the security-definer helpers: empty `search_path`, execute privileges
- the membership takeover path
- the token rules listed above
- CORS, including unknown origins
- secrets in git, the web bundle and logs: none found; the bundle has only the publishable key
- input validation, including the dynamic column names in settings (whitelisted)
- rate limits
- security headers on the web app and the API

**Not checked:** Render logs and dashboard settings; Supabase cloud Auth settings (anonymous sign-ins, sign-up); signed-in live screens.

**Open:**
- the API connects as the database owner and switches to `api_user` per request (V1-05, decision)
- the server certificate is not verified yet (I-1-05)
- no Content-Security-Policy on the web app (P4)

This is not a claim that the system is secure; it records what was checked.

## Performance Review
- **Web bundle:** 531 KB (150 KB gzipped).
- **Local development:** 1–3 s per request from India to the EU database (I-1-04).
- **Free Render plan:** cold starts expected.
- **Indexes:** now in place for 5,000 invoices per business.

## Responsive Validation
- **Checked on dashboard and settings:** 375, 768, 1280, 1440 and 1920 px. No sideways scroll at any width.
- **Fixed:** the cramped phone header and the small checkbox, now 24 px.
- **Open:** at 1920 px the settings fields are very wide, because the design defines no layout above 1440 px (P4).

## UI/UX Comparison
- **Matches the approved mockup,** including the 2026-11-22 contrast fix.
- **Fixed:**
  - form field borders now 3:1 (`#66666f`)
  - the focus ring restored
  - "Soon" labels on unbuilt menu items
  - heading order
  - the loading indicator now announced
  - full time-zone and currency lists
  - "Step 1 of 4" removed, since steps 2–4 don't exist yet
  - sign-out offered when the account can't load
  - a revoked session returns to the login page
- **Testing tool:** the accessibility tests use axe in jsdom, not Playwright as the plan said (P4).

## Forecasted Testing
- **Covered by fixes or tests:** concurrency (pool), retry storms (rate limits), key-server outage, duplicate business creation, international time zones and currencies, revoked sessions, refresh.
- **Recorded for later:** 10× data (indexes added; measure in M2/M6); Supabase pausing after 7 days; free-tier limits.

## Code Quality Review
- No secrets, TODOs or debug code.
- `deps.db` is no longer used directly by any route.
- Dependencies added beyond the plan are listed under assumptions.

## Documentation Review
Updated:
- this report
- `issues.md`, `implementation-report.md` and `test.md`
- `requirements-traceability.md`, `integration.md`, `architecture.md`, `decisions.md` and `changelog.md`
- `README.md`

## Unauthorized Assumptions
Waiting for Nasreen or Razeen:
1. **The API database connection uses the owner login** (switching to `api_user` per request) instead of a restricted login (V1-05).
2. **Members and Viewers can view settings read-only** (V1-17).
3. **Inviting users and managing roles is not scheduled** (V1-09).
4. **Dependencies added without approval:** jose, @fastify/cors, @fastify/rate-limit, react-router-dom, lucide-react, clsx, tailwind-merge, axe-core, jsdom, tsx. Also shadcn/ui-style components were written by hand instead of using the shadcn CLI.
5. **The Inter font loads from Google Fonts,** which sends visitors' IP addresses to Google. This is relevant for the EU.
6. **`DATABASE_CA_CERT` is optional,** so the database server certificate isn't verified until it's set.

## Issues Identified
21 findings from the independent review (V1-01 to V1-21: P1 ×3, P2 ×3, P3 ×8, P4 ×7), plus 2 from runtime checks (phone header, checkbox size). Full list in `issues.md`.

## Issues Fixed
- **P1:** V1-01 (cross-business links), V1-02 (deadlock).
- **V1-03:** the build fix, reproduced in a clean install and **verified live** on 2026-11-23.
- **P2:** V1-04 (rate limits).
- **Partly fixed:**
  - V1-06: home currency checked; invoice currency → M2
  - V1-12: dead ends removed; onboarding stays one step
  - V1-13: borders, focus, labels and headings fixed; still tested in jsdom, not Playwright
  - V1-15: one fewer round trip
- **Fixed:** V1-07, V1-08, V1-10, V1-11, V1-14, V1-16, V1-18, V1-19, V1-20, V1-21, the phone header and the checkbox.

## Remaining Issues
- **Live sign-in:** one sign-in on the deployed site by Nasreen with a demo user.
- **P2 V1-05:** decision.
- **P2 V1-06:** the invoice currency table, carried into M2 as its first task.
- **P3 V1-09:** decision.
- **P4:** V1-17 (decision); the CA certificate (I-1-05); Content-Security-Policy; the 1920 px width; axe in Playwright; fonts (decision).

## Risk Assessment
- **Highest risk if the next milestone started now:** Milestone 2 adds the first write routes, and how they reach the database depends on D17.
- **Data-safety risk:** now low. The database refuses cross-business links, and imports in M2 will rely on that.
- **Security posture:** depends on V1-05. If the API keeps the owner login, one missing `withUser` in a later route would bypass RLS.

## Requirement Traceability Status
Updated in `requirements-traceability.md`: FR-01 (partial: invites), FR-22 (partial: AC3 read access), NFR rows, REQ rows. The chain PRD → requirement → milestone → code → test → evidence is complete for every M1 requirement.

## Re-audit (2026-11-23, second independent review)

A second, independent reviewer re-checked every finding against the code and by running it, without reading this report first. It also confirmed the live sign-in chain (Nasreen signed in on the live site and created her business).

**Verdicts on the first-round findings:**
- **Resolved:** V1-01, V1-02, V1-03, V1-10, V1-11, V1-12, V1-13, V1-18, V1-20; V1-07 with small gaps.
- **Partly resolved, now finished:** V1-04, V1-14, V1-16 (see V1R-01, V1R-03 and V1R-04 below), and V1-06 (the database now checks time zones and locks invoice currency once paid; the full currency table stays in Milestone 2).
- **Open, waiting for decisions:** V1-05 (D17), V1-09 (D18), V1-17 (D19).

**New findings from the re-audit, all fixed the same day:**

| ID | Sev | Finding | Fix | Verified by |
|---|---|---|---|---|
| V1R-01 | P2 | A fake `X-Forwarded-For` reset the rate limit on the live API | The limiter now uses Cloudflare's `cf-connecting-ip`, which clients can't forge, and never `X-Forwarded-For` | New test; **verified live** (remaining 299 → 298 with different fake X-Forwarded-For values) |
| V1R-02 | P2 | An invoice's currency could change after payments were recorded, mixing currencies | Trigger locks currency and exponent once payments exist (migration 0500) | New test |
| V1R-03 | P3 | A key-server HTTP error returned 401, so the web app signed the user out | Only token problems give 401; everything else gives 503 | 2 new tests |
| V1R-04 | P4 | New functions were executable by anon/authenticated by default | Global default privilege revoked (migration 0500) | New test |
| V1R-05 | P4 | `/jobs/noop` gave 500 while jobs were starting | 503 | New test |
| V1R-06 | P4 | Time zones stored as typed (`utc`) | Canonical name stored (`UTC`); the database also refuses unknown zones | 2 new tests |

**Live evidence (demo project, read-only counts):**
- 1 business, 1 Admin membership.
- Kill switch off; default settings; home currency INR.
- Audit entries: "business created" and one settings update, each by a member of that business.
- The job-queue schema exists, so the live API reached the live database.

**Tests after the re-audit fixes:**
- API 83/83 against the test project. Web 5/5.
- Type-checks and the production build pass.
- Python checks 50/50, 74/74, 60/60, 52/52, 17/17.
- Test and demo projects have identical migrations (0100–0500).

## Decisions taken (2026-11-23)
- **D17: restricted API login.** Implemented: migration 0600 adds role `nochase_api` (NOINHERIT, no RLS bypass, member of `api_user` only). The API uses it; pg-boss keeps the owner login. A start-up guard refuses an owner login in production.
  - **Tests:** 7 new D17 tests plus the full suite run through the restricted login: **API 90/90**.
  - **Live:** the demo database shows the live API connected as `nochase_api`, and the API is healthy (the guard would have stopped it otherwise).
- **D18:** team invites and roles move to Milestone 6 (added to its plan).
- **D19:** settings are read-only for Members and Viewers (FR-22 AC3 covers changes).
- **D20:** Google Fonts kept for now (risk R-20 accepted).
- **D21:** the added libraries are approved.

## Currency table and P4 fixes (2026-11-23, third pass)
- **V1-06 finished:** migration 0700 adds `public.currencies`, seeded from the official ISO 4217 List One (SIX, published 2026-09-17; `scripts/iso4217-list-one-2026-09-17.csv`). It holds 155 money currencies with exponent 0, 2 or 3; funds, 4-decimal units, metals and test codes are not included.
  - **Database rules:** invoices must use a listed currency with its official exponent (`invoices_currency_iso_fk`), and payments and a business's home currency must use a listed currency. The table is read-only for `authenticated` and `api_user`; `anon` cannot read it.
  - **One list everywhere:** the API and web lists are generated from the same file (`scripts/gen_currencies.py`). `npm run checks` fails if they or the migration's seed drift. The applied migration is never rewritten; a new ISO list needs a new migration.
  - **Tests:** 12 new database tests cover JPY/0, KWD/3 and INR/2 accepted; JPY/2, USD/0, KWD/2, ZZZ, XAU and XTS refused; a bad home currency refused; and role privileges.
  - **Existing data:** checked before applying; no row in the test or demo database broke the new rules.
- **P4 fixed:** a Content-Security-Policy and `X-Content-Type-Options` on the web app, and app content capped at 1600 px and centred.
- **Independent review** (separate agent, diff only): no P0 or P1 findings.
  - **Fixed:** the generator could rewrite the applied migration (now frozen, with a drift check); no test that signed-out visitors (`anon`) can't read the table (added); wide content was pinned left (now centred).
  - **Accepted:** `service_role` (secret key only) keeps write access to the table; the CSP names the API host, so a changed `VITE_API_URL` needs a CSP update (noted in `render.yaml`).
- **Evidence:**
  - **Tests:** API 102/102 against the test project (restricted login), web 5/5, type-checks, production build, Python checks and the currency drift check.
  - **Databases:** migration 0700 is applied to test, then demo, and the drift check shows both identical (0100–0700).
  - **Live (anonymous header checks, plus viewing Nasreen's existing session in the app's browser, no changes):**
    - the CSP and other security headers are served;
    - the dashboard and settings load with no console errors and the Inter font loads;
    - settings lists exactly 155 currencies (no XAU or HRK), with INR still selected;
    - API health is OK.

## Final Green-Gate Status
🟢 **MILESTONE VERIFIED: SAFE TO PROCEED**

**What passed (Prompt 2, section 20):**
- **Requirements:** every M1 requirement is implemented and verified or decided. FR-01 team invites are moved to M6 (D18); FR-22 AC3 passes as decided (D19).
- **Findings:** no P0, P1 or P2 open. V1-06, the last P2, is finished.
- **Tests:** API 102/102, web 5/5, Python checks, type-checks and production builds. Data integrity is confirmed: tenancy, currency and exponent, the audit trail and time zones are all enforced by the database.
- **Security:** restricted API login, RLS, unspoofable rate limits, CSP. **Responsive:** 375–1920 px, wide screens capped.
- **Docs and traceability:** match the build. No unapproved assumption is open.
- **Live:** the demo deployment is stable and verified.

**Recorded improvements (not defects; none blocks Milestone 2):**

| Item | Note |
|---|---|
| Database (RLS/tenancy) tests run from a developer machine, not in CI | They need the test project's secrets; add GitHub secrets when convenient |
| Accessibility tested in jsdom, not Playwright | Playwright planned with the end-to-end suite |
| `DATABASE_CA_CERT` not set on Render | The connection is encrypted but the server certificate is not verified (I-1-05); synthetic data only |
| Google Fonts privacy | Accepted (D20) |
| `service_role` can write the currency table | Only with the secret key, which never leaves the server |

## Permission to Proceed
🟢 **SAFE TO PROCEED TO MILESTONE 2.**
