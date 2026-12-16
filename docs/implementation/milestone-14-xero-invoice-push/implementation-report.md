# Milestone 14 implementation report: send invoices made in NoChase to Xero

Branch `milestone-14-xero-invoice-push`. Built 2026-12-16. Plan and decisions: `milestone.md` (D82 #1–#15, all decided 2026-12-15).

**State.**
- Built and switched off for every business: each Admin switches Invoices on under Push to Xero. It also needs the server flag `ACCOUNTING_PUSH_ENABLED` (M12).
- The migration is applied to the **TEST** project only. *(Later on 2026-12-16: the code was deployed to TEST and, with `main`, to the live site, where the Invoices switch stays off.)*
- All tests use a stand-in for Xero. The only calls to the real Xero were the evidence runs E10–E15 on the Demo Company (cleaned up the same day).
- Audited the same day: `validation-report.md`. The audit's fixes are in `20261216213000_m14_audit_fixes.sql` and the code, and change some points below.
- M14-L01 ran on the Demo Company on 2026-12-16: passed. It found V14-24 to 26, fixed and live; V14-27 is fixed on `fix/xero-sign-in-again`, not deployed yet. See `validation-report.md`.

## What a user sees
1. On an issued invoice made in NoChase: **Send to Xero** (Admin or Accounts team).
2. NoChase checks Xero and shows exactly what Xero will get: client (existing contact or a new one, with its email and address), number, dates, lines, sales account, tax rate and total. If Xero's own rounding will give another total, it says so before anyone approves.
3. An **Admin** approves. NoChase creates it in Xero as a **draft**, once.
4. The accountant approves the draft in Xero. From then on Xero is the master: NoChase follows its total, dates, payments and void.

## What was built

### Database: `20261216140000_m14_invoice_push.sql` (applied to TEST only)
- `accounting_connections`: `invoice_push_enabled` (default off, with who and when) and the sales account. Disconnecting, or another organisation, switches it off.
- `accounting_tax_map`: one Xero tax rate per NoChase percentage, per organisation; Admins only.
- `accounting_invoice_pushes`: one live row per invoice. What was prepared can't change afterwards. The guard trigger enforces the status changes: only an Admin approves, as themself; a row with a send attempt can't be cancelled; a retry needs a new approval.
- `accounting_invoice_push_attempts`: every call to Xero, append-only.
- `invoices`: a linked NoChase-made invoice can be changed only by the sync. People can't edit, void or unlink it, and it can be linked only by a sent push. The rule "total = subtotal + tax" no longer applies once it's linked, because Xero rounds tax per line.

### Server
- `accounting-push.ts` (still the only file that may write to Xero): new reads, plus `PUT /Invoices` (always `DRAFT`) and `PUT /Contacts`. A refusal that comes with HTTP 200, or an all-zero id, is never taken as "created" (E11, E12, E14).
- `invoice-push.ts`: the rules and the job. The invoice number is looked up before every new send; the key is saved before the call; the same key is reused for 5 minutes, then NoChase waits until 7 minutes have passed and looks first. A found invoice is linked only when contact, currency, dates and total (within rounding: 0.01 per line of the total expected in Xero) match; otherwise a person decides.
- `routes-m14.ts`: prepare, approve, cancel, retry, link, list, settings.
- `accounting-sync.ts`: linked NoChase-made invoices follow Xero. A draft deleted in Xero is listed, unlinked and stays open here. Unlinked NoChase-made invoices are still never overwritten.
- `routes-m9.ts`: Void is refused once the invoice is in Xero or may be.

### Screens
- `XeroInvoicePush.tsx`: the Xero box on the invoice page, and **Invoices** under Push to Xero on the Xero page.
- `XeroPush.tsx`: the one **Push to Xero** section (2026-12-16, Nasreen's brief): Access, Invoices, Payments and a combined Push history. Only the screen changed: each workflow keeps its own switch, settings, approval, retry and routes. The payments list also returns when each push was prepared, so the history can be sorted.
- `XeroPushParts.tsx`: the cards, statuses and focus handling both use.
- Invoice page: no Void once it's in Xero; no PDF when Xero's total differs from the lines.
- Activity log: names for the new actions.

## Differences from the plan
| Plan | Built | Why |
|---|---|---|
| §4.2: `kind = 'invoice'` in `accounting_push_items` | Two tables of their own | The M12 payment code adds up that table per invoice; mixing in invoices would put those sums, and its tested rules, at risk |
| §4.3: `/accounting/push/items?kind=invoice`, `/enable`, `/disable` | `/accounting/push/invoices…` and one `PUT …/invoice-settings` | Follows from the separate tables; one settings route |
| §4.4: lookup with `where=InvoiceNumber==…` | `InvoiceNumbers=…`, then an exact comparison | The form proved in E10 and E11 |
| §4.5: read drafts by id | The sync already asks for open invoices by id; a draft is found and left alone | No extra calls. Changes to a draft in Xero, and "waiting for approval there", therefore don't show in NoChase until it's approved |
| §5: a Payments / Invoices switch over one list | One Push to Xero section with both side by side, and one history | Both are visible at once; separate switches (D82 #13) and set-ups |
| §4.1: rounding shown after sending | Shown **before** approval as well | E13 |

## Known limits
- Looking a contact up by name uses Xero's `searchTerm`, which wasn't part of E10–E15. If it missed a contact, Xero's own "name must be unique" refusal still prevents a second one, and the push is blocked for a person. **M14-L01 proved the "not there" case; finding an existing contact isn't proved yet.**
- The business's write sign-in needs `accounting.invoices` and `accounting.contacts`. Without them the switch can't be turned on, and the page offers "Sign in again".
- One sales account and one Xero tax rate per percentage (D82 #9). Attachments, discounts, per-line tax and the invoice's notes aren't sent.
- Xero keeps amounts in 2 decimals (our knowledge of Xero, not yet proved by a run). A 3-decimal invoice (KWD) can differ by a few thousandths, which is announced before approving. A yen invoice whose total wouldn't be whole in Xero isn't sent.
- Changing the client's email after approving blocks the push, also when an existing Xero contact is used. Nothing is lost: it's prepared again.
- If a tax rate's percentage is changed in Xero later, it shows only as a differing total.
- Four questions for Razeen are open: see `validation-report.md`, Remaining Issues.
- A payment recorded in NoChase can be pushed only after the draft is approved in Xero (M14-T12).
- The shared Xero app for test and live (`milestone.md` §8) still needs separating before any real organisation.

## Results (2026-12-16, TEST project)
| Suite | Result |
|---|---|
| `m14.test.ts` (API, 32: M14-T01 to T14 and the writer) | All pass: 29 in one full run, then 3 added. The added ones found two bugs in Retry (below); fixed, and they pass |
| `m12-readonly-guard` (what may write to Xero) | 4 of 4 pass, with the new list |
| Web (all 9 files) | 70 of 70 pass, including M14-W01 and W02 (accessibility, keyboard) |
| `tsc` (API and web), `prepare-edge` + `deno check` | Clean |
| M14-T15: the whole API suite, 43 files, one run (12:11 to 13:50 UTC, commit e455fe8) | 782 of 784 pass (1 todo), including all 32 M14 tests. 2 failed: M1-T11 (no-op job) and the M6 scheduled daily job. Re-run afterwards: `m1.test.ts` 54 of 54, and the M6 daily-job group 9 of 9 |
| After the audit's fixes | `m14.test.ts` 38 of 38; readonly guard 4 of 4; web 71 of 71; M12, M11, M9 and M2 tests 172 of 173 (one speed limit on a busy TEST; passed when run again). Details: `validation-report.md` |

**Found and fixed by the added tests (nothing could be sent twice; a person would have been stuck):**
- Retry after a failed first send was refused at approval when that send had just added the client's contact.
- Retry on a failed push whose invoice was in Xero after all was refused by the database (`20261216150000_m14_invoice_push_retry.sql`).

**Why those two failed (not M14):** four leftover "Perf Co" businesses from earlier speed tests (created 14 and 15 December) kept queueing daily-check batches on the shared TEST queue during the run. Jobs waited up to 31 minutes; the M1 no-op job ran once, correctly, but after 286 seconds, while the test waits 20. So there is still no single run with every test green. Removing those leftovers from TEST would stop it; that is a permanent deletion, so it needs Nasreen's yes.
