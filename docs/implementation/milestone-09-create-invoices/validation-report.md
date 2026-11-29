# Milestone Validation Report

## Milestone
Milestone 9: create invoices (branch `milestone-09-create-invoices`). Scope: `milestone.md`, decisions D63, D64 and D65, change CHG-21.

## Date
2026-11-30

## Auditor
Claude (Prompt 2), with two independent reviewers (API/database and website) who read the diff without the builder's conclusions.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No P0 or P1 issues; both P2s are fixed and tested.
- Remaining items are P4 and listed below.
- Not live yet: migrations 2600, 2700 and 2800 are on the **test** project only.

## Requirements Coverage
| ID | Requirement | Where | Test | Status |
|---|---|---|---|---|
| REQ-INV-001 | Form: client (existing or new), currency, dates or terms, PO, lines, one tax rate, notes, live totals | `InvoiceForm.tsx`, `invoiceMath.ts`, `routes-m9.ts`, `invoice-math.ts` | M9-T01/T02; web form test types values and checks totals; parity test | **PASS** |
| REQ-INV-002 | Prefix + running number, skips used numbers, changeable while a draft, unique | `private.invoice_number` (2600, 2700) | M9-T03; numbers past 9999; look-alike numbers | **PASS** (after V9-A1) |
| REQ-INV-003 | Draft → Issue: drafts never chased; issued under the normal rules; issued invoices locked | routes, freeze trigger (2700) | M9-T04/T05/T11; frozen-invoice tests | **PASS** |
| REQ-INV-004 | Void with a reason (refused with payments or credit notes); audited | `POST /invoices/:id/void` | M9-T06; credit-note test | **PASS** (after V9-A4) |
| REQ-INV-005 | PDF in the approved layout, no payment details | `invoicePdf.ts` (D65: browser Save as PDF, own tab) | M9-T09 unit tests; manual check; Nasreen saw the print window on her PC | **PASS** |
| REQ-INV-006 | Business address, tax number, billing email, prefix; client address | `app.ts` settings, `PATCH /clients/:id/address`, Settings and Clients pages | M9-T10; address audit test | **PASS** |
| REQ-INV-007 | Admins and Accounts team write; Viewers read and download | `requireRole` before the body; Viewer notice on the form | M9-T07 | **PASS** |

**7 of 7 verified.**

## Functional Testing
- **API (test project, synthetic data):** `m9.test.ts` 20/20 and `m9-audit.test.ts` 13/13. They cover:
  - maths for 0, 2 and 3 decimals;
  - draft, edit, discard, issue and void;
  - numbering, including two at once, past 9999 and look-alikes;
  - the import guard;
  - roles and other businesses;
  - frozen issued invoices and lines only on drafts, enforced by the database for the API's own role;
  - totals checked at commit;
  - void with a credit note;
  - imported invoices refused by the new routes;
  - audit content and validation edges.
- **Website:** 35/35. Includes the form's accessibility check while typing values and checking totals, the printable page (escaping, no payment details, DRAFT and VOID marks) and maths parity with the API.
- **Manual checks**, locally against the test project:
  - made the approved example (₹75,000 + GST 18% = ₹88,500), saved it as a draft and issued it;
  - the PDF page;
  - Tamil and Hindi text, and a `<script>` tag shown as text;
  - a blocked new tab shows a clear message;
  - Nasreen clicked Download PDF on her PC and got the Windows print window ("Microsoft Print to PDF").

## Implementation Testing
- Type checks clean (API, web), `deno check` clean, web production build clean.
- Totals are computed once in the API and checked again by the database.

## Integration Testing
- No new outside service.
- The PDF uses the browser's own print, so no library or font download.
- The live site's security headers forbid frames, so the PDF opens in its own tab (V9-W1).

## Regression Testing
| Check | Result |
|---|---|
| API, every file run on its own | **492/492** across 23 files |
| Web | 35/35 |
| Browser S1–S4 (1440 and 375) | 2/2 (before the audit fixes; the fixes don't touch those pages' flows) |
| Python reference checks | 272/272 |
| Deno check, web build | Clean |

One build mistake was found and fixed during the audit. Migration 2700's totals check read a field the invoices table doesn't have, so every invoice insert on the test project failed for a few minutes. Migration 2800 fixed it, and M1, which ran in that window, was re-run: 54/54. Nothing touched demo.

## Database Validation
- **`invoice_lines`:**
  - RLS like every business table;
  - linked to the same business;
  - insert and delete only while the invoice is a draft.
- **Created invoices:**
  - **frozen once issued** (a trigger refuses content changes and any return to draft);
  - **totals checked at commit:** each line = round(qty × price), subtotal = sum of lines, tax = round(subtotal × rate / 100), total = subtotal + tax.
- **Numbering:** under the business row lock; at least 4 digits, longer past 9999; capped search with a clear error.
- **`discard_draft`:** only created drafts with no payments or reminders.

## Migration Validation
New files only: 2600 (feature), 2700 (audit fixes), 2800 (fix for 2700). All three are on test; demo gets them at the rollout.

## Security Review
**Checked:**
- roles before the body on every new write route;
- tenant isolation (404 and logged);
- the database refusing writes the routes would also refuse;
- every interpolation in the printable page escaped, including money;
- no frames used, so the page can't be framed;
- no payment details anywhere;
- input patterns valid under the browsers' `v` flag.

**Not checked:** a penetration test; printing on iOS Safari and Android devices themselves. The PDF tab uses the standard print path; on phones, use Print or Share in the browser.

## Performance Review
- Creating an invoice: about 6 queries plus one per batch of lines (one statement).
- The totals check runs once per changed invoice at commit.
- Web bundle 712 kB (200 kB gzip).

## Responsive Validation
No sideways scrolling at 375, 768, 1280 and 1920 px on New invoice, Edit draft, the invoice page, Invoices, Settings → Business and the client page. The lines table scrolls inside a labelled, focusable area on narrow screens.

## UI/UX Comparison
- The PDF matches the approved picture (D64).
- Deviation: the PDF opens in a new tab and uses the print window (D65, Nasreen's choice).

## Forecasted Testing
- **10,000+ invoices per business:** numbering works.
- **Two people at once:** different numbers; edits serialised (last one wins, P4).
- **Very long names and notes:** they wrap.
- **Non-Latin text:** renders.
- **Pop-ups blocked:** a message tells the person to allow them.

## Code Quality Review
- Maths is shared by name between web and API and checked by a parity test.
- No TODOs added.

## Documentation Review
Updated: `implementation-report.md`, `test.md`, `decisions.md` (D65), this report.

## Unauthorized Assumptions
To confirm as **D66** (choices made while building):
1. A discarded draft's number isn't reused.
2. Typed invoice numbers can't differ from existing ones only in letter case.
3. "Download PDF" opens a new tab, and pop-ups must be allowed.
4. Viewers can download the PDF.
5. Invoice numbers have at least 4 digits (INV-0001).

## Issues Identified
| ID | Sev | Issue | Status |
|---|---|---|---|
| V9-A1 | P2 | Numbers past 9999 cut to 4 digits, then the search could loop | **Fixed** (2700); test |
| V9-W1 | P2 | PDF from a hidden frame: unreliable on phones, Safari and Firefox, and frames are forbidden by the live site | **Fixed:** own tab; blocked-tab message |
| V9-A2 | P3 | The database let lines be added to issued invoices, and content change | **Fixed:** insert policy plus freeze trigger; tests |
| V9-A3 | P3 | The database checked only total = subtotal + tax | **Fixed:** full totals check at commit; tests |
| V9-A4 | P3 | Void ignored credit notes | **Fixed:** uses the balance view; test |
| V9-W2 | P3 | Input patterns invalid under the browsers' `v` flag | **Fixed** |
| V9-W3 | P3 | Accessible names didn't contain the visible labels | **Fixed** |
| V9-W4 | P3 | Viewers saw a working form by URL | **Fixed:** read-only notice |
| V9-W5 | P3 | Blank totals gave no reason | **Fixed:** says which line and why, politely announced |
| V9-W6 | P3 | The form test didn't type values; no parity test | **Fixed** |
| V9-A6..A8, V9-W7..W14 | P4 | Look-alike numbers; audit of draft lines; validation edges; money escaping; trimming; notes line breaks; empty terms; spaces-only tax; number overwritten while loading; heading link; issued date time zone; lines table keyboard access | **Fixed** |
| V9-A9 | P4 | Two people editing one draft: the last save wins | **Open:** rare for drafts |
| V9-A10 | P4 | A future issue date can be issued | **Open:** product decision, not in the spec |
| V9-A11 | P4 | No "copy to a new invoice" after voiding | **Open:** make a new invoice by hand |
| V9-W15 | P4 | Focus after removing a line goes to the page | **Open** |

## Issues Fixed
V9-A1 to A8 and V9-W1 to W14.

## Remaining Issues
V9-A9, A10, A11 and W15 (P4). D66 to confirm. None blocks M10.

## Risk Assessment
- **Low.** Created invoices follow the same rules as imported ones, and the database now enforces their totals and freeze.
- Phone printing depends on each phone's print or share menu.

## Requirement Traceability Status
`test.md` M9-T01..T13 → code → tests → this report.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No P0 or P1; both P2s fixed.
- Regression 492/492.
- Remaining items are P4.
- D66 to confirm.
- Not live until the rollout.

## Permission to Proceed
**YES**, with the documented non-blocking issues, after the rollout:
1. Back up demo.
2. Apply migrations 2600, 2700 and 2800 to demo.
3. Nasreen deploys the function (test, then demo).
4. Read-only checks.
5. Merge to `main`.

## Rollout (2026-11-30)
Milestone 9 is live.
1. **Backup of demo** before any change: 499 rows; restore check PASS (39 links).
2. **Migrations 2600, 2700 and 2800 applied to demo.** Demo and test have identical migrations and policy counts.
3. **Function deployed by Nasreen:** test, then demo. On test, a synthetic user through the deployed server:
   - created INV-0001 (₹1,180.00), and the full example totals were exact;
   - issued it (status "Sent: due 2026-12-30");
   - editing the issued invoice was refused (409 `not_a_draft`);
   - voided it.
4. **Demo read-only checks:**
   - health 200; the new routes ask for sign-in;
   - the 21 existing invoices are all `source = import`, unchanged;
   - the prefix is `INV-` and the counter is at 1;
   - the freeze and totals triggers and the draft-only line policies are present.
5. **Merged to `main`** (1a47936). Cloudflare Pages served the new build shortly after.

D66 approved by Nasreen (2026-11-30). M10 (Composio mail) next to plan.
