# Milestone 3: Rules engine and holds (implementation-report.md)

- **Date:** 2026-11-23 · **Branch:** `milestone-03-rules-holds`
- **Built by:** Claude (AI pair) with Nasreen Banu A · **Approver:** Razeen Shaheed
- **Started after:** Milestone 2 Green Gate 🟢 (2026-11-23)

## What was implemented
| Area | Result |
|---|---|
| Rules engine | `apps/api/src/rules.ts`: pure functions with no database or network calls and no clock ("today" is passed in, in the business's time zone). It contains: the **chase gate G1–G11** (tenant first, then G1→G10; the first failure is the reason), the **display status** in the documented precedence, position and days late, the **reason** (only from recorded data; "No reason recorded" otherwise), a **next step** fixed per reason, a **review date** (weekends move to Monday), "needs you today", and every active hold in precedence order. Settings come from D6 (grace 3, gap 7, claim check 5 business days, freshness 3) |
| Loader | `apps/api/src/status.ts`: loads the facts for many invoices in a fixed number of queries (invoices and balances, open disputes, unreleased holds, open promises, billing contacts, last reminder sent per client) and evaluates them |
| Database | Migration `20261123001000_rules_holds.sql`: <ul><li>credit-note reversal (D27) and the balance view updated for it;</li><li>a manual hold must have an end date;</li><li>one open dispute per invoice, with a resolution date;</li><li>promise close date;</li><li>**an opt-out can't be undone, even directly in the database** (trigger);</li><li>indexes.</li></ul>Applied to the **test** project only |
| API | `GET /invoices` now carries status, reason, next step and the chase result. New routes: <ul><li>`GET /invoices/:id/detail` (holds, dispute, promise, contact, history);</li><li>`POST /invoices/:id/holds` (pause until a date, missing PO, awaiting approval, wrong contact, client says paid);</li><li>`POST /holds/:id/release`;</li><li>`POST /invoices/:id/promises`;</li><li>`POST /invoices/:id/disputes` and `POST /disputes/:id/resolve`;</li><li>`PATCH /contacts/:id` (opt-out only);</li><li>`POST /customers/:id/billing-contact` (Admin);</li><li>`POST /payments/up-to-date`;</li><li>`GET /needs-you-today`.</li></ul>Every change is audited and names the invoice |
| Automatic effects | A payment recorded after a "client says paid" claim closes it: "Verified" when the invoice settles, "part payment" otherwise (FR-10). A promise is **kept** once payments since it reach the promised amount (FR-09). A new promise replaces the old one (audited) |
| Hard stops (FR-18) | <ul><li>**Dispute:** ends only by resolving it. Upheld records a credit note; rejected needs a note.</li><li>**Opt-out:** permanent for that contact; only an Admin assigns another billing contact.</li><li>**Client says paid:** released by a payment, or by a person on or after the check date with a note.</li></ul>No route overrides any of them |
| Web | <ul><li>**Invoices:** each row shows the computed status and next step, and links to the invoice.</li><li>**New invoice page:** why it's unpaid, next step and review date, "Ready to chase" or the block reason, money, billing contact (opt-out; Admin changes contact), holds and promises with release, actions (record payment, client says paid, promise, hold, dispute, resolve), and the full history.</li><li>**Dashboard:** "Needs you today" shows the real count and the first items.</li><li>**Payments tab:** a "Payments are up to date" button.</li></ul> |
| Tests | <ul><li>**Rules (no database, now in CI):** 34 tests, including parity on all 20 fixtures.</li><li>**Database:** 22 tests on the test project.</li><li>**Web:** accessibility on the new invoice page.</li></ul> |

## Deviations from the plan (and why)
| Plan | What happened | Why | Approval |
|---|---|---|---|
| "Status views (security_invoker)" in the database | Status is computed in the API by the pure rules module; the database keeps only the facts | One tested implementation of the rules (parity with `reference_rules.py`); a view could drift from it | Recorded here; covered by the parity tests |
| FR-08 "daily job" | "Needs you today" is computed live (D30) | The scheduler is Milestone 6; the list is correct now without it | D30, Razeen to confirm |
| `businesses.payments_confirmed_at` (migration 1000) | Not used: "payments are up to date" is recorded as an empty payments import instead (Members may create imports but not change business settings) | The column stays unused; removing it needs a new migration later | D29 |

## Test results
See `test.md`: M3-T01 to M3-T11 are PASS.
- **Parity:** the display status, chase result and block reason match the expected values for **20/20 fixtures** as of 2026-11-20, using the same rules as `reference_rules.py`.
- **Full suite (2026-11-23):**
  - API **235/235** (11 files) against the test project, through the restricted login;
  - web **10/10**;
  - type-checks and production builds;
  - Python checks (6 groups) and the currency drift check.

## Not done in this milestone (by plan)
- Priority list (Milestone 4).
- Reminder drafts, approval and sending (Milestones 4–5). Gate G10, "reminded recently", already reads sent reminders, so it works as soon as sending exists.
- Stored review dates and the daily job (Milestone 6).

## Remaining issues
- Migration 1000 is on the **test** project only. It goes to demo after the audit.
- Decisions D29–D32 are built as recommended and wait for Razeen.
- The Milestone 3 audit (Prompt 2) is next.
