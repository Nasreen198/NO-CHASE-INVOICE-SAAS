# Milestone 6: implementation report

- **Branch:** `milestone-06-replies-jobs-audit-dashboard` (from `main` after the M5 rollout).
- **Date:** 2026-11-27.
- **Requirements:** FR-17 (manual reply capture), FR-19 (daily job and escalation), FR-20 (audit log), FR-21 (dashboard cards, D39), REQ-OPS-002 (Run daily job now), NFR-LOG (job summary), FR-01/D18 (Team page), D37 option A (staff health screen), D43 ("Open in Gmail").
- **Database:** one new migration, `supabase/migrations/20261127001900_m6_replies_jobs_team_ops.sql`. Applied to the **test** project only. The demo project gets it only after the audit (CLAUDE.md).
- **Safety:** the daily job never sends. It prepares drafts; a person approves and sends (Nasreen, 2026-11-27: "go with our plan"). Tests prove 0 provider calls and 0 deliveries.

## Built

### Daily job (FR-19, REQ-OPS-002, NFR-LOG)
- `apps/api/src/daily.ts`, `runDaily()`. For one business:
  1. Re-evaluate every invoice (rules engine).
  2. For each client with invoices ready to chase:
     - skip if the client already has an open reminder (draft, blocked, approved, queued or failed);
     - **escalate** if N reminders were sent since the client's last reply and last payment. N is the business's **"Escalate after"** setting (default 3). Escalating creates one open "needs a person" task and no 4th draft;
     - otherwise prepare **one draft**, inside a savepoint, so one bad client never stops the run.
  3. Record what it did in `job_runs` and in the audit log (`daily_job_ran`).
- **Idempotent:** a second run the same day finds the open drafts and the open task, and adds nothing. A unique index allows one open task per client and kind.
- **Schedule:** pg_cron `nochase-daily` at 01:30 UTC queues one `daily` message per business on the existing pgmq queue. The worker (`jobs.ts`) runs it as the business's earliest Admin (`private.daily_job_actor`), so RLS applies exactly as for that person.
- **Run it now:** `POST /jobs/daily/run`, for Admins only. Members and Viewers get 403. It shows the same summary.
- `GET /jobs/daily/last` lists the last 5 runs with their summaries.

### Client replies (FR-17, D12, D43)
- `POST /responses` takes:
  - the client;
  - the invoices (required for paid, promise, more time, dispute and missing PO);
  - what the client said, from 8 categories;
  - the date received and a short note.
- The role is checked before any input is read.
- The next step goes through the **existing** invoice routes, so the same checks and audit apply:

  | What the client said | Next step |
  |---|---|
  | Says they paid | "Client says paid" hold |
  | Promised to pay | Promise recorded |
  | Asked for more time | Pause until the chosen date |
  | Disputes the invoice | Dispute opened |
  | Needs a PO number | Missing-PO hold |
  | Asked to stop reminders | Billing contact opted out (permanent) |
  | Question / something else | "Answer the client" task for a person |

- The reply is stored with what was done (`actions`) and audited (`reply_recorded`). A reply from a client resets the escalation count.
- `GET /responses` lists replies with the client's billing email and invoice numbers.
- **"Open in Gmail" (D43)** opens a Gmail search in the person's own Gmail: emails to or from the client, or mentioning the invoice numbers. NoChase never reads any mailbox.
- **Web:**
  - New **Replies** page: a list plus "Record a reply" with a client picker.
  - On the **invoice page**: "Record a client reply" and "Open in Gmail".
  - The form says what the next step will be before saving.

### Tasks for a person
- `GET /tasks`; `POST /tasks/:id/done`. Closing a task needs a short note saying what was done (Admin and Member only), and is audited.
- **Web:** shown under **Needs you today** on the dashboard ("For a person"), with Done plus the note.

### Audit log (FR-20)
- `GET /audit`, newest first, with filters: action contains, from/to date, entity, entity id, person. It shows who acted as their sign-in email ("Former member" or "System" otherwise).
- `GET /audit/export.csv` is for Admins only and neutralises spreadsheet formulas, as the invoice export does.
- Entries can't be changed or deleted. The table has no update/delete grants, and the tests prove it for `authenticated` and `api_user`.
- **Web:** **Audit log** page (no longer "Soon"), with plain-word action names, filters, pages of 100 and "Download CSV" for Admins.

### Dashboard (FR-21, D39)
- `GET /dashboard/activity` returns:
  - reminders sent this week (and how many were stopped by a check);
  - **paid after a reminder:** invoices reminded in the last 30 days, and how many are now paid;
  - **client replies** this week;
  - open tasks;
  - the last daily run.
- **Web:** a row of four cards: Reminders this week, Paid after a reminder, Client replies (links to Replies) and Daily job (last run, its summary, and **Run it now** for Admins).

### Team page (FR-01, D18)
- An Admin adds a person who **already has a NoChase sign-in** (the operator creates sign-ins; the app never does), changes roles and removes people.
- One business per person. The last Admin can't be demoted or removed.
- This is done by four small database functions (`private.team_*`), each checked for "Admin of this business".
- **Web:** **Team** page in the sidebar (above Settings). Removing someone asks for confirmation on the page.

### Staff health screen (D37 option A)
- `GET /ops/health` is only for people on `private.staff`. That list is kept by the database owner and the app can't change it.
- One row per business, **counts and dates only**: people, invoices, open drafts, sent / stopped / failed-or-unclear in 7 days, unsaved import previews in 7 days, payments-up-to-date date, sending on/off, last daily job.
- No client names, invoice numbers, amounts or emails. A test checks that none appear.
- `/me` now returns `user.is_staff`. **Web:** "NoChase health" appears in the sidebar for staff only.
- D37 option B (Admin-approved, 72-hour support access to inside a business) is **not** built in M6. It needs its own design.

## Found and fixed while building
- **A reply about the client as a whole was refused by the database.** Opt-out, question and other replies name no invoices, but the M2 trigger required at least one. It now allows a reply with no invoices when it names the client, and checks the client belongs to the same business. This is in migration 1900, applied to test.
- **The "Escalate after" setting was saved but not used.** The job had a fixed 3. It now reads the business setting (1–10, default 3). A test covers it.
- **"Invalid Date" for the last daily run in the browser.** Postgres writes the time offset as `+00`. A shared `pgTime()` now parses it for the dashboard, audit log and health screen.
- **Invoice list rows now include `customer_id`** (additive). The Replies client picker uses it.

## Tests (test project, synthetic data, fake email provider)
- **API, `apps/api/test/m6.test.ts`: 22/22 PASS** (test project).
  - Run-now roles (M6-T05); drafts only with 0 emails and 0 deliveries (M6-T02); escalation after 3, with no 4th draft (M6-T04); job summary recorded (M6-T11); idempotent second run (M6-T03); the scheduled pgmq message runs as the Admin.
  - Escalation threshold follows Settings; tasks shown and closed with a note.
  - Replies: a Viewer is refused; promise (M6-T01); says paid, more time, dispute, opt-out, question; another client's invoice refused; listing for Open in Gmail; a reply resets escalation.
  - Audit order and filters (M6-T06); immutability (M6-T07); CSV export for Admins only.
  - Team: add, role, remove; 404 / 409 / last Admin.
  - Activity; per-currency totals (M6-T08); empty state (M6-T10); staff health (403 for non-staff, counts only).
- **Full API regression:** see the result line below.
- **Web:** `vitest` 13/13, including axe accessibility checks of the new Replies, Audit log and Team pages, and the dashboard with the new cards and tasks. `tsc` and `vite build` are clean.
- **Edge Function:** `prepare-edge` copies the new files; `deno check` (Deno 2.8) is clean.
- **Checked by eye** in the preview with synthetic data, at 1400 px and 375 px, light and dark: the dashboard cards, Run it now, tasks, Replies with the form and the Gmail links, invoice-page reply, Audit log, Team, NoChase health. No sideways scrolling at 375 px.

## Not done in Milestone 6
- **M6-T09 (dashboard ≤ 2 s at 1,000 invoices) and M6-T12 (end-to-end S1–S4 in a real browser)** were not run. They are left for the audit.
- **The demo:** migration 1900 and the new Edge Function are not on demo yet. Rollout comes after the audit: apply 1900 to demo, then Nasreen deploys the function.
- **Staff list:** nobody is on `private.staff` in demo. The owner adds the chosen person (who: Nasreen's decision).
- **D37 option B (support access)** and **full Gmail integration (D43, later decision)** are out of scope.
- **"Next action +7 days"** (milestone scope line): no separate field was added. When the next reminder can go is already decided by the minimum gap between reminders (Settings, G10), and the daily job proposes the next draft when that day comes.
- **The milestone text still says pg-boss.** pg-boss was replaced by pgmq and pg_cron (D42, M4b). This is a wording fix only.

## Choices made while building (to confirm)
1. **Daily job time:** 01:30 UTC for every business: morning in India, Asia and Europe, evening in the Americas. The rules use each business's own date. Per-business times would be a later change.
2. **Who the scheduled job acts as:** the business's earliest Admin, so the audit log shows that person with the reason "Daily job (scheduled)".
3. **Escalation counts** sent reminders since the client's last recorded reply or payment. Recording any reply (even "question") restarts the count.
4. **Closing a task** needs a note of 3 or more characters ("what did you do?").
5. **Replies page client picker** lists only clients with open invoices.
6. **Team:** Accounts team members can see the team list but not change it. Viewers see it read-only.
