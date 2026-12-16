# Milestone Validation Report

## Milestone
M14: send invoices made in NoChase to Xero, as drafts (D82, CHG-23). Branch `milestone-14-xero-invoice-push`.

## Date
2026-12-16

## Auditor
An independent reviewer agent that did not build it (code at `c6e088c`, read only), then the builder for the fixes and re-tests. Every P2 and P3 finding was checked in the code before it was fixed.

## Executive Result
- The reviewer found **no way to create an invoice twice in Xero and no way to read another business's data**. No P0, no P1.
- It found **23 issues**: 3 P2, 8 P3, 12 P4, plus two suspicions about real Xero. The three P2s could leave a push waiting for ever, or cut a linked invoice off from the sync. **All three are fixed and tested.**
- Three P3 questions need Razeen. They concern rare cases and don't block the live test on the Demo Company.
- **At the audit, nothing had been tested against the real Xero** beyond the evidence runs E10–E15. Since then M14-L01 has run on the Demo Company: see "Live test M14-L01" below.

## Requirements Coverage
| Decision (D82) | Result |
|---|---|
| #3 only issued NoChase-made invoices; #4 prepare and approve; #5 draft | Met (T01, T02, T04) |
| #6 one draft per number; #7 nothing created twice | Met (T07, T08, and the new stopped-worker test) |
| #8 client: link, then name, then new | Met; stricter since the audit: a contact the Admin hasn't seen is never used (V14-10) |
| #9 sales account and tax map | Met (T06, W02) |
| #10 total check | Met; corrected for 0- and 3-decimal currencies (V14-04) |
| #11 Xero is the master afterwards; #12 no void here | Met (T11, T14); corrected for re-used numbers (V14-03) |
| #13 separate switches | Met (T06, W03) |
| #14 permissions; #15 tests on TEST with a stand-in | Met |

## Functional Testing
- `m14.test.ts`: 38 of 38 (32 before the audit; 6 added, 4 rewritten). `m12-readonly-guard`: 4 of 4. One run together, 42 of 42, on TEST.
- Added: a worker stopped mid-send; a wait over 5 minutes; a number used again in Xero; linking an invoice of another contact; a part-payment; dinar and yen amounts; another business's ids logged.

## Implementation Testing
`tsc` clean (API, web). `prepare-edge` and `deno check` clean. Production web build succeeds.

## Integration Testing
Xero and Composio are stand-ins in every automated test. Real Xero: only E10–E15 (Demo Company, cleaned up). **Not proved against real Xero:**
- the contact search (`searchTerm`);
- sending a number again after its draft was deleted;
- that Xero keeps every amount in 2 decimals (our knowledge, not yet seen in a run);
- the whole path from the button to the draft. All go into M14-L01.

## Live test M14-L01 (2026-12-16, after the audit)
TEST project, function v49 (commit `5eb9cce`), real Xero Demo Company, done in NoChase and Xero by Nasreen; the state was read back from the TEST database.

| Step | Result |
|---|---|
| Invoice NC-2001, 100.00 + 8.25% tax = 108.25 USD, for a client Xero didn't have | **PASS**: one send, a draft in Xero with a new contact, the same total |
| Approved in Xero, then synced | **PASS**: the invoice was linked, not imported a second time |
| Payment of 10.00 recorded in NoChase, approved, pushed | **PASS**: one send, accepted |
| Synced again | **PASS**: 0 new payments, so it wasn't counted twice |
| Clean-up: payment reversed in NoChase, removed in Xero, invoice voided in Xero, synced | **PASS**: the sync at 19:24 UTC voided it in NoChase; still one send |

**Result: M14-L01 PASSED.** The two rows V14-25 left on TEST (NC-1002 and Brightline Media) were deleted on 2026-12-17 with Nasreen's yes; nothing was linked to them.

This also proved the contact search for a name that isn't there. **Still not proved:** finding an existing contact by name, sending a number again after its draft was deleted, and amounts in 0- or 3-decimal currencies.

It found three problems (V14-24 to 26 below). None created or changed anything twice in Xero:
- **V14-24.** The first approval wasn't sent. A second API on the same queue had no push settings, took the job and marked it done. Switching Invoices off and on sent it, once.
- **V14-25.** After signing in to Xero again, NoChase connected the first organisation in Xero's list, "Nochase", instead of the Demo Company. Push switched itself off, as designed, but one sync brought in NC-1002 and the client Brightline Media.
- **V14-26.** Sign-ins stopped working soon after another was replaced. Xero's documentation says that revoking one sign-in removes **all** that person's connections to the app, and NoChase revoked the old one each time. This is the likely cause; it isn't proved.

## Regression Testing
- Before the fixes (`e455fe8`): the whole API suite, 782 of 784. The 2 failures were older job tests held up by a full TEST queue; both passed when run again.
- After the fixes: the payment push (M12), sync (M11), invoices (M9) and import (M2) tests, 172 of 173. The one failure was a speed limit (1,000 rows imported in 11.2 s; the limit is 10 s) while TEST was busy. `m2.test.ts` run again: 46 of 46. M14 doesn't change the import code.
- Web: 71 of 71 (9 files). Python reference checks: 253 of 253.
- After the fixes for V14-24 to 26 (2026-12-17): M11 (QuickBooks and Xero), M12 and M14 on TEST, 91 of 92. The one failure was an expected list of activity-log entries that the new checks in that test had made longer; corrected, and that group run again: 3 of 3. Web 96 of 96.
- After the fix for V14-27 (2026-12-17): M11, M12 gap fixes and the read-only guard 41 of 41 on TEST, the M12 set-up group 3 of 3, reader tests 10 of 10, web 97 of 97; the page seen with sample data on desktop and phone. After V14-28: all of M12 and M14, 75 of 75. **Tried on TEST with the real Xero Demo Company (v55, 2026-12-16 20:47 UTC, by Nasreen): "Sign in again" without Disconnect connected the same organisation, and the next sync was OK with no changes.** Afterwards the push sign-in on TEST still listed Xero's bank accounts, and Sync now on the live site worked (both reported by Nasreen), so replacing a sign-in no longer ended the others. Not seen for real: the "Sign-in ended" message and an ended push sign-in (tests only).
- **Not done:** one fully green run of the whole API suite, before or after the fixes.

## Database Validation
Read on TEST: row-level security is on for all three new tables; the browser role can only read, and not the idempotency key or claim; trigger functions can't be called by it; no NoChase-made invoice has a total that doesn't add up.

## Migration Validation
`20261216140000`, `20261216150000` and `20261216213000_m14_audit_fixes.sql` are applied to **TEST only**. The last was first numbered `…210000`, which the WhatsApp branch had just used; it was renumbered before it was applied. It also corrects a function of M12 (`job_enqueue_later`), so payments gain the same fix. Not on the demo project.

## Security Review
- Tenant isolation and roles hold. Trying another business's push or invoice gives 404 and is now logged (V14-06).
- `accounting-push.ts` is still the only file that may write to Xero (guard test).
- No secrets in the code, the answers or the stored errors.

## Performance Review
No new load of note: a push makes about 4 to 6 calls to Xero, capped at 100 a day per business; the sync makes none extra.

## Responsive Validation
Invoice page and Xero page with sample data and long names, approval boxes open, at 375, 768, 1280, 1440 and 1920 px: nothing in them runs off the side. At 1280 px the shared top menu is about 19 px too wide when every badge shows (not from M14; follow-up).

## UI/UX Comparison
- The Xero page was reorganised the same day at Nasreen's request: one **Push to Xero** section with Access, **Invoices**, **Payments** and one **Push history**. This is also what the plan's section 5 asked for (one panel for both).
- The two workflows keep their own switch, settings, approval, retry and server routes (W03 proves each button reaches only its own). They share the one Xero sign-in, as before.
- axe: no violations; focus returns after each action.

## Forecasted Testing
Covered: lost answers, time-outs, slow-down, missing permission, two workers, a stopped worker, switch off mid-way, voided while waiting, changed after approval, number or contact appearing in between. Not covered: the Xero organisation changed while a send is under way.

## Code Quality Review
Both workflows now share their cards, statuses and focus handling (`XeroPushParts.tsx`) instead of two copies.

## Documentation Review
Updated: implementation report, milestone, changelog, traceability, risk register. One claim corrected: the old T13 didn't prove 3-decimal amounts.

## Unauthorized Assumptions
One, cautious, to confirm with Razeen: an invoice in a currency without decimals (yen) whose total wouldn't be whole in Xero **isn't sent**, with the reason shown (V14-04).

## Issues Identified
| ID | Severity | Issue | Status |
|---|---|---|---|
| V14-01 | P2 | A wait of about 5 minutes or more queued no next run, so the push waited for ever (also payments, M12) | Fixed |
| V14-02 | P2 | A worker stopped mid-send left the row "Sending" for good (also payments) | Fixed |
| V14-03 | P2 | A number used again in Xero cut the linked invoice off from the sync | Fixed |
| V14-04 | P3 | Totals of 0- and 3-decimal currencies: a difference wasn't noticed | Fixed; the yen rule to confirm |
| V14-05 | P3 | Invoices on, payments off: a client's payment can't be recorded while Xero has only a draft | **Open: Razeen** |
| V14-06 | P3 | Another business's ids gave 404 but weren't logged | Fixed |
| V14-07 | P3 | "It's this one" could tie the client to another company's contact | Fixed; it also shows both sides first |
| V14-08 | P3 | No way out for a linked or half-sent invoice after Xero is disconnected or changed | **Open: Razeen** |
| V14-09 | P3 | The set-up form couldn't be saved after a tax rate was archived in Xero | Fixed |
| V14-10 | P3 | The job could use a contact that appeared after the approval | Fixed |
| V14-11 | P3 | A one-cent rounding gap can reopen a paid invoice | **Open: Razeen** |
| V14-12 | P4 | Void shown while the server would refuse it | Fixed |
| V14-13 | P4 | Retry offered where it can't work | Fixed: "Prepare again" |
| V14-14 | P4 | No reason next to a disabled button; panel vanished on a load error | Fixed |
| V14-15 | P4 | Some changes missing from the activity log | Fixed, except the switch going off by itself when Xero is disconnected (the disconnect is logged) |
| V14-16 | P4 | Changes to a draft in Xero don't show before it's approved | Accepted, documented |
| V14-17 | P4 | Invoice notes aren't sent, and nothing said so | Fixed: said before approving |
| V14-18 | P4 | An unfinished push could drop off the list of 100 | Fixed |
| V14-19 | P4 | A tax rate changed later in Xero shows only as a differing total | Accepted, documented |
| V14-20 | P4 | "Next try" shown while the switch is off | Fixed |
| V14-21 | P4 | A void in Xero re-issued there with the same number never comes in (listed at every sync) | Accepted |
| V14-22 | P4 | A changed client email blocks an approved push even when it isn't sent | Accepted: it's prepared again |
| V14-23 | P4 | A stored error could hold the idempotency key | Fixed |

| V14-24 | P2 | A server without push settings takes a push job and marks it done, so an approved push waits until something re-queues it (found in M14-L01) | Fixed: the job goes back to the queue, and every sync re-queues what is still waiting |
| V14-25 | P2 | A sign-in that reaches several Xero organisations connects the first one in the list (found in M14-L01) | Fixed: nothing is connected until an Admin chooses. A push sign-in counts if it reaches the connected organisation |
| V14-26 | P2 | Replacing a sign-in revokes it, which in Xero can end the new one and those of other businesses that use the same app and person (found in M14-L01) | Fixed for replaced and refused sign-ins: they're deleted without revoking. **Disconnect still revokes on purpose** |
| V14-27 | P3 | If Composio still calls a sign-in active while Xero refuses it, "Check the connection" says it works, and the page has no way to sign in again except Disconnect, which revokes (found by reading the code after a live sync failed with TokenExpired, 2026-12-16) | Fixed (branch `fix/xero-sign-in-again`, no migration): the check asks Xero too; after a sync refused for this reason the page says "Sign-in ended"; "Sign in again" needs no Disconnect and revokes nothing. A new sign-in that isn't finished no longer hides the state of the earlier one |
| V14-28 | P3 | An ended **push** sign-in (Composio 410) counted as "no answer": the push waited and tried again, and nobody was asked to sign in (found by reading the code, 2026-12-17) | Fixed on the same branch: the push access shows "Needs reconnecting", and the push waits for a new sign-in. Nothing could be sent twice before or after |

## Issues Fixed
V14-01 to 04, 06, 07, 09, 10, 12 to 15, 17, 18, 20, 23. Database part: `20261216213000_m14_audit_fixes.sql`. After M14-L01: V14-24 to 26, branch `fix/m14-push-job-kept` (no migration).

## Remaining Issues
**For Razeen (none blocks the next step):**
1. **V14-05:** may a payment be recorded in NoChase while the invoice is only a draft in Xero? Recommended: yes.
2. **V14-08:** may an Admin unlink an invoice, with a reason, when Xero is disconnected or changed? Recommended: yes.
3. **V14-11:** may NoChase treat a gap of up to 0.01 per line as paid? Recommended: yes.
4. **V14-04:** keep refusing yen invoices Xero can't hold exactly? Recommended: yes.

**Others:** TEST and the live site share one Xero app and one Xero user, so **Disconnect on one can end the other's sign-in** until the live site has its own app (R-32); one fully green run of the whole API suite (the leftover "Perf Co" businesses on TEST slow it down; deleting them needs Nasreen's yes); the top menu at 1280 px.

## Risk Assessment
Low for the Demo Company test. V14-08 and the separate Xero app for the live site should be settled before any real organisation is connected.

## Requirement Traceability Status
Complete: REQ-ACC-020 to 023 in `requirements-traceability.md`.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED**: only non-blocking issues remain. They don't affect the next step.

## Permission to Proceed
**YES**, to M14-L01 on the Xero Demo Company. Switching invoices on for the live site waits for a working Xero sign-in there and Nasreen's OK. M14-L01 has passed and the fixes for V14-24 to 26 are live (API v30).
