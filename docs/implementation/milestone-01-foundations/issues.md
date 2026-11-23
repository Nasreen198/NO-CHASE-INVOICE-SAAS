# Milestone 1: Foundations (issues.md)

Updated 2026-11-22 after implementation and validation.

| ID | Type | Item | Severity | Status |
|---|---|---|---|---|
| I-1-01 | Blocked | Render deploy (static site + web service) not done: no Render account yet. Needed to close Milestone 1 | High | Blocked on you |
| I-1-02 | Decision | D5 (pg-boss) and D9 (region: now West EU, Ireland) are provisional until Razeen confirms | Medium | Waiting for Razeen |
| I-1-03 | Accessibility | Contrast below WCAG AA 4.5:1 for small text: dim `#5d5d66` on panels (2.8:1); white small text on orange `#ff4d1a` (3.3:1, e.g. the "Overdue" label); pale `#ffe3d8` on the orange card (2.7:1). Proposed minimal fix: dim → `#82828b` (4.8:1); small text on orange → near-black `#111111` (5.7:1); the large "0" stays white (large text needs 3:1). Changes the approved mockup slightly | Medium | **Resolved 2026-11-22** (your decision: fix applied in the app and the mockup; all pairs now ≥ 4.5:1, large white number 3.3:1 ≥ 3:1) |
| I-1-04 | Performance (dev only) | 1–3 s per request when running the API on this PC against the EU database (several round trips per request from India). Not representative of the deployed setup; measure again after the Render deploy. Possible later optimisation: fewer round trips per request | Low | Monitor |
| I-1-05 | Security hardening | `DATABASE_CA_CERT` not set yet: connections are encrypted but the server certificate is not verified. Add Supabase's CA certificate (Database settings → SSL) to Render's environment at deploy time | Medium | Do at deploy |
| I-1-06 | Product (from FR-01) | Inviting users by email is not possible on the free plan's built-in email (D14): demo users are added in the Supabase dashboard; extra roles are added directly in the database for now | Low | Accepted (D14) |
| I-1-08 | Bug (fixed) | API process crashed when the cloud pooler reset an idle database connection (ECONNRESET, unhandled pool error). Fixed: pool error handler, keep-alive, 30 s idle timeout; regression test `test/db.test.ts` | High | **Fixed 2026-11-22** |
| I-1-07 | Housekeeping | Supabase CLI v3 is available (installed v2.122); upgrade later | Low | Later |

## Independent audit findings (2026-11-23, Prompt 2)

| ID | Sev | Item | Status |
|---|---|---|---|
| V1-01 | P1 | Rows in one business could reference another business's invoices/customers/reminders; trigger failed open; view join missed business_id | **Fixed** (migration 0400: composite foreign keys, fail-closed trigger, view join, response check) + 9 tests |
| V1-02 | P1 | `/invoices/:id` used a 2nd pool connection inside a transaction, so the pool could deadlock | **Fixed** (lookup in-transaction via `private.invoice_business`; connection and statement timeouts) + test (8 parallel on pool 2) |
| V1-03 | P1 | Render build: `NODE_ENV=production` made `npm ci` skip TypeScript, so the API never built | **Fixed and verified live 2026-11-23** (`npm ci --include=dev`; API answers on Render) |
| V1-04 | P2 | Rate limits never applied; no proxy trust | **Fixed** (plugin awaited before routes, global 300/min, 10/min sign-up, 5/min jobs, trustProxy on Render) + tests |
| V1-05 | P2 | API connects as the database owner (bypasses RLS outside `withUser`) | **Fixed 2026-11-23 (D17)**: restricted `nochase_api` login, verified by tests and live |
| V1-06 | P2 | Currency/exponent not enforced | **Fixed 2026-11-23:** ISO 4217 table (migration 0700) enforces invoice currency + exponent, payment and home currency; 12 tests |
| V1-07 | P3 | Error shapes and 500s for client errors | **Fixed** + tests |
| V1-08 | P3 | Missing indexes | **Fixed** (migration 0400) |
| V1-09 | P3 | Inviting users / roles (FR-01) not implemented | **Scheduled for Milestone 6 (D18)** |
| V1-10 | P3 | No CI | **Fixed** (`.github/workflows/ci.yml`) |
| V1-11 | P3 | Audit trail erasable; imprecise before/after | **Fixed** (restrict on delete; `for update`; changed fields only) + tests |
| V1-12 | P3 | Web dead ends (stuck loading, no sign-out on error, no reload on user switch, empty number became 0, raw validator text, "Step 1 of 4", free-text time zone) | **Fixed** |
| V1-13 | P3 | Field borders 1.2:1, focus ring removed, colour-only "not available", heading jump, loading role | **Fixed** (borders 3:1, ring, "Soon" label, h2, role=status). Playwright axe: P4 open |
| V1-14 | P3 | JWT: no algorithm allowlist, tolerance or anonymous rejection; no expired-token test; outage gave 401 | **Fixed** + 7 tests |
| V1-15 | P3 | About 6 round trips per request | **Improved** (role + claims + timeout in one statement) |
| V1-16 | P4 | Browser role MAINTAIN; default function EXECUTE | **Fixed** + test |
| V1-17 | P4 | Members/Viewers can view settings read-only (AC3 says 403) | **Accepted (D19)**: read-only by decision |
| V1-18 | P4 | Email format, type coercion | **Fixed** (format: email; coercion off) |
| V1-19 | P4 | Unbounded job list; jobs could block start-up; shutdown; LAN listening; no API headers | **Fixed** |
| V1-20 | P4 | Build silently fell back to localhost / fake key | **Fixed** (build refuses; also refuses a secret key) |
| V1-21 | P4 | Docs said not merged/deployed | **Fixed** (docs updated) |
| R-01 | P3 | Phone header cramped; checkbox under 24 px | **Fixed** (runtime check) |
| R-02 | P4 | Settings very wide at 1920 px (no design above 1440) | Open |
| R-03 | P4 | No Content-Security-Policy on the web app | Open |

## Re-audit findings (2026-11-23)
| ID | Sev | Item | Status |
|---|---|---|---|
| V1R-01 | P2 | Rate limit bypass via fake X-Forwarded-For | **Fixed and verified live** (cf-connecting-ip key) + test |
| V1R-02 | P2 | Invoice currency changeable after payments | **Fixed** (migration 0500 trigger) + test |
| V1R-03 | P3 | Key-server HTTP error caused sign-out | **Fixed** (503) + tests |
| V1R-04 | P4 | New functions executable by browser roles by default | **Fixed** (global default revoke) + test |
| V1R-05 | P4 | /jobs/noop 500 while jobs start | **Fixed** (503) + test |
| V1R-06 | P4 | Non-canonical time zone stored | **Fixed** + database check + tests |
