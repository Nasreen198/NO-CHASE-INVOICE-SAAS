# Milestone 4: Priority and drafts (implementation-report.md)

- **Date:** 2026-11-23 · **Branch:** `milestone-04-priority-drafts`
- **Built by:** Claude (AI pair) with Nasreen Banu A · **Approver:** Razeen Shaheed
- **Started after:** Milestone 3 Green Gate 🟢 (2026-11-23)

## What was implemented
| Area | Result |
|---|---|
| Priority (FR-11) | `apps/api/src/priority.ts`: pure and deterministic, no AI. **Clients** with ready invoices are ranked: broken promise → most days late → larger amount (only within one currency) → fewer reminders → earlier due date → name (D34). Each row has a reason sentence, e.g. "$850.00 across 2 invoices · 20 days late (oldest) · no reminder sent yet". Route: `GET /priority` |
| Templates (FR-12, AS-07) | `apps/api/src/templates.ts`: five templates (first, follow-up, part payment received, promised payment not received, PO request). The wording is based on the approved PRD §20.4 example and policies P1–P10, and was **approved by Nasreen on 2026-11-23**. Every amount and date comes from the facts snapshot; money keeps each currency's own decimals; dates are written as "31 Oct 2026" |
| Fact and policy checks | `apps/api/src/checks.ts`, run on every draft and every edit. <ul><li>**Fact check:** every invoice of the draft is listed in the message; no other invoice number of the business appears; every amount (grouped, decimal, or after a currency sign or code) and every date matches the snapshot.</li><li>**Policy check:** the forbidden phrases from the safety research (legal action, court, debt collector, late fee, interest charge, final demand…) and links.</li></ul>Each problem is named |
| Drafts (FR-12) | `apps/api/src/reminders.ts`: one draft per client covering all its ready invoices, with one total per currency, never summed. The template is chosen from the facts: broken promise → part payment → follow-up → first. **Missing PO → PO request** (AC-12). The draft stores a facts snapshot, a content hash and the check results. One open draft per client (database index) |
| Right recipient (FR-13) | The draft is blocked if there is no billing contact, the email is invalid, the contact opted out, or the contact belongs to another client. Emails are trimmed and lower-cased. A warning shows when the same email is also another client's contact |
| Drafts follow the facts | Drafts are re-checked whenever a payment, hold, promise, dispute or contact change touches their invoices, and when they are opened. **Changed facts:** the draft is cancelled with the reason named and rebuilt (D35). **Nothing left to chase:** cancelled (M4-T08). A recipient change is detected (AC4) |
| API | `GET /priority`, `POST /reminders/generate`, `GET /reminders`, `GET /reminders/:id`, `PATCH /reminders/:id` (edit; checks run again), `POST /reminders/:id/discard`. Roles are checked before the body; Viewers read only; foreign ids give a logged 404; every action is audited |
| Database | Migration `20261123001200_drafts.sql`: who made a draft, when it last changed, the checks; one open draft per client; indexes; the owner lookup for reminder ids. Applied to the **test** project only |
| Web | <ul><li>**Priority page:** ranked clients with reasons and "Prepare reminder".</li><li>**Dashboard:** the Priority card shows the top 5.</li><li>**Approvals:** the draft queue, open and recently closed.</li><li>**Draft review:** To, the invoice table from the snapshot with totals per currency, an editable subject and message, the check results named, "Save and re-check", "Start again from the template" and "Discard".</li><li>**Invoice page:** "Prepare reminder", or "Prepare PO request".</li></ul>Approval and sending are shown as next milestone |
| Tests | API: 19 unit tests (CI) and 18 database tests. Web: accessibility on the Priority, Drafts and draft review pages |

## Deviations from the plan (and why)
| Plan | What happened | Why | Approval |
|---|---|---|---|
| FR-11 "days late × amount band" | Days late, then amount only within one currency | Amounts in different currencies can't be compared without FX (D7) | D34 |
| AS-07 "your wording" | Wording written by the builder from the approved PRD example | Needed to build and test now; easy to change in one file | **Approved by Nasreen, 2026-11-23** |

## Test results
See `test.md`: M4-T01 to M4-T08 are PASS.

**Full suite (2026-11-23):**
- API **285/285** (13 files) against the test project, through the restricted login;
- web **12/12**;
- type-checks and production builds;
- Python checks (6 groups) and the currency drift check.

## Not done in this milestone (by plan)
Approval, the final re-check at send, sending, the test-inbox allowlist ("Live sending not enabled") and the 3-reminder escalation (Milestones 5–6). AI wording (Milestone 7).

## Remaining issues
- **AS-07:** the template wording was approved by Nasreen on 2026-11-23.
- **D34–D36:** approved by Nasreen on 2026-11-23 (kept as built; revisited if Razeen asks).
- **Migration 1200:** on the test project only, until the audit.
