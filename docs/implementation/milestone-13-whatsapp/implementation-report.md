# Milestone 13 implementation report: WhatsApp reminders and customer replies

Branch `milestone-13-whatsapp`. Plan: `milestone.md`. Tests: `test.md`. Every bug, failed command and surprise: `issues.md` (23 entries).
Source: Nasreen's approved M13 plan, D79 / CHG-22 (WhatsApp through Meta's Cloud API), D81, D82, CR-09 §2.2, PRD FR-16 / FR-27.

**Status in one line:** implemented, tested on the **test** project with the fake provider only, committed and pushed to the branch. **Not deployed. Nothing was sent to Meta. The kill switch was not touched.** Live use is blocked by Meta (see "Blocked").

## 1. What already existed and was reused
- Database: the `channel` enum, `contacts.phone_e164` / `preferred_channel` / opt-in columns, `reminders.channel` and `template_vars`, `customer_responses`, `holds`, `promises`, `audit_events`, the job queue.
- Send path: `prepareSend` / `completeSend`, the allowlist, the kill switch `businesses.sending_enabled`, idempotency keys, the "unknown outcome is never retried" rule, the fact-check, the approval bound to the content and the final re-check.
- Rules: `recordPromise`, `addHold`, the "client says paid" hold with its no-override rule, the daily check and its 10-client batches, the 7-day gap.
- Screens: Replies, Drafts/Approvals, the client page, Settings → Integrations, the dashboard Replies tile, the bell, the Activity log. **No new page.**

## 2. What was newly built
- **WhatsApp provider** (`whatsapp.ts`): `MetaCloudWhatsApp` (real, off without credentials) and `FakeWhatsApp` (tests; ids unique per instance). Signature check (`X-Hub-Signature-256`), payload reader, STOP words, button codes `nc1.<action>.<reminderId>`, a date reader that never guesses ("5/12" and "next week" give nothing).
- **Reminder by WhatsApp:** fixed wording (business, invoice, amount with currency, due or overdue); inside the 24-hour window an interactive list with four options, outside it the approved template with four quick-reply payloads; no editing and no AI rewording; same approval and re-check as email.
- **The customer journey** (`whatsapp-flow.ts`, `routes-whatsapp.ts`): signed webhook; every client choice becomes a **proposal** in Replies for a person:
  - I will pay → proposed promise (approval runs the existing `recordPromise`);
  - Need more time → hold request (approval runs `addHold`);
  - I have a query → pauses reminders at once (new hold `customer_query`); a person resolves **and** explicitly resumes;
  - Already paid → "payment reported", pauses reminders, **never marks the invoice paid**;
  - Stop WhatsApp / the word STOP → immediate, WhatsApp-only, with evidence kept.
- **One daily limit** for email, WhatsApp reminders and our fixed replies together (`private.messages_sent_today()`, account-wide); **one 7-day gap** across channels (read from every delivery).
- **Delivery statuses** sent → delivered → read (never backwards); 131026 (not on WhatsApp) moves the contact to email and cancels the undeliverable reminder; 131031 and other failures are shown to the team and never retried.
- **Web:** `WhatsApp.tsx` (replies, contact card, Settings tile, draft preview), wired into the screens listed above.
- **Docs:** `milestone.md`, `test.md`, `issues.md`, this report; D79 (decided by Nasreen; the Meta-only route confirmed by Razeen 2026-12-15, relayed), D80, D81, **D82**, CHG-22, `integration.md`, `risk-register.md` (R-25..R-29; R-21..R-25 before the merge with `main`), `requirements-traceability.md`.

## 3. Database changes (two new migrations, applied to the TEST project only)
- `20261214000100_m13_whatsapp.sql`: hold type `customer_query`; `meta` as a delivery provider; contact opt-in wording / by and opt-out source / message id; `deliveries.delivery_error_code`; tables `whatsapp_messages`, `whatsapp_reply_items`, `whatsapp_outbound` (all with row-level security); `private.whatsapp_health`; functions `whatsapp_health_get`, `whatsapp_window_open`, `messages_sent_today`, `whatsapp_route`, `whatsapp_delivery_status`, and a channel-aware `complete_delivery`.
- `20261214000200_m13_route_fallback.sql`: a contact who agreed to WhatsApp but was never messaged can still write STOP.
- **Not applied to the demo project.** Per the standing rule they go there only after the Green Gate and with the deploy.

## 4. Tests: what actually ran (test project, fake provider, one process per file)
| Check | Result |
|---|---|
| `m13-unit` (provider shapes, signature, reader, STOP words, codes, date reader) | 15 / 15 |
| `m13` (the reminder and the five client choices end to end) | 19 / 19 (clean re-run, 10 min 21 s) |
| `m13-edge` (duplicates, delays, shared gap and limit, kill switch, failures, permissions) | 29 / 29 |
| `WhatsApp.test.tsx` (with axe-core) | 17 / 17 |
| Earlier API test files, 38 of them (email, imports, rules, drafts, sending, replies, jobs, audit, dashboard, AI, currencies, M8 to M12, tasks 6 to 8) | all pass on the final code |
| **API total, 41 files** | **752 passed, 0 failed** (plus 1 `todo` in `security-2026-12`, an existing placeholder) |
| Web, all 10 files | 83 / 83 |
| `tsc` for API and web | clean |
| Edge bundle (`prepare-edge.mjs`) and `deno check` | clean |
| Python reference checks (`npm run checks`, `PYTHONUTF8=1`) | 253 pass, exit 0; Mermaid rendering skipped (no `MMDC`) |
| Web production build (`vite build`) | built on the final web code (only the usual "chunk over 500 kB" warning) |

**How the numbers were reached, honestly.** The full regression (40 files, 16:20 to 18:01) had four files that did not pass first time: `m5` (a real consequence of the shared limit, M13-19), and `m13`, `d72`, `task07` (computer-sleep drops, M13-21). `m13-edge` was run separately. After the fix to the tests' limit setting every touched file was run again, alone: `m5` 27/27, `d72` 4/4, `task07` 36/36, `m12` 19/19, `m7` 13/13, `m6` 33/33, `m6-perf` 1/1, `task08` 20/20, `task08-promises` 7/7, `m13-edge` 29/29. `m13` needed a further re-run: its first re-run lost about 9 minutes to a sleep (standby 18:17:28 to 18:27:01) and dropped two connections; the second, on an awake machine, passed 19/19.

**No test was weakened to pass.** The only change to older tests is the daily-limit number in the files that are not about the limit (M13-19). The two tests of the limit itself (`M5-T10`, `M13-T10`) set their own value and are unchanged.

**Not tested, by design:** anything live. Meta's real payloads, the real template approval and a real phone are covered only by the fake and by Meta's published formats.

## 5. Files changed
50 files in the branch's diff against `main` (12 of them test files), this report included. The five stray documentation-audit files are not among them (M13-23). Source files:
- **API, new:** `whatsapp.ts` (291 lines), `whatsapp-flow.ts` (497), `routes-whatsapp.ts` (233).
- **API, changed:** `app.ts`, `checks.ts`, `email.ts`, `reminders.ts`, `routes-m3.ts` (`releaseHold` extracted), `routes-m4.ts`, `routes-m5.ts`, `routes-m7.ts`, `rules.ts`, `sending.ts`, `server.ts`, `templates.ts`, `env.example`, and the Supabase function entry `supabase/functions/api/index.ts`.
- **Web, new:** `components/WhatsApp.tsx`, `components/WhatsApp.test.tsx`.
- **Web, changed:** `HeaderTools.tsx`, `lib/api.ts`, `pages/Audit.tsx`, `Clients.tsx`, `Dashboard.tsx`, `Drafts.tsx`, `Replies.tsx`, `Settings.tsx`.
- **Database:** the two migrations above.
- **Tests:** `m13-unit`, `m13`, `m13-edge`, `m13-harness`, plus a one-line limit change in eight older files.
- **Docs:** as listed in section 2.
- **Tooling:** `.claude/launch.json` gains a `web-local-api` entry (the site on 5173 against the local API).
- `scripts/.apply.tmp.mjs` (the test-only migration applier) is deliberately **not** committed.

## 6. Blocked, or needs someone else
- **Meta (Nasreen):** the business account is locked (error 131031 on the test message). Until it is unlocked nothing can be sent live. Meta's approval of the reminder template is also needed; until then only clients who wrote in the last 24 hours can be reached. Neither is worked around.
- **Credentials (Nasreen enters them; I never do):** `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ALLOWLIST`, `WHATSAPP_TEMPLATE_REMINDER`, set on the **test** project first.
- **Razeen:** answered on 2026-12-15 and 2026-12-16 (relayed by Nasreen): D79's route and fees, D82 (approved with conditions; **the off-switch is built, 2026-12-16**), D83 to D86. The subscription price is deferred ("can be fixed later"). Of the changes his answers require, **only the off-switch is built**; the rest are not.
- **Demo project:** the two migrations and the function are not there. They go after the Green Gate.
- **Audit and gate:** the M13 audit (`docs/prompts/02-nochase-milestone-audit-prompt.md`) has **not** been run, so M13 has **no Green-Gate status yet**. M14 must not start before it.

## 7. Where the work stands
| | |
|---|---|
| Implemented | yes |
| Tested | yes, on the test project with fakes; see section 4 for the exact counts |
| Committed | yes, on `milestone-13-whatsapp` |
| Pushed | the branch only (never `main`) |
| Deployed | *When first written (2026-12-14): no.* **Since 2026-12-16: the TEST function only** (v47, commit `52f6cad`, without the simulator and without section 8). Not on the demo project |
| Sent to Meta | *When first written: no.* **2026-12-16:** one approved text to the one allowlisted test phone and one test message from Meta's own page; both accepted, then failed with 131031 (issues M13-44, M13-45) |

## 8. Added on 2026-12-16
**Simulator.** With "WhatsApp simulation mode" on (Settings, Sending; Admin only), messages appear on an on-screen phone and go through the same approval, checks and reply logic as real ones. Nothing is sent to Meta, whatever the kill switch says. Simulated and real messages are marked and never mixed. A simulated reminder shows as "sent" on the reminder and invoice pages; the activity log says it was simulated.

**Approved rules D83, D84, D86, and D87.** STOP closes the phone number in every business; a message that could be for several businesses waits for NoChase staff; a tap that gets no question is shown to a person; 10 automatic replies a number a day with 20% of the limit kept for reminders; a business sees only its own failures; automatic replies are off until an Admin switches them on.

**Database:** `20261216000100` (off-switch), `20261216200000` and `20261216210000` (simulator), `20261217000100` (approved rules). All four on the TEST project only.

**Tests:** `m13-approved-rules` 17 of 17, `m13-simulation` 11 of 11, `m13-autoreplies` 9 of 9, unit tests 25 of 25.

**Not built:** the fixed reply that asks a client with a shared number to use the buttons. Its wording needs Razeen (D83).
