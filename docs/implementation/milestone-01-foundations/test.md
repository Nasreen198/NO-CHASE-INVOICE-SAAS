# Milestone 1: Foundations (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

**Run on 2026-11-22** against the cloud test project `nochase-test` (West EU, Ireland) and a local preview of the web app. API suite: 47/47 tests; web suite: 5/5.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M1-T01 | FR-01 | New user creates a business and becomes Admin | Empty DB; dashboard-created user | Log in; create business | Membership row role=admin; audit event | Business created (201), admin membership, audit event; 2nd business refused (409); bad time zone 400; also via the UI | PASS | api test/m1.test.ts; UI preview 2026-11-22 | — |
| M1-T02 | FR-01 | Viewer blocked from write routes | Viewer of business A | Call import, draft, approve, send routes | 403 on each; no data changed | 403 on 4 write routes for Viewer; Member passes the guard (501 not built yet) | PASS | test/m1.test.ts | — |
| M1-T03 | FR-01, REQ-SEC-001 | Cross-tenant read through tables | Users A and B, one row each per table | As A, select every table directly from Supabase | 0 rows of B in every table | 0 foreign rows in all 17 business-scoped tables; own rows visible; outsider sees nothing | PASS | test/m1.test.ts | — |
| M1-T04 | REQ-SEC-001 | Cross-tenant read through views | Same as T03 | As A, select every view | 0 rows of B in every view; views report security_invoker=true | 0 foreign rows through invoice_balances; every public view has security_invoker=true | PASS | test/m1.test.ts | — |
| M1-T05 | FR-01 | Foreign ID returns 404 | A's JWT, B's invoice id | GET /invoices/:id (B) | 404, not 403; security event audited | 404 (not 403) and a cross_tenant_access_refused audit event in A | PASS (after fix) | test/m1.test.ts; bug fixed: event was rolled back | — |
| M1-T06 | FR-22 | Settings range checks | Admin | PATCH grace=15, gap=2, freshness=0 | 400 with field errors; nothing saved | 400 with field errors; grace_days unchanged | PASS | test/m1.test.ts | — |
| M1-T07 | FR-22 | Member cannot change settings | Member | PATCH /settings | 403 | Member and Viewer get 403 on PATCH /settings | PASS | test/m1.test.ts | — |
| M1-T08 | FR-22 | Kill switch defaults off | New business | Read settings | sending_enabled=false | sending_enabled=false on a new business; shown as 'Sending off' in UI | PASS | test/m1.test.ts; UI screenshot | — |
| M1-T09 | NFR-SEC | Expired / tampered JWT | Expired token; token signed by another key | Call /me | 401 both | 401 for no token, a token signed by another key, and a tampered real token | PASS | test/m1.test.ts | — |
| M1-T10 | REQ-OPS-001 | Health warm-up | Backend asleep | Open login page | GET /health called; loading state shown; page usable | /health answers without a token; login page shows 'Server ready' after the warm-up call | PASS | test/m1.test.ts; UI preview | — |
| M1-T11 | REQ-OPS-003 | pg-boss on session pooler | DATABASE_URL = session pooler | Start API; queue no-op job | Job completes once; no connection errors | No-op job reaches state completed once (retryCount 0), also with a second worker running | PASS | test/m1.test.ts, test project via session pooler | — |
| M1-T12 | REQ-UI-002 | Responsive shell | Deployed build | Open at 375 px and 1440 px | No horizontal scroll; status text labels present | 375 px: scrollWidth 375 = viewport, no sideways scroll; 1440 px matches the mockup; status pills have text | PASS | UI preview 2026-11-22 | — |
| M1-T13 | NFR-A11Y | Keyboard and contrast on shell | Deployed build | axe scan; tab through nav | No serious axe violations; all controls reachable | axe-core (WCAG 2.x A/AA) 0 violations on login, onboarding, dashboard, settings; contrast checked by token: 3 colour uses failed AA; fixed 2026-11-22 (I-1-03), all pairs now pass | PASS | apps/web/src/pages/a11y.test.tsx; contrast calculation | — |
| M1-T14 | Regression | Existing Python checks | Repo | Run check_task02/03/04, check_nochase_prd, check_cr09 | All pass | Python checks 50/50, 74/74, 60/60 (mermaid render checks skipped without MMDC), 52/52, 17/17 | PASS | 2026-11-22 | — |
