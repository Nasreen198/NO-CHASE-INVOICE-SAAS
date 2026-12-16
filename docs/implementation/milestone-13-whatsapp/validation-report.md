# Milestone Validation Report: Milestone 13, WhatsApp reminders and customer replies

## Milestone
M13, branch `milestone-13-whatsapp` (8 commits from `d220263` to `a74d386`, 50 files changed against `main`, 12 of them tests). Goal: remind a client by WhatsApp as well as email, through the same approval and re-check, with every client answer a proposal for a person. Fake provider only; nothing live.

## Date
2026-12-14.

## Auditor
Claude, as an independent audit session. The code review was done by **three fresh reviewer agents** (send side, receive side, database), each given the requirements and the code but not the builder's conclusions. The auditor then checked the reviewers' main claims against the code and gathered the runtime, database, git, deployment and screen evidence itself.
*Independence note:* two reviewers' searches incidentally printed a few lines from `issues.md` / `implementation-report.md` / `milestone.md`. Each says it did not rely on them.
*Scope by instruction:* **audit only.** No code, migration, commit, push, merge, deploy or history rewrite was made. The only file written is this report (uncommitted).

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED.** No P0 and no P1. The send-side safety controls hold in code and in the evidence: approval bound to the content, final re-check, kill switch, allowlist, opt-in, one shared 7-day gap, one account-wide daily limit, the unclear-send rule, and a real provider that stays off without credentials. Nothing was sent to Meta, nothing is deployed, `main` is untouched, and the migrations are on the test project only.

Two **P2** items stop it from going live (not from deployment preparation):
- **V13-01:** the automatic service replies (D82) are sends without per-message approval, they have **no off-switch** although `milestone.md` says they can be switched off, and D82 is not in `decisions.md`. Razeen has not approved it.
- **V13-02:** typed text and a typed STOP are routed by phone number alone, so when one phone belongs to contacts in two businesses, STOP opts out only one of them and a client's words can land in the wrong business.

Plus 17 P3 items and 11 groups of P4 items (section "Issues Identified"). The two P2 items and five of the P3 items (V13-03, 05, 06, 08, 13) must be closed before any real client is messaged.

## Requirements Coverage
Status uses PASS / WARNING / FAIL / BLOCKED. "Test" = the existing M13 test, numbered in file order: **unit 1-15** (`m13-unit`), **e2e 16-34** (`m13`), **edge 35-63** (`m13-edge`); titles are in `test.md`. "Evidence" = what the audit itself saw.

| ID | Requirement | Where | Test | Evidence | Status |
|---|---|---|---|---|---|
| REQ-WA-001 | `WhatsAppProvider`: Meta (off without credentials) and Fake | `whatsapp.ts` (`whatsappConfigFromEnv`, `MetaCloudWhatsApp`, `FakeWhatsApp`) | unit 1, 13, 14 | Reviewer A traced it: no token plus phone id gives no provider. All 116 WhatsApp deliveries on the test project have provider `fake` and ids `wamid.fake-…` (3 carry no provider id); **0 rows with `meta`**. No script or test calls `graph.facebook.com` | **PASS** |
| REQ-WA-002 | Safety order: allowlist, kill switch, provider, ONE limit, delivery row before the call; unclear outcome never retried | `sending.ts:247-289`, `whatsapp.ts:73-96` | edge 49, 53-55, 59 | Reviewer A (A-01..A-05); `sending_enabled` default is `false`, NOT NULL (catalog); advisory lock before the limit check (`sending.ts:274`) | **PASS** |
| REQ-WA-003 | Opt-in record (who, when, source, wording); no re-enable after STOP | `routes-whatsapp.ts:166-199`, migration `:12-18` | edge 63 | Columns present (catalog). Enforced only by API code, not by the database; not tied to a phone number (V13-14, V13-15) | **WARNING** |
| REQ-WA-004 | "Remind by" per contact, email default and fallback | `reminders.ts:82` | edge 52 | Reviewer A (A-04) | **PASS** |
| REQ-WA-005 | Same fact-check, approval bound to content, 48 h expiry, final re-check; fixed wording | `sending.ts:217-256`, `reminders.ts:111-117`, `routes-m4.ts:158`, `routes-m7.ts:226` | e2e 16-19; edge 50, 51 | Hash binds the phone; PATCH and AI reword refuse WhatsApp. "N days overdue" is not re-checked (V13-07) | **WARNING** |
| REQ-WA-006 | One reminder per client per cycle across both channels | `status.ts:71-74`, `rules.ts:133` | edge 47, 48 | "Last reminded" = latest `sent` delivery of any channel | **PASS** |
| REQ-WA-007 | Window rule: list inside, approved template outside; none set = waits | `sending.ts:257-268` | e2e 17, 18; edge 55 | Real template approval at Meta is not testable: **BLOCKED (live)** | **PASS** (live part BLOCKED) |
| REQ-WA-008 | Webhook: handshake, signed POST, 401 otherwise; statuses never backwards | `routes-whatsapp.ts:70-105`, `whatsapp.ts:142-148`, migration `:197-240` | edge 35-38, 56, 61 | 11 live probes below. Weak spots: V13-03, V13-04, V13-08, V13-13 | **WARNING** |
| REQ-WA-009 | Replies are proposals; approval runs the same code; nothing marks paid | `whatsapp-flow.ts` (`approveItem`, `resolveItem`) | e2e 20-31, edge 41-46 | Reviewer B Q5: `recordPromise` and `addHold(more_time)` are called only in `approveItem`; no payment code in the flow; Viewer 403; other business 404 | **PASS** |
| REQ-WA-010 | STOP immediate, WhatsApp-only, with evidence | `whatsapp-flow.ts:287-317`, `whatsapp_route` | e2e 32-34 | Works for the routed contact. **Not honoured across a shared phone** (V13-02) | **FAIL** |
| REQ-WA-011 | 131026 moves the contact to email; 131031 and others shown, never retried; window given back | migration `:197-240`, `whatsapp-flow.ts:323-340` | edge 57, 58 | Works on first failure. After a retry the status stays stuck (V13-03); a status that arrives early is lost (V13-04) | **WARNING** |
| REQ-WA-012 | Settings tile: Not set up / Ready / Needs attention; no secret returned | `routes-whatsapp.ts:209-231`, `WhatsApp.tsx` | edge 60, web 17 | Seen live: "Not set up", no alert. The health row is **global** and holds a single client's error (V13-16) | **WARNING** |
| REQ-WA-013 | Everything in the activity trail | `whatsapp-flow.ts`, `Audit.tsx:24-29` | edge | 15 readable labels. Gaps: dismissals, skipped replies, repeat STOP (V13-17) | **WARNING** |
| REQ-WA-014 | Email behaviour unchanged | `sending.ts`, migration `complete_delivery` | all 38 earlier files | Reviewer A and C compared old and new: wording identical; only the audit gains a `channel` key; the counter is now `messages_sent_today`. 38 earlier files pass | **PASS** |

**Requirement completion: 14 of 14 reviewed; 7 PASS, 6 WARNING, 1 FAIL.** REQ-WA-007's live path is BLOCKED by Meta (below).

### The five customer response options (what you asked to verify first)
| Option | Result | Evidence and caveats |
|---|---|---|
| I will pay | **PASS** | Tap asks for a date; date becomes a proposal; approval records the promise through `recordPromise`, pauses reminders, audited; broken promise gives a fresh draft, never sent (e2e 20-22). Caveat: the date reader takes the **first** date when there are several (V13-09) |
| Need more time | **PASS** | Hold request; accepting runs `addHold`; rejecting creates nothing (e2e 23-25) |
| I have a query | **WARNING** | Pauses at once; resolve and resume are separate (e2e 26-28). But the generic hold release can end the pause without resolving (V13-10) and some pauses can be orphaned (V13-10) |
| Already paid | **PASS** | Pauses, never marks paid; "verified" refused until a payment exists; the no-override rule holds (e2e 29-31; Reviewer B) |
| Stop | **PASS for one contact, FAIL for a shared phone** | e2e 32-34 pass; see V13-02 |

## Functional Testing
**Run by the builder today, on source unchanged since `5482c90` (17:24); the audit did not repeat the database suites** (each takes about 10 minutes and the source is identical):

| File | Result | When |
|---|---|---|
| `m13-unit` | 15/15 | audit: re-run by two reviewers, 15/15 |
| `m13` | 19/19 (second run; the first lost 9 minutes to computer sleep) | 19:05-19:15 |
| `m13-edge` | 29/29 | 18:53-19:04 |
| `WhatsApp.test.tsx` | 17/17 | before the audit |

**Run by the auditor during the audit (all read-only):**
- **Live webhook probes against the local API (11 requests):** handshake with a wrong token 403; with no token 403; POST with no signature 401; wrong signature 401; malformed signature header 401; non-JSON unsigned 401; empty body unsigned 401; `GET /whatsapp/status` and `/whatsapp/items` without a sign-in 401; approve and contact-PATCH without a sign-in 401. **Everything fails closed.**
- **Pure-function probe** (signature, STOP words, date reader, parser): see V13-08, V13-09 and the STOP list in V13-20.
- **Postgres rejects a NUL character in text** (`22021`), and `parseWebhook` passes NUL through unchanged (confirms V13-08's mechanism).
- **Screens** (signed in, local site on the test project): Settings → Integrations (tile "Not set up", no alert, 0 `role=alert`); a client page (WhatsApp card reads "No WhatsApp opt-in recorded... No phone number on this contact"); Replies (empty state); all `/whatsapp/*` calls 200.
- **Not exercised live:** a WhatsApp draft preview, Replies with items, the dashboard tile with a count, the bell section and the Activity labels with real events. The signed-in test business holds no WhatsApp data and the audit did not create any. These are covered only by the 17 component tests (with axe) and code reading: **WARNING (coverage)**.

## Implementation Testing
Reviewer A (send side) and B (receive side) read the whole M13 diff. Section "Security Review" lists what was checked. Their PASS lists and findings (A-01..A-24, B-01..B-13, C-01..C-17) are folded into "Issues Identified". Test gaps they found (no test yet): a concurrent double send; approval expiry on the WhatsApp branch; provider hang and timeout; the window closing between check and send; more than 8 invoices; retry after a webhook-failed delivery; a status event before the provider id is stored; STOP then tap; a shared phone; a NUL in client text; an item id from another business checked for the security event.

## Integration Testing
- **Meta (real):** not exercised, by design and because the account is locked (error 131031). Payload shapes are tested against the fake and Meta's published formats only.
- **Fake provider:** used by every test (catalog: 116 of 116 WhatsApp deliveries are `fake`).
- **Supabase test project:** catalog read-only checks below.

## Regression Testing
Run **just before the audit**, on the same source: all 41 API test files, 752 passed, 0 failed (plus 1 existing `todo`); web 83/83; `tsc` API and web clean; edge bundle and `deno check` clean; Python checks 253 pass (Mermaid skipped); `vite build` OK. Reviewer A compared the email path and found it unchanged apart from the counter and one audit key. **Not repeated in the audit.**

## Database Validation
Read-only catalog queries on the **test** project (no write; `default_transaction_read_only` on):
- Tables `whatsapp_messages`, `whatsapp_reply_items`, `whatsapp_outbound`: **row-level security on** (not forced; none of the 32 existing public tables forces it, so this matches the convention). 8 policies: read for members; insert and update for the API user; **no delete policy; `anon` has no privilege at all; `authenticated` can only read; the API user has no delete.**
- Functions (all `security definer`, `search_path` empty): `messages_sent_today`, `complete_delivery`, `whatsapp_health_get`, `whatsapp_window_open` executable by `api_user` only; `whatsapp_route` and `whatsapp_delivery_status` by the login role `nochase_api` only; `anon` and `authenticated` none.
- Unique keys: `whatsapp_messages (business_id, provider_message_id)` and `whatsapp_outbound (idempotency_key)`: duplicates are stopped by the database. Check constraints on kind, status, result, phone shape and text lengths.
- `deliveries_provider_check` now allows `meta`; `hold_type` enum has `customer_query`; `businesses.sending_enabled` defaults to `false`; no view lacks `security_invoker`.
- `private.whatsapp_health`: no privilege for `anon`, `authenticated` or `api_user`; no RLS (private schema, reached only through the function).
- `messages_sent_today()` read 256 on the test project today (the shared-limit effect behind M13-19).
- Weaknesses found: V13-14 (hardening below the repo's own S-07/S-08), V13-15, V13-16, and the P4 list.

## Migration Validation
- **Order and content:** `20261214000100_m13_whatsapp.sql` and `20261214000200_m13_route_fallback.sql`; no duplicate version; no earlier file modified; nothing destructive. Reviewer C judged by reading that both apply cleanly on a fresh project (the only transaction-unsafe pattern, `alter type … add value`, is not used again in the same file) and the applier ran each inside a transaction on the test project. **Not run on an empty project.**
- **Applied to the test project only: PASS.** (1) Both versions are recorded in `supabase_migrations.schema_migrations` on test. (2) The applier `scripts/.apply.tmp.mjs` throws "test only" for any other target; the session record shows 4 runs, all `test`, none `demo`. (3) Both M13 routes answer **404 on the demo function** today. *The demo database itself was not queried (demo is for health and read-only checks only), so "not on demo" rests on (2) and (3).*
- **Drift: WARNING (V13-18).** The test project also holds `20261210000100_m12_xero_push` and `20261210000200_m12_audit_fixes`. They exist on branch `milestone-12-xero-two-way` only, not on `main` and not on this branch. They sort **before** M13, so a later merge of that branch would insert a migration before the last applied version on any project that gets M13 first. The two sets touch different objects (no content conflict found).

## Security Review
**Checked:**
- Webhook authentication: signature over the raw body, constant-time compare, fail-closed with no secret; handshake token; body limits (256 KB webhook, 64 KB elsewhere); 11 live probes.
- Tenant isolation: routing function, the elevated webhook context (runs as the routed business's first Admin with row-level security on), forged button codes (a code works only if a delivery to the *sender's* phone exists for it), foreign item ids (404), Viewer role (403).
- Send path: approval and hash, expiry, re-check, kill switch, allowlist normalisation, opt-in, idempotency and locks, daily limit race (advisory lock), secrets (token only in the `Authorization` header; status route returns booleans and counts).
- Client text: stored as plain text with length checks; no `dangerouslySetInnerHTML` or `innerHTML` in the M13 web code; message bodies not logged.
- Database grants, policies, function privileges (live).

**Not checked:** a real Meta signature sample (non-ASCII bodies), Deno edge runtime behaviour of the raw-body parser, Meta's batching and NUL handling, `wa_id` against E.164 for MX, BR and AR numbers, behaviour on a live database for V13-02, V13-08, V13-10, V13-12 (reasoned from SQL and code, each names the test that would settle it), penetration or load testing. **This report does not claim the system is secure.**

## Performance Review
Not performed beyond reading. Notes: no index on `deliveries(recipient)`, `deliveries(provider_message_id)` or `contacts(phone_e164)`, which the routing and status functions search (V13-25); the Replies list reads 100 pending rows; inline calls to Meta of up to 10 s each sit in the webhook request path.

## Responsive Validation
Run on the client page and on Settings → Integrations at 375, 768, 1280, 1440 and 1920 px: **no horizontal overflow at any width** (page width equals the viewport); at 375 px the WhatsApp card sits inside the screen (left 39, right 336). Two controls are under 24 px high: the "Clients" breadcrumb (18 px) and the address "Add" button (19 px). **Both are older than M13** (P4, WARNING). The WhatsApp card has no control in the state seen (no phone), so its buttons were not measured. Draft preview, Replies items and dashboard states: not measured live (see Functional Testing).

## UI/UX Comparison
Compared by reading `WhatsApp.tsx` and the pages, and in the browser where the data existed. Seen: the card, tile and empty states follow the existing pattern (labels, status text, not colour alone). `milestone.md` says no new page, and none was added. Menu change (Promises) is D80, decided. Not compared against the mock-up pixel by pixel.

## Forecasted Testing
Reasoned, not run: a client who writes repeatedly can consume the one shared daily limit for every tenant (V13-12); a client with several businesses (V13-02); retries after a rejected webhook batch (V13-08); batches over 100 (V13-13); a 10x load on the `deliveries` scans (V13-25); the daily counter on the shared test project (already met, M13-19); the Supabase project pausing after 7 days (unchanged).

## Code Quality Review
Reviewers found no dead code beyond the opt-in `M13_DEBUG`. Points: `M13_DEBUG` turns on for any non-empty value, including `0` or `false`, and prints whole database error objects (V13-24); `emails_sent_today()` is now unused but still granted; a sequential `{{n}}` substitution can mis-place text if a business name contains `{{2}}` (V13-24); grammar slip "Invoices A and B has an outstanding balance". Untracked `scripts/.apply.tmp.mjs` is not git-ignored (V13-19).

## Documentation Review
Mismatches found (nothing was edited, by instruction):
- `milestone.md` ("D82, for Razeen") and `implementation-report.md` §6 say the automatic replies "can be switched off with no other change". **There is no such switch** (V13-01).
- **`decisions.md` has no D82 row.** D82 is cited in `milestone.md`, `integration.md`, `risk-register.md`, `requirements-traceability.md` and the report.
- `decisions.md` D81 still says: #4 inbound text kept only until handled (built: kept on the reply item, noted only in `milestone.md`), #5 daily limit 20 (built: default **100**, one limit), #6 five utility templates (built: **one** template with four quick replies). Its status "Proposed (built on these defaults)" is therefore inaccurate.
- The M12 deploy record says the test function is v36; the platform reports **v38** (updated 2026-12-10 21:07 IST, before any M13 code). Cosmetic.
- No `validation-report.md` existed; this file is it.

## Unauthorized Assumptions
Listed, **not treated as approved**:
1. **D82:** automatic fixed-wording replies after a client tap (an exception to PRD rule 2). Built before Razeen's decision, no off-switch, not in the decision log.
2. **D81 #4, #5, #6** built differently from the recorded defaults (above), without a recorded decision.
3. **One global health record** for Meta errors shown to every business, including single-client errors such as 131026 (V13-16).
4. **Service replies and one client's messages share the account-wide daily limit** with every business's reminders (follows the plan's "one limit", but nobody decided that a client's taps may spend other businesses' budget).
5. **A typed "cancel" or "end" is a permanent WhatsApp opt-out** that a person cannot undo (V13-20).

## Issues Identified
Severity: P0 blocker, P1 critical, P2 high, P3 medium, P4 low. "Source" = who found it; **V** = the auditor reproduced or confirmed it in code or live (B/A/C = reviewer ids). *Reproduced* means a run; *confirmed in code* means read by the auditor; otherwise reviewer-reported.

### P2
| ID | Finding | Evidence | Requirement | Verified | Blocks |
|---|---|---|---|---|---|
| **V13-01** | **Automatic service replies are sends with no per-message approval; no off-switch; D82 unapproved and unrecorded.** A tap or typed text makes the API send a fixed question, acknowledgement or STOP confirmation (`whatsapp-flow.ts:54-92`). Gated by kill switch, provider, allowlist, 24 h window and the one limit, with an idempotency key; none of that is a switch for this behaviour. `milestone.md` says it can be switched off: there is no flag, setting or env var (`grep` empty). | A-10; code read | audit rule 4, PRD rule 2, D82 | confirmed in code | go-live; the false documentation claim should be corrected before the gate **After the fixes: NOT decided or implemented, by instruction. D82 is recorded as awaiting Razeen and the false "switched off" claim is corrected; no off-switch was built.** **Decision received 2026-12-16 (Razeen, relayed): approved as recommended (D82); the off-switch is to be built.** **Condition 2 (the off-switch) built 2026-12-16: see issues.md M13-39.** |
| **V13-02** | **A shared phone breaks STOP and routing.** Typed text and typed STOP carry no reminder code; the route picks the business of the **globally latest** WhatsApp delivery to that number, or the latest opt-in (`20261214000100:173-178`, `20261214000200:16-28`). STOP then opts out one contact row only. If the same phone is a contact in businesses A and B, a STOP aimed at A can opt out only B, A can keep sending, and the client's typed words (a date after tapping on A) land in B's list with an acknowledgement naming B. The same occurs between two customers of one business. A fresh opt-in can also be recorded on a new contact with that phone; the database does not stop `whatsapp_opted_out_at` being cleared. | B-01, B-02, A-11, C-01, C-07; route SQL read | REQ-WA-010, audit rule 1 and 5 | confirmed in code | any real client; needs Razeen **After the fixes: NOT touched, by instruction (needs Razeen).** **Decision received 2026-12-16 (Razeen, relayed): approved as recommended (D83); build pending.** |

### P3
| ID | Finding | Evidence | Verified |
|---|---|---|---|
| V13-03 | **Retry after a webhook-reported failure leaves `delivery_status = 'failed'`.** The retry reuses the delivery row and resets only `result`, `attempted_at`, `error`, `completed_at`, `claimed_by` (`sending.ts:279`); the status function treats `failed` as final, so later delivered, read or failed events for the new message are dropped and a second failure never returns the 7-day window. | A-15, C-05 (two reviewers independently) | confirmed in code; **not run** (needs fail, retry, fail again) **After the fixes (2026-12-15): FIXED, uncommitted; see "Fix Verification".** |
| V13-04 | **A status event that arrives before the provider id is stored is lost for good** (the function answers 200, Meta does not retry): a real 131026 or 131031 would not be applied. Small window. | A-16, C-10, B-11a | reviewer-reported |
| V13-05 | **WhatsApp reminders can be sent while STOP and failures cannot be received.** The send gate never reads the app secret or verify token (`sending.ts:247-253`: `appSecret`/`verifyToken` absent). A half-set environment (token, phone id, allowlist, kill switch on, no secret) sends reminders and 401s every webhook. | A-13 | confirmed in code **After the fixes (2026-12-15): FIXED, uncommitted; see "Fix Verification".** |
| V13-06 | **After STOP, a tap on an old button still gets automatic replies** and creates holds: nothing in `queueReply` or `processMessage` checks the opt-out; the STOP confirmation says no more messages. | A-14, B-10 | confirmed in code **After the fixes (2026-12-15): FIXED, uncommitted; see "Fix Verification".** |
| V13-07 | **"N days overdue" in the WhatsApp text can be stale.** `days_late` is frozen in the snapshot at draft time and is not in the facts key; the final re-check cannot see it change. Email wording has no day count. | A-12 | confirmed in code (`reminders.ts:87`; no other use) |
| V13-08 | **Poison message:** a NUL character in client text passes the parser, Postgres rejects it (`22021`), the transaction rolls back (marker included), the webhook answers 500 and Meta retries the batch for days. Any other deterministic failure behaves the same way; no dead-letter path. | B-03 | **mechanism reproduced** (parser keeps NUL; Postgres rejects); end-to-end 500 not run **After the fixes (2026-12-15): FIXED for NUL and other invalid characters; a dead-letter path for other deterministic failures is NOT built and stays open; see "Fix Verification".** |
| V13-09 | **The date reader takes the first date when there are several.** "invoice 15 March, I pay on 20 December" gives 2027-03-15; "20 Dec or 25 Dec" gives 20 Dec. It is marked sure and prefilled; a person must still approve. "tomorrow" is relative to the processing day, not the message day. | B-05 | **reproduced** (probe) |
| V13-10 | **Pauses that no Replies item can end, and a release that skips "resolve and resume".** (a) A tap creates the hold at once; if the client never writes, the item stays `collecting` and is hidden from the list. (b) A newer tap or STOP dismisses an older collecting item but its holds stay. (c) A second query on a held invoice gets no hold, so resolving the first releases the pause while the second is pending. (d) `POST /holds/:id/release` can release a `customer_query` hold with no note and the WhatsApp item stays pending. | B-06, B-07 | reviewer-reported **Decision received 2026-12-16 (D84): show items at once and keep the pause; build pending.** |
| V13-11 | **Foreign item ids give 404 but no `cross_tenant_access_refused` audit event** (project rule FR-01 AC3); the contact route does log it. | B-04 | confirmed in code (`notFoundLogged` only in `routes-whatsapp.ts:166`) **After the fixes (2026-12-15): FIXED, uncommitted; see "Fix Verification".** |
| V13-12 | **One client can flood the review queue and spend the shared daily limit for all tenants:** no per-phone cap; each message makes an item and a fixed reply; all replies count toward the one account-wide limit (default 100). | B-08 | reviewer-reported |
| V13-13 | **Webhook edges:** only the first 100 statuses and 100 messages of a payload are handled and the rest are dropped silently with a 200 (could include a STOP); the body is parsed before the signature is checked; a batch over 256 KB gets a permanent 413; `phone_number_id` is never checked. | B-09 | slice confirmed in code (`routes-whatsapp.ts:96,99`) |
| V13-14 | **The new tables are less hardened than the repo's own S-07/S-08 pattern:** the API role can update any column of reply items and outbound rows (no column grant, no transition guard); outbound rows feed the account-wide counter, so a faulty API session could exhaust the limit for every tenant. Cross-tenant links are not enforced by the database (single-column foreign keys on `reminder_id` and `item_id`, no key on `contact_id`, arrays unchecked). | C-02, C-03 | reviewer-reported; policies and grants confirmed live |
| V13-15 | **Opt-in and opt-out evidence is protected only by API code:** the WhatsApp opt-out can be set back to null by any member's update; re-recording an opt-in overwrites source, wording and who; no check ties opt-in to a phone number; provider message ids are not unique in the database (a collision picks an arbitrary row). | C-07, C-08, A-17 | reviewer-reported |
| V13-16 | **Account health and the daily count are shared across tenants:** any failed status with a code (including one client's 131026) overwrites the single health row and shows "Needs attention" on every business's tile; `GET /whatsapp/status` returns the platform-wide `sent_today` to every signed-in user, Viewers included. Today's test project holds exactly such a 131026 record. | C-04, B-11c | health row seen live; route read |
| V13-17 | **Audit trail gaps:** item dismissals, the `holds.reason` rewrite, skipped service replies and a repeat STOP are not audited; automatic holds are recorded under the business's first Admin without a "via WhatsApp" marker (except flow entries). REQ-WA-013 lists fixed replies. | B-13 | reviewer-reported |
| V13-18 | **Migration drift:** test holds `20261210000100` and `20261210000200` (Xero push) that exist on neither `main` nor this branch (see Migration Validation). | catalog and `git ls-tree` | **confirmed** **Order approved 2026-12-16 (D85): O1; the demo project's table is still to be read.** |
| V13-19 | **Documentation mismatches** (D82 absent from the decision log; "can be switched off" false; D81 #4-#6 unrecorded; v36 against v38). See Documentation Review. | greps | **confirmed** **After the fixes (2026-12-15): FIXED except the v36 / v38 remark (no repository document carries it); see "Fix Verification".** |

### P4 (grouped; none blocks)
- **V13-20 STOP words:** a whole-message match only. Recognised: STOP, UNSUBSCRIBE, CANCEL, END, QUIT. Not recognised: "please stop", "stop whatsapp", "STOP ALL", non-Latin words (these reach manual review while reminders continue). A client answering a date question with "End" or "Cancel" triggers a permanent opt-out. A STOP from a number that routes to nobody is dropped with no trace. *(reproduced, B-10)*
- **V13-21 Failure semantics:** a provider 4xx is treated as "definitely not sent" and may be retried by pressing Send (Meta can return transient errors as 4xx); an `unknown` reminder can be discarded and redrafted, which can duplicate a message that did arrive; `unknown` outcomes are not counted in the limit or the 7-day gap. *(A-18, A-19, A-24)*
- **V13-22 Wording:** more than 8 invoices makes the fact check fail and blocks the draft with no email fallback (untested); `{{2}}` inside a business name can displace text in the template path; the failed-send reason still says "before trying again" where retry is impossible; grammar "Invoices A and B has". *(A-22, A-24)*
- **V13-23 Allowlist input:** lenient normalisation (letters stripped; a national-format entry becomes a different number; a `00…` entry is dropped without a warning). Operator input only. *(A-20)*
- **V13-24 Debug and logging:** `M13_DEBUG` is truthy for any value including `0`; prints whole error objects (a check-constraint detail can contain client text and phone numbers). *(B-12, A-22, confirmed in code)* **After the fixes (2026-12-15): flag semantics FIXED; what is printed when it is on is unchanged. See "Fix Verification".**
- **V13-25 Database hygiene:** missing indexes on the routing and status lookups; a lock-order inversion between the status function and `prepareSend` (rare); `private.whatsapp_health` has no explicit revoke; `whatsapp_window_open` has no tenant guard; no unique "one collecting item per phone"; no state checks (decided status needs a date, attempts not negative, promise needs a date); `emails_sent_today()` unused but still granted; `auth.users` foreign keys with no delete action. *(C-11..C-16)*
- **V13-26 Personal data:** the client's raw text is kept on the reply item (needed for review; D81 #4 changed); no purge of phone markers; outbound rows have no customer key, so an erasure request cannot reach them. *(C-15)*
- **V13-27 Reply-flow robustness:** button codes never expire; a double tap can create two collecting items; unsupported types become "(the client sent an attachment: not stored)" items; a crashed deferred send leaves a `pending` outbound row that counts for the day. *(B-11)*
- **V13-28 Git hygiene:** the untracked `scripts/.apply.tmp.mjs` is not ignored, so `git add -A` would commit it (it holds no secret and is test-only). *(C-17, confirmed)* **After the fixes (2026-12-15): FIXED (`.gitignore`).**
- **V13-29 Older UI controls:** two sub-24 px targets on the client page (breadcrumb and address "Add"), not from M13.
- **V13-30 Test gaps:** listed under Implementation Testing.

## Issues Fixed
**None, by instruction (audit only).** *Update 2026-12-15: Nasreen then approved the fixes that need no product decision. They are listed with their evidence in "Fix Verification" below. Nothing is committed, pushed, merged or deployed.*

## Fix Verification (post-audit, 2026-12-15)
All changes are in the working tree, **uncommitted**. The one new migration was applied to the **test** project only. Nothing was sent to Meta, the kill switch was not touched, nothing was deployed, and the original findings above are unchanged except for the status tags.

| Finding | Confirmed cause | Smallest change | Regression test (new) | Result |
|---|---|---|---|---|
| **V13-03** retry after a Meta-reported failure | A retry reuses the delivery row (same idempotency key). The API role may not write `delivery_status`, and the status function treats `failed` as final, so every later Meta event for the new message was dropped. Reached by: Meta reports failure, Send (back to a draft), approve, Send. | New migration `20261214000300_m13_audit_fixes.sql`: `complete_delivery` clears `delivery_status` and `delivery_error_code` for a **WhatsApp** delivery when an attempt completes. Email untouched; everything else in the function identical. | `m13-fixes.test.ts` (3): the retry reuses the row, starts clean, `delivered` then `read` are recorded; a second failure fails the reminder again and gives the 7-day window back; a first send is unchanged | **3/3 pass.** *Not run against the unfixed function: the fix lives in the database and the test project already has it.* |
| **V13-05** send with no app secret | The WhatsApp branch of `prepareSend` never read `appSecret`; without it every Meta call is refused (401), so a STOP could not arrive. | `sending.ts`: the reminder **waits** (status `queued`, still approved, reason names the secret) when `appSecret` is missing. Same pattern as "provider not set up". | `m13-fixes.test.ts` (1): waits, nothing sent, no delivery row; with the secret set, the same reminder sends | **1/1 pass.** On the unfixed source it **failed**: the reminder did not wait. |
| **V13-06** replies to an opted-out contact | `queueReply` never looked at `contacts.whatsapp_opted_out_at`. | `whatsapp-flow.ts`: a reply is recorded as `skipped` ("This contact has switched WhatsApp off") when the routed contact has opted out. The STOP confirmation itself is exempt, so STOP still works. The client's words still reach a person. | `m13-fixes.test.ts` (2): after the client's own STOP, the confirmation is sent and a later tap and message get nothing; the same after a person withdrew WhatsApp | **2/2 pass.** On the unfixed source both **failed**: two extra automatic messages went to the client after STOP (10 sent against 8 expected), and one extra after a person's withdrawal (12 against 11). |
| **V13-08** NUL and invalid text | `strOf` only truncated. Postgres rejects NUL (`22021`, reproduced), the transaction rolled back, the webhook answered 500 and Meta retried the same batch. | `whatsapp.ts`: new `cleanText` applied in `strOf`, the single entry point for every client-supplied string: NUL and other control characters removed (new line, carriage return and tab kept), a lone surrogate half becomes U+FFFD, text in any language untouched. | `m13-fixes-unit.test.ts` (8) and `m13-fixes.test.ts` (2): a signed payload with NUL answers **200**, the words are kept, a Meta retry is deduplicated | **10/10 pass.** On the unfixed source the 7 unit tests that need `cleanText` failed and both end-to-end tests got **`500 "retry"`**, the bug itself. **Not built:** a dead-letter path for other deterministic failures (it would mean deciding when a message may be dropped: left open). |
| **V13-11** no security event for a foreign item id | `loadItem` threw a plain 404; only the contact route used `notFoundLogged`. | New lookup `private.whatsapp_item_business` (same migration, same grants as `contact_business`); `loadItem` now calls `notFoundLogged` (actor passed from the four review actions); `OwnerLookup` type extended. | `m13-fixes.test.ts` (1): approve, reject, resolve and resume with another business's item id each answer 404 and write `cross_tenant_access_refused` in the caller's business; an id that exists nowhere logs nothing; the owner's item is untouched and nothing is logged against the owner | **1/1 pass.** On the unfixed source it **failed**: the answer was 404 but **0 security events** were written (1 expected). |
| **V13-24** debug flag | The test was "any non-empty value", so `0` or `false` turned it on. | `m13Debug()` in `whatsapp.ts`: on only for exactly `1` and never when `NODE_ENV=production`; used in `app.ts` and `routes-whatsapp.ts`. *What is printed when it is on is unchanged* (still the whole error, for tests). | `m13-fixes-unit.test.ts` (2): unset, `0`, `false`, empty, `true`, `yes`, ` 1` are off; `1` is on outside production and refused in production | **2/2 pass.** |
| **V13-19** documentation | D82 absent from `decisions.md`; "can be switched off" false; D81 #4 to #6 built differently. | `decisions.md`: **D82 added, "awaiting Razeen", no off-switch exists**; D81 "as built" recorded with status "awaiting confirmation". The false claim corrected in `milestone.md`, `implementation-report.md` and `risk-register.md` (R-27; R-23 before the merge with `main`). `milestone.md` and `test.md` describe the two new safety rules and the new tests. | none (documentation) | **Done**, except: the "v36 / v38" remark. "v36" exists only in an immutable commit message and in the other session's untracked audit file, so there is no repository document to correct. It is cosmetic and left as is. |
| **V13-28** applier not ignored | `scripts/.apply.tmp.mjs` was untracked and not ignored. | `.gitignore`: one entry with a comment. | `git check-ignore -v` matches the entry | **Done.** |

*How the "new tests catch the bug" check was done:* the two new test files were also run against the **unfixed** source (extracted from `HEAD` into a scratch folder; the same test project). Result: **15 failed, 4 passed (19)**. Each of the 15 failures is the bug itself (listed in the table). The 4 that passed are the three V13-03 tests (the test project's database already holds the fix, so they cannot fail there) and one control test, "words in any language are left exactly as written", which is true before and after. My first attempt at this run did not start (scratch-folder fault, M13-34); the figures are from the second.

### Tests actually run after the fixes
| Check | Result |
|---|---|
| `m13-fixes-unit` (new) | 10/10 |
| `m13-fixes` (new) | 9/9 on the second run. The first run was 7/9: two tests hit `ECONNRESET` while the laptop was in standby (20:30:57 to 20:39:22, from the Windows power log); the seven that ran outside it passed |
| `m13-unit` | 15/15 |
| `m13` | 19/19 on the re-run. The first run was 18/19: test 2B got `429` from `/jobs/daily/run` (that route allows 5 calls a minute and the test helper `dailyUntilDraft` retries every 5 s while a previous batch runs). Not caused by the fixes (the jobs route is untouched); **the helper was then fixed, with Nasreen's yes, on 2026-12-15 (M13-33): it now waits on 409 and on 429**. `m13` passed 19/19 with the new helper; two earlier runs with it were lost to computer sleep |
| `m13-edge` | 29/29 |
| `m5` (email send path, `complete_delivery`) | 27/27 |
| `m12` (approved-reminder pause) | 19/19 |
| Web, 10 files | 83/83 |
| `tsc` API (src and tests) and web | clean |
| Edge bundle and `deno check` | clean |
| **Not re-run** | the other 34 API test files and the Python checks. The changed paths are the WhatsApp send and reply code, the WhatsApp half of `complete_delivery` and a new lookup function; the files above exercise them and the email path. A full 41-file run is still the right gate before commit. `security-2026-12` keeps its one existing `todo` and was not run |
| **Skipped tests** | none |

### Still open, by instruction or because they need a decision
- **V13-01 / D82:** awaiting Razeen. Not implemented, not decided, no off-switch built.
- **V13-02 (shared phone):** awaiting Razeen, untouched. Note the V13-06 fix checks the *routed* contact only, so it does not change the shared-phone behaviour.
- Not in the approved list, unchanged: V13-04, V13-07, V13-09, V13-10, V13-12 to V13-18, V13-20 to V13-23, V13-25 to V13-27, V13-29 and V13-30, and the dead-letter half of V13-08. (V13-19, V13-24 and V13-28 are done above.) V13-18 (migration order against the Xero branch) needs Nasreen's decision before any demo deploy; the new migration `20261214000300` is one more file in that ordering question.
- **Done since:** M13-33 (the `m13` test helper now waits on 429). Meta's Health Status output (2026-12-15) is recorded in `issues.md` M13-18.

## Remaining Issues
All of the above. Suggested order is in the Gate decision section.

## Risk Assessment
- **Real-world, with the current code:** a business messaging a client who also deals with another NoChase business (V13-02); an incomplete Meta set-up that sends but cannot hear STOP (V13-05); a single hostile or buggy sender stalling the shared limit (V13-12) or a webhook batch (V13-08).
- **Contained today:** kill switch default off; allowlist fails closed; no provider without credentials; fake provider in every test; nothing deployed.
- **External:** the Meta account lock (131031) and template approval block any live use regardless of the code.
- **Process:** migration order against the Xero branch (V13-18); the shared test project's counters.

## Requirement Traceability Status
PRD (FR-16, FR-27) → D79 / D81 / D82 → REQ-WA-001..014 → `milestone.md` → code (table above) → M13 tests (63 tests in three files, listed in `test.md`) → evidence (table above). `requirements-traceability.md` carries an M13 table; the audit found it consistent with the requirements but it cites D82 as a decision while `decisions.md` lacks D82.

## Git and Deployment Verification (items 9 and 10)
| Check | Result |
|---|---|
| Branch | `milestone-13-whatsapp`, up to date with `origin/milestone-13-whatsapp` (`a74d386`); working tree has only two untracked items: `docs/documentation-audit/` and `scripts/.apply.tmp.mjs` (plus this report) |
| Commits | 8 on top of `main` (`d220263`, `c3e366f`, `1399009`, `c83f001`, `8f3e127`, `eba4ea7`, `5482c90`, `a74d386`) |
| Changed files | **50** against `main` (12 tests); 0 of them under `docs/documentation-audit` |
| Five unrelated documentation files | **Present in history, absent from the tip.** `c83f001` added `docs/documentation-audit/*` (5 files, 668 lines) written by another session; `a74d386` untracked them. They are still on disk (5 files). **History was not rewritten and nothing was deleted.** The audit session's own newer copies live on branch `docs/documentation-reorg` |
| `main` | `main` = `origin/main` = `3995feb` (M12 deploy record); 0 commits ahead; **untouched** |
| Test function | version 38, updated 2026-12-10 21:07 IST |
| Demo function | version 25, updated 2026-12-10 21:07 IST |
| Timing | both deploys precede the first M13 code commit (2026-12-14 11:57) |
| M13 routes deployed? | `/webhooks/whatsapp` and `/whatsapp/status` return **404 on both** the demo and the test functions; `/health` 200 |
| Web | built from `main`, which is unchanged, so no new web publish has been triggered; Cloudflare itself was not queried |

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED**

*Unchanged after the fixes of 2026-12-15: they are uncommitted and unreviewed, the audit has not been re-run, and V13-01 and V13-02 remain open.*

*Update 2026-12-16: Razeen's decisions D82 to D86 are in (relayed, "approved as recommended"). The changes they require are **not built**, so the gate stays 🟡 until they are built and the audit is re-run.*

## Permission to Proceed
**YES, to deployment preparation only** (planning the deploy, the checklist, the order of the two migrations and the function). **NO to deploying to the demo project, and NO to any live WhatsApp use,** until the conditions below hold.

### Before deploying to the demo project
1. Correct the documentation: add D82 to `decisions.md` (status: pending Razeen); remove the "can be switched off" claim or build the switch; update D81 #4-#6.
2. Decide the order of the Xero-push migrations against M13 (V13-18).
3. Recommended (small, no product decision): V13-03, V13-05, V13-06, V13-08, V13-11, V13-24 and the `.gitignore` entry (V13-28).

### Before any real client is messaged
- Razeen decides D82 and V13-02; V13-03, V13-05, V13-06, V13-08 and V13-13 closed; V13-10 reviewed; Meta unlocked and the template approved; credentials set as secrets by Nasreen on the test project first.

### Not required now
All P4 items (they are recorded, not blocking).

---

# Re-audit, 2026-12-16 (after D82 to D87 were built)

**Who:** a fresh reviewer agent that had not built or audited M13 before. It read `a1dfb32` against `origin/main`, then the fixes in `a1dfb32..6b77a20`. It read code only. The builder checked its findings in the code, fixed them and ran the tests.

## The conditions above
| Condition | Now |
|---|---|
| V13-01: off-switch for automatic replies | Built. Off by default (D87) |
| V13-02: STOP and typed words on a shared phone | Built (D83) |
| V13-03, 04, 05, 06, 07, 09, 11, 13, 24 | Fixed and tested |
| V13-08: special characters in client text | The endless 500 is fixed; the smaller remainder is still open |
| V13-10: hidden taps and pauses | Built (D84) |
| V13-12, V13-16: fair use, own failures only | Built (D86) |
| V13-14, V13-15: opt-in tied to the number, enforced by the database | STOP is kept by the database; a changed number needs a new opt-in. The opt-in rule itself is still checked in the API only |
| V13-18: order of the Xero and WhatsApp migrations | Filename order; confirmed by the reviewer and on TEST |
| V13-17: gaps in the activity log | Partly open |

## New findings
No P0 and no blocker. Three important (RV-1 to RV-3) and three minor (RV-4 to RV-6): all fixed, see `issues.md` M13-55 to M13-60. The re-check called RV-1 to RV-5 closed and RV-6 partly closed; the rest of RV-6 was fixed afterwards and has not been reviewed again.

## Tests (TEST project, one file per process)
| File | Result |
|---|---|
| `m13-approved-rules` | 20/20 |
| `m13-edge` | 29/29 |
| `m13` | 19/19 |
| `m13-simulation` | 11/11 |
| `m13-fixes` / `m13-autoreplies` | 9/9 each |
| `m13-unit` / `m13-fixes-unit` | 15/15, 10/10 |
| `mvp-gaps` | 4/4 |

Every other API test file passed as well. `task09` and `m1` each lost one test in their first run and passed when run again (M13-67, M13-40). This was not one unbroken run, and small fixes were made while it was going. Web: 94/94.

**In the browser** (signed in, TEST data): phone number, opt-in, WhatsApp draft, approval, simulated send, "I will pay", promise approved, STOP, opt-in again offered, and 8 pages at phone width.

## Not proved
- Delivery through Meta: blocked by 131031. No approved template.
- A real client reply reaching the deployed app with the new rules.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED.** What remains does not block the next step.

## Permission to Proceed
**YES** to the demo project, where no WhatsApp provider is set up: only the simulator works there. **NO** to messaging any real client until Meta unlocks the account, the template is approved, and Razeen has answered the open questions (the wording for a shared number, the limits 10 and 20%, a new number after STOP).

---

# Addendum: Kapso's sandbox for tests and the demo (D88, CHG-31), 2026-12-17

**Scope:** PR #21 against `main` `57caf12`: the second WhatsApp sender, its webhook, migration `20261217120000`, and the country-code list on the client's phone form. Not a full re-audit of M13.

**Reviewer:** an independent agent that did not build it, in three looks. First look: no P0 or P1; 3 P2 and 6 P3. Second look: one of the fixes would have broken every retry of a failed WhatsApp reminder (P1); it was taken out before any release. Third look: no new problem. Findings: `issues.md` M13-70 to M13-75. Later changes (a merge of `main`, one test helper) were not reviewed again.

| Check | Result |
|---|---|
| Same gates as Meta: approval, facts re-check, kill switch, test-phone list, daily limit, 7-day gap, STOP, simulation, no double send | Reviewer: no way round them. Kapso tests 7/7 |
| WhatsApp and sending tests on TEST | `m13-kapso` 7, `m13` 19, `m13-fixes` 9, `m13-edge` 29, `m13-approved-rules` 20, `m13-autoreplies` 9, `m13-simulation` 11, `m5` 27: all pass |
| Offline | API 206, web 104, reference checks 50, 74, 60, 52 and 17, type checks, Deno check: pass |
| On a real phone (TEST v51) | Reminder delivered and read; "I will pay"; "Need more time" with a date; "More options"; "Already paid" |

**How the tests ran:** not one unbroken run. `m13` failed in two runs and passed in the third, after its helper was changed to wait for an older daily check (M13-76, a small fault that is also on `main`). `m13-fixes` did not start in one run (its test company could not be created; cause not found) and passed when repeated. `edge`, `approved-rules`, `autoreplies`, `simulation` and `m5` ran before PR #22 (Xero sign-in) was merged in; it does not touch their code. The other API database files were not run again.

**Not proved:** a query and STOP on a real phone; Kapso on the demo project.

**Open, not blocking:** M13-69 (24-hour window per phone), M13-74 (service name on a retry), M13-75 (one project at a time), M13-76 (overlapping daily checks).

**Status: 🟡 MILESTONE CONDITIONALLY VERIFIED** for tests and the demo, with joined test phones only. **Not** for real clients.
