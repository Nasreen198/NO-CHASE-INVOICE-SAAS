# Milestone 8 tests

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M8-T01 | REQ-FX-002 | Conversion maths: USD→INR, JPY (0 decimals) and KWD (3 decimals) to INR; amounts beyond JS safe integers | Exact half-up results in home minor units | PASS |
| M8-T02 | REQ-FX-002 | `/dashboard/outstanding` with INR home and USD + EUR invoices | `converted.total_minor` = sum of converted balances; buckets add up; per-currency rows unchanged | PASS |
| M8-T03 | REQ-FX-003 | No rates / rates 8 days old | `converted` null with reason `no_rates` / `stale_rates` | PASS |
| M8-T04 | REQ-FX-003 | A currency missing from the rates | listed in `not_converted`; total excludes it and says so | PASS |
| M8-T05 | REQ-FX-001 | `fx_refresh` with a fake provider; run twice | saved once per day (upsert); bad payload → job fails, nothing saved | PASS |
| M8-T06 | REQ-FX-001 | Browser role can't write `fx_rates` or call `fx_save`; signed-in users can read | permission denied / rows visible | PASS |
| M8-T07 | REQ-FX-002 | `/dashboard/overview` received series converted | per-day home amounts; total matches | PASS |
| M8-T08 | REQ-UI-011 | Sidebar folds and unfolds; remembered after reload; every item keeps an accessible name | pass | PASS |
| M8-T09 | REQ-SET-001 | Settings sections for Admin, Member, Viewer; Health only for staff; /audit, /team, /ops redirect | pass | PASS |
| M8-T10 | REQ-FX-002 | Dashboard shows ≈ converted figure, chips per currency, rates' date and credit; fallback note without rates | pass | PASS |
| M8-T11 | REQ-UI-010 | Accessibility checks (axe) on Dashboard and Settings in light and dark | no violations | PASS |
| M8-T12 | all | Browser S1–S4 at 1440 and 375 px still passes; no sideways scrolling | pass | PASS |
| M8-T13 | regression | Full API and web suites | all pass | PASS (458/459; the one failure is the known V2-01 import timing from this PC) |

Results (audit, 2026-11-29): M8-T01..T12 PASS (`m8.test.ts` 8/8, `m8-audit.test.ts`, web 28/28 incl. M8-T08/T09/T10, browser 2/2, contrast computed for every token pair after V8-W1/W2). M8-T13: see `validation-report.md` (Regression Testing).
