# Milestone 9 tests

| Test ID | Requirement | Description | Expected | Status |
|---|---|---|---|---|
| M9-T01 | REQ-INV-001 | Line and tax maths: quantities with decimals, half-up rounding, 0/2/3-decimal currencies, large amounts | Exact minor units; total = subtotal + tax | PASS |
| M9-T02 | REQ-INV-001 | Create a draft with a new client and billing email | Client and contact created; draft saved; audited | PASS |
| M9-T03 | REQ-INV-002 | Next number skips numbers used by imports; changed number must be unique; two creates at the same moment | Distinct numbers; duplicate refused with a clear message | PASS |
| M9-T04 | REQ-INV-003 | Draft isn't in balances, priority, reminders or the dashboard; after Issue it is | As described | PASS |
| M9-T05 | REQ-INV-003 | Editing an issued invoice | Refused (409) | PASS |
| M9-T06 | REQ-INV-004 | Void with a reason; void with payments refused; re-issue as new | As described; audited | PASS |
| M9-T07 | REQ-INV-007 | Viewer: create/edit/issue/void 403 before the body; download allowed | As described | PASS |
| M9-T08 | tenancy | Another business's invoice id on every new route | 404 + security audit event | PASS |
| M9-T09 | REQ-INV-005 | PDF: every field present; no bank/card/UPI text; many lines → second page; ₹ € £ ¥ and Hindi/Tamil names render | As described | PASS |
| M9-T10 | REQ-INV-006 | New Business and Client fields saved (Admin only for Business) | As described | PASS |
| M9-T11 | REQ-INV-003 | Issued created invoice → overdue → Priority → reminder draft passes the fact check | Same as imported | PASS |
| M9-T12 | UI | New-invoice form and invoice page: accessibility checks; no sideways scroll at 375 px | Pass | PASS |
| M9-T13 | regression | Full API, web, browser and Python checks | All pass | PASS |

Results (audit, 2026-11-30): all PASS. API 492/492 (m9 20/20, m9-audit 13/13), web 35/35, Python 272/272; see `validation-report.md`.
