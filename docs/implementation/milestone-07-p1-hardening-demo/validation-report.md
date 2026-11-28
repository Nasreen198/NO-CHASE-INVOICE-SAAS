# Milestone Validation Report: Milestone 7 (AI help, Clients page, hardening; WhatsApp deferred)

## Milestone
**Milestone 7**, parts A and C. Branch `milestone-07-ai-whatsapp-clients`.
- **Part A:** AI reply suggestion (FR-17 P1), AI wording (FR-12 P1), AI usage cap (FR-23, D15), end-to-end browser tests (M6-T12, now M7-T18), backup (NFR-BACKUP) and demo checklist.
- **Part C:** the Clients page (D51).
- **Part B (WhatsApp):** deferred by Nasreen on 2026-11-27. The Kapso sandbox (D50) waits for Razeen's OK.

## Date
2026-11-27.

## Auditor
Claude (Prompt 2).
- Independent review by two fresh reviewer agents, each given the code and the requirements but not the builder's conclusions: one for the API, AI and database, one for the web screens.
- Checking the findings, the fixes and the runtime checks were done in this session.

## Executive Result
**🟡 MILESTONE CONDITIONALLY VERIFIED** for parts A and C.

**Findings:**
- The API review found **1 P1, 3 P2, 6 P3 and 10 P4**. The screens review found **0 P1, 1 P2, 13 P3 and 10 P4**.

**The P1:** the AI wording's "fact lock" checked each fact but not the **order**. The AI could swap "received" and "due", or attach an amount to the wrong invoice, and still pass every check.
- **Fixed:** every line containing a fact is now locked whole. The AI may only reword sentences without facts, and its own words may not add numbers (in digits of any script or in words), contact details, deadlines, fees or threats.
- The reviewer's attack cases are now tests.

**Fixed without a product decision:**
- the P1, all P2s, and most P3/P4s;
- also the three reply gaps raised by Nasreen: no sending without a reply-to address, Gmail opening the right account, and the out-of-date sign-in wording.

**Tests (test project, synthetic data, stand-in AI):**

| Suite | Result |
|---|---|
| AI rules | 13/13 |
| Clients + AI | 13/13 |
| Sending (with M7) | 39/39 |
| Web | 24/24 |
| Browser S1–S4 in Edge at 1440 and 375 px (now also checking in the database that nothing was sent) | 2/2 |
| Python | 272/272 |
| Full API | **438/438** (19 files, one at a time, 28 Nov), after two test fixes below |

**Not live yet:** migrations 2200 and 2300 and the new function are on the **test** project only.

## Requirements Coverage
| Req | Requirement | Where | Test | Status |
|---|---|---|---|---|
| FR-17 (P1) | AI suggests the category of a pasted reply; a person confirms; redacted text only | `ai.ts` redact/parseSuggestion/replyBlock; POST `/responses/suggest`; `AiReplySuggest` | M7-T12, T13; unit tests | **PASS**. Real AI call not made (no key yet: AS-10) |
| FR-12 (P1) | AI wording; facts can't change; fact check runs | `lockLines`/`unlockLines`; POST `/reminders/:id/reword`; `AiWording` | M7-T15; unit tests incl. the audit's attacks | **PASS** |
| FR-23 | Per-business cap 10/day, global 45/day; model and tokens logged | migrations 2200 + 2300, `ai_take_slot`, `ai_call_result` | M7-T14; log tests | **PASS** |
| D51 | Clients list and client page | GET `/clients/overview`, `/clients/:id`; `Clients.tsx` | M7-T16, T17; a11y | **PASS**. The "WhatsApp on" flag waits for part B |
| M6-T12 / M7-T18 | End-to-end S1–S4 at 1440 and 375 px | `apps/web/e2e` (Playwright, Edge) | 2/2 | **PASS** |
| NFR-BACKUP / M7-T19 | Manual backup, restorable | `scripts/backup-db.mjs` | demo backup + link check; test backup + full restore check | **PASS** |
| Demo checklist | Before every demo | `demo-checklist.md` | — | **Done** |
| FR-16/27 WhatsApp (part B) | — | — | M7-T01..T11, T20, T21 | **DEFERRED** (Nasreen) |

## Functional Testing
| Area | What was run | Result |
|---|---|---|
| Reply suggestion | Redaction: emails, phones, cards, accounts, UPI, PAN, GSTIN, IBAN, spoken emails, spelled-out digits, long references removed; dates, date ranges and normal amounts kept. The prompt gets today's date and the client's open balances, with no names. Instructions inside the reply change nothing; the data block can't be closed by the reply. "Stop reminders" is never preselected. The summary loses links, emails and handles | PASS |
| Wording | Fact lines come back verbatim and in order. These are refused: swapped invoice lines, merged lines, words around a fact line, a dropped or repeated line, an invented line, swapped greeting and sign-off, "within seven days… recovery team", "immediately", "late fee", Arabic-Indic digits, an email address. Wording the template already had isn't refused. Nothing is saved | PASS |
| Cap and log | 10/day per business; 45/day across NoChase; AI off → "not set up"; AI down → "unavailable", and the manual form works. Nobody can insert or update the log directly. Another business can't mark your call. The limits can't be passed in | PASS |
| Clients | Owed per currency (never added), most overdue first, search, Viewer read-only, foreign id 404, bad id 400 | PASS |
| Reply-to (gap #1) | Sending without a reply-to is refused, nothing is sent, and the message says where to add it. It comes after the test-inbox allowlist | PASS |
| Screens | AI buttons for Admin/Member only. "Use this wording" only fills the box. The AI is locked while there are unsaved edits. A new draft resets the AI panel. A second suggestion replaces the first one's details. Errors are shown as information. Dates in the business time zone. "Queued" shows as "Waiting to send" with the reason. No sideways scroll at 375 px on every page the browser test visits | PASS |

## Implementation Testing
- **Role first:** every M7 route checks the role before reading input.
- **The AI only suggests:**
  - The two AI routes write nothing except the call log, through two definer functions.
  - Saving always goes through the normal routes and their checks.
- **The AI call happens outside any database transaction:** the slot is reserved first and the result recorded after.
- **Builds and type-checks:** API `tsc`, web `tsc` and `vite build`, and `deno check` of the function are all clean.

## Integration Testing
- **OpenRouter:** the client is tested with a stand-in.
  - Timeout 20 s; error bodies are never logged.
  - `response_format: json_object`; `provider.data_collection: deny`.
  - **Not done:** a real call (no key yet).
  - **To check at setup (V7-09):** with "deny", a `:free` model may have no allowed provider.
- **Supabase:** migrations 2200 and 2300 are on test. Migration 2300 replaces the cap functions and removes direct write rights.
- **Gmail:** the link opens the business mailbox via `authuser` (Nasreen's request, gap #3) and is capped at 10 invoice numbers.

## Regression Testing
**Test environment findings (28 Nov):**
- About 560 leftover test businesses (73,000 invoices) made the nightly check queue 131 jobs on the test project, and the daily-check tests waited behind them. Fixed: the queue was emptied, and the new `scripts/cleanup-test-data.mjs` removes old test data (dry run by default; test project only; never data younger than 2 h). It was run: 557 businesses and 1,016 test sign-ins removed.
- V4-08 makes ~75 round trips through the local API to the remote database (~16 s from this PC); its limit is now 60 s. On Edge, next to the database, this is well under a second.

| Check | Result |
|---|---|
| API full suite | **438/438** across 19 files (28 Nov; run file by file after cleaning old test data). It found two test faults, both fixed: **(1)** the shared seed helper (`test/local.ts`) still added an AI log row without `day`, which migration 2200 made required, so M1 and M1-audit setup failed (live code always sets `day`); **(2)** the M3 "Needs you today" test assumed a weekday, but on Saturdays and Sundays reviews move to Monday (V3-10), so the list is rightly empty; the test now checks both cases. Earlier full runs on the same day were cut off by this PC's connection (reset connections, a DNS failure) and are not counted |
| Web | 24/24 (incl. 9 new AI-button tests and the Clients pages in the accessibility tests) |
| Browser | 2/2 (Edge, 1440 + 375) |
| Python | 272/272 |
| Deno check, web build | Clean |

## Database Validation
- **Migration 2200:** builds on the existing `ai_calls` table: `day` and `user_id` added, `purpose` and `status` reused.
- **Migration 2300:**
  - limits fixed inside `ai_take_slot(kind)`;
  - `ai_call_result` records the model and tokens, only for a call of your own business that is still "started";
  - insert, update and delete on `ai_calls` revoked from api_user, authenticated and anon;
  - `day` is NOT NULL.
- **Clients queries:**
  - every source is filtered by the caller's business, with RLS underneath;
  - "today" is computed once; each figure is aggregated once per business and joined.
  - **5,000 invoices / 400 clients: 212 ms in the database.**
- **Drift:** test has 2200 and 2300; demo has neither yet, as expected before rollout. Policy counts are equal.

## Migration Validation
New files only. 2200 and 2300 are on test; demo gets them after the gate.

## Security Review
What was checked:
- **Tenant isolation:** the Clients routes, both AI routes and both definer functions (search_path empty, grants to api_user only, scoped to `my_business_id()`).
- **Roles:** Viewers are refused in the routes and in `ai_take_slot`.
- **AI data leaving NoChase:**
  - the redaction list above;
  - wording sends only fact-free lines;
  - suggestions add today's date and balances, with no names;
  - nothing is stored except counts, model and tokens.
- **Prompt injection:**
  - client text is a neutralised data block;
  - every field of the model's answer is checked by code;
  - wording output is refused if it moves facts or adds numbers, contact details, deadlines, fees or threats;
  - the fact check runs on top.
- **Logs:** request logs keep only the path. A client search like `?q=` is never logged.
- **Backup:**
  - read-only on the source;
  - table names validated and quoted;
  - an all-empty backup fails;
  - demo data is never loaded into the test project;
  - `backups/` is git-ignored.
- **Browser test:** refuses to run unless the local API and web app point at the test project.

**Not checked:** a real OpenRouter call, and the content of OpenRouter's or its providers' data handling.

## Performance Review
- **Clients list:** 212 ms (database) at 5,000 invoices and 400 clients; 0.39–0.75 s warm from India.
- **AI calls:** outside database transactions, 20-second timeout.
- **Browser S1–S4:** about 1.8 minutes per width.

## Responsive Validation
- **375 px and 1440 px:** checked by the browser test on every page it visits, plus by eye in the preview. Long client names and emails wrap.
- **Light and dark:** checked in the preview for the Clients pages.

## UI/UX Comparison
- **Design:** the new screens use the v7 tokens and components.
- **AI messages are information, not errors.** The reply form opens on "Pick one…", with the AI paste box first.
- **Statuses** are shown in plain words ("Waiting to send", "Draft needs fixing").

## Forecasted Testing
| Scenario | Outcome |
|---|---|
| Two people use the last AI slot at the same moment | The advisory lock gives it to one; the other gets "used up" |
| A client writes "pay ٥٠٠ more" or "within seven days" | The wording is refused |
| A client's reply contains instructions | The suggestion only fills the form; nothing changes until a person saves |
| A reply arrives with a different contact's email | The search finds it if it mentions an invoice number (the Connect Gmail idea is noted for later) |
| Free OpenRouter models change or refuse "deny" | AI shows "unavailable" and the manual forms work. Re-check the model at setup |
| An interrupted restore check | Leftover check schemas are removed on the next run |

## Code Quality Review
- Fact locking and redaction are pure functions with unit tests, including the attack cases.
- The suggestion and wording routes share the slot and log helpers.
- **Dead code:** `redacted_text` in the suggestion response is unused by the screens. Kept on purpose for a later "what was sent to the AI" view.

## Documentation Review
Updated:
- `implementation-report.md`, `test.md`, this report;
- `integration.md` (OpenRouter: data sent, fallback, the "deny" check);
- `demo-checklist.md`;
- `decisions.md` (D50–D52, CHG-18).

At rollout: `changelog.md` (CHG-19, AI and Clients live).

## Unauthorized Assumptions
**D53** (choices made while building and fixing M7): **Nasreen, 2026-11-28: 1–7 and 9 approved; 8 not approved.** She wants client emails read inside NoChase (D54 #5, Composio), not a Gmail tab; the link stays only until then.
1. The AI never saves anything; a person saves.
2. Redaction removes any number of 7 or more digits (decimals not counted), plus UPI, PAN, GSTIN, IBAN and long references. Dates and normal amounts stay.
3. Suggestions send today's date and the client's open invoice numbers and balances (no names) so the AI can work out "half" or "the 20th".
4. "Stop reminders" is never preselected by the AI; a hint asks the person to choose it.
5. Wording: every line with a name, number or email is locked whole. The AI may only reword the other sentences and may not add numbers, deadlines, fees or threats.
6. The AI cap counts every attempt, including failed ones.
7. Backups include sign-ins (id, email, date only) and the staff list.
8. "Open in Gmail" opens the reply-to mailbox. This follows Nasreen's "yes fix them" on gap #3, and changes D43's "the person's own Gmail".
9. The Clients list is sorted most overdue first.

## Issues Identified
| ID | Sev | Issue | Status |
|---|---|---|---|
| V7-01 (M7-01) | P1 | Wording fact lock ignored order: swapped labels, amounts on the wrong invoice, swapped names passed the checks | **Fixed:** whole-line locking, order and position enforced; tests |
| V7-02 (M7-02) | P2 | Deadlines, threats and fees in words passed | **Fixed:** refused unless the template already had them; tests |
| V7-03 (M7-03) | P2 | Redaction missed UPI, PAN, GSTIN, IBAN, spoken emails, spelled-out digits | **Fixed:** tests |
| V7-04 (M7-04) | P2 | Backup lacked sign-ins and staff; restore check couldn't see broken links | **Fixed:** both backed up; every link checked; tests run on demo (links) and test (full) |
| W1 | P2 | AI wording silently replaced unsaved edits | **Fixed:** the AI is locked while there are unsaved edits |
| V7-05 (M7-05) | P3 | Non-ASCII digits passed | **Fixed:** any-script digit check |
| V7-06 (M7-06) | P3 | Plain amounts and date ranges redacted | **Fixed:** tests |
| V7-07 (M7-07) | P3 | Free summary; "opt-out" could be preselected | **Fixed:** summary cleaned; opt-out only as a hint |
| V7-08 (M7-08) | P3 | Clients list per-client sub-queries | **Fixed:** aggregate once; 212 ms at 5k invoices |
| V7-09 (M7-09) | P3 | "deny" may leave no free route | **Open:** check at AI setup (AS-10) |
| V7-10 (M7-10) | P3 | The AI couldn't work out "half" or "the 20th" | **Fixed:** facts (today and balances, no names) sent |
| W2–W8, W10, W11, W14, W15 | P3/P4 | Stale suggestion on a new draft; second suggestion kept old values; dates a day off; "Sending" label; e2e didn't prove "nothing sent"; 375 check on one page; long names; no AI-button tests; extra error codes; list loading and stale answers; reload errors | **Fixed** |
| V7-11..V7-18 | P4 | Caller-chosen limits; direct writes to the log; reply-block bypass; model and tokens not logged; reply-to order and trim; wording sent emails and names in other cases; search terms in logs; backup script names, quotes, leftovers, empty backups | **Fixed** |
| W9 | P3 | Gmail opens the reply-to mailbox instead of "the person's own Gmail" (D43 wording) | Nasreen asked for this (gap #3); recorded in D53 #8 |
| W12, W13, W16, W17, W18, W20 | P4 | Screen-reader announcement; focus order; unused fields; Gmail URL length; e2e locale, time zone and test-project guard; touch target | **Fixed** (W16: `block_reason` now shown; other unused fields kept) |
| M7-14 (part) | P4 | FR-17 says the AI output "is stored as a suggestion"; it isn't stored | Recorded deviation: nothing of the client's text is stored, on purpose (privacy) |
| W19 / M7-19 | P4 | "WhatsApp on" flag missing | Waits for part B. The last reminder's channel is now returned |

## Issues Fixed
Every issue marked **Fixed** above. Database fixes are in `20261127002300_m7_audit_fixes.sql`, on test. Each fix has a test, or was checked in the browser.

## Remaining Issues
| ID | Sev | Item | Affects next step? |
|---|---|---|---|
| Part B | — | WhatsApp (D50 Kapso needs Razeen's OK; free credit) | Separate step |
| AS-10 / V7-09 | P3 | No OpenRouter key yet: AI is off until set; check the "deny" route with the chosen free model | Only for AI being on in the demo |
| Reply gap #2 | P3 | NoChase doesn't know a client replied until someone records it ("Connect Gmail" idea, free in Google's testing mode) | Proposed next step |
| e2e data | P4 | Each browser-test run leaves a synthetic user and business on the test project | Periodic cleanup of `e2e-*@example.com` |
| PRE-1 | P4 | `Promise.all` on one connection (M3 code) | Before a pg upgrade |

## Risk Assessment
**Low for the demo:**
- AI is off until a key is set, and even then it only suggests;
- no new way to send;
- the reply-to fix stops a real loss of client replies.

**Main open risk:** the free AI model's availability and data handling (V7-09). The manual forms always work.

## Requirement Traceability Status
- `test.md`: M7-T12..T19 and T22 recorded; part B tests marked DEFERRED.
- `requirements-traceability.md`: FR-17, FR-12 and FR-23 to update at rollout.

## Final Green-Gate Status
**🟡 MILESTONE CONDITIONALLY VERIFIED** for parts A and C.
- No P0.
- The one P1 is fixed and tested.
- No open blocking P2.
- Full API regression: **438/438** (see Regression Testing).
- Remaining: WhatsApp (deferred), the AI key and its free-route check, and reply gap #2 (a proposal).

## Permission to Proceed
**YES**, with the documented non-blocking issues, after the rollout:
1. Apply 2200 and 2300 to demo.
2. Nasreen deploys the function (test, then demo).
3. Read-only checks on the live site.
4. Merge to `main`.
5. Confirm the demo business has a **reply-to email**, otherwise sending is refused.

## Rollout (2026-11-28)
Parts A and C are live. Part B (WhatsApp) stays deferred.
1. **Backup of demo** before any change: 331 rows; restore check PASS (39 links).
2. **Migrations 2200 and 2300 applied to demo** after the full suite passed on test (438/438). Demo and test now have identical migrations and the same 56 policies; the browser can't write to `ai_calls`.
3. **Function deployed by Nasreen:** test, then demo. Test checked as a synthetic user: business created, `/me` returns the reply-to field, `/clients/overview` 200, `/responses/suggest` 503 `ai_off` (no AI key yet, as expected).
4. **Demo read-only checks:** health 200; new routes ask for sign-in; `ai_take_slot` and `ai_call_result` present; job queue empty; last daily check (01:30 UTC) succeeded; the demo business **has a reply-to email** set.
5. **Merged to `main`** (2eb6142). Cloudflare Pages served the new build about a minute later (new sign-in text live).
6. **Test project cleaned:** `scripts/cleanup-test-data.mjs` removed 572 old test businesses and 1,044 test sign-ins in total.

Still open: WhatsApp (D50, Razeen's OK), the AI key (AS-10) and its free-route check (V7-09), D48's invite option, and D54 (Razeen's feature list, next to plan).
