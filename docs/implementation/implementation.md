# Implementation Roadmap (implementation.md)

- **Status:** plan, 2026-11-22. No milestone has started. Milestone 1 is 🔴 blocked by the UI gate and decisions E1–E3, E7–E9 (see `00-planning-report.md`).

## Project overview
NoChase is a non-collecting invoice follow-up assistant: import → balance → status and holds → priority → fact-checked draft → recipient check → approval → final re-check → send → track → schedule → settle or escalate. Rules decide; AI only suggests.

## Current state
- Research, PRD v2.1, Complete PRD v1.1, Task 2 rules, acceptance tests, wireframes, a dashboard mockup and executable reference rules exist.
- **No application code, database or deployment exists.**
- Reference checks pass: Task 2 50/50, Task 3 74/74, Task 4 63/63, PRD 52/52, CR-09 17/17.

## Target state (end of the build)
A working demo on free tiers, using synthetic data only:
- one business can import invoices and payments, see explained statuses and a priority list, approve fact-checked reminders, and send them to the test inbox, with every safety check enforced
- replies, promises, holds, scheduling, escalation and the audit log work
- AI is a P1 extra, only if time allows. **WhatsApp is back** (Nasreen, 2026-11-27, CHG-18): built in M7 with a free test number (D50); it was on hold from 2026-11-23 (CHG-11)

## Architecture summary
Confirmed stack plus the platform details from the audit. See `architecture.md`.

## Major technical decisions
- **Confirmed:** C1–C8.
- **Developer-confirmed, founder sign-off pending:** D1, D5, D7, D9.
- **Proposed:** D2–D4, D6, D8 and the new D10–D16.

All are listed in `decisions.md`.

## Milestones and sequence
| # | Milestone | Folder | Depends on |
|---|---|---|---|
| M0 | Decisions and design gate | (this planning set) | — |
| M1 | Foundations | `milestone-01-foundations/` | M0 |
| M2 | Import and payments | `milestone-02-import-payments/` | M1 |
| M3 | Rules engine and holds | `milestone-03-rules-holds/` | M2 |
| M4 | Priority and drafts | `milestone-04-priority-drafts/` | M3 |
| M5 | Approval, final re-check and email sending | `milestone-05-approval-recheck-email/` | M4 |
| M6 | Replies, scheduling, audit and dashboard | `milestone-06-replies-jobs-audit-dashboard/` | M3, M5 |
| M7 | P1 extras, hardening and demo | `milestone-07-p1-hardening-demo/` | M6 |

**Critical path:** M0 → M1 → M2 → M3 → M4 → M5 → M6. M7 is optional and is cut first.

## Required inputs
UI approval, founder sign-offs, the data-model choice, accounts and keys (entered by you), template wording, test inbox and tester phones. See `assets.md`.

## Major risks
Tenant leak through views; free-tier provider limits; architecture drift; the 7-day timeline. See `risk-register.md`.

## Testing strategy
Golden fixtures + reference rules, unit/API/RLS/E2E levels, fake providers by default, Green Gate per milestone. See `testing-strategy.md`.

## Release strategy
- **Demo environment only:** Render static site + Render free web service + one Supabase project.
- **No production environment** and no public announcement.
- Deploys from the main branch after each Green Gate.
- **Real sending, real data, paid plans and a pilot** each need Razeen's authorisation.

## Completion criteria
- All P0 requirements (FR-01 to FR-22) are implemented and traced to tests.
- The P0 acceptance tests pass (AC-01–AC-15, US-01–US-15, the AT groups, AT-F*/SND/JOB/ESC).
- The 20 fixtures match the reference rules.
- Cross-tenant tests pass through every table and view.
- The kill switch works.
- The demo checklist is complete.
- Every milestone has a 🟢 or 🟡 validation report.

## After Milestone 7: Razeen's feature list (D54, planned 2026-11-28)
WhatsApp on hold (D55). One milestone at a time, each with its audit and Green Gate (D60).

| Milestone | Scope | Needs from Nasreen |
|---|---|---|
| **M8** `milestone-08-design-currency-settings` | Colour set F, fixed foldable sidebar, dashboard converted into the home currency (CHG-20, D57), Settings area with Team, Audit log and Health inside | Nothing (the rates source needs no account) |
| **M9** `milestone-09-create-invoices` | New-invoice form with lines and one tax rate, prefix + running number, draft → issue → void, PDF download (no payment details), business address/tax number/billing email (D63, D64) | Invoice layout approval; D64 |
| **M10** `milestone-10-client-email` | Composio: one business mailbox (Gmail, then Outlook); client page shows the conversation live (no copies); new client emails listed under Replies to confirm, AI suggests the type; reminders still sent by Resend (D67) | Composio account; test Gmail mailbox; function secrets |
| **M11** accounting sync | Xero, QuickBooks and Zoho Books: invoices and payments come in automatically instead of CSV | Developer accounts and sandbox companies for each |
