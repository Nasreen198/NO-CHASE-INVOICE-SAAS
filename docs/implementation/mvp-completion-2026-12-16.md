# NoChase MVP: completion report, 2026-12-16

Live site: https://nochase.pages.dev (demo project, synthetic data, test inboxes only). Code: `main` at `71b3c25`, PR #16.

## 1. Completed
- **Core app:** sign-in and roles, clients, invoices (by hand, CSV, Xero), payments and part payments, reminders with fact checks, approval, a separate Send, replies, promises, holds, disputes, dashboard, activity log, daily check.
- **WhatsApp (M13):** opt-in records, STOP per phone number, promises, time requests, queries and payment reports that a person reviews, one limit and one seven-day gap shared with email, and an on-screen simulator. Automatic replies are off until an Admin turns them on.
- **Invoices to Xero as drafts (M14):** built; off until an Admin turns it on.
- **Gaps closed while finishing:** approved reminders no longer drop out of the counts; a contact's phone number can be added; plus the list in CHG-26 and `milestone-13-whatsapp/issues.md` (M13-50 to M13-67).

## 2. Tested
- **API:** every test file passes on the test project. `task09` and `m1` each needed a second run (M13-67, M13-40). It was not one unbroken run, and small fixes were made along the way.
- **Web:** 94 of 94. The checks on GitHub are green.
- **Browser, signed in, test data:** approve and send (refused for an address not on the test list), phone number, opt-in, simulated WhatsApp reminder, "I will pay", promise approved, STOP, part payment, new invoice with tax, issue, printable invoice, and 8 pages at phone width.
- **Not tested in the browser this time:** CSV import, disputes, the light theme, and signing in as a Member or Viewer. The API tests cover imports, disputes and roles.

## 3. Deployed
| Part | State | Checked |
|---|---|---|
| Demo database | Backup `demo-2026-12-16T16-02-16` (3,497 rows), then 11 migrations | Row counts unchanged; row-level security on for every public table |
| Demo API | `release/mvp` at `7ed00c1` (same API code as `main`) | Health 200; private routes 401 without sign-in; unsigned webhook 401; jobs without the secret 401 |
| Website | Built by Cloudflare from `main` | Signed in: 17 pages load, no errors, every API answer seen was 200 |
| Scheduled jobs (demo) | Minute tick, nightly check, clean-up: active | The tick succeeded after the deploy. The nightly check has not run on this version yet (next: 07:00 IST) |
| Test API | v48, `6b77a20` | Signed in; WhatsApp and Xero settings present |

No real message was sent and no invoice was created in Xero in this work.

## Update, 2026-12-17
- **Xero trial (M14-L01): passed** on the Xero Demo Company, from the test project. NC-2001 was sent once as a draft with the same total, approved in Xero and linked, a 10.00 USD payment was pushed and not counted twice, then both were cancelled and NoChase marked the invoice void. The test database shows 1 send, invoice void, payment reversed.
- **Trial clean-up: done.** NC-1002 and Brightline Media, which came from the wrong Xero organisation, were deleted from SVT Logistics on the test project.
- **Released after this report:** PR #18 (client emails open inside NoChase) and PR #19 (the Xero fixes from the trial). `main` is `c652362`; the demo API is v30. Sending invoices to Xero is still off on the demo site.
- **Xero on the demo site works again.** The sign-in had expired. Nasreen reconnected it to "Nochase" at 19:42 UTC on 2026-12-16 and the next sync passed with no changes. The separate sign-in for pushing payments has not been tried since.
- **AI works on the demo site with a free model.** Between 19:38 and 19:58 UTC on 2026-12-16, `z-ai/glm-5.3:free` answered 3 of 7 requests: invoice details, a reply suggestion and friendlier wording, all correct. The other 4 got no answer. Nasreen chose to stay with free models. Backup free models and a retry are built (CHG-29).

## 4. Blocked outside NoChase
| What | Needs |
|---|---|
| Real WhatsApp delivery (error 131031) | Meta's business verification result, then one approved test send |
| First WhatsApp message outside 24 hours | Meta's approval of the reminder template |
| WhatsApp on the demo site | Nasreen sets the secrets there, after Meta unlocks the account. Until then: the simulator |

## 5. Independently reviewed
- **WhatsApp and the combined branch:** a reviewer that did not build it. No blocker; 6 findings fixed; a second look confirmed the fixes. Changes made after that second look (the opt-in date, the reply count, the form wording) have not been reviewed.
- **Xero invoices:** audited by another reviewer (`milestone-14-xero-invoice-push/validation-report.md`).
- Both reviews read code. The tests and browser checks were run by the builder.

## Decisions for Razeen
1. The wording of the reply when one phone belongs to clients of several businesses. None is sent today.
2. 10 automatic replies a number a day, and 20% of the limit kept for reminders: are these right?
3. After STOP, may a client's new number be used again with a new agreement? Today: no.
4. May client and business names be left out of the blocked-words check (D9-02)? Today such a name stops all reminders to that client.
5. The four Xero questions in the M14 validation report (V14-04, 05, 08, 11).

## If something goes wrong
Start with `troubleshooting.md`. To undo this release, revert PR #16 on `main` and deploy the API from the commit before it (`ca96f8d`). The migrations only add to the database and can stay; that older API has not been tested on the new database.
