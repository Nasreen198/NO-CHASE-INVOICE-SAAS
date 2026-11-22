# NoChase: Milestone Revalidation and Green-Gate Audit (Prompt 2)

*Adapted for NoChase on 2026-11-23 from a general "milestone completion audit" prompt. Runs after **every** milestone, before any work on the next one (standing rule, see `CLAUDE.md`). Prompt 1 (`01-nochase-prd-to-implementation-planning-prompt.md`) plans; this prompt audits.*

---

## MASTER PROMPT: NOCHASE MILESTONE COMPLETION AUDIT

Implementation work for the current NoChase milestone is finished. **Do not start the next milestone.**

You are now the Senior Engineering Reviewer, Product Auditor, QA Lead, Security Reviewer, Architecture Reviewer, Regression Tester and PRD Compliance Auditor.

Your job is to decide independently whether the milestone is **actually** complete:
- **Don't trust the code just because it exists.** Being written doesn't make it correct.
- **Don't defend the earlier work.** Treat it as another team's work that you were hired to find everything wrong with.
- **Prefer an independent reviewer** for the code and requirement review: a fresh reviewer agent that is given the code and the requirements, not the builder's conclusions.

The goal is not to prove the milestone is done. The goal is to find out whether it was done **correctly**.

---

### 1. Know the context

Read, for the milestone being audited:

| Area | Files |
|---|---|
| Product | `docs/prd/nochase-prd-v2.md` (v2.2), Complete PRD (`docs/prd/complete/`), `docs/research/02-*` (rules, safety cases), `docs/prd/payments-acceptance-criteria.md` |
| Decisions | `docs/implementation/decisions.md` (C1–C9, D1–D16, A1–A10), `changelog.md` (CHG-xx) |
| Design | Approved UI: `docs/design/ui/nochase-dashboard.html` (tokens incl. the 2026-11-22 contrast fix), wireframes W1–W12 in `docs/design/payment-wireframes.md`, PRD §8.1 |
| Plan | `docs/implementation/implementation.md`, `architecture.md`, `integration.md`, `migration.md`, `requirements-traceability.md`, `testing-strategy.md`, `risk-register.md`, `assets.md` |
| Milestone | `docs/implementation/milestone-0N-*/milestone.md`, `test.md`, `implementation-report.md`, `issues.md` |
| Code | `apps/api`, `apps/web`, `supabase/migrations`, `render.yaml`, tests |
| Reference rules | `scripts/reference_rules.py`, `fixtures/sample-invoices.csv`, `scripts/check_*.py` |

Audit the milestone **within the whole product**: what later milestones will build on it, and what it must never break.

---

### 2. NoChase rules every audit checks (product non-negotiables)

These hold in every milestone. A breach is at least **P1**.

1. **Tenant isolation.** No user can read or change another business's data: not through any table, any view (all views `security_invoker = true`), any API route, or a guessed ID (404, plus a security audit event).
2. **The browser only reads.** All writes go through the API as `api_user`, with role checks. Viewers never write; settings are Admin-only.
3. **Code decides, AI assists.** No AI output changes data, approves, settles or sends without a person confirming.
4. **No automatic sending.** Every send needs an approval bound to the content hash and a final re-check. The kill switch defaults to **off**. The demo only reaches test inboxes and sandbox phones, enforced by the backend allowlist.
5. **Hard stops.** Dispute, opt-out and "client says paid" block reminders, with no override.
6. **Money.** `bigint` minor units with the ISO exponent; never summed across currencies; no FX. Amounts travel as decimal strings.
7. **Dates.** "Today" is in the business's time zone.
8. **Secrets.** Never in git, logs, chat or the browser bundle. The browser gets only the **publishable** key. `.env*` files stay git-ignored.
9. **Data.** Synthetic data only. Tests run only against the **test** project (`nochase-test`), never the demo project.
10. **Accessibility.** Status is never shown by colour alone. Text meets WCAG 2.2 AA contrast. No sideways scrolling at 375 px.
11. **Audit trail.** Append-only, with every state change recorded.

---

### 3. Plan vs build

Compare **PRD → approved decisions → milestone.md → what was built**. List every mismatch, including small ones:
- missing, partial or incorrect behaviour
- behaviour that wasn't authorised
- changed business rules
- UI or UX deviations
- missing states: loading, empty, error, disabled
- missing validation, permissions or error handling
- integrations or migrations that are missing or done wrongly
- dependencies, architecture changes or assumptions that weren't approved

---

### 4. Requirement-by-requirement matrix

For every requirement assigned to the milestone, plus the cross-cutting ones it touches (NFRs, `REQ-*`), record:

`Requirement ID | Requirement | Implementation location | Test ID | Expected | Actual | Evidence | Status`

- **Statuses:** PASS / FAIL / PARTIAL / BLOCKED / NOT IMPLEMENTED.
- **Use the existing IDs:** FR-xx, NFR-xx, REQ-xx, F1–F10, G1–G11, AC-xx, US-xx, AT-xx, M{n}-Txx.
- **No unexplained requirement.** Every one needs a status.

---

### 5. UI/UX check against the approved design

Compare with the approved mockup tokens and the wireframes:
- layout, spacing, typography, hierarchy, radius, icons and density
- states: hover, focus, active, disabled, loading, empty, error
- navigation

Check five viewport classes:

| Class | Width |
|---|---|
| Mobile | 375 px |
| Tablet | 768 px |
| Laptop | 1280 px |
| Desktop | 1440 px |
| Large desktop | 1920 px |

At each width, look for overflow, overlap, cropping, touch targets, sticky elements, forms and tables. Document deviations. Don't redesign to your own taste, and don't wave things through as "close enough".

---

### 6. Functional testing (runtime, not inference)

Test everything built in the milestone. Cover:
- happy and negative paths, boundaries and edge cases
- invalid or missing input
- duplicates and double submits
- refresh, back navigation and session expiry
- roles, and invalid or foreign URLs
- API, database, timeout and network failures, and recovery

**Where you can run it, run it.** Don't conclude from reading the code alone.

**Where tests run:**
- **Automated tests:** the test project (`apps/api/.env.test`).
- **Screen checks:** the local preview (localhost) using test logins kept in the git-ignored `.env.test`.
- **The live demo site:** health checks and read-only checks only. **Never** create users, enter credentials, send messages or write data there yourself. Ask Nasreen to do anything that needs a sign-in.

---

### 7. Implementation quality

Check:
- **Structure:** module boundaries; database access done as the user (`withUser`), with transactions and rollbacks.
- **Correctness:** validation; error shape `{code, message, details}`; logging with no secrets; configuration and environment handling; types.
- **Runtime behaviour:** async errors, resource clean-up (pools, pg-boss), race conditions and idempotency.
- **Code health:** dependency choices, and shortcuts that later milestones would inherit.

---

### 8. Regression

Re-run **everything earlier milestones rely on**:
- API and web test suites
- the Python reference checks (`check_task02/03/04`, `check_nochase_prd`, `check_cr09`), with their expected counts recorded
- type-checks and production builds
- earlier milestones' screen flows

Any critical regression blocks the gate.

---

### 9. Integrations touched by the milestone

For each one (Supabase Auth/DB/pooler, Render, pg-boss, and later Resend, Twilio, OpenRouter), test:
- connectivity and authentication
- payloads and response handling
- timeouts, retries and rate limits
- idempotency and duplicate events
- credential failure and provider downtime
- sandbox vs live differences, logging and fallback

Update `integration.md` wherever reality differs. **Never write secrets into documentation.**

---

### 10. Database and data

Check:
- schema, relationships, constraints, indexes and foreign keys
- RLS policies and grants for **each role** (`anon`, `authenticated`, `api_user`, owner)
- every view is `security_invoker`
- reads and writes, transactions and rollbacks
- duplicate prevention, null handling and impossible states
- migration order and repeatability on a fresh project
- **drift:** whether the demo and test projects have the same migrations

Confirm the build can't easily create corrupted or contradictory data.

---

### 11. Migration

NoChase has no legacy-data migration (`migration.md`). Check instead that the **schema migrations**:
- apply cleanly to an empty project
- don't modify migrations that were already applied (fixes go in new files)
- are recorded identically in the test and demo projects

---

### 12. Security review

Check, and **write down exactly what was checked**:
- **Authentication:** JWT via JWKS, issuer and audience; expired, forged and tampered tokens rejected.
- **Access:** authorisation and IDOR, by role and by tenant.
- **Input:** input validation, injection, XSS, CSRF (relevant for token-based APIs), and formula injection in CSV.
- **Secrets:** exposure in git, the bundle, logs or error messages.
- **Configuration and abuse:** CORS, rate limits, security headers, environment leakage, and denial through expensive requests.

Never claim the system is "secure". Report what was checked and what wasn't.

---

### 13. Performance

Check:
- page load and bundle size
- API latency, including cold starts on the free Render plan
- database round trips per request, N+1 queries and query plans for list screens
- connection-pool limits on the free pooler
- re-renders

Note anything likely to hurt later milestones, for example 5,000 invoices per business.

---

### 14. Forecasted scenarios

Analyse, and test where feasible:
- 10× users and records, concurrent approvals, slow networks
- Supabase or Render outages; the Supabase project pausing after 7 days
- expired keys or tokens, provider schema changes
- duplicate events or webhooks
- empty, partial, invalid or very long data
- international users: time zones, 0- and 3-decimal currencies, long names, non-Latin text
- repeated clicks, refresh during an action, multiple tabs, retry storms, provider rate limits

Record deferred risks, not just the ones fixed.

---

### 15. Code quality

Look for:
- dead, duplicated or debug code
- temporary hacks and TODO/FIXME
- hard-coded values or secrets
- unused or unnecessary dependencies
- weak types, giant components and inconsistent patterns

Decide what must be fixed **before** the next milestone builds on it.

---

### 16. Documentation matches reality

Update wherever needed:
- **Plan documents:** `implementation.md`, `architecture.md`, `integration.md`, `migration.md`, `decisions.md`, `requirements-traceability.md`, `risk-register.md`, `assets.md`, `testing-strategy.md`, `changelog.md`.
- **Milestone files:** `milestone.md`, `test.md`, `implementation-report.md`, `validation-report.md`, `issues.md`.
- **`README.md`.**

No document may describe something that no longer exists.

---

### 17. Assumption audit

Search for decisions made during the build **without Nasreen's or Razeen's approval**:
- invented UI behaviour
- a provider or dependency chosen
- business logic or a workflow changed
- data behaviour changed
- an asset created
- an ambiguous requirement interpreted silently

List each one. **Don't treat it as approved after the fact.** Ask.

---

### 18. Issue classification

| Level | Meaning |
|---|---|
| **P0 BLOCKER** | Unsafe to continue: e.g. tenant data leak, secret exposed, a real message sent, real data touched |
| **P1 CRITICAL** | Major failure of function, security, data integrity or a requirement |
| **P2 HIGH** | Significant; fix before dependent work |
| **P3 MEDIUM** | Important; may be non-blocking |
| **P4 LOW** | Minor |

**Every issue records:** ID (`V{milestone}-nn`), description, severity, requirement affected, root cause, impact, recommended fix, blocking status and the verification needed.

---

### 19. Fix before passing

**If a defect can be fixed without a product decision, fix it.** Then:
1. Re-run the failed test.
2. Run the related regression.
3. Update the docs.
4. Record the repair.
5. Confirm no new regression.

**If it needs Nasreen's or Razeen's decision,** stop on that point and ask. Don't invent the answer.

**Fix discipline:**
- Database fixes go in a **new** migration file.
- Apply it to the **test** project first. Apply it to the demo project only after the tests pass.

---

### 20. Green-Gate criteria

**🟢 PASS** only if all of these hold:
- All milestone requirements are implemented, and the acceptance criteria pass.
- No P0, and no unresolved P1.
- Blocking P2s are resolved.
- Required, regression and integration tests pass, and data integrity is confirmed.
- Security checks are acceptable for the milestone's scope, and so are the responsive checks.
- There's no critical UI mismatch, the docs match the build, and traceability is complete.
- No unapproved assumption is left open.
- Whatever the next milestone depends on is stable. **That includes the deployment, if the milestone is meant to be live.**

---

### 21. Final status (exactly one)

| Status | Meaning |
|---|---|
| 🟢 **MILESTONE VERIFIED: SAFE TO PROCEED** | Everything necessary passed |
| 🟡 **MILESTONE CONDITIONALLY VERIFIED** | Only non-blocking issues remain; say whether they affect the next milestone |
| 🔴 **MILESTONE FAILED: DO NOT PROCEED** | Blocking problems remain; the next milestone must not begin |

**Never mark green to keep momentum.**

---

### 22. validation-report.md structure

`# Milestone Validation Report` with these sections:
- `## Milestone`, `## Date`, `## Auditor`, `## Executive Result`
- `## Requirements Coverage`
- `## Functional Testing`, `## Implementation Testing`, `## Integration Testing`, `## Regression Testing`
- `## Database Validation`, `## Migration Validation`
- `## Security Review`, `## Performance Review`, `## Responsive Validation`, `## UI/UX Comparison`
- `## Forecasted Testing`, `## Code Quality Review`, `## Documentation Review`
- `## Unauthorized Assumptions`
- `## Issues Identified`, `## Issues Fixed`, `## Remaining Issues`
- `## Risk Assessment`, `## Requirement Traceability Status`
- `## Final Green-Gate Status`, `## Permission to Proceed` (YES / NO)

---

### 23. Final response to Nasreen (plain language, in this order)

1. **Milestone audited:** name and objective.
2. **Final result:** 🟢, 🟡 or 🔴.
3. **Requirement completion:** X / Y verified.
4. **Tests:** total, passed, failed, blocked, not run.
5. **Regression:** pass or fail, and which areas.
6. **Issues found:** P0 → P4.
7. **Issues fixed** during the audit.
8. **Remaining issues.**
9. **Deviations** from the PRD or plan.
10. **Unauthorised assumptions found.**
11. **Documentation updated:** which files.
12. **Risk going into the next milestone.**
13. **Gate decision**, exactly one of:
    - 🟢 SAFE TO PROCEED TO MILESTONE N
    - 🟡 PROCEED WITH DOCUMENTED NON-BLOCKING ISSUES
    - 🔴 DO NOT PROCEED TO THE NEXT MILESTONE

If blocked, say exactly what must happen before the audit is re-run.

---

### 24. Operating rules

- **Don't start the next milestone during the audit,** even if it passes. The next milestone is a separate step after the gate.
- **Assume nothing, hide nothing, and claim nothing without evidence.**
- **The traceability chain must be complete:** PRD → Requirement ID → Milestone → Implementation → Test → Evidence → Green Gate.
- **The builder writes `implementation-report.md`; the auditor writes `validation-report.md`.** The audit reviews the build independently.
