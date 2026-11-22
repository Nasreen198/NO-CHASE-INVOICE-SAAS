# Milestone 1: Foundations (validation-report.md)

- **Validated:** 2026-11-22, against the cloud test project `nochase-test` (West EU, Ireland) and a local preview of the web app
- **Green Gate verdict:** 🟡 **PASS WITH NON-BLOCKING ISSUES** for the code. **The Render deploy step is BLOCKED** (no account yet), so Milestone 1 is not fully closed and the branch is not merged to `main`.

## Acceptance criteria
| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | A new user creates a business and becomes its Admin (FR-01 AC1) | ✅ PASS | M1-T01 (API + UI) |
| 2 | A Viewer gets 403 on import, draft, approve and send (FR-01 AC2) | ✅ PASS | M1-T02 |
| 3 | User A reads 0 rows of business B through every table and view; API returns 404 (FR-01 AC3, REQ-SEC-001) | ✅ PASS | M1-T03, T04, T05 |
| 4 | Settings audited before/after; Member gets 403; kill switch default off (FR-22) | ✅ PASS | M1-T06, T07, T08, FR-22 AC1 test |
| 5 | Login page wakes the backend; shell matches the approved design at 1440 px and 375 px with no sideways scroll | ✅ PASS | M1-T10, T12 (screenshots in session) |
| 6 | pg-boss runs a no-op job through the session pooler (REQ-OPS-003) | ✅ PASS | M1-T11 (cloud session pooler) |

## Exit criteria
| Check | Result |
|---|---|
| All critical tests PASS, none FAIL or BLOCKED | ✅ 14/14 M1 tests PASS (T13 with a contrast issue) |
| Regression: Python checks | ✅ 50/50, 74/74, 60/60 (mermaid checks skipped without MMDC), 52/52, 17/17 |
| Type-check and build | ✅ both apps |
| Traceability updated | ✅ FR-01, FR-22 and REQ rows |
| Implementation report written; docs match the build | ✅ |
| Deploy to Render | 🔴 **BLOCKED** (account) |

## Post-milestone review
- **Planned vs built:** as planned except the deviations listed in the implementation report (cloud test project instead of Docker, Ireland region, `current_user_id()` helper, two extra settings columns, no deploy yet).
- **Security:** two real defects were found by the tests and fixed (policy recursion; browser write privileges). Tenant isolation verified through all tables and the view. Tokens verified against JWKS; forged and tampered tokens rejected.
- **Data integrity:** constraints in place; balance view verified (100000 − 40000 = 60000).
- **Errors and logs:** errors use one shape; API logs are structured JSON.
- **Regressions:** none; earlier checks unchanged.
- **Risk for later milestones:** every new view must be `security_invoker` and every new table needs explicit SELECT grants and policies (pattern documented in the migration). Cloud latency during local development makes screens feel slow (1–3 s); expected to drop sharply once the API runs in the EU.

## Follow-up fixes (2026-11-22, same day)
- **Colour contrast (I-1-03):** resolved with your approval; all text colour pairs now meet WCAG AA.
- **API crash on dropped idle connection (I-1-08):** fixed, with a regression test.
- **Network error message:** now plain language.
