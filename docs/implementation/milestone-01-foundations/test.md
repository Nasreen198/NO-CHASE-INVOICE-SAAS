# Milestone 1: Foundations (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M1-T01 | FR-01 | New user creates a business and becomes Admin | Empty DB; dashboard-created user | Log in; create business | Membership row role=admin; audit event | — | NOT RUN | — | — |
| M1-T02 | FR-01 | Viewer blocked from write routes | Viewer of business A | Call import, draft, approve, send routes | 403 on each; no data changed | — | NOT RUN | — | — |
| M1-T03 | FR-01, REQ-SEC-001 | Cross-tenant read through tables | Users A and B, one row each per table | As A, select every table directly from Supabase | 0 rows of B in every table | — | NOT RUN | — | — |
| M1-T04 | REQ-SEC-001 | Cross-tenant read through views | Same as T03 | As A, select every view | 0 rows of B in every view; views report security_invoker=true | — | NOT RUN | — | — |
| M1-T05 | FR-01 | Foreign ID returns 404 | A's JWT, B's invoice id | GET /invoices/:id (B) | 404, not 403; security event audited | — | NOT RUN | — | — |
| M1-T06 | FR-22 | Settings range checks | Admin | PATCH grace=15, gap=2, freshness=0 | 400 with field errors; nothing saved | — | NOT RUN | — | — |
| M1-T07 | FR-22 | Member cannot change settings | Member | PATCH /settings | 403 | — | NOT RUN | — | — |
| M1-T08 | FR-22 | Kill switch defaults off | New business | Read settings | sending_enabled=false | — | NOT RUN | — | — |
| M1-T09 | NFR-SEC | Expired / tampered JWT | Expired token; token signed by another key | Call /me | 401 both | — | NOT RUN | — | — |
| M1-T10 | REQ-OPS-001 | Health warm-up | Backend asleep | Open login page | GET /health called; loading state shown; page usable | — | NOT RUN | — | — |
| M1-T11 | REQ-OPS-003 | pg-boss on session pooler | DATABASE_URL = session pooler | Start API; queue no-op job | Job completes once; no connection errors | — | NOT RUN | — | — |
| M1-T12 | REQ-UI-002 | Responsive shell | Deployed build | Open at 375 px and 1440 px | No horizontal scroll; status text labels present | — | NOT RUN | — | — |
| M1-T13 | NFR-A11Y | Keyboard and contrast on shell | Deployed build | axe scan; tab through nav | No serious axe violations; all controls reachable | — | NOT RUN | — | — |
| M1-T14 | Regression | Existing Python checks | Repo | Run check_task02/03/04, check_nochase_prd, check_cr09 | All pass | — | NOT RUN | — | — |
