# Milestone 7: implementation report (parts A and C; WhatsApp deferred)

- **Branch:** `milestone-07-ai-whatsapp-clients`. **Date:** 2026-11-27.
- **Scope:**
  - **A:** AI help and hardening.
  - **C:** the Clients page (D51).
  - **B, WhatsApp:** **deferred** (Nasreen, 2026-11-27: "build everything except for WhatsApp for now"). The Kapso sandbox (D50) waits for Razeen's OK.
- **Database:** one new migration, `20261127002200_m7_ai_calls.sql`. Applied to the **test** project only.
- **Cost:** nothing paid. AI uses an OpenRouter **free** model once Nasreen sets the key (AS-10). **Until then, AI help is simply off**, and every form works by hand.

## Built

### C. Clients page (D51, M7-T16/T17)
- **GET `/clients/overview`:** every client, most overdue first, with search and pages. For each client:
  - what they owe **in each currency** (exact minor units, never added across currencies);
  - open invoices and the most days late;
  - last reminder sent and last reply;
  - open tasks and any reminder waiting;
  - the billing email and opt-out.
- **GET `/clients/:id`:** one client with:
  - contacts (email, phone, opt-out);
  - totals per currency;
  - every invoice with its status;
  - reminders (with channel and result), replies and tasks.
  - A foreign or unknown client gives 404 and a security event.
- **Web:**
  - **Clients** in the menu (no longer "Soon") and in the phone menu.
  - A list with flags: opted out, task waiting, draft waiting.
  - A client page with "Record a client reply", "Prepare a reminder", "Open in Gmail" and a link to the client's audit log.
  - The client name on an invoice links to the client page.

### A. AI help (FR-17 P1, FR-12 P1, FR-23)
- **The AI only suggests.** Nothing is saved, approved or sent by the AI. The person confirms through the normal routes and checks.
- **Reply suggestion: POST `/responses/suggest`.**
  - Before anything leaves NoChase, the pasted text loses **emails, phone numbers, links and any number of 7+ digits**. Dates are kept, because a promised date matters.
  - The model answers in a fixed JSON shape, and code checks every field:
    - unknown category → none;
    - impossible date → none;
    - a "quote" that isn't really in the text → dropped.
  - Text from clients goes in a marked block, and the instructions say it is data, not commands.
  - **Web:** "Paste the client's reply" plus "Suggest with AI" at the top of the reply form. It only fills the form, and shows the sentence it was based on.
- **Friendlier wording: POST `/reminders/:id/reword`.**
  - Before the text leaves, **every fact is locked**: names, plus anything with a digit (amounts, dates, invoice numbers) become `[[F1]]`-style placeholders.
  - The AI rewrites only the words around them.
  - A result that drops, repeats or invents a placeholder, or adds any number, is refused (422).
  - The normal fact check then runs on the result.
  - **Web:** "Suggest friendlier wording (AI)" on a draft. "Use this wording" only fills the message box; the person still presses "Save and re-check".
- **Usage cap (D15):**
  - 10 AI calls per business per day (the business's own date), and a global stop at 45 a day across NoChase.
  - Counted and reserved in one locked database step, so two clicks can't take the last slot.
  - Only counts are stored (`ai_calls`: purpose, status, day), never text.
- **AI off, down or capped:** a plain message ("Choose the details yourself"); the manual form works exactly as before.
- **Settings:** `OPENROUTER_API_KEY` and `OPENROUTER_MODEL`, a `:free` model. The request asks OpenRouter to deny data collection by providers.

### A. Hardening
- **Browser tests (M7-T18, carrying M6-T12):**
  - Playwright, `apps/web/e2e/s1-s4.spec.ts`, run in **Microsoft Edge** (already installed, so no browser download), at **1440 px and 375 px**.
  - It starts the local API and web app against the **test** project and makes a new synthetic user and business. The steps:
    - **S1:** sign in, create a business, import invoices and payments.
    - **S2:** open the client page, prepare a reminder, approve it. "Send now" is **refused by a safety check**, so nothing is sent.
    - **S3:** record a promise reply from the client page.
    - **S4:** run the daily check, then find the steps in the audit log.
  - It also checks there is no sideways scrolling.
  - Run it with `npm run e2e -w @nochase/web`.
- **Backup (M7-T19, NFR-BACKUP):** `scripts/backup-db.mjs`.
  - No `pg_dump` or Docker needed.
  - It saves one read-only, consistent snapshot: a JSON-lines file per table, plus a manifest with row counts and the migration list, into git-ignored `backups/`.
  - `check <folder>` loads a backup into a **temporary schema on the test project**, compares every row count, then drops it.
- **Demo checklist:** `docs/implementation/demo-checklist.md`, covering whether Supabase is awake, backup, payments up to date, the sending switch, the test inbox, the daily check, AI and the demo notice.

## Found and fixed while building
- **The `ai_calls` table already existed** from the first migration, with other columns. The cap migration now builds on it: it adds `day` and `user_id`, and reuses `purpose` and `status`.
- **Fact locking locked its own placeholders.** The `1` inside `[[F1]]` was treated as a number. The number pass now skips placeholders.
- **Redaction hid promised dates.** `2026-12-05` looked like a long number. Date shapes are now kept, while phone, account and card numbers are still removed.
- **The browser test's "not sent" check:** with no test-inbox allowlist set, the allowlist refusal ("Live sending not enabled") comes before the sending switch. Either refusal is accepted, and nothing is sent in both cases.

## Tests (test project, synthetic data; stand-in AI)
| Suite | Result |
|---|---|
| AI rules without a database (`m7-unit.test.ts`: redaction, injection, fact locking) | 7/7 |
| Clients and AI (`m7.test.ts`: per-currency totals, search, roles, 404; redaction sent, nothing changed; cap 10 and 45; AI off, down, manual still works; wording locked, refused on changes, nothing saved) | 11/11 |
| Browser S1–S4 in Edge, 1440 and 375 px | 2/2 |
| Web unit and accessibility (incl. both Clients pages, Gmail link) | 15/15 |
| Backup of test (20 tables, ~198,000 rows) and restore check | PASS |
| Backup of demo (20 tables, 298 rows) | Taken |
| Web build, Deno check of the function | Clean |
| Full API regression | **428/430** in the full parallel run; the 2 failures pass on their own (M2 + M3: 77/77). One was an old M3 test bug: two time zones 25 hours apart are 2 dates apart during 10:00-11:00 UTC, and the test expected exactly 1 (fixed). The other is the known "1,000 rows in 10 s" import timing under full parallel load (10.4 s; V2-01) |

## Gaps found in the reply flow (to decide)
Raised 2026-11-27 while explaining "Open in Gmail":
1. **No reply-to address set:** NoChase still sends, and a client's reply goes to Resend's sending address, where nobody sees it.
2. **NoChase doesn't know a client replied** until someone records it.
3. **"Open in Gmail" with several Google accounts** opens the first one.
4. **Colleagues' replies:** replies from people other than the billing contact are found only if they mention the invoice number.
5. **Non-Gmail mailboxes** aren't covered by the button.

**Fixed in M7 (Nasreen, 2026-11-27: "yes fix them"):**
- **#1:** sending is refused, and nothing is sent, until a reply-to address is set. The message says where to add it. Tests: M7 test, and the browser test S2.
- **#3:** "Open in Gmail" opens the business mailbox (the reply-to address) through Gmail's `authuser`. Test: web unit test.

Also fixed: the sign-in page said "Waking the server… (the free plan can take up to a minute)", from the old Render hosting. It now says "Connecting to NoChase…" / "Connected" / "NoChase isn't answering right now…". **"Connect Gmail (read-only)"** (free in Google's testing mode) is proposed as the next step for #2, #4 and #5.

## Not done in Milestone 7
- **WhatsApp (part B):** deferred (see above). The contacts table already has the phone and opt-in fields.
- **A real AI call:** not made. The OpenRouter key (AS-10) isn't set. Tests use a stand-in. Until the key is set, the live app shows "AI help isn't set up" and the manual forms work.
- **The demo:** migration 2200 and the new function code are not on demo. That comes after the audit.
- **AS-11:** the demo notice text is still the existing sidebar text. Nasreen or Razeen may provide wording.

## Choices made while building (to confirm)
1. **The AI never saves anything.** "Use this wording" and "Suggest with AI" only fill the form. A person saves.
2. **Redaction removes any number of 7 or more digits**, even if it might be a payment reference. Dates are kept.
3. **Wording:** names and every number are locked, so the AI can't add a deadline like "within 7 days".
4. **The AI cap counts every attempt,** including failed ones, because each call uses the free allowance.
5. **The Clients list sorts the most overdue first.**
6. **Backups** are JSON lines, not a database dump, so no extra tools are needed. Restoring means applying the migrations, then loading the files.
