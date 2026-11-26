# Milestone Validation Report: Milestone 5 (approval, final re-check, email sending)

## Milestone
**Milestone 5.** A person approves the exact text. The final re-check runs just before sending. One approval sends exactly one email, to test inboxes only, and every failed check sends nothing.

## Date
2026-11-27

## Auditor
Prompt 2 audit.
- **Code and requirement review:** an independent reviewer agent (it read the code and the PRD, not the builder's conclusions).
- **Fixes, tests and this report:** Claude (AI pair) with Nasreen Banu A.
- **Real-email test:** done by Nasreen on the deployed test function.

## Executive Result
**The review found no path that sends without a valid approval for the exact current content.** It did find ways that **one approval could, in rare failures, produce a second email**:
- **V5-01:** a send stuck "pending" after a crash, where editing it gave new content and a new key.
- **V5-02:** a retry after a timeout more than 24 h later, beyond Resend's idempotency window.

It also found edits racing an in-flight send, a second open reminder for the same client, and a role re-check that could strand a sent email's record.

**All of these are fixed and tested**, with no product decision needed:
- Outcomes are now **sent / failed / unknown**.
- Content is frozen while a send is in flight, and after an "unknown" result.
- Retries use the same key, and only within 23 h of the first attempt.
- A stuck send is retried with the same key after 10 minutes.
- Only one open reminder is allowed per client.
- The outcome is recorded by an owner-run function, and only for the person who started the send.

**The real email** arrived exactly once in Nasreen's Gmail (M5-T12). The allowlist block was also confirmed live (M5-T08).

**Gate:** see the end of this report.

## Requirements Coverage
| Test | Requirement | Evidence | Status |
|---|---|---|---|
| M5-T01 | FR-14: approval with hash and expiry; viewer 403; Admin-only setting | `m5.test.ts` | PASS |
| M5-T02 | FR-14 AC1: edit after approval → draft | `m5.test.ts` | PASS |
| M5-T03 | FR-15 AC1: payment after approval → blocked "Settled", 0 emails | `m5.test.ts` | PASS |
| M5-T04 | FR-15 AC2: dispute → blocked "Disputed" | `m5.test.ts` | PASS |
| M5-T05 | FR-15: balance changed → new draft, re-approval | `m5.test.ts` | PASS |
| — | FR-15: opt-out, "client says paid", recipient change after approval | `m5.test.ts` (audit additions) | PASS |
| — | FR-15 AC3: hash mismatch → blocked | `m5.test.ts` | PASS |
| M5-T06 | FR-16 AC1: one approval → one email | `m5.test.ts` | PASS |
| M5-T07 | FR-16 AC2: replay sends nothing (after sent, and two first-time sends at once) | `m5.test.ts` | PASS |
| M5-T08 | REQ-SAFE-001: outside the allowlist → blocked | `m5.test.ts`; **live on test**, 2026-11-26 19:26 UTC | PASS |
| M5-T09 | FR-22 AC2: kill switch off → 0 sends | `m5.test.ts` | PASS |
| M5-T10 | FR-16 AC4: daily limit → "Waiting for quota" | `m5.test.ts` | PASS |
| M5-T11 | FR-15: provider error → failed, no automatic retry, a person's retry re-checks | `m5.test.ts` | PASS |
| M5-T12 | FR-16: real email via Resend | Nasreen's Gmail Inbox: exactly one email "Payment reminder: NC-1006 (Webverse Arena)" from "Webverse Arena via NoChase", 2026-11-26 19:29 UTC | PASS |
| M5-T13 | FR-14: concurrent approval → one | `m5.test.ts` | PASS |
| M5-T14 | Regression M1–M4 + Python | API 378/378, web 12/12, Python 272/272 | PASS |
| — | FR-14: bulk approve (no warnings only; viewer 403; Admin-only skips, doesn't half-fail) | `m5.test.ts` (audit addition) | PASS |
| — | FR-14: "Not now" (holds with reason and date) | `m5.test.ts` | PASS |
| FR-16 AC3 | WhatsApp opt-in | — | N/A: WhatsApp on hold (CHG-11) |
| FR-16 AC5 | Unverified webhook rejected | — | Not built: delivery webhooks are optional for the demo (V5-13) |

## Functional Testing
| Run | Result |
|---|---|
| `m5.test.ts` (fake provider) | 27/27 |
| `m4-unit.test.ts` | 67/67 |
| Deployed test function | One real email, plus the live allowlist block |

## Implementation Testing
- **Type-checks:** Node and Deno type-checks are clean.
- **Builds:** pass.
- **Bundle:** no Resend key or personal email in the web bundle or in git.

## Integration Testing
- **Resend:** accepted the email and returned a message id. `Idempotency-Key` is sent on every request.
- **Sender:** "<Business> via NoChase" <onboarding@resend.dev>, Reply-To the business's email (D10: no domain).

## Regression Testing
**API full suite (final, all fixes): 378/378 passed** (15 files). An earlier run was disrupted by the free test database resetting connections (`ECONNRESET`); the affected files re-ran clean.

| Check | Result |
|---|---|
| Web | 12/12 |
| Python checks | 272/272 |

## Database Validation
| Item | Checked |
|---|---|
| Migrations | 1700 and 1800 are new; applied to the **test** project only; 1700 re-runs cleanly |
| Approvals and deliveries | Readable by members, writable only through `api_user` (RLS) |
| `emails_sent_today()` | Executable only by `api_user`; returns a number only |
| `complete_delivery()` | Executable only by `api_user`; completes only a **pending** delivery claimed by the **same person** |

## Migration Validation
New files only. The demo project gets 1700 and 1800 after the gate (see Permission).

## Security Review
**Checked:**
| Area | What was checked |
|---|---|
| Role checks | Before input on every new route (V5-03b fix) |
| Admin-only approval | Enforced on single and bulk approval |
| Allowlist | Enforced in the backend; with no allowlist, nothing is sent |
| Kill switch | Default off |
| Idempotency | Key on the delivery row and at Resend |
| From name | Sanitised (quotes, angle brackets, line breaks) |
| Subject | One line |
| Provider errors | Shown to people in plain words; the raw text is stored for staff only (V5-07) |
| Secrets | No secrets in logs or the bundle |

**Not checked:** Resend's own account security; delivery webhooks (not built).

## Performance Review
- **Send:** two short transactions around one provider call (10 s timeout).
- **Daily-limit check:** serialised with an advisory lock (V5-06), which is negligible at the demo's volume.

## Responsive Validation
The Approvals list and the review page (draft, approved, sent, blocked, failed) were checked at 375 px with **no sideways scrolling**.

## UI/UX Comparison
- **Statuses in words:** "Checks passed: ready to approve", "Approved: ready to send", "Waiting", "Sent", "Failed: not sent", "Blocked".
- **Approve panel:** recipient confirmation when needed, the approval's expiry time, Send now / Try sending again, "Not now".
- **Settings:** the sending switch now confirms on the page.

## Forecasted Testing
| Scenario | Outcome |
|---|---|
| Crash after the provider call | Retried with the same key after 10 min; no duplicate (tested) |
| Answer lost after sending | "Not sure"; a retry with the same key sends no second copy (tested) |
| Uncertain and more than 23 h old | "Check the inbox", never retried (tested) |
| Two people sending at once | One email (tested) |
| Role removed mid-send | The outcome is still recorded (owner-run recorder) |
| Quota race | Serialised |

## Code Quality Review
- **Sending flow:** split into `sending.ts` (logic), `routes-m5.ts` (HTTP) and `email.ts` (provider).
- **Exported helpers:** reused from `reminders.ts`; no duplicated rules.

## Documentation Review
- **Updated:** `implementation-report.md`, `test.md` and this report.
- **Still to update:** `decisions.md` and `changelog.md` for the M5 choices (below), at merge.

## Unauthorized Assumptions
Nasreen to confirm:
1. **From name:** "<Business> via NoChase" (PRD FR-16 wording).
2. **"Not now":** manual holds on every invoice in the reminder, with the reason and end date.
3. **Retries:** a timeout or 5xx is "not sure". A retry is allowed only within 23 h, with the same key; after that, "check the inbox".
4. **One open reminder per client:** an approved or waiting one must be sent or discarded before a new one.
5. **Who may send:** with "Admin-only approval" on, a Member may still **send** a reminder that an Admin approved (the reviewer flagged this as a product question).
6. **Queued reminders aren't sent automatically:** a person presses Send again. Milestone 6's daily job prepares drafts but never sends (Nasreen, 2026-11-27: "go with our plan").

## Issues Identified
| ID | Severity | Issue | Fix | Status |
|---|---|---|---|---|
| V5-01 | P1 | A stuck "pending" send never recovered; editing it allowed a second email | Content frozen while pending; after 10 min, a retry with the same key | Fixed, tested |
| V5-02 | P1 | A timeout recorded as "failed", and a retry after 24 h could send twice | "unknown" outcome; retry only within 23 h with the same key; edits refused after "unknown" | Fixed, tested |
| V5-03 | P2 | Edit, discard or "Not now" accepted during an in-flight send | Refused while a delivery is pending | Fixed, tested |
| V5-03b | P2 | Send and bulk approve checked input before the role (viewer got 400) | Role first | Fixed, tested |
| V5-04 | P2 | Phase 2 re-checked the role, so a demoted sender stranded the record | Owner-run `complete_delivery` for the claiming person only | Fixed |
| V5-05 | P2 | Two open reminders for the same client could both send | "Prepare" refused while one is approved, waiting or failed | Fixed, tested |
| V5-06 | P3 | Parallel sends could exceed the daily limit | Advisory lock around the count | Fixed |
| V5-07 | P3 | Raw provider error text was shown to everyone | Plain reason; raw text in `deliveries.error` | Fixed, tested |
| V5-08 | P3 | Wording implied queued items send by themselves | "Nothing was sent: press Send again"; Settings text | Fixed |
| V5-09 | P3 | "Approved: ready to send" kept on a reminder whose facts changed | "Records changed" warning shown for approved reminders too | Fixed |
| V5-10 | P4 | "No valid approval" returned "blocked" while setting "draft" | Consistent | Fixed |
| V5-11 | P4 | `DAILY_EMAIL_LIMIT=0` became 100 | Parsing fixed | Fixed |
| V5-12 | P4 | Subject could contain line breaks | Refused | Fixed |
| V5-13 | P4 | Delivery webhooks (FR-16 AC5) not built | Optional for the demo; "sent" means the provider accepted the email | Deferred |
| V5-14 | P3 | Fact check: a client name containing its own invoice number | Names matched only as whole words, before invoice numbers; "Acme/ACME-001" and "Studio A-54" tested | Fixed, tested |
| V5-15 | P3 | A PO-request exception could pass an invoice that also has another hold | Only when the missing PO is the only hold | Fixed |
| M5-F1 | P2 | (found while building) The fact check rejected valid drafts for "Acme / ACME-001" | See V5-14 | Fixed, tested |
| M5-F2 | P2 | (found live) The sending switch did nothing in the embedded browser (`window.confirm`) | On-page confirmation | Fixed |

## Issues Fixed
V5-01 to V5-12, V5-14, V5-15, M5-F1 and M5-F2.

## Remaining Issues
- **V5-13:** deferred.
- **The six assumptions above:** for Nasreen to confirm.

## Risk Assessment
| ID | Risk |
|---|---|
| R-M5-1 | Resend's free plan delivers only to the account's own address in the demo (D10). Real customers need a verified domain |
| R-M5-2 | Gmail may file the first emails from `onboarding@resend.dev` under Spam or Promotions |

## Requirement Traceability Status
FR-14/15/16/22 → `milestone.md` / `test.md` → code → tests and live checks → this report.

## Final Green-Gate Status
🟡 **MILESTONE CONDITIONALLY VERIFIED**

Every Milestone 5 requirement passes, including the real email. All P1, P2 and P3 findings are fixed and tested. It's 🟡 rather than 🟢 for non-blocking items:
- **V5-13:** delivery webhooks are deferred.
- **Assumptions:** the six listed above, for Nasreen to confirm.
- **The demo rollout:** done by design only after this gate.

## Permission to Proceed
**YES**, with Nasreen's go, in this order:
1. Apply migrations 1700 and 1800 to the **demo** project.
2. Re-upload the demo function's settings, adding `RESEND_API_KEY`, `EMAIL_ALLOWLIST` and `EMAIL_FROM_ADDRESS`.
3. Deploy the function to the **test** project first, and send one more real email there to confirm the fixes live.
4. Deploy the function to demo, then merge to `main` (Cloudflare Pages rebuilds the web app).
5. Check the live site, read-only.

## Rollout (2026-11-27, with Nasreen's go)
| Step | Result |
|---|---|
| 1. Migrations 1700 and 1800 on demo | Applied (1700 completed during an interrupted command; 1800 afterwards); test = demo |
| 2. Demo settings | Resend key, test-inbox allowlist and sender added to the demo function's secrets (`.env.edge-demo`, git-ignored) |
| 3. Fixed code on the test project | Deployed. A second real email (Harbor Logistics) arrived once; its delivery is claimed by the sender, which proves the fixed path |
| 4. Demo function | Deployed. Health 200, forged token 401, database reachable (`/jobs/run` 200, 0 jobs) |
| 5. Merge to main | `d13d5ea`; Cloudflare Pages published the Milestone 5 screens |
| 6. Live check (Nasreen's session) | After confirming "Payments are up to date" (the data was 4 days old, past the 3-day freshness rule), a reminder to Redwood Labs was approved and sent. **Exactly one email arrived**; one delivery, accepted by Resend; no console errors |

Note: sending is switched **on** for the demo business (by Nasreen). Only the test inbox can receive emails, and every email still needs approval and the final re-check.

