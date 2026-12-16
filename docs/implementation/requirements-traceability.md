# Requirements Traceability (requirements-traceability.md)

**Chain:** PRD requirement → milestone → task → code/component → test → validation result.

**Status (updated 2026-12-04):** M1–M4 🟢 and M4b–M10b 🟡; all of them merged and live on the demo. M11 is 🟡 for QuickBooks; Xero was added later, built and merged but not live-tested, and Zoho Books is in progress. The 🟡 gates are 🟡 because the live tests still need Nasreen's accounts, or a decision is still open. The UI decisions D72–D76 are live. The UI redesign (D77) and the security review (2026-12) are in progress in their own sessions and are not mapped here yet.

Paths: API code is in `apps/api/src/`, API tests in `apps/api/test/`, web pages in `apps/web/src/pages/`, web components in `apps/web/src/components/`, browser tests in `apps/web/e2e/`, migrations in `supabase/migrations/`. "Stand-in" means the test used a fake provider (Resend, AI, Composio).

## Functional requirements (PRD v2.1 §6)
| Req | Title | Feature | Priority | Milestone | Tests | Code / component | Result |
|---|---|---|---|---|---|---|---|
| FR-01 | Business account and roles | — | P0 | M1, M6 (Team) | AT-XT group; AC-15; `m1.test.ts`, `m1-audit.test.ts`, `m6.test.ts` (team) | migrations, `app.ts` (/businesses, /me, role guard), `routes-m6.ts` (/team), `Onboarding.tsx`, `Team.tsx` | PASS: isolation for reads and writes (M1), team add/role/remove with the last Admin protected (M6). D48 invite-and-accept option not built |
| FR-22 | Settings and kill switch | — | P0 | M1, M5, M8 | FR-22 AC1–3; M5-T09 | `app.ts` (/settings), `sending.ts`, `Settings.tsx` | PASS: ranges, Admin-only changes (D19), kill switch off → 0 sends (M5-T09) |
| FR-02 | Invoice and customer CSV import | — | P0 | M2 | US-03, US-04; `m2.test.ts` (M2-T01); `demo-fixtures.test.ts` | `imports.ts`, `csv.ts`, `routes-m2.ts`, `Import.tsx` | PASS (audited) |
| FR-03 | Import validation | — | P0 | M2 | US-04; AT-CU group; `m2-unit.test.ts`, `m2.test.ts` (M2-T02..T06) | `imports.ts`, `money.ts`, `currencies.ts` | PASS (audited) |
| FR-04 | Payments recording | — | P0 | M2 | AT-LP group; `m2.test.ts` (M2-T07) | `routes-m2.ts` | PASS (audited) |
| FR-05 | Balance and partial payments | F10 | P0 | M2 | US-06; AC-02; `m2.test.ts` (M2-T08, T09) | view `invoice_balances`, `money.ts` | PASS (audited) |
| FR-06 | Status engine and follow-up rules | — | P0 | M3 | US-05; AT-DD group; 20 fixtures; `m3-rules.test.ts`, `m3.test.ts` | `rules.ts`, `status.ts`, `routes-m3.ts` | PASS (audited) |
| FR-07 | Why unpaid + next step | F2 | P0 | M3 | US-02; `m3-rules.test.ts` (M3-T10), `m3.test.ts` | `rules.ts`, `InvoiceDetail.tsx` | PASS (audited) |
| FR-08 | Next action and dated holds | F5 | P0 | M3 | AC-11; `m3-rules.test.ts`, `m3.test.ts` | `routes-m3.ts` | PASS (audited) |
| FR-09 | Promise to pay | — | P0 | M3 | US-07, US-08; AC-07, AC-08; `m3.test.ts` | `routes-m3.ts`, `rules.ts` | PASS (audited) |
| FR-10 | "Already paid?" hold | F1 | P0 | M3 | AC-09; AT-F1-01–03; `m3.test.ts` (M3-T06/T07) | `routes-m3.ts` | PASS (audited) |
| FR-18 | Dispute and opt-out holds | — | P0 | M3 | US-14, US-15; AC-05, AC-10; AT-DS group; `m3.test.ts` | `routes-m3.ts` | PASS (audited) |
| FR-11 | Explained priority list | F7 | P0 | M4 | AT-F7-01–02; `m4-unit.test.ts`, `m4.test.ts` | `priority.ts`, `routes-m4.ts`, `Priority.tsx` | PASS (audited) |
| FR-12 | One fact-checked draft per customer | F8, F3 | P0 (+ P1 AI wording, M7) | M4, M7 | AT-F8, AT-FC groups; `m4-unit.test.ts`, `m4.test.ts`; M7-T15 (`m7.test.ts`) | `templates.ts`, `checks.ts`, `reminders.ts`, `ai.ts`, `Drafts.tsx` | PASS (audited; AI wording with a stand-in AI) |
| FR-13 | Right-recipient check | F9 | P0 | M4 | AT-F9-01–02; `m4.test.ts` (M4-T07) | `checks.ts` | PASS (audited) |
| FR-14 | Approval | F3 | P0 | M5 | US-11, US-12; AC-01; M5-T01, T02, T13 (`m5.test.ts`) | `routes-m5.ts`, `Drafts.tsx` | PASS (M5 audit) |
| FR-15 | Final re-check | F4 | P0 | M5 | US-13; AC-04, AC-06; M5-T03..T05, T11 | `sending.ts` | PASS (M5 audit) |
| FR-16 | Sending (email P0; WhatsApp P1) | — | P0 | M5 (email) | AT-SND-01–05; M5-T06..T12; M10-T08 | `sending.ts`, `email.ts` (Resend) | PASS for email, including one real email to the account inbox (M5-T12). WhatsApp: built in M13 (CHG-22, CHG-25); real delivery blocked by Meta (131031) |
| FR-17 | Response recording + paste a reply | F6 | P0 manual / P1 AI | M6 (manual), M7 (AI), M10 (from the mailbox) | M6-T01; M7-T12, T13 (`m7-unit.test.ts`, `m7.test.ts`); M10-T05 | `routes-m6.ts`, `routes-m7.ts`, `ai.ts`, `ReplyForm.tsx`, `AiHelp.tsx`, `Replies.tsx` | PASS (manual; AI with a stand-in AI). The real AI (OpenRouter key) isn't set yet: M10-T06 NOT RUN |
| FR-19 | Scheduling and escalation | F5 | P0 | M6 | AC-14; AT-JOB-01; AT-ESC-01; M6-T02..T05, T11 | `daily.ts`, `jobs.ts`, `routes-m6.ts` | PASS (M6) |
| FR-20 | Audit log | — | P0 | M6 | AT-AU group; M6-T06, T07 | `audit.ts`, `routes-m6.ts`, `Audit.tsx` | PASS (API and screen) |
| FR-21 | Dashboard and invoice views | — | P0 | M6, M8 (conversion), D75/D76 (v2/v3) | M6-T08..T10; M7-T18 (S1–S4); `m6-perf.test.ts`; `dash.test.ts`; `a11y.test.tsx` | `routes-dash.ts`, `routes-m6.ts`, `fx-home.ts`, `Dashboard.tsx`, `charts.tsx`, `Invoices.tsx` | PASS. Browser S1–S4 at 1440 and 375 px PASS since M7 (M6-T12 = M7-T18) |
| FR-23 | AI usage control | — | P1 | M7 | M7-T14 (`m7.test.ts`) | `routes-m7.ts` (`private.ai_take_slot`), table `ai_calls` | PASS (stand-in AI) |
| FR-24 | Employee invoice assignment | — | P1 | Not planned | — | — | Deferred |
| FR-25 | Payment-behaviour insight | — | P1 | Not planned | — | — | Deferred |
| FR-26 | Own-Gmail OAuth | — | P2 | Replaced by M10 | M10 tests | M10 reads the business mailbox through Composio, read only; reminders are still sent by Resend (D67) | Replaced by REQ-MAIL-001..006 |
| FR-27 | WhatsApp; Tally/Zoho sync | — | P1 / P2 | WhatsApp: **M13** (CHG-22, CHG-25). Accounting sync: M11 (QuickBooks, Xero, Zoho Books) | M7-T01..T11, T20, T21 DEFERRED; sync: see REQ-ACC | — | WhatsApp BUILT (M13), tested with a stand-in and the simulator; real delivery blocked by Meta. Sync: see M11 below |

## Clients page (M7 part C)
| Req | Description | Milestone | Tests | Code | Result |
|---|---|---|---|---|---|
| D51 | Clients list (owed per currency, flags, search) and one page per client | M7 | M7-T16, T17 (`m7.test.ts`) | `routes-m7.ts`, `Clients.tsx` | PASS |

## Design, currency and Settings (M8, D56–D62)
| Req | Description | Tests | Code | Result |
|---|---|---|---|---|
| REQ-FX-001 | Daily exchange rates (ExchangeRate-API open access) in `fx_rates`, written only by the background job | M8-T05, T06 (`m8.test.ts`, `m8-audit.test.ts`) | `fx.ts`, `jobs.ts` | PASS |
| REQ-FX-002 | Dashboard figures converted into the home currency for display only (≈, rates' date, credit) | M8-T01, T02, T07, T10 | `fx-home.ts`, `routes-dash.ts`, `Dashboard.tsx` | PASS |
| REQ-FX-003 | No usable rates or an unlisted currency → per-currency figures and the reason | M8-T03, T04 | `fx-home.ts` | PASS |
| REQ-UI-010 | Colour set F (D56), light and dark, WCAG AA | M8-T11 (`a11y.test.tsx`) | `index.css` | PASS |
| REQ-UI-011 | Fixed, foldable sidebar (D58, D62) | M8-T08 | `AppShell.tsx` | PASS |
| REQ-SET-001 | Settings area with sections; Health for staff only; old links redirect (D59) | M8-T09 | `Settings.tsx`, `App.tsx`, `Ops.tsx` | PASS |

## Create invoices (M9, D63–D66)
| Req | Description | Tests | Code | Result |
|---|---|---|---|---|
| REQ-INV-001 | New-invoice form, lines and one tax rate, live totals | M9-T01, T02 (`m9.test.ts`; web `invoiceMath.test.ts`) | `routes-m9.ts`, `invoice-math.ts`, `InvoiceForm.tsx` | PASS |
| REQ-INV-002 | Prefix + running number, skips imported numbers, unique per business | M9-T03 | `routes-m9.ts` | PASS |
| REQ-INV-003 | Draft → Issue; drafts never chased; issued invoices locked | M9-T04, T05, T11 | `routes-m9.ts`, migrations 2600–2800 | PASS |
| REQ-INV-004 | Void with a reason; re-issue as new; audited | M9-T06 | `routes-m9.ts` | PASS |
| REQ-INV-005 | PDF through the browser's Save as PDF (D65); no payment details | M9-T09 (web `invoicePdf.test.ts`) | `apps/web/src/lib/invoicePdf.ts`, `InvoiceDetail.tsx` | PASS |
| REQ-INV-006 | Business address, tax number, billing email, prefix; client address | M9-T10 | `app.ts` (/settings), `Settings.tsx` | PASS |
| REQ-INV-007 | Admins and Accounts team create/issue/void; Viewers read and download | M9-T07, T08 (`m9-audit.test.ts`) | `routes-m9.ts` | PASS |

## Client email inside NoChase (M10 Gmail, M10b Outlook; D67, D68, D70, D72 #7)
| Req | Description | Tests | Code | Result |
|---|---|---|---|---|
| REQ-MAIL-001 | One business mailbox connected by an Admin through Composio; others see the status | M10-T01, T02 (`m10.test.ts`) | `mail.ts`, `routes-m10.ts`, `Mailbox.tsx` | PASS (stand-in + live Gmail, M10-T10) |
| REQ-MAIL-002 | Client emails fetched live, nothing stored; Viewers see no emails (D68 #5) | M10-T03; M10b-T03 (`m10b.test.ts`) | `mail.ts`, `routes-m10.ts`, `Clients.tsx` | PASS for Gmail (live); Outlook stand-in only |
| REQ-MAIL-003 | Signed webhook keeps a marker only for a client's email, once | M10-T04; M10b-T04 | `routes-m10.ts`, migration 3500 | PASS for Gmail (live); Outlook stand-in only |
| REQ-MAIL-004 | Record or dismiss a new client email from Replies; AI suggests the type when the key is set | M10-T05 PASS; M10-T06 NOT RUN | `routes-m10.ts`, `Replies.tsx` | PASS, except the AI suggestion, which waits for the OpenRouter key |
| REQ-MAIL-005 | Reminders still sent by Resend with every safety check | M10-T08 | `sending.ts`, `email.ts` | PASS |
| REQ-MAIL-006 | Outlook beside Gmail, one mailbox at a time (M10b) | M10b-T01..T05 (`m10b.test.ts`) | `mail.ts`, `routes-m10.ts`, `Mailbox.tsx` | PASS with a stand-in; live test NOT RUN (needs Nasreen's test Outlook mailbox, M10b-T10) |
| — | One "Accounts email" for replies and invoices (M10b branch) | `m10.test.ts`, `m7.test.ts` | `app.ts` (/settings), `Settings.tsx` | PASS |
| FR-26 privacy | No email subject or body stored; logs carry no email text | M10-T07 | migrations 2900–3100 | PASS |

## Accounting sync (M11; D69, D71)
QuickBooks (gate 🟡) and Xero are built and merged. Zoho Books is being built in another session. The M11 folder belongs to the backend accounting session; the rows below summarise it.

| Req | Description | Tests | Code | Result |
|---|---|---|---|---|
| REQ-ACC-001 | One accounting tool per business, connected by an Admin through Composio | M11-T01 (`m11.test.ts`); `m11-xero.test.ts` | `accounting.ts`, `routes-m11.ts`, `Accounting.tsx` | PASS (stand-in) for QuickBooks and Xero |
| REQ-ACC-002 | Clients, open sales invoices, payments and credit notes come in (minor units, exponents) | M11-T02; `m11-xero.test.ts` | `accounting-sync.ts`, `accounting.ts` | PASS (stand-in) |
| REQ-ACC-003 | Matching by the tool's id, else by invoice number; clients by name; a repeat sync changes nothing | M11-T03 | `accounting-sync.ts` | PASS |
| REQ-ACC-004 | The books win for synced invoices; NoChase's own items stay | M11-T04 | `accounting-sync.ts` | PASS |
| REQ-ACC-005 | Daily sync before the daily check, plus Sync now; one at a time; logged | M11-T05 | `jobs.ts`, `routes-m11.ts`, migration 3200 | PASS |
| REQ-ACC-006 | Problems listed with reasons; the rest still syncs | M11-T06 | `accounting-sync.ts` | PASS |
| REQ-ACC-007 | Read only: no call writes to the books | M11-T07; `m11-xero.test.ts` | `accounting.ts` (read tools only) | PASS |
| REQ-ACC-020 | Invoices made in NoChase are created in Xero as drafts, only after an Admin approves exactly what is shown | M14-T01 to T05 (`m14.test.ts`) | `invoice-push.ts`, `routes-m14.ts` | PASS (stand-in); M14-L01 open |
| REQ-ACC-021 | Nothing is created twice: key, look-up before every new send, stopped workers recovered | M14-T07 to T09, V14-01, V14-02 | `invoice-push.ts`, `accounting-push.ts` | PASS (stand-in); M14-L01 open |
| REQ-ACC-022 | Once in Xero, Xero is the master: total, dates, payments and void follow; a deleted draft is unlinked | M14-T11, T12, T14, V14-03 | `accounting-sync.ts`, migration 20261216140000 | PASS (stand-in) |
| REQ-ACC-023 | One Push to Xero section; invoices and payments keep separate switches, settings and approvals; one history | M14-W01 to W03 (`a11y.test.tsx`) | `XeroPush.tsx`, `XeroInvoicePush.tsx`, `XeroPushParts.tsx` | PASS |
| Live | A real QuickBooks company; Xero's Demo Company; Zoho Books | M11-T10, M11-T11, Zoho test | — | NOT RUN: QuickBooks needs Nasreen's Intuit login, Xero needs the Demo Company connected, Zoho Books isn't built yet |

## UI and client-details decisions (D72–D77, live)
| Decision | What | Tests | Code | Result |
|---|---|---|---|---|
| D72 | Bigger dashboard box titles and the outstanding amount in red; greeting only on the dashboard; Settings menu fixed with a wrapping grid on phones; softer dark mode; a new client needs company, client name, contact number (country code) and a valid email; services list; #7 Outlook (M10b) | `d72.test.ts` (new-client fields, services); `a11y.test.tsx` | `routes-m9.ts`, `app.ts`, `InvoiceForm.tsx`, `Settings.tsx`, `Services.tsx`, `apps/web/src/lib/dialCodes.ts`, migration 3400 | PASS (API and web; browser checked at the M10b audit) |
| D73 | Title bar fixed while pages scroll; "Your company" section; invoice "Items"; audit log as cards on phones | `a11y.test.tsx`; browser check at 375/768/1440 px (M10b audit) | `AppShell.tsx`, `Settings.tsx`, `InvoiceForm.tsx`, `Audit.tsx` | PASS |
| D74 | Business profile in one form, with the business contact number; side Settings menu at every size; common services catalogue | `d72.test.ts` (D74 contact number); web 37/37 | `app.ts`, `Settings.tsx`, `Services.tsx`, `apps/web/src/lib/serviceCatalog.ts`, migration 3600 | PASS (live 2026-12-01) |
| D75 | Dashboard v2: money owed, Needs you today, four figures, Cash in, Chase first | `dash.test.ts`; web 37/37 | `routes-dash.ts`, `Dashboard.tsx`, `charts.tsx` | PASS (live) |
| D76 | Dashboard v3 lists: To do today (jobs for a person only); Who to remind next with Remind / Review reminder (drafts only, nothing sent) | `dash.test.ts`; web 37/37; laptop check | `routes-dash.ts`, `Dashboard.tsx` | PASS (live) |
| D77 | UI redesign, midnight blue + gold, dark by default (PR #4 steps 1–4, PR #7 phase B): dashboard with periods (7/30/90 days, month, 6 months) and recent activity; Ctrl+K search, bell and Create menu; card lists with skeleton, empty and error states; invoice list filters and sort; invoice form in four groups with a live preview; Priority as an action centre | `dash.test.ts` 9/9; web 48/48; screenshot passes at 375/768/1440 px (`ui-redesign/implementation-report.md`, `phase-b-report.md`) | `apps/web/src/**`, `routes-dash.ts` | PASS (live 2026-12-04) |
| AI draft | Fill an invoice from an email or a description: `POST /ai/invoice-draft` suggests fields only (never saves or issues); "AI isn't set up yet" while AI is off; onboarding asks for the business contact number | `ai-invoice-draft.test.ts` 8/8 | `routes-ai.ts`, `InvoiceForm.tsx`, migration 20261205000200 | PASS (live 2026-12-04; AI itself stays off until the OpenRouter key is added) |
| Security 2026-12 | Security review fixes (PR #3): approvals/deliveries guards, column grants, CORS and CSP, web sign-in hardening | `security-2026-12.test.ts` 11/11 | migration 20261205000100, `app.ts`, `apps/web/public/_headers` | PASS (live 2026-12-04; open items in `security-review-2026-12/report.md`) |

## Gap report Phase A (M12, "NoChase gap report: Phase 1 audit")
| Item | What | Tests | Code | Result |
|---|---|---|---|---|
| A1 | Approved reminders lose their approval and go back to draft when the accounts email changes, a different mailbox is connected (also after a failed sign-in), or the mailbox is disconnected; one with a send in progress or an unknown outcome keeps its status and can't be edited or rebuilt | `m12.test.ts` A1 (6 tests) | `sending.ts`, `app.ts`, `routes-m10.ts`, `routes-m4.ts`, `reminders.ts`, `Settings.tsx`, `Mailbox.tsx`, `Drafts.tsx` | PASS (test project) |
| A2 | A CSV can't change an invoice from the connected accounting tool | `m12.test.ts` A2 | `imports.ts` | PASS |
| A3 | No typed or CSV payment on such an invoice while the tool is connected | `m12.test.ts` A3 | `imports.ts`, `routes-m2.ts` | PASS (reversals: open question for Razeen) |
| A4 | Client page "Latest promise" reads recorded promises | `m12.test.ts` A4 | `routes-m7.ts`, `Clients.tsx` | PASS |
| A5 | "Not now" holds are audited and on the timeline | `m12.test.ts` A5 | `sending.ts` | PASS |
| A6 | The AI's reading of a reply is stored with the reply | `m12.test.ts` A6 | `routes-m6.ts`, `ReplyForm.tsx` | PASS (stored as sent by the browser: open question) |
| A7 | A date the AI worked out is flagged and must be ticked as checked | `m12.test.ts` A7 | `ai.ts`, `AiHelp.tsx`, `ReplyForm.tsx` | PASS |
| A8 | The daily check saves broken promises; more grace days reopen them; a late payment still keeps them | `m12.test.ts` A8 (3 tests) | `daily.ts`, `status.ts`, `reminders.ts`, `routes-m4.ts`, `routes-m3.ts`, `imports.ts`, `app.ts` | PASS |
| A9 | WhatsApp "Coming soon"; Zoho Books can't be chosen | `m12.test.ts` A9 | `routes-m11.ts`, `Settings.tsx`, `Accounting.tsx` | PASS |

## Non-functional requirements (PRD v2.1 §7)
| Req | Area | Milestone | Verification | Result |
|---|---|---|---|---|
| NFR-PERF | Dashboard ≤ 2 s, import ≤ 10 s | M2, M6 | `m2.test.ts` (1,000-row import), `m6-perf.test.ts`, `test-edge/load.ts` | PASS on the deployed test function (0.25–0.65 s). The local 10 s import check is timing-sensitive on the shared test database (V2-01) |
| NFR-REL | Deterministic, idempotent, job safe to re-run | M3, M5, M6 | M5-T07, M6-T03, M11-T03 | PASS |
| NFR-SEC | JWT, webhook signatures, secrets, validation, rate limits | M1, M5, M7, M10 | `auth.test.ts`, `m1-audit.test.ts`, M10-T04 (signed webhook) | PASS; security review 2026-12 fixes live 2026-12-04 (`security-review-2026-12/report.md`, some items wait on Nasreen and Razeen) |
| NFR-PRIV | Synthetic data, redaction, no credentials | All | M7-T12, M10-T07 | PASS |
| NFR-AUTHZ | Roles in API and RLS | M1 onward | Viewer/Member 403 tests in each milestone | PASS |
| NFR-TENANT | business_id + RLS + views | M1 onward | `m1.test.ts` (every table and view), foreign-id 404 tests in M2–M11 | PASS |
| NFR-DELIV | Outbox, one send per approval, daily limit | M5 | M5-T06, T07, T10 | PASS |
| NFR-INTEG | Integer money, constraints, transactions | M2, M9 | `m2.test.ts`, M9-T01, migrations 2700/2800 | PASS |
| NFR-A11Y | WCAG 2.2 AA target | M1, M6, M8 | `a11y.test.tsx` (axe), contrast scans | PASS on the checked screens |
| NFR-LOG | JSON logs, job summary | M6 | M6-T11 | PASS |
| NFR-BACKUP | Manual dump before demos | M7 | M7-T19, `scripts/backup-db.mjs`; backups before each rollout | PASS |

## New requirements created by this plan (no PRD ID existed)
| Req | Description | Source | Milestone | Result |
|---|---|---|---|---|
| REQ-SEC-001 | Every view `security_invoker = true`; RLS tests through every view | Audit C1 | M1 | PASS 2026-11-22 (M1-T03, T04) |
| REQ-SEC-002 | Verify webhook signatures before use | PRD §9.7 (made testable) | M5, M7, M10 | PASS for the Composio mail webhook (M10-T04). Resend delivery webhooks not built (V5-13); WhatsApp webhook: `m13-edge`, `m13-unit` |
| REQ-OPS-001 | `GET /health` + login-page warm-up + loading placeholders | PRD §9.2 | M1 | PASS 2026-11-22 (M1-T10) |
| REQ-OPS-002 | "Run daily job now" button (Admin) | PRD §9.6 | M6 | PASS (M6-T05) |
| REQ-OPS-003 | Backend connects through the Supabase session pooler | Audit M2 | M1 | PASS 2026-11-22 (M1-T11) |
| REQ-DATA-001 | Rules module reproduces all 20 fixture results of `reference_rules.py` | Testing strategy | M3 | PASS (`m3-rules.test.ts`) |
| REQ-UI-001 | Design tokens from the approved reference | UI gate | M1, M8 | PASS (tokens in `apps/web/src/index.css`; colour set F in M8) |
| REQ-UI-002 | Every status has a text label; no sideways scroll at 375 px | PRD §8.1 | M1 onward | PASS (M1-T12, T13; re-checked at each audit) |
| REQ-SAFE-001 | Backend recipient allowlist (account inbox, simulation addresses) | PRD C6 + audit H1 | M5 | PASS (M5-T08, also live on the test project) |

## Terms mapping (PRD v1 → v2)
| v1 (Task 3 acceptance doc) | v2 / build |
|---|---|
| paid (lifecycle) | settled |
| 2-decimal currency list | All active ISO currencies (D7) |
| Australia/Sydney (test time zone) | Business time zone; tests keep Sydney where expected results depend on it |
| "never converted" (D44) | Display-only conversion on the dashboard (D57, CHG-20); stored amounts never converted |


## Milestone 13: WhatsApp (D79, D81, D82; plan in milestone-13-whatsapp)
| Requirement | What | Where | Tests |
|---|---|---|---|
| REQ-WA-001/002 | Provider, safety order, one daily limit, no retry of an unclear outcome | `whatsapp.ts`, `sending.ts`, migration `messages_sent_today` | `m13-unit` U01/U07, `m13-edge` E4, E7, E9 |
| REQ-WA-003/004 | Opt-in record, Remind by, email fallback | `routes-whatsapp.ts`, `reminders.ts`, `WhatsApp.tsx` | `m13` group 1, `m13-edge` E6, E11, W01 |
| REQ-WA-005/006/007 | Same approval and final re-check; shared 7-day gap; window or template | `sending.ts`, `templates.ts` | `m13` group 1, `m13-edge` E3, E5 |
| REQ-WA-008 | Signed webhook, handshake, statuses | `routes-whatsapp.ts`, `whatsapp-flow.ts`, `whatsapp_delivery_status` | `m13-unit` U02/U03, `m13-edge` E1, E8, E10 |
| REQ-WA-009 | Replies are proposals; I will pay / more time / query / already paid | `whatsapp-flow.ts` | `m13` 2A to 2D, `m13-edge` E2, W02 |
| REQ-WA-010 | STOP at once, WhatsApp only | `whatsapp-flow.ts` | `m13` 2E, `m13-edge` E7 |
| REQ-WA-011 | 131026 and 131031 | `whatsapp_delivery_status`, `handleStatus` | `m13-edge` E8 |
| REQ-WA-012 | Settings tile, no secret | `routes-whatsapp.ts`, `WhatsAppTile` | `m13-edge` E10, W03 |
| REQ-WA-013/014 | Audit trail; email unchanged | `writeAudit` calls; earlier test files | `m13` audit checks, regression run |
