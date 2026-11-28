# Decision Register (decisions.md)

Continues PRD v2.1 §16. "Developer" = Nasreen (confirmed); "Razeen" = founder approval. A developer confirmation is **not** founder approval.

## Confirmed (from PRD §16.1)
| ID | Decision | Decided by | Date |
|---|---|---|---|
| C1 | Core = one follow-up and recovery workflow; ten features support it | Founder brief | — |
| C2 | The ten features are in MVP scope (P0/P1) | Founder brief | — |
| C3 | Key-Client Switch dropped | Founder brief | — |
| C4 | Business offerings kept separate from the build | Founder brief | — |
| C5 | Launch market for the PRD: India (**replaced by C9**) | Developer | 2026-11-19 |
| C6 | MVP sends to test inboxes only | Developer | 2026-11-19 |
| C7 | Pasted replies: AI with redaction; user confirms | Developer | 2026-11-19 |
| C8 | PRD v2 is current; v1 kept as history | Developer | 2026-11-19 |
| C9 | Launch market: **worldwide**, small B2B service businesses anywhere (accepts CR-09 CR-1 and CR-2) | Developer (founder to be informed) | 2026-11-22 |

## Open: existing proposals
| ID | Area | Question | Recommendation | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D1 | Sending | Sending path | Resend (email) + Twilio (WhatsApp) | Apps Script; own Gmail OAuth | M5 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23): Resend for email. Twilio WhatsApp: **WhatsApp ON HOLD** (Razeen, 2026-11-23): not core; a post-MVP extra | Decided |
| D2 | Approval | Who can approve | Any Admin/Member; setting for Admin-only | Admin only | M5 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D3 | Payments | What counts as verified payment | A recorded payment (CSV or manual by Admin/Member), recorder logged | Bank feed (out of scope) | M3 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D4 | Approval | Approval expiry | 48 h | 24 h; none | M5 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23): 48 hours | Decided |
| D5 | Jobs | Scheduler | pg-boss + "Run daily job now" | Render Cron; always-on paid | M1 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D6 | Rules | Defaults | Grace 3, gap 7, claim 5 business days, freshness 3, escalation 3 | Change values | M3 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D7 | Money | Currencies | All active ISO 4217, exponent 0/2/3, no FX | INR + majors | M2 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D8 | Import | CSV commit rule | Block whole file on any error | Commit valid rows | M2 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D9 | Hosting | Supabase region | EU (Frankfurt) for the worldwide launch | US; Mumbai | M1 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23). **Built in West EU (Ireland, eu-west-1)**, where the projects were created; **confirmed by Nasreen 2026-11-26** for the worldwide launch (closes I-1-02) | Decided |

## Open: new, from the planning audit (2026-11-22)
| ID | Area | Question | Context | Recommendation | Alternatives | Trade-off | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|---|---|
| D10 | Email | Test recipients | Resend without a domain only sends to the account's own email | Account email + Resend simulation addresses | Buy a domain (~$10–15/yr) | $0 vs more realistic tests | M5 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23): no domain for the demo | Decided |
| D11 | WhatsApp | Demo method | Sandbox can't use custom templates | P1; free-form inside the 24 h window; "demo only" | Postpone; register a real sender | Shows the flow vs exact production behaviour | M7 | On hold 2026-11-23 (Nasreen; first recorded as Razeen's). **Back in scope 2026-11-27 (Nasreen, CHG-18):** demo method now under D50 | Superseded by D50 |
| D12 | Replies | Reply capture | Reply-To business vs inbound webhook conflict | Reply-To business; manual/paste; Twilio webhook for WhatsApp | Reply-To NoChase inbound address | Business keeps replies vs automatic capture | M6 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23): Reply-To the business + paste into NoChase. WhatsApp reply capture: **WhatsApp ON HOLD** (Razeen, 2026-11-23): not core; a post-MVP extra | Decided |
| D13 | Data | Schema naming | ERD and PRD §10 differ | PRD §10 names + draft↔invoice join table + followup_tasks; no invoice_lines | ERD names | Newer spec vs Task 4 diagram | **M1** | **PRD §10 names** (developer, 2026-11-22) | Decided |
| D14 | Auth | Demo login | Supabase built-in email only reaches team members (≈2/hour) | Users created in dashboard; password login | Custom SMTP (needs domain) | $0 vs invite emails | **M1** | **Dashboard-created users, password login** (developer, 2026-11-22) | Decided |
| D15 | AI | Usage cap | OpenRouter free = 50/day per account, shared | 10 per business per day; global stop at 45 | No cap | Fairness vs simplicity | M7 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D16 | UI | Design system | Only the dashboard is high-fidelity | Mockup tokens for all screens; one screen mockup reviewed per milestone | Your own references | Speed vs control | **M1** | **Approved: mockup style for all screens, following W1–W12** (developer, 2026-11-22). **Contrast fix approved 2026-11-22:** dim text `#5d5d66` → `#82828b`; small text on orange → `#111111`; large numbers stay white (WCAG AA) | Decided |

## Task 4 approval requests (A1–A10)
*Decided by the developer on 2026-11-22 as recommended below (E8); Razeen to be informed.*

| ID | Item | Decision |
|---|---|---|
| A1 | Wireframes W1–W12 as the screen set | Approve |
| A2 | Data model | Replace with D13 |
| A3 | Money as bigint minor units, no FX | Approve, with all ISO currencies (D7) |
| A4 | Dates; Asia/Kolkata default | Approve dates; **no country default**: time zone chosen at sign-up (C9) |
| A5 | RLS on every table; service role only in jobs | Approve, plus security_invoker views |
| A6 | Approval hash, 48 h expiry | Approve |
| A7 | Idempotency incl. Apps Script retry | **Superseded** (Apps Script removed); idempotency keys stay |
| A8 | AI budget per organisation (₹500 proposed in Task 4) | **Superseded** by D15 |
| A9 | Apps Script email path | **Superseded** by D1 |
| A10 | Render Cron spend | **Superseded** by D5 |

## Open: from the Milestone 1 audit (2026-11-23)
| ID | Area | Question | Recommendation | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D17 | Security | How should the API log in to the database? (V1-05) | A dedicated login role for the API (member of `api_user`, no RLS bypass); owner login only for migrations and jobs | Keep owner login + `withUser` discipline | M1 gate | **Restricted API login** (developer, 2026-11-23): login role `nochase_api` (member of `api_user` only, no RLS bypass) for the API; owner login only for migrations and pg-boss jobs | Decided |
| D18 | Product | When are "invite users / change roles" (FR-01) built? (V1-09) | Milestone 6 (with audit and dashboard), as an Admin "Team" page adding dashboard-created users | Now (extend M1); M7 | M1 gate (scheduling only) | **Milestone 6** (developer, 2026-11-23): Admin "Team" page to add dashboard-created users and change roles | Decided |
| D19 | Product | Can Members and Viewers see Settings? (V1-17) | Yes, read-only (they see the kill switch state); only Admins change | 403 for non-Admins (as FR-22 AC3 literally says) | No | **Yes, read-only** (developer, 2026-11-23): FR-22 AC3 applies to changing settings; viewing is allowed for all roles | Decided |
| D20 | Privacy | Inter font from Google Fonts sends visitors' IPs to Google | Self-host Inter (new package `@fontsource/inter`) | Keep Google Fonts; system fonts | No | **Keep Google Fonts for now** (developer, 2026-11-23: self-hosting not chosen); privacy trade-off recorded in the risk register | Decided |
| D21 | Dependencies | Approve libraries added in M1: jose, @fastify/cors, @fastify/rate-limit, react-router-dom, lucide-react, clsx, tailwind-merge, axe-core, jsdom, tsx; hand-written shadcn-style components | Approve (open source, MIT, no hosted services) | Replace any | No | **Approved** (developer, 2026-11-23): jose, @fastify/cors, @fastify/rate-limit, react-router-dom, lucide-react, clsx, tailwind-merge, axe-core, jsdom, tsx; hand-written shadcn-style components | Decided |

## Open: from Milestone 2 (2026-11-23)
Built with the recommendation so the milestone could be tested; **all approved by Razeen on 2026-11-23**.

| ID | Area | Question | Recommendation (built) | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D22 | Import | The fixtures contain a draft without dates (inv-001) and a void invoice (inv-013), but the PRD's import columns have no status. How are they imported? | Optional `status` column: `open` (default), `draft` or `void`. A draft may have no due date (migration 0800); every other invoice still needs one. "Paid" is never imported: payments settle an invoice | Drafts and void invoices are not importable (AC1 then covers 18 of 20 fixtures) | M2 AC1 | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D23 | Import | Is `contact_email` required? | Optional, but checked when given. An invoice without a contact can't be chased later (M3 shows it as "no contact") | Required on every row | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D24 | Payments | Duplicate rule (FR-04: invoice + amount + date + reference) | Also includes the kind, so a payment and a credit note with the same amount are not duplicates. Two identical payments on one day need different references | Exactly the PRD's four fields | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D25 | Dependencies | The plan named Dinero.js for money and would need a CSV library | Neither added: money is plain `bigint` arithmetic (`src/money.ts`) and CSV reading is a small RFC 4180 reader (`src/csv.ts`), both fully unit-tested. No new dependencies in M2 | Add dinero.js and papaparse (needs approval as in D21) | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D26 | Payments | Can recorded payments be edited or deleted? | No: payments are a ledger. The API role has no update or delete right (migration 0800); a mistake is fixed with a reversal, which is audited | Allow edits with an audit event | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |

| D27 | Payments | A credit note entered by mistake can't be undone (payments are a ledger, and a reversal only undoes paid money). Audit V2-04 | Allow a reversal of a credit note too (audited); build in Milestone 3 | Allow deleting a credit note within a short window; leave as is | No (M3) | **Approved by Razeen** (relayed by Nasreen, 2026-11-23): allow a reversal of a credit note (audited); build in Milestone 3 | Decided |
| D28 | Import | Small import behaviours found by the M2 audit (V2-13) | Built: (1) one client with two different emails in a file is an error; (2) an existing client keeps its billing contact, and a different email in the file is a note, not a change; (3) a contact name without an email is not saved; (4) a blank or missing status keeps an existing invoice's status | Treat (2) as a change needing a reason | No | **Accepted by Nasreen (developer), 2026-11-23** | Decided |

## Open: from Milestone 3 (2026-11-23)
Built with the recommendation so the milestone could be tested; **all approved by Razeen on 2026-11-23**.

| ID | Area | Question | Recommendation (built) | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D29 | Rules (G9) | What makes payment data "fresh"? | Business-wide: a payments import committed within the freshness limit (D6: 3 days). With nothing new to import, a person clicks **Payments are up to date**, recorded as an empty, audited payments import. A business with no payment data is "stale" until then | Per invoice; manual payments also count | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D30 | Rules (FR-08) | How is "Needs you today" made before the daily job exists (M6)? | Computed live by the rules engine: ready to chase, broken promise, hold ended, "client says paid" past its check date, disputes, opted-out contacts, reason holds (missing PO etc.), no contact email, stale payment data, overpaid invoices. Review dates on a weekend move to Monday | Wait for the M6 job | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D31 | Disputes | Reasons and resolution | Reasons: rate/hours, scope, PO, wrong amount, quality, other. **Upheld** records the credit note amount in the same step; **rejected** needs a note (FR-18). No other way to close a dispute | Allow "upheld" without a credit note (e.g. void instead) | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D32 | "Client says paid" | How does a claim end? | A payment recorded after the claim closes it (verified when the invoice is settled; a part payment closes it and normal rules continue, FR-10). A person can release it only on or after the check date (claim + 5 business days) and must say what they found | Allow release any time | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |
| D33 | Rules | The state-machine doc ranks holds two ways: §5 "manual > promised > other reasons (missing PO, approval, wrong contact)", §6 shows "On hold: <reason>" above "Promised". Which wins for the status label? (audit V3-09) | **§6 (built):** a missing PO / awaiting approval / wrong contact hold shows above a promise, because it needs an action; the promise is still listed under "Holds". The chase gate is unchanged (reference G5 before G6) | §5: show "Promised" above those reasons | No | **Approved by Razeen** (relayed by Nasreen, 2026-11-23) | Decided |

## Open: from Milestone 4 (2026-11-23)
Built with the recommendation so the milestone could be tested; **approved by Nasreen on 2026-11-23** (to be revisited if Razeen asks).

| ID | Area | Question | Recommendation (built) | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D34 | Priority (FR-11) | How exactly is the list ordered? The PRD's "days late × amount band" can't compare amounts in different currencies | **Clients** are ranked (a reminder covers all of a client's ready invoices): broken promise first → most days late → larger amount, **only compared within one currency** → fewer reminders sent → earlier due date → client name. Every row shows these factors in a sentence | Rank single invoices; an amount band per currency | No | **Approved by Nasreen** (developer, 2026-11-23): kept as built; to be revisited if Razeen asks for a change | Decided |
| D35 | Drafts (FR-12) | What happens to an open draft when its facts change (payment, hold, dispute, new contact)? | It is cancelled with the reason named ("Balance changed on K-109", "Recipient changed (a → b)") and rebuilt from the template; if nothing is left to chase it is just cancelled. Edits to the old text are lost (the reason says why). One open draft per client | Keep the draft and only flag it | No | **Approved by Nasreen** (developer, 2026-11-23): kept as built; to be revisited if Razeen asks for a change | Decided |
| D36 | Drafts (FR-12, FR-06 G9) | Can a draft be made while payment data is stale? | No: a draft needs the invoice to be "ready to chase", which includes fresh payment data (the safer reading of G9) | Allow drafting, warn at approval, block only at send (the state-machine doc's reading) | No | **Approved by Nasreen** (developer, 2026-11-23): kept as built; to be revisited if Razeen asks for a change | Decided |

## UI redesign v7 (2026-11-24)

| ID | Area | Question | Recommendation (built) | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D38 | UI | New look for the app (supersedes the D16 dark mockup style) | Design v7: light theme by default with a light/dark switch, softer coral used sparingly, logo 15B, wave chart for money coming in, sidebar counts, one Import section, no repeated features (`docs/implementation/ui-v7-redesign/`) | Keep the D16 dark design | No | **Approved by Nasreen** (2026-11-24); to be shown to Razeen | Decided |
| D39 | Dashboard | The PRD §8.1 dashboard also has **Paid after reminder**, **Reminders this week** and **Client replies** cards. Their data comes with M5/M6, so v7 leaves them out for now | Add them back in the v7 style when M5 (sending) and M6 (replies) produce the data | Show empty placeholder cards now; drop them from the PRD | No (needed by M5/M6) | **Approved by Nasreen** (2026-11-26): bring the cards back in M5/M6. **Client replies:** add an **"Open in Gmail"** action that opens the agency's Gmail on the matching conversation (D43) | Decided |
| D40 | UI wording | Small choices made while building v7 | Role labels: Admin / Accounts team / Viewer (read-only). Donut groups: Overdue (overdue, broken promise, part-paid overdue), Not due yet, On hold (hold, dispute, promise), Paid (incl. overpaid), Draft / void. "Received" = payments minus bounced payments (credit notes excluded). Average days late uses the Overdue group only | Other labels or groupings | No | **Approved by Nasreen** (2026-11-26). Plus: the key figures get a **currency switch** (D44) | Decided |

## API hosting (2026-11-25)

| ID | Area | Question | Recommendation | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D42 | Hosting | Run the API on Supabase Edge Functions instead of Render? (asked by Nasreen) | **B: move to Supabase Edge Functions**, as a small milestone before M5 (about 1 week incl. replacing pg-boss with pg_cron + Queues). Spike passed: existing API runs unchanged under Deno, RLS and tenant separation hold, every request ≤ ~0.3 s CPU at 5,000 invoices (limit 2 s). Details: `proposals/supabase-edge-api.md` | A: stay on Render (free sleeps; ~$7/month always-on); C: Cloudflare Workers | Before M5 (jobs and sending are built on it) | **Razeen's decision, approved** (relayed by Nasreen, 2026-11-25): option B. Built as milestone M4b (`milestone-04b-supabase-edge-api/`). Supersedes D5 (pg-boss) once M4b passes its gate | Decided |

## Decisions of 2026-11-26

| ID | Area | Question | Recommendation | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D41 | Hosting | Razeen asked for Cloudflare. Where does the web app run? | **Web app → Cloudflare Pages** (static, free, never sleeps; same security headers in `apps/web/public/_headers`). The API is already on Supabase (D42). **Nothing on Render** once Pages is live. Steps: `hosting-cloudflare.md` | Keep the web app on Render | No | **Nasreen, 2026-11-26** (Razeen's request) | Decided |
| D37 | Support | Provider (NoChase staff) access to check and fix problems (`proposals/provider-access.md`) | **A** operations console (counts only, no customer data), then **B** support access only with the agency's permission (read-only, 72 h, audited) | **C** full access to everything (not recommended: breaks tenant isolation) | No | **Nasreen, 2026-11-26: A + B.** A: operations console for NoChase staff (counts, errors, job status per business; no customer names, invoices or emails). B: support access only when the agency's Admin allows it (read-only, 72 hours, every view audited and shown to the agency, revocable). Writes stay with the agency; engineering break-glass needs a written reason in the audit log. Not C. Build: A with M6 (audit log + jobs), B after M6. Razeen to be informed | Decided |
| D43 | Replies (M6) | Client replies card: integrate Gmail? | **First:** an "Open in Gmail" link that opens the agency's Gmail search for that client/invoice (no access to anyone's mailbox, no Google approval needed). **Later, only if wanted:** real Gmail integration (reads replies automatically): needs Google OAuth, Google's security review for mailbox access, and Razeen's approval | Full Gmail integration now | No (M6) | **Nasreen, 2026-11-26:** wants Gmail to open from Client replies. Link version planned for M6; full integration is a separate decision | Decided (link); open (full) |
| D44 | Dashboard | Key figures only showed the home currency | One **currency switch** above the key figures: Outstanding, Overdue and Received follow it (each currency on its own, never converted or added) | Separate switches per card | No | **Nasreen, 2026-11-26** | Decided |
| D45 | Jobs (M4b) | Job settings chosen while building M4b | 3 attempts per job; finished jobs kept 14 days, failures 90 days; API region Ireland (eu-west-1) | Other numbers | No | **Nasreen, 2026-11-26: all OK**: 3 attempts; finished jobs kept 14 days, failures 90 days; region Ireland (worldwide launch, D9) | Decided |

## Milestone 5 choices (2026-11-27)

| ID | Area | Question | Recommendation (built) | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D46 | Sending | Choices made while building M5 (validation report, "Unauthorized Assumptions") | 1. Sender "<Business> via NoChase". 2. "Not now" = manual holds with reason and end date. 3. "Not sure it was sent" (timeout/5xx) can be retried only within 23 h with the same key (Resend keeps keys 24 h; 1 h margin), otherwise "check the inbox". 4. One open reminder per client. 5. With Admin-only approval on, Members may still send what an Admin approved. 6. Waiting reminders need Send pressed again (the M6 daily job prepares, never sends) | Other rules | No | **All approved by Nasreen (2026-11-27)**: 3 (23 h rule) and 6 (person presses Send) first, then 1, 2, 4 and 5 | Decided |

| D47 | Escalation (M6) | After N unanswered reminders the daily check hands the client to a person (task) instead of a 4th draft. Two gaps found in the M6 audit (V6-07): **(a)** a person can still prepare a 4th draft by hand from the invoice page or Priority; **(b)** once the task is marked done, the next daily check sees the same unanswered reminders and opens a new task the next day, until a reply or payment is recorded | **(a) Warn, don't block:** the manual draft shows "3 reminders unanswered: a person was asked to call them" and still needs approval. **(b) Closing the task restarts the count:** only reminders sent after the task was closed count again | (a) block manual drafts too; (b) keep re-opening daily until a reply or payment | No (a person approves every send) | **Approved by Nasreen** (2026-11-27): the recommendation, (a) warn and (b) closing the task restarts the count. To build in the M6 audit fixes | Decided |
| D48 | Team (M6) | Adding a person to a business: today an Admin adds any existing NoChase sign-in that isn't in a business yet, without that person agreeing (V6-04). The "who uses NoChase" leak is already fixed (one answer for every refusal) | **Invite and accept:** the person sees "Orbit Digital invited you as Accounts team" at sign-in and accepts or declines | Keep direct add (operator creates sign-ins on request anyway) | No for the demo (Nasreen creates every sign-in); yes before real customers | **Nasreen** (2026-11-27): "keep both options". Read as: the Admin chooses either **add directly** (as now) or **send an invite** that the person accepts. Reading to be confirmed; invite not built yet | Decided (to confirm the reading) |
| D49 | M6 choices | Choices made while building M6 (validation report, "Unauthorized Assumptions") | 1. Daily check at 01:30 UTC for every business. 2. The scheduled check acts as the business's earliest Admin; its audit entries say "Daily check (scheduled)". 3. Escalation counts reminders sent after the day of the last reply or the last payment that wasn't bounced; any recorded reply restarts it. 4. Closing a task needs a short note. 5. Accounts team and Viewers see the team list read-only. 6. The staff health screen shows each business's own name (no client names). 7. A promised amount only for one invoice at a time. 8. A second question from a client joins the open "answer the client" task | Other times or rules | No | **Approved by Nasreen** (2026-11-27): all eight as built | Decided |
| D50 | WhatsApp (M7) | Which **free** way to send reminders and receive replies by WhatsApp? (Nasreen: free or free trial only; no Facebook account; Twilio not approved by Razeen) | **Kapso free plan** with its **sandbox number**: $0, no card, 2,000 messages a month (Kapso's pricing page); each tester phone joins once with a 6-character code; replies and status come back to NoChase by a signed webhook. Reminders go as normal text inside the 24-hour window. Kapso's "use content to improve features" setting switched **off**; synthetic data and allowlisted tester phones only; message text passes through Kapso (US sub-processors), NoChase's database stays in Ireland | Meta's own test number (needs a Facebook account: rejected by Nasreen); Twilio sandbox (not approved by Razeen) | Yes (before the WhatsApp connection) | **Nasreen, 2026-11-27:** Kapso; signed up with Google (no Facebook needed). **Razeen's OK for NoChase: to be relayed** | Decided by Nasreen; Razeen's OK pending |
| D51 | Clients page (M7) | The menu item "Clients" (marked "Soon") | **Build it in M7:** a list of all clients (search; what each owes per currency; open invoices; last reminder and reply; email/WhatsApp status) and one page per client (contacts with email, phone, WhatsApp opt-in and opt-out; invoices; reminders sent by either channel; replies; tasks; links to its audit log, Gmail and WhatsApp) | Keep "Soon" | No | **Nasreen, 2026-11-27:** "build the client part too" | Decided |
| D52 | Plan (M7) | How to do M7 and WhatsApp "simultaneously" | **One milestone (M7) with three parts built side by side on one branch:** A) AI + hardening + demo checklist (the original M7), B) WhatsApp, C) Clients page. One audit and one Green Gate at the end. Parts that don't touch the same files may be built in parallel sessions | Separate milestones M7 and M8 | No | **Nasreen, 2026-11-27:** "do M7 and the WhatsApp part simultaneously" | Decided |

## Razeen's feature list (2026-11-28)

| ID | Area | Question | Recommendation | Alternatives | Blocking | Decision | Status |
|---|---|---|---|---|---|---|---|
| D53 | M7 choices | Nine choices made while building and fixing M7 (M7 `validation-report.md`, "To confirm as D53") | As built: 1 the AI never saves; 2 redaction rules; 3 facts sent for suggestions; 4 opt-out never preselected; 5 whole-line wording lock; 6 failed AI attempts count; 7 backups include sign-ins and staff; 8 Gmail opens the reply-to mailbox; 9 Clients sorted most overdue first | Change any of them | Before the M7 rollout | **Nasreen, 2026-11-28: 1–7 and 9 approved. 8 not approved as the answer:** opening Gmail in a separate tab is not what she wants; client emails should be read **inside NoChase** (see D54 #5). The "Open in Gmail" link stays only as a stopgap until that is built | Decided (8 replaced by D54 #5) |
| D54 | Next features | New features for after M7 | Razeen's list, relayed by Nasreen (2026-11-28): **1** create invoices in NoChase (not only by CSV import); **2** currency conversion (a converted total beside the per-currency figures; changes D44's "never converted"); **3** static (fixed) navigation; **4** a new colour combination; **5** **client emails inside NoChase** through **Composio**: connect the business's mailbox (Gmail first, then Outlook; other providers later), show each client's email thread and replies on the client and reply pages so nobody has to open Gmail separately, and send reminders from that mailbox. Closes the full integration left open in D43 and replaces D53 #8 (Nasreen, 2026-11-28: "instead of going to gmail separately i want it inside nochase"); **6** accounting sync with **Xero, QuickBooks and Zoho Books**; **7** Health and Audit log moved inside Settings; **8** a fuller Settings area (sections instead of one form). To plan with Prompt 1 after the M7 rollout; free plans or trials only; synthetic data; Nasreen creates every outside account | — | No | **Razeen's suggestions, approved** (relayed by Nasreen, 2026-11-28): "everything is suggested by razeen"; all three accounting platforms | Decided (to plan) |
