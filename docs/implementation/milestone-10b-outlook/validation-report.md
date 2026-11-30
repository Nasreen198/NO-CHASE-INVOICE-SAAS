# Milestone Validation Report

## Milestone
Milestone 10b: Outlook as the business mailbox, beside Gmail (branch `milestone-10b-outlook`). Scope: `milestone.md`, decisions D67, D68, D72 #7. The same branch carries Nasreen's UI changes D73 and the single "Accounts email".

## Date
2026-11-30

## Auditor
Claude (Prompt 2), with one independent reviewer who read the code without the builder's conclusions.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.**
- No open P0 or P1. The reviewer's P2 bugs are fixed.
- Not verified yet against a real Outlook mailbox: the live test needs Nasreen's test Outlook mailbox and a Composio Outlook auth config.
- Two points can only be settled in that live test (see Remaining Issues).

## Requirements Coverage
| ID | Requirement | Test | Status |
|---|---|---|---|
| REQ-MAIL-006 | Choose Gmail or Outlook; one mailbox at a time; Admin only | m10b "connects Outlook…" | **PASS** (stand-in) |
| REQ-MAIL-002 (Outlook) | Client emails from an Outlook search (quoted, checked addresses; 90 days; 25) | m10b "client's emails…" | **PASS** (stand-in) |
| REQ-MAIL-003 (Outlook) | Id-only alert → sender read from Outlook → a marker only for a client, once | m10b webhook test | **PASS** (stand-in) |
| Gmail unchanged | — | m10 12/12 | **PASS** |
| Live | A real Outlook mailbox through Composio | — | **NOT RUN** |

## Regression Testing
| Check | Result |
|---|---|
| API, every file on its own | All 27 files pass, including new `m10b` 5/5 and `d72` 3/3. M6 failed once while browser checks shared the test database, then passed |
| Changed after the run (Deno fix, Accounts email wording) | m7 13/13, m10 12/12, m10b 5/5, d72 3/3 |
| Web | 37/37 |
| Python reference checks | 253/253 |
| Web build, `deno check` | Clean (`override` added for Deno's stricter check) |
| Browser (phone 375, tablet 768, laptop 1440) | Fixed title bar, Your company, audit log, invoice form: no sideways scrolling |

## Issues Identified
| ID | Sev | Issue | Status |
|---|---|---|---|
| V10b-1 | P2 | A sign-in of the other type could be saved as a pending reconnect (race between two Admins) | **Fixed:** type re-checked under the lock; the unused sign-in is revoked |
| V10b-2 | P2 | An unreadable or future alert date could fail or be stored | **Fixed:** the same date limits as Gmail |
| V10b-3 | P2 | Every Outlook read failure asked Composio to retry (could disable the webhook) | **Fixed:** only passing failures (5xx, timeouts) answer 502; a gone message is answered normally; test |
| V10b-4 | P3 | "Open in Gmail" links shown to Outlook businesses | **Fixed** on Replies, Clients and Invoice pages |
| V10b-5 | P3 | Disconnect could report success without revoking | **Fixed** |
| V10b-6 | P3 | An unconfirmed sign-in kept access at Composio after switching | **Fixed:** revoked |
| V10b-7 | P2 | Personal outlook.com mailboxes may not support Microsoft Search | **Mitigated:** falls back to a filtered inbox read (emails from the client); **verify live** |
| V10b-8 | P2 | Outlook message ids change when mail is moved, so an older new-email item may not open | **Mitigated:** a clear message ("moved or deleted in Outlook"); **verify live** |
| V10b-9 | P4 | Search results ranked by relevance, re-sorted by date | Accepted |

## Remaining Issues
- Live Outlook test (V10b-7, V10b-8).
- Read-only Microsoft scopes to narrow in the Composio auth config.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED.**

## Permission to Proceed
**YES**, with the documented non-blocking issues:
1. Back up demo.
2. Apply migration 3500.
3. Deploy (test, then demo).
4. Merge.

Then the live Outlook test, once Nasreen adds `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID` on the demo project.

## Rollout (2026-11-30)
- Backup of demo (681 rows; restore check PASS); migration 3500 applied to demo.
- Function deployed by Nasreen: test (v29), then demo (v15), same bundle. Read-only checks: health 200; mail, services and webhook routes ask for sign-in or a signature.
- Merged to `main` with D73 and the Accounts email.
- Still to do: the live Outlook test (`COMPOSIO_OUTLOOK_AUTH_CONFIG_ID` on demo, a test Outlook mailbox).

## Rollout of D74 (2026-12-01)
- Backup of demo (681 rows; restore check PASS); migration 3600 (business contact number) applied to demo.
- Function deployed by Nasreen: test (v30), then demo (v16), same bundle. Health 200; settings and services ask for sign-in.
- Merged to `main`: Business profile in one form, the side Settings menu, common services.
