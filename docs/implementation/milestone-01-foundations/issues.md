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
