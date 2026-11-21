# Milestone 4: Priority and drafts (test.md)

Strategy and levels: `../testing-strategy.md`. Statuses: NOT RUN / PASS / FAIL / BLOCKED. Every PASS needs evidence.

| Test ID | Requirement | Description | Preconditions | Steps | Expected | Actual | Status | Evidence | Notes |
|---|---|---|---|---|---|---|---|---|---|
| M4-T01 | FR-11 | Priority order | Fixtures | GET /priority | Ranked with reason; ties by earlier due date | — | NOT RUN | — | — |
| M4-T02 | FR-12 | Combined draft | Customer with 2 ready INR invoices | Generate | One draft, total = sum of balances | — | NOT RUN | — | — |
| M4-T03 | FR-12 | Mixed currencies | Customer with INR + USD | Generate | Two totals; no combined figure | — | NOT RUN | — | — |
| M4-T04 | FR-12 | Fact-check catches wrong amount | Draft text edited to a wrong amount | Run fact-check | Blocked with the named problem | — | NOT RUN | — | — |
| M4-T05 | FR-12 | Policy check | Text with 'late fee' / legal threat | Run policy check | Blocked | — | NOT RUN | — | — |
| M4-T06 | FR-12 | Missing PO | Invoice with missing_po hold | Generate | PO-request template used | — | NOT RUN | — | — |
| M4-T07 | FR-13 | No billing contact | Customer without billing contact | Generate | Blocked 'No billing contact' | — | NOT RUN | — | — |
| M4-T08 | FR-12 | Held invoice excluded | Customer's only invoice gets a hold after drafting | Re-evaluate | Draft cancelled | — | NOT RUN | — | — |
| M4-T09 | Regression | M1–M3 suites + Python checks | — | Run all | All pass | — | NOT RUN | — | — |
