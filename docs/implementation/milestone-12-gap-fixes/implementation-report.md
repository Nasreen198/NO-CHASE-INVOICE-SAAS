# Milestone 12 implementation report: gap fixes, Phase A

Branch `milestone-12-gap-fixes`. Source: the Phase 1 gap report and its Phase 2 plan, section "Phase A" (the "NoChase gap report: Phase 1 audit" doc). Nasreen said "Start Phase A" on 2026-12-04. None of these fixes needed a product decision.

**No database migration.** Every change uses columns and values that already exist: `promise_status 'broken'`, `customer_responses.ai_suggestion`, `holds`, `audit_events`. Demo needs no database change; only the API and web deploy.

## What was built

### A1: approved reminders pause when the reply address changes
- **New:** `pauseApprovedReminders()` in `sending.ts`.
  - Approved, queued and failed reminders go back to **draft**. The reason "Paused: … Check it and approve it again." is shown on the draft.
  - Each approval is withdrawn (`approvals.invalidated_reason`), and each pause is audited as `reminder_paused`.
  - A reminder whose send is in progress, or whose earlier send has an unknown outcome, loses its approval but keeps its status, with "Approval withdrawn: …" added to its reason. It must not become an editable draft: new text could go out as a second email.
  - Editing a reminder is refused while an earlier send's outcome is unknown, whatever its status (before, only approved, queued and failed reminders were checked). The draft re-check no longer rebuilds such a reminder either.
  - Nothing resumes on its own: a person must approve again.
- **It runs on three triggers:**
  - The accounts email (the reminders' reply-to) changes: `PATCH /settings` in `app.ts`. Other settings, a first address (reminders waiting for one may go) and a change of letter case don't pause.
  - A *different* mailbox replaces the connected one: `POST /mail/connection/confirm` in `routes-m10.ts`. This includes signing in with another mailbox after the connection failed (the mailbox that last worked comes from the audit trail). A first connection, a connection after a disconnect, or signing in to the same mailbox again pauses nothing.
  - The mailbox is disconnected: `DELETE /mail/connection`, also when its connection had failed.
  - A mailbox that can't be identified counts as a different one.
- **API responses:** the three answers add `paused_reminders` (how many went back to draft) when any did. The field is only added, so the contract stays the same.
- **Website:**
  - Settings → Business profile and the mailbox card say how many reminders were paused, with a link to Approvals.
  - A paused draft shows "Back for review: …".

### A2/A3: while Xero (or QuickBooks) is connected, its invoices change only there
- `imports.ts` gains `connectedBooks()`.
- **CSV:** a row that would change an invoice from the connected tool is refused: "XB-1 comes from Xero; change it in Xero and it updates here at the next sync". The same rule already protected invoices made in NoChase.
- **Payments:** `planPayments(…, fromPerson)` refuses a typed payment (`POST /invoices/:id/payments`) or a CSV payment on such an invoice: "record the payment in Xero and it comes in here at the next sync". The page already hid the button; now the API refuses too.
- **Deliberately left open:**
  - A dispute's credit note: a resolved dispute must still close. The sync then lists the difference, as before (V11-A2).
  - Everything, once the tool is disconnected: synced invoices no longer update, so NoChase handles them again.

### A4: "Latest promise" on the client page
- `GET /clients/:id` returns `promises`: the last 10 on the client's invoices, with invoice number, amount and status.
- The figure now shows the latest *recorded* promise (date, invoice, amount, open/kept/broken). Before, it read the latest reply.

### A5: "Not now" holds are audited
- `notNow()` writes `hold_added` for each hold, in the same shape as other holds. They now show on the invoice timeline ("Hold added: manual hold (until …)").

### A6: the AI's reading of a reply is kept
- `POST /responses` accepts `ai_suggestion`: the suggestion the person saw.
- `aiRecord()` keeps only the known fields, cut to size, and adds `saved_category` and `followed` (did the person keep the AI's choice). It is stored in the existing `customer_responses.ai_suggestion` column.
- The reply form sends the last suggestion.

### A7: dates the AI worked out are marked to check
- `parseSuggestion()` adds `date_sure`.
  - It is true only if the model says the client wrote the date (`date_exact`) **and** the client's own quoted words hold the day number and the month by name ("5 December", "Dec 5"). "15" inside "150" doesn't count.
  - "Next Monday", "end of the month", "the 5th" and dates in numbers only ("5/12" reads as 5 December or 12 May) give false.
- The reply form then says the date was worked out and must be checked. The hint appears in the AI message and under the promised-date or pause-until field. The reply is saved only once the person ticks "I checked this date against the client's email", unless they changed the date themselves.

### A8: broken promises are saved
- **The daily check:** `markBrokenPromises()` in `daily.ts` runs in the first batch of the daily check.
  - It marks an open promise `broken` once today is past the promised date plus the grace days and the invoice still owes money.
  - Each one is audited as `promise_broken` and shown on the timeline and in recent activity.
  - Nothing is sent: any reminder is still a draft for approval.
- **Reading a saved broken promise:**
  - `status.ts` reads the open promise, else the newest promise when it is broken. So the "Broken promise" status and its first place in Priority stay as before.
  - The reminder and Priority queries (`reminders.ts`, `routes-m4.ts`) read the same way, so the broken-promise wording keeps its date.
  - The status still follows the date rule in `rules.ts`, unchanged. Raising the grace days (Settings) opens a saved broken promise again when it is back inside its grace period (`reopenPromisesForGrace()`, audited as `promise_reopened`), so the saved status and the date rule agree.
  - A payment that reaches the promised amount late still marks it **kept**, as before broken promises were saved.
  - A new promise replaces it.
  - The invoice page shows "Broken promise" for it, and as soon as the status says so.
- **Not counted twice:** the dashboard's "expected money" counts only future open promises, as before.

### A9: WhatsApp and Zoho Books
- Settings → Integrations: WhatsApp shows **Coming soon** ("Not available yet: reminders go by email only"), not "On hold".
- Zoho Books is removed from the choices: `routes-m11.ts` PROVIDERS and its error message. The website keeps the name "Zoho Books" so an older connection or sync run still reads correctly. The database value stays (D78).

## Files changed
- **API:** `ai.ts`, `app.ts`, `daily.ts`, `imports.ts`, `reminders.ts`, `routes-dash.ts`, `routes-m2.ts`, `routes-m3.ts`, `routes-m4.ts`, `routes-m6.ts`, `routes-m7.ts`, `routes-m10.ts`, `routes-m11.ts`, `rules.ts`, `sending.ts`, `status.ts`.
- **Web:** `components/Accounting.tsx`, `components/AiHelp.tsx`, `components/Mailbox.tsx`, `components/ReplyForm.tsx`, `lib/api.ts`, `pages/Audit.tsx`, `pages/Clients.tsx`, `pages/Dashboard.tsx`, `pages/Drafts.tsx`, `pages/InvoiceDetail.tsx`, `pages/Settings.tsx`.
- **Tests:** new `apps/api/test/m12.test.ts` (19 tests, one group per fix, including the review fixes).
- **Docs:** this report, `validation-report.md`, `requirements-traceability.md` (new "Gap report Phase A" table).

## Checks run (all on the TEST project, synthetic data)

| Check | Result |
|---|---|
| `m12.test.ts` (new) | 19/19 passed |
| API unit tests without a database (`m2-unit`, `m3-rules`, `m4-unit`, `m7-unit`, `m11-readers`) | 150/150 passed |
| Regression suites (`m2`, `m3`, `m4`, `m5`, `m6`, `m7`, `m8-audit`, `m9`, `m10`, `m11`, `dash`) | See "Regression run" below |
| API `tsc --noEmit` | Clean |
| Web `tsc --noEmit` | Clean |
| Web vitest | 48/48 passed |
| Web `vite build` | Built. The 500 kB chunk warning was already there |
| `node scripts/prepare-edge.mjs` and `deno check supabase/functions/api/index.ts` | Clean |

**Regression run:** see the validation report.

**Not checked in a browser.** The local web app talks to the deployed API, which doesn't have these changes yet, so the new screens can only be checked after a deploy to test.

## After the audit (2026-12-10): V12-22
The second audit pass found a race that is older than M12 (M2 code) and is now fixed in `imports.ts`: `planInvoiceImport` locked the invoices and counted their payments in one statement, so a payment committed while an import waited for the lock was missed, and the import could void an invoice that had just received a payment. The lock is now its own statement and the payment counts are read after it. New test `V2-01b` in `m2.test.ts` forces the order (it failed before the fix). No migration, no change to any rule. Details are in the validation report.

## Deploy notes
- No migration.
- API: deployed on 2026-12-10, after the Green Gate: test (`mpdnixnagdmbesrpcbcn`, version 36), then demo (`ikaavqmrfbjlokujauag`, version 25), from the branch merged with `main` (`44894c8`). Verified read-only on demo (health, auth refused, CORS, `/payments` present) and with a signed-in smoke test on test (9/9). First attempt, from the unmerged branch, removed `GET /payments` on demo for about 5 minutes; restored from `main`, then redeployed merged.
- Web: published by Cloudflare when main is pushed, **after** the API deploy.
