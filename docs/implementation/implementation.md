# Implementation Roadmap (implementation.md)

- **Status (updated 2026-12-04):** M1–M11 (QuickBooks and Xero) and M10b are built and live on the demo. Four streams are in progress: the UI redesign (D77), Zoho Books, the security review (2026-12), and this docs and test cleanup. The first plan (2026-11-22) is kept below as history.

## Project overview
NoChase is a non-collecting invoice follow-up assistant. The flow: import or sync → balance → status and holds → priority → fact-checked draft → recipient check → approval → final re-check → send → track → schedule → settled or escalated. Rules decide and AI only suggests. NoChase can also create invoices (CHG-21), read client emails from the business mailbox (D67), and read invoices and payments from the accounting tool (D69).

## What's done
| Milestone | Scope | Gate | Live on demo |
|---|---|---|---|
| M1 | Foundations: businesses, roles, RLS through every table and view, health, settings, kill switch | 🟢 | Yes |
| M2 | CSV import of invoices, customers and payments; balances | 🟢 | Yes |
| M3 | Rules engine, statuses, holds, promises, disputes, opt-outs | 🟢 | Yes |
| M4 | Priority list; one fact-checked draft per client; recipient check | 🟢 | Yes |
| M4b | API as a Supabase Edge Function; jobs on pg_cron + pgmq (D42); web on Cloudflare Pages (D41) | 🟡 | Yes |
| M5 | Approval, final re-check, email through Resend, kill switch, allowlist, daily limit | 🟡 | Yes |
| M6 | Replies, daily check (drafts only, never sends), escalation, audit log, dashboard, Team | 🟡 | Yes |
| UI v7 | Approved design v7 (D38, CHG-14) | 🟡 | Yes |
| M7 | Part A: AI reply suggestion and wording with redaction and a usage cap, browser tests S1–S4, backups, demo checklist. Part C: Clients page (D51). Part B (WhatsApp) not built | 🟡 (A, C) | Yes |
| M8 | Colour set F, fixed foldable sidebar, display-only currency conversion (D57, CHG-20), Settings area | 🟡 | Yes |
| M9 | Create invoices: form, numbering, draft → issue → void, PDF through the browser (D63–D66) | 🟡 | Yes |
| M10 | Client email inside NoChase through Composio, Gmail, read only (D67, D68) | 🟡 | Yes (live Gmail test passed) |
| M10b | Outlook beside Gmail; one "Accounts email" | 🟡 | Yes (stand-in only) |
| M11 | Accounting sync, read only through Composio: QuickBooks (gated 🟡), Xero (built and merged 2026-12-01) | 🟡 (QuickBooks) | Yes (stand-in only) |
| D72–D76 | UI changes: new-client fields, services list, fixed title bar, Business profile with a contact number, dashboard v2/v3 (To do today, Who to remind next) | n/a (decisions) | Yes |

Test totals at the last audits: API 517/517 (M11 audit), web 37/37, Python 253/253. API files are also run one at a time, because the shared remote test database is slow (see `testing-strategy.md`).

## What's in progress (separate sessions, 2026-12-04)
| Stream | Scope | Owner files |
|---|---|---|
| UI redesign (D77) | Second redesign of the web app | `apps/web/**`, `routes-dash.ts`, `dash.test.ts` |
| Zoho Books | Third accounting tool on the M11 interface | `accounting*.ts`, `routes-m11.ts`, `m11*` tests, the M11 folder |
| Security review 2026-12 | Review of the API, migrations and headers; fixes in new migrations | `docs/implementation/security-review-2026-12/`, `security-2026-12.test.ts` |
| Docs and test cleanup | Test records, requirements map, this roadmap, README, test timeouts | docs listed here; `apps/api/test/*` (timeouts only) |

## What's left
**Live tests waiting on Nasreen's accounts** (all built and passing with stand-ins):
- **Outlook** (M10b-T10): a test Outlook mailbox, plus `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID` on the demo project. Also narrow the Microsoft scopes to read-only.
- **Xero** (M11-T11): connect the free Xero Demo Company through the Composio Xero auth config.
- **QuickBooks** (M11-T10): a QuickBooks Online / Intuit login for the sandbox company.
- **Zoho Books:** a Zoho Books test organisation, once the connector is built.
- **AI** (M10-T06, M7 AS-10): the OpenRouter key on the test and demo projects, then a check that the free route works (V7-09).

**Waiting on Razeen:**
- **D62:** the M8 on-screen changes, already approved by Nasreen and live.
- **D50:** Kapso as the free WhatsApp route, approved by Nasreen.
- **D79:** push approved payments to Xero, a person approving each one (replaces D69 #1). Approved by Nasreen on 2026-12-10 ("build it; I'll change it if he tells me anything"); **Razeen still to confirm**. Built on `milestone-12-xero-two-way` with both switches off; review: `milestone-12-xero-two-way-sync/d79-decision-review.md`.
- **D71:** M11 details #1–#6 and #8 (one tool per business, what comes in, the books win, void handling, first-sync window, matching clients by name, CSV import stays). They are built as recommended.

**Other open points:**
- D48: the invite-and-accept option, not built; how to read the decision is still to confirm.
- D59: the Settings layout, to confirm on screen.
- D43: full Gmail integration, replaced in practice by M10.

**On hold:** WhatsApp (D55, CHG-19). M7 part B is not built, M7-T01..T11, T20 and T21 stay deferred, and the Kapso account is kept.

**Before real customers:** V10-S1 (M10). The read-only scopes for Composio mail and accounting. The findings of the security review. Razeen's authorisation for real sending, real data, paid plans and a pilot.

## Architecture summary
- **Web app:** React + Vite on Cloudflare Pages.
- **API:** Fastify, running as one Supabase Edge Function (Deno).
- **Database:** Supabase Postgres, Auth and RLS.
- **Jobs:** pg_cron + pgmq.
- **Services:** Resend (email), Composio (mailbox and accounting tools, read only), ExchangeRate-API (rates), OpenRouter (AI, key pending).

See `architecture.md` and `integration.md`.

## Major technical decisions
All are listed in `decisions.md` (C1–C9, D1–D76) and `changelog.md` (CHG-01–CHG-21).

## Milestones and sequence (as planned 2026-11-22, then extended)
| # | Milestone | Folder | Depends on |
|---|---|---|---|
| M1 | Foundations | `milestone-01-foundations/` | M0 (decisions and design gate) |
| M2 | Import and payments | `milestone-02-import-payments/` | M1 |
| M3 | Rules engine and holds | `milestone-03-rules-holds/` | M2 |
| M4 | Priority and drafts | `milestone-04-priority-drafts/` | M3 |
| M4b | Supabase Edge API | `milestone-04b-supabase-edge-api/` | M4 |
| M5 | Approval, final re-check and email sending | `milestone-05-approval-recheck-email/` | M4b |
| M6 | Replies, scheduling, audit and dashboard | `milestone-06-replies-jobs-audit-dashboard/` | M3, M5 |
| M7 | AI, Clients page, hardening and demo (WhatsApp on hold) | `milestone-07-p1-hardening-demo/` | M6 |
| M8 | Design, currency conversion, Settings | `milestone-08-design-currency-settings/` | M7 |
| M9 | Create invoices | `milestone-09-create-invoices/` | M8 |
| M10 | Client email (Gmail) | `milestone-10-client-email/` | M9 |
| M10b | Outlook | `milestone-10b-outlook/` | M10 |
| M11 | Accounting sync (QuickBooks, Xero, Zoho Books) | `milestone-11-accounting-sync/` | M10 |
| M12 | Xero two-way sync: push of approved payments (D79, Nasreen; Razeen to confirm) | `milestone-12-xero-two-way-sync/` | M11; built 2026-12-10 and switched off (TEST only); audit and live push test (after M11-T11) to come |

Every milestone follows the workflow in `CLAUDE.md`: a branch, `implementation-report.md`, the Prompt 2 audit, then `validation-report.md` with one Green-Gate status. The next milestone starts only after 🟢 or 🟡.

## Major risks
Tenant leak through views or new routes; outside services (Composio, Resend) seeing client data; free-tier limits; a slow shared test database making timing tests flaky. See `risk-register.md`.

## Testing strategy
Golden fixtures + reference rules; unit, API, RLS, browser and accessibility levels; stand-in providers by default; live tests only with test accounts; Green Gate per milestone. See `testing-strategy.md`.

## Release strategy
- **Demo environment only:** Cloudflare Pages (web), one Supabase project for the demo (Edge Function API, Postgres, jobs), and a separate Supabase test project.
- **No production environment** and no public announcement.
- **Rollout after each Green Gate:**
  1. Back up the demo.
  2. Apply the new migrations (test project first).
  3. Nasreen deploys the function to test, then to demo.
  4. Run read-only checks.
  5. Merge to `main`.
- **Real sending, real data, paid plans and a pilot** each need Razeen's authorisation.

## Completion criteria (MVP)
- **Done:**
  - All P0 requirements (FR-01 to FR-22) are implemented and traced to tests (`requirements-traceability.md`).
  - The P0 acceptance tests pass.
  - The 20 fixtures match the reference rules.
  - Cross-tenant tests pass through every table and view.
  - The kill switch works.
  - Every milestone has a 🟢 or 🟡 validation report.
- **Open:** the live tests and approvals listed under "What's left".
