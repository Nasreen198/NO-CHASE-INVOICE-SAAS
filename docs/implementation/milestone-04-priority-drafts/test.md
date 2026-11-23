# Milestone 4: Priority and drafts (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M4-T01 | FR-11 | Priority order | Fixtures | GET /priority | Ranked with reason; ties by earlier due date | Broken promise first; reason sentences; same order twice; deterministic comparator | PASS | m4-unit + m4.test.ts | — |
| M4-T02 | FR-12 | Combined draft | Customer with 2 ready INR invoices | Generate | One draft, total = sum of balances | One draft, both invoices, 'Total outstanding: $850.00' | PASS | m4-unit + m4.test.ts | — |
| M4-T03 | FR-12 | Mixed currencies | Customer with INR + USD | Generate | Two totals; no combined figure | 'Total outstanding: ₹5,000.00 and $100.00' (two totals) | PASS | m4-unit + m4.test.ts | — |
| M4-T04 | FR-12 | Fact-check catches wrong amount | Draft text edited to a wrong amount | Run fact-check | Blocked with the named problem | 8/8 seeded errors caught and named (amounts, total, missing/foreign invoice, dates) | PASS | m4-unit + m4.test.ts | — |
| M4-T05 | FR-12 | Policy check | Text with 'late fee' / legal threat | Run policy check | Blocked | 'late fee', 'legal action', links blocked; phrase named | PASS | m4-unit + m4.test.ts | — |
| M4-T06 | FR-12 | Missing PO | Invoice with missing_po hold | Generate | PO-request template used | PO-request template ('PO number needed: …') | PASS | m4-unit + m4.test.ts | — |
| M4-T07 | FR-13 | No billing contact | Customer without billing contact | Generate | Blocked 'No billing contact' | 409 'No billing contact' | PASS | m4.test.ts | — |
| M4-T08 | FR-12 | Held invoice excluded | Customer's only invoice gets a hard stop (dispute) after drafting | Re-evaluate | Draft cancelled | Draft cancelled: 'Nothing is ready to chase for this client (Disputed)' | PASS | m4.test.ts | — |
| M4-T09 | Regression | M1–M3 suites + Python checks | — | Run all | All pass | API 285/285, web 12/12, checks pass | PASS | full vitest run 2026-11-23 | — |
