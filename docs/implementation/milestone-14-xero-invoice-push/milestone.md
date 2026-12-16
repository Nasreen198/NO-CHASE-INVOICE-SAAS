# Milestone 14 (plan): send NoChase-made invoices to Xero

Branch `xero-invoice-push-plan`, written 2026-12-15. Builds on M9 (invoices made in NoChase), M11 (the Xero pull) and M12 (payment push, branch `milestone-12-xero-two-way`, PR #14, live test M12-L01 passed on 2026-12-15).
The number 14 is used because `milestone-13-whatsapp` is already taken.

> **Status (2026-12-16): built on branch `milestone-14-xero-invoice-push`, tested on TEST with a stand-in for Xero, audited 🟡 (`validation-report.md`); M14-L01 passed except for its clean-up step; deployed, but switched off on the live site.** See `implementation-report.md`, including where the build differs from this plan.
>
> **Approvals so far:** Razeen approved, as relayed by Nasreen in chat on 2026-12-15:
> - **D82 #1:** NoChase-made invoices may be created in Xero. This replaces D79 #7.
> - **D82 #2:** push may also run on Nasreen's own Xero test organisation "Nochase", which holds only made-up data, and from the live (demo) project. This widens D79 #13.
>
> Nasreen also said Razeen approved "the details too". This plan didn't exist yet, so the details were written as recommendations, and **Nasreen confirmed on 2026-12-15 that #3–#15 are as recommended** ("Yes, as recommended"). D82 is decided. Next: evidence E10–E15 (§6), then the build.

## Contents
1. What exists today (audit)
2. What Xero and Composio allow
3. Decisions (D82)
4. Design: flow, database, API, duplicates and uncertain outcomes, pull changes
5. Screens
6. Test plan
7. Order of work, and who does what
8. Risks and open questions

---

## 1. What exists today (audit, 2026-12-15, branch `milestone-12-xero-two-way` 00b840b)

| Part | Where | What matters for this milestone |
|---|---|---|
| Invoices made in NoChase (M9) | migration `20261129002600_m9_create_invoices.sql`, `routes-m9.ts` | Each invoice has `source = 'created'`. It goes from **draft** (editable, never chased) to **issued** (`lifecycle = 'open'`, locked) and can be **voided**. **One tax rate per invoice** (`tax_rate`, `tax_minor`). Lines are `invoice_lines` (description, quantity numeric(12,3), unit price in minor units, line total). Numbers are the business's prefix plus a running number (e.g. `NC-1006`), unique per business |
| Services list | migration `20261130003400_services_list.sql` | **Names only.** No price, no account code, no tax |
| Clients | `customers` (name, address), `contacts` (billing email) | `customers.external_provider/external_id` link a client to a Xero contact (M11) |
| The pull (M11) | `accounting.ts`, `accounting-sync.ts` | Reads only **approved sales invoices** (ACCREC). It skips DRAFT and SUBMITTED. It matches by Xero id first, then by number. **A Xero invoice whose number matches a NoChase-made invoice is not linked.** The sync lists "This number is used by an invoice made in NoChase; nothing was changed" (`accounting-sync.ts`, the `e.source === "created"` check) |
| Payment push (M12) | `accounting-push.ts`, `routes-m12.ts`, migration `20261210000100_m12_xero_push.sql` | Built and tested live: the separate write connection, Admin approval, the two switches, `accounting_push_items` (`kind = 'payment'` only) with attempts, the Idempotency-Key, the reference marker, and reconcile-before-retry. Composio's raw-request route is proven (E2–E8, `milestone-12-xero-two-way-sync/next-steps.md` §3) |
| Payments on NoChase-made invoices | — | **Can't be pushed today:** a payment push needs the invoice's Xero id, and a NoChase-made invoice has none |

**Finding A, the "import into Xero" workaround doesn't link.** Suppose someone creates `NC-1006` in Xero by hand or by import. The pull then finds NoChase's own `NC-1006` (`source = 'created'`), refuses to link it, and lists a problem. So for invoices made in NoChase, the only way to link them to Xero is this milestone: NoChase creates the invoice in Xero and keeps the id Xero returns.

**Finding B, there are gaps in the data.** NoChase has no sales account and no Xero tax rate on its invoices, and Xero needs both on every line. A business's settings must fill them in (§3, #9).

---

## 2. What Xero and Composio allow

These facts are from Xero's developer documentation, as read for M12 (2026-12-09), and from the live runs E2–E8. Items marked **(to check)** are confirmed on the Demo Company before the build relies on them, as E1–E9 were for payments (§6, E10–E15).

| Topic | Fact |
|---|---|
| Create an invoice | `PUT /Invoices` (or `POST`): `Type: ACCREC`, `Contact` (`ContactID`), `Date`, `DueDate`, `InvoiceNumber`, `Reference`, `CurrencyCode`, `LineAmountTypes` (`Exclusive`, `Inclusive`, `NoTax`), `Status` (`DRAFT`, `SUBMITTED` or `AUTHORISED`), and `LineItems` (`Description`, `Quantity`, `UnitAmount`, `AccountCode`, `TaxType`). The answer returns `InvoiceID`, `Total`, `TotalTax` and `Status` |
| Idempotency | The same `Idempotency-Key` header as payments: 6 minutes, 128 characters at most. It's proven for payments (E7, E8). For invoices: **(to check, E10)** |
| Invoice number | Xero uses the number it's given. Whether Xero refuses a duplicate number through the API: **(to check, E11)**. NoChase looks the number up before creating anyway (§4.4) |
| Contacts | `GET /Contacts?where=Name=="…"`, `PUT /Contacts` (`Name`, `EmailAddress`, `Addresses`). Xero requires contact names to be unique. Creating an existing name: **(to check, E12)** |
| Tax | `GET /TaxRates` lists the organisation's own tax types (they differ by country), each with an effective rate. By default Xero rounds tax per line; NoChase rounds once on the subtotal. So totals can differ: **confirmed by E13** |
| Accounts | `GET /Accounts`: sales lines need an account of class REVENUE |
| Currencies | An invoice may only use a currency the organisation has added. Foreign currencies need Xero's multi-currency feature, which depends on the plan: **(to check, E14)** |
| Status changes | DRAFT → SUBMITTED, AUTHORISED or DELETED; AUTHORISED → VOIDED (unpaid). Payments apply only to AUTHORISED invoices |
| Plan limits | Xero's "Early" plan approves only 20 sales invoices a month. Rate limits as in M12 (60 calls a minute, 1,000 a day on the free app plan) |
| Scopes | Writing invoices needs `accounting.invoices`; creating contacts needs `accounting.contacts`; accounts, tax rates and currencies need `accounting.settings.read`. They're added to the **write** auth config ("Xero push (test)"), and the Admin signs in again |
| Composio | Writes use the same raw-request route as payments (`POST /api/v3.1/tools/execute/proxy`), with Xero's own status, headers and body (E2–E6) |

---

## 3. Decisions (D82, for Razeen)

The one-page version for Razeen is `d82-decision-review.md`.

| # | Decision | Status (all decided 2026-12-15) | Alternatives |
|---|---|---|---|
| 1 | **Replace D79 #7:** NoChase-made invoices may be created in Xero | **Approved by Razeen 2026-12-15** (relayed by Nasreen) | Keep them out of Xero |
| 2 | **Widen D79 #13:** besides the Demo Company, push (payments, and invoices once built) may run on Nasreen's "Nochase" Xero test organisation, which holds only made-up data, including from the live (demo) project | **Approved by Razeen 2026-12-15** (relayed by Nasreen). A customer's real books still need a separate yes | — |
| 3 | Policy | **Confirmed:** **A person approves every invoice; nothing is sent automatically.** The Admin and the Accounts team prepare, only an Admin approves (as D79 #2 and #3) | Send on Issue automatically |
| 4 | Status in Xero | **Confirmed:** **DRAFT.** The accountant checks and approves it in Xero, so NoChase never posts to the books on its own. Once it's approved in Xero, the pull links it and its payments can be pushed | AUTHORISED straight away: fewer steps, but NoChase posts revenue to the books |
| 5 | Which invoices | **Confirmed:** **Issued (open) NoChase-made invoices only**, including those issued before this feature. Never NoChase drafts, voided invoices, or imported or synced invoices | Also send NoChase drafts |
| 6 | Who's the master after sending | **Confirmed:** **Xero** (D71 #3). Once sent, the invoice is locked in NoChase. Changes and voids happen in Xero, and the pull brings them in | NoChase stays the master |
| 7 | Number | **Confirmed:** **Keep NoChase's number** (`NC-1006`) as Xero's invoice number. If Xero already has that number, the invoice is **blocked** and a person decides | Let Xero number it |
| 8 | Client | **Confirmed:** Use the client's **existing Xero link** if it has one. Otherwise look for **one Xero contact with the same name** (ignoring case and spaces). If none is found, **create the contact** (name, billing email, address) as part of the same approval, and the approval says so. If several match, the invoice is **blocked** and a person picks | Always create a new contact |
| 9 | Sales account and tax | **Confirmed:** An Admin chooses **one sales account** and **maps each NoChase tax rate to a Xero tax rate** with the same percentage (Xero page, settings). A rate with no mapping **blocks** the invoice and says why. Lines go to Xero tax-exclusive | One account per service (later, if needed) |
| 10 | Total check | **Confirmed:** After creating it, NoChase compares Xero's total with its own. If they differ (rounding, see Tax in §2), the item is "**In Xero, total differs**" and a person checks before approving it in Xero. A draft makes that safe | Refuse to send when rounding could differ |
| 11 | Currency | **Confirmed:** **Only currencies the Xero organisation has.** Otherwise the invoice is blocked with the reason | — |
| 12 | Voiding or deleting | **Confirmed:** **Not sent.** After sending, a void in NoChase isn't offered; the invoice page says "void it in Xero". A draft deleted in Xero is listed for a person, and NoChase changes nothing (like D79 #5) | Send voids |
| 13 | Switches | **Confirmed:** The server flag `ACCOUNTING_PUSH_ENABLED`, plus a **separate per-business switch "Send invoices to Xero"**, off by default. Payment push and invoice push are switched on separately | One business switch for both |
| 14 | Scopes | **Confirmed:** Add `accounting.invoices` and `accounting.contacts` to the **write** auth config. An Admin signs in again when switching on | A third auth config |
| 15 | Duplicate protection | **Confirmed:** Look up the **invoice number** in Xero before every create and every retry, and send an Idempotency-Key. The Reference field carries the PO number, as on the PDF; no marker, because Reference is shown to the client | A marker in Reference |

---

## 4. Design (D82 #3–#15 confirmed 2026-12-15)

### 4.1 The flow
1. An invoice is issued in NoChase (M9, unchanged).
2. On the invoice page, an Admin or Accounts team member presses **Send to Xero**. NoChase prepares it, reading only:
   - the connection, organisation and switches;
   - the client match (#8);
   - the account and tax mapping (#9);
   - the currency (#11);
   - whether the number is free (#7).

   The approval shows exactly what goes to Xero: contact (existing or new), number, dates, lines, tax type, total and status DRAFT. It's saved with a hash of that content.
3. An Admin **approves** it. If anything in the content changed after preparing, the approval is refused and it's prepared again (the same idea as F3).
4. A job sends it:
   - check: the organisation, and that the number is still free;
   - create the contact, if the approval said so;
   - `PUT /Invoices` with the Idempotency-Key;
   - record the `InvoiceID` and Xero's total and status, and compare the total (#10).
5. NoChase links the invoice (`external_provider = 'xero'`, `external_id = <tenant>:<InvoiceID>`) and the client, if a contact was created or matched.
6. The accountant approves the draft in Xero. The next pull sees it as AUTHORISED and keeps it up to date (Xero is the master). From then on, payments recorded in NoChase on it can be pushed (M12, unchanged).

### 4.2 Database (one new migration, test project first)
> **Changed in the build:** invoices have tables of their own (`accounting_invoice_pushes`, `accounting_invoice_push_attempts`) instead of a new `kind` in `accounting_push_items`, so M12's tested payment rules stay untouched. The rest of this section is the original plan.
- `accounting_push_items`:
  - `kind` allows `'invoice'`;
  - `payment_id` and `external_invoice_id` may be null for `kind = 'invoice'` (checks: payment rows still need both; invoice rows need `invoice_id`);
  - new columns: `content_hash`, `contact_mode` (`existing` | `create`), `contact_external_id`, `xero_total_minor`, `xero_status`;
  - a unique index: one live invoice item per invoice (`where kind = 'invoice' and status <> 'cancelled'`);
  - a trigger: the invoice must be `source = 'created'`, `lifecycle = 'open'`, in the same business, and not yet linked.
- `accounting_connections` gains:
  - `invoice_push_enabled` (default false), with who switched it on and when;
  - `sales_account_code`.
- New `accounting_tax_map (business_id, tax_rate numeric(5,2), tax_type text, tax_name text)`: unique per business and rate, row-level security by business, kept by Admins.
- `invoices`: once linked, a trigger refuses edits, voids and re-issues from the API for a linked `source = 'created'` invoice. Only the pull may change it.

### 4.3 API (Admin = A, Accounts team = M, Viewer = V)
| Route | Who | What |
|---|---|---|
| `GET /accounting/push/invoice-settings` | A M V | Switch, sales account, tax map, and the lists of Xero accounts and tax rates (read through the write connection) |
| `PUT /accounting/push/invoice-settings` | A | Sales account and tax map |
| `POST /accounting/push/invoice-settings/enable`, `/disable` | A | The per-business switch (#13) |
| `POST /accounting/push/invoices` `{ invoice_id }` | A M | Prepare (§4.1 step 2). Answers with the preview or the blocking reasons |
| `POST /accounting/push/items/:id/approve`, `/cancel` | A | Same routes as payments, with the hash check for invoices |
| `GET /accounting/push/items?kind=invoice` | A M V | The list with statuses |

### 4.4 Duplicates and uncertain outcomes
This reuses M12 §4.6 (reconcile before any retry), with the **number** as the key:
- **Before the first send and before every retry:** `GET /Invoices?where=InvoiceNumber=="NC-1006"`.
  - **Found, and contact and total match:** this is our invoice. NoChase records it and links it, with no second create.
  - **Found but different:** blocked, for a person.
  - **Not found:** create it.
- **Contacts:** look up again by name before creating. A "name already exists" answer means a lookup and a link, never a second contact.
- **No answer or a timeout:** status `unknown`, then a lookup at the next run, as for payments.

### 4.5 Pull changes (`accounting-sync.ts`)
- A NoChase-made invoice **linked by this push** (`source = 'created'` and `external_id` set) is matched by Xero id and updated like any synced invoice. The "number is used by an invoice made in NoChase" check stays for **unlinked** ones.
- **While the invoice is a draft in Xero,** the pull doesn't read it. Either NoChase reads the pushed drafts' status by id (a small number of calls), or the invoice shows "Draft in Xero" until it's approved. Recommended: read them by id; it's at most one call per page of 100.
- **A pushed draft deleted in Xero:** listed for a person ("Deleted in Xero"). The NoChase invoice stays open and unlinked, and it can be sent again.
- **Voided in Xero:** voided in NoChase, as the pull already does for synced invoices.

### 4.6 Audit
Every prepare, approve, send, link, block and cancel is written to the audit log with the person, the invoice and Xero's answer, as for payments.

---

## 5. Screens
- **Invoice page (issued, NoChase-made):**
  - a **Send to Xero** button, when both switches are on;
  - a status chip: *Waiting approval*, *Sending*, *Draft in Xero*, *In Xero*, *In Xero, total differs*, *Blocked: reason*;
  - once linked, a note that changes and voids are made in Xero.
- **Xero page, Push panel:**
  - a **Payments | Invoices** switch over the same list;
  - Invoices shows the number, client, total, status and actions (Approve, Cancel).
- **Xero page, Settings:**
  - "Send invoices to Xero" switch;
  - the sales account, picked from Xero's REVENUE accounts;
  - the tax mapping, one row per tax rate used on NoChase invoices.
- **Invoices list:** a small "Xero" marker on linked invoices (already shown for synced ones).

---

## 6. Test plan

### Automated, with stand-ins (`m14-*.test.ts`, TEST project)
| ID | What | Expected |
|---|---|---|
| M14-T01 | Prepare an issued NoChase-made invoice | The preview has the right contact mode, lines, tax type, total and status DRAFT |
| M14-T02 | Each block: NoChase draft, voided invoice, imported or synced invoice, unmapped tax rate, currency missing in Xero, number already in Xero, several contacts with the name | Blocked, each with its own reason, and nothing is sent |
| M14-T03 | Approve after the content changed | Refused; the invoice has to be prepared again |
| M14-T04 | Roles: Viewer prepares, Accounts team approves | 403 |
| M14-T05 | Tenant isolation: business A's user with business B's invoice or item | 404; 0 rows from B (RLS) |
| M14-T06 | Send with either switch off | 0 calls; the item waits |
| M14-T07 | Timeout on create, then a retry | The lookup finds the invoice; it's linked, with exactly one create |
| M14-T08 | The job runs twice at once | One create |
| M14-T09 | Contact "already exists" | Looked up and linked; no second contact |
| M14-T10 | Xero's total differs by 0.01 | "In Xero, total differs" |
| M14-T11 | Pull after linking: approved in Xero, then edited, voided, or the draft deleted | Updated; voided; listed for a person |
| M14-T12 | Payment push on a linked NoChase-made invoice | Allowed only once Xero shows it AUTHORISED |
| M14-T13 | Money: JPY (0 decimals), KWD (3 decimals), quantity 2.5 | Xero's amounts match to the minor unit |
| M14-T14 | Edit or void attempts on a linked invoice through the API | Refused |
| M14-T15 | Regression: M9, M11, M12 suites | Pass |

### Evidence on the Xero Demo Company before relying on the facts in §2
| ID | Check |
|---|---|
| E10 | The same Idempotency-Key twice on `PUT /Invoices` gives one invoice |
| E11 | A duplicate invoice number through the API: refused or accepted? |
| E12 | A duplicate contact name: what Xero answers |
| E13 | Rounding: NoChase's total against Xero's for 3 lines at 18% |
| E14 | A currency the organisation lacks: what Xero answers |
| E15 | The new scopes: an invoice and a contact can be created; nothing else is newly allowed |

**How they run (started 2026-12-16, Nasreen: "Yes, start M14"):** `scripts/m14-invoice-evidence.mjs`, modes `check` (read only), `run` and `cleanup`. Demo Company only; drafts only, never approved or emailed. `run` creates 1 contact and up to 4 drafts, with Nasreen's yes first; `cleanup` deletes the drafts and archives the contact (Xero can't delete contacts). Tried against a stand-in; `check` passed on the Demo Company at 11:24 UTC on 2026-12-16 with a new sign-in that has `accounting.invoices` and `accounting.contacts` (base and only currency USD; no 18% sales rate, so E13 uses 8.25%). **`run` done at 11:26 UTC: results below.**

**Results, Demo Company, 2026-12-16 11:26 UTC (run by Nasreen)**

| # | Xero's answer | What the build must do |
|---|---|---|
| E10 | **PASS.** Same key twice: 200 both times, same InvoiceID, one invoice | Reuse the stored key on every retry |
| E11 | **Refused:** "Invoice # must be unique." Still one invoice | Show a clear message; link to the existing invoice only after the checks in this plan, never blindly |
| E12 | **Refused:** "The contact name must be unique across all active contacts." Still one contact | Look the contact up first; on this answer, look again instead of failing |
| E13 | **Xero rounds per line** (11:28 UTC): 3 x 1.01 at 8.25% (City 4% + State 4.25%) gave tax 0.08 + 0.08 + 0.08 = 0.24, total 3.27; NoChase's way gives 3.28. Not tried at 18% (the Demo Company has no such rate) | Decision 10 stands. The gap can grow with the number of lines (up to about half a cent each), so compare exact totals, never "within one cent", and show the expected difference when preparing, before approval |
| E14 | **Refused:** "Organisation is not subscribed to currency KWD" | Check `/Currencies` before preparing |
| E15 | **PASS.** Invoice and contact created; BankTransactions and ManualJournals refused (401) | Keep the scopes as they are |

**Important for the writer:** E11, E12 and E14 were refused with **HTTP 200**, with the reason in `ValidationErrors` (E12 also returned an all-zero id). A 200 alone never means "created": require a real, non-zero id and no validation errors. (`SummarizeErrors=false` was on.)

### Live tests
- **M14-L01, Demo Company, TEST project:**
  1. Issue an invoice in NoChase and send it as a draft. It appears in Xero once, with the contact.
  2. Nasreen approves it in Xero. The pull links it.
  3. Record a payment and push it (M12). One payment; not counted twice.
  4. Clean up: void it in Xero, and the pull voids it in NoChase.
- **M14-L02, the "Nochase" organisation, live (demo) project:** the same steps, after the Green Gate and the demo deploy (D82 #2).

---

## 7. Order of work, and who does what
1. ~~**Nasreen:** confirm D82 #3–#15.~~ Done 2026-12-15: as recommended.
2. **Me:** run E10–E15 on the Demo Company. They're read-only except E10, E12 and E15, which create one test invoice and one test contact; the same approval-and-cleanup style as E8, each with Nasreen's yes first.
3. **Nasreen:** add `accounting.invoices` and `accounting.contacts` to the Xero app "NoChase push (test)" and to the Composio write auth config. Then sign in again from NoChase (Set up push).
4. **Me:** build on a new branch `milestone-14-xero-invoice-push`, from `milestone-12-xero-two-way` once it's merged to `main`: migration on TEST, API, pull changes, screens, tests T01–T15.
5. Implementation report; the audit (Prompt 2) with one Green-Gate status.
6. **Live:** M14-L01 (Demo Company), then the demo deploy and M14-L02 (Nochase organisation).

**Before this milestone, M12 itself goes live** (PRs #13 and #14 merged, the demo migration and deploy, push switched on for the Nochase organisation as D82 #2 allows). That's a separate step that doesn't wait on this plan.

## 8. Risks and open questions
- **Rounding:** Xero's per-line tax can differ by a cent from NoChase's (E13). DRAFT plus the total check (#10) keeps it visible and fixable before the books are posted.
- **Country-specific tax:** a single NoChase rate may map to several Xero tax types (e.g. GST on income, or zero-rated exports). One mapping per rate is a simplification. Per-line tax waits for a later release.
- **Xero's "Early" plan:** 20 approved invoices a month. NoChase only creates drafts; the accountant hits the limit in Xero, not NoChase.
- **Contact matching by name** can pick the wrong contact when two companies share a name. Several matches block, but one wrong match doesn't. The approval screen shows the contact's email and address in Xero, so the Admin can catch it.
- **Answered (2026-12-16, read from the demo database, read-only):** the live site's issued NC invoices are all `source = 'import'`, so a Xero invoice with the same number and currency links to them today. Finding A applies only to invoices made with **New invoice** (on the live site, 2 drafts so far).
- **One Xero app for test and live (found 2026-12-16).** "NoChase push (test)" is used by both Composio projects, so its sign-ins can reach both the Demo Company and "Nochase". NoChase always names the organisation, and both hold made-up data only, so it's acceptable for now. **Before any real organisation is connected:** a separate Xero app for live. Until then, don't disconnect the app in Xero or delete its connections in Composio: that could stop the live push.
