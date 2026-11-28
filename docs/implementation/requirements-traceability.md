# Requirements Traceability (requirements-traceability.md)

**Chain:** PRD requirement → milestone → task → code/component → test → validation result.

**Status (2026-11-23):** Milestone 1 audited (Prompt 2) three times: 🟢 VERIFIED, safe to proceed. Milestone 2 audited (Prompt 2): 🟢 VERIFIED; merged and live. Milestone 3 🟢 VERIFIED; merged and live. Milestone 4 🟢 VERIFIED; merged and live. Milestone 5 not started.

## Functional requirements (PRD v2.1 §6)
| Req | Title | Feature | Priority | Milestone | Planned tests | Code / component | Result |
|---|---|---|---|---|---|---|---|
| FR-01 | Business account and roles | — | P0 | M1 | FR-01 AC1–3; AT-XT group; AC-15 | `supabase/migrations/*`, `apps/api/src/app.ts` (/businesses, /me, role guard), `apps/web/src/pages/Onboarding.tsx` | PARTIAL 2026-11-23: isolation PASS (reads + writes, after V1-01 fix); invites/roles scheduled for Milestone 6 (D18) |
| FR-22 | Settings and kill switch | — | P0 | M1 | FR-22 AC1–3 | `app.ts` (/settings), `pages/Settings.tsx` | PARTIAL 2026-11-23: AC1/ranges PASS; AC2 default PASS (sending in M5); AC3 PASS as decided in D19 (changes Admin-only; viewing allowed) |
| FR-02 | Invoice and customer CSV import | — | P0 | M2 | US-03, US-04; FR-02 ACs | m2.test.ts (FR-02, M2-T01) | PASS (audited) |
| FR-03 | Import validation | — | P0 | M2 | US-04; AT-CU group; FR-03 ACs | m2-unit.test.ts, m2.test.ts (M2-T02..T06) | PASS (audited) |
| FR-04 | Payments recording | — | P0 | M2 | FR-04 ACs; AT-LP group | m2.test.ts (FR-04, M2-T07) | PASS (audited) |
| FR-05 | Balance and partial payments | F10 | P0 | M2 | US-06; AC-02; AT-LP group | m2.test.ts (FR-05, M2-T08, T09) | PASS (audited) |
| FR-06 | Status engine and follow-up rules | — | P0 | M3 | US-05; AT-DD group; 20 fixtures | m3-rules.test.ts, m3.test.ts | PASS (audited) |
| FR-07 | Why unpaid + next step | F2 | P0 | M3 | US-02; FR-07 ACs | m3-rules.test.ts (M3-T10), m3.test.ts timeline | PASS (audited) |
| FR-08 | Next action and dated holds | F5 | P0 | M3 | AC-11; FR-08 ACs | m3-rules (review dates), m3.test.ts holds | PASS (audited) |
| FR-09 | Promise to pay | — | P0 | M3 | US-07, US-08; AC-07, AC-08 | m3-rules (M3-T03), m3.test.ts | PASS (audited) |
| FR-10 | "Already paid?" hold | F1 | P0 | M3 | AC-09; AT-F1-01–03 | m3.test.ts (M3-T06/T07) | PASS (audited) |
| FR-18 | Dispute and opt-out holds | — | P0 | M3 | US-14, US-15; AC-05, AC-10; AT-DS group | m3.test.ts (M3-T04/T05) | PASS (audited) |
| FR-11 | Explained priority list | F7 | P0 | M4 | AT-F7-01–02 | m4-unit (priority), m4.test.ts | PASS (audited) |
| FR-12 | One fact-checked draft per customer | F8, F3 | P0 | M4 | US-09, US-10; AC-12, AC-13; AT-F8-01–02; AT-FC group | m4-unit (templates, checks), m4.test.ts | PASS (audited) |
| FR-13 | Right-recipient check | F9 | P0 | M4 | AT-F9-01–02 | m4.test.ts (recipient, M4-T07, AC4) | PASS (audited) |
| FR-14 | Approval | F3 | P0 | M5 | US-11, US-12; AC-01 | — | NOT RUN |
| FR-15 | Final re-check | F4 | P0 | M5 | US-13; AC-04, AC-06 | — | NOT RUN |
| FR-16 | Sending (email P0; WhatsApp on hold) | — | P0 | M5 (email); WhatsApp on hold (CHG-11) | AT-SND-01–05 | — | NOT RUN |
| FR-17 | Response recording + paste a reply | F6 | P0 manual / P1 AI | M6 (manual), M7 (AI) | FR-17 ACs; M6-T01 | `apps/api/test/m6.test.ts` (replies) | PASS (manual, M6); AI in M7 |
| FR-19 | Scheduling and escalation | F5 | P0 | M6 | AC-14; AT-JOB-01; AT-ESC-01; M6-T02..T05, T11 | `apps/api/test/m6.test.ts` (daily job) | PASS (M6) |
| FR-20 | Audit log | — | P0 | M6 | AT-AU group; FR-20 ACs; M6-T06, T07 | `apps/api/test/m6.test.ts` (audit) | PASS (API); S1–S4 browser walk-through not run |
| FR-21 | Dashboard and invoice views | — | P0 | M6 (shell from M1) | US-01; FR-21 ACs; M6-T08..T10 | `m6.test.ts`, `m6-perf.test.ts`, `a11y.test.tsx` | See M6 validation report |
| FR-23 | AI usage control | — | P1 | M7 | To be written (D15) | — | NOT RUN |
| FR-24 | Employee invoice assignment | — | P1 | Not planned | — | — | Deferred |
| FR-25 | Payment-behaviour insight | — | P1 | Not planned | — | — | Deferred |
| FR-26 | Own-Gmail OAuth | — | P2 | Not planned | — | — | Deferred |
| FR-27 | WhatsApp (back, CHG-18); Tally/Zoho sync (P2) | — | P1 | M7 part B (WhatsApp, free test number, D50); P2 sync out of MVP | M7-T01..T11, T20, T21 | — | NOT RUN |

## Non-functional requirements (PRD v2.1 §7)
| Req | Area | Milestone | Planned verification |
|---|---|---|---|
| NFR-PERF | Dashboard ≤ 2 s, import ≤ 10 s | M2, M6 | Scripted timing on seeded data |
| NFR-REL | Deterministic, idempotent, job safe to re-run | M3, M5, M6 | Idempotency tests |
| NFR-SEC | JWT, webhook signatures, secrets, validation, rate limits | M1, M5, M7 | API + security tests |
| NFR-PRIV | Synthetic data, redaction, no credentials | All | Redaction tests; data review |
| NFR-AUTHZ | Roles in API and RLS | M1 | Permission tests |
| NFR-TENANT | business_id + RLS + views | M1 onward | RLS tests through tables and views |
| NFR-DELIV | Outbox, one send per approval, daily limit | M5 | AT-SND tests |
| NFR-INTEG | Integer money, constraints, transactions | M2 | DB constraint tests |
| NFR-A11Y | WCAG 2.2 AA target | M1 (tokens), M6 | axe + keyboard |
| NFR-LOG | JSON logs, job summary | M6 | Log review |
| NFR-BACKUP | Manual dump before demos | M7 | Demo checklist |

## New requirements created by this plan (no PRD ID existed)
| Req | Description | Source | Milestone |
|---|---|---|---|
| REQ-SEC-001 | Every view `security_invoker = true`; RLS tests through every view | Audit C1 | M1 · **PASS 2026-11-22 (M1-T03, T04)** |
| REQ-SEC-002 | Verify Twilio and Resend webhook signatures before use | PRD §9.7 (made testable) | M5, M7 |
| REQ-OPS-001 | `GET /health` + login-page warm-up + loading placeholders | PRD §9.2 | M1 · **PASS 2026-11-22 (M1-T10)** |
| REQ-OPS-002 | "Run daily job now" button (Admin) | PRD §9.6 | M6 |
| REQ-OPS-003 | Backend connects through the Supabase session pooler | Audit M2 | M1 · **PASS 2026-11-22 (M1-T11, cloud session pooler)** |
| REQ-DATA-001 | Rules module reproduces all 20 fixture results of `reference_rules.py` (chase gate, balances, statuses, and the currency rules updated on 2026-11-22: all ISO currencies with their own decimals) | Testing strategy | M3 |
| REQ-UI-001 | Design tokens from the approved reference in Tailwind/shadcn | UI gate | M1 · **PASS 2026-11-22 (tokens in apps/web/src/index.css)** |
| REQ-UI-002 | Every status has a text label; no sideways scroll at 375 px | PRD §8.1 | M1 onward · **PASS 2026-11-22 (M1-T12, T13; contrast fixed, I-1-03)** |
| REQ-SAFE-001 | Backend recipient allowlist (account inbox, simulation addresses, joined phones) | PRD C6 + audit H1 | M5 |

## Terms mapping (PRD v1 → v2)
| v1 (Task 3 acceptance doc) | v2 / build |
|---|---|
| paid (lifecycle) | settled |
| 2-decimal currency list | All active ISO currencies (D7) |
| Australia/Sydney (test time zone) | Business time zone; tests keep Sydney where expected results depend on it |
