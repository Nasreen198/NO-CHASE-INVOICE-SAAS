# 04 — Core Pains, Selling Point and MVP Core (Day 2)

- **Date:** 2026-11-15
- **Builds on:** [03-competitor-landscape-and-gaps.md](03-competitor-landscape-and-gaps.md), [01-buyer-and-workflow-research.md](01-buyer-and-workflow-research.md)
- **Status:** Proposal for review. Desk research only — **no interviews yet**. Every pain below is a **hypothesis**. Nothing here changes the approved project brief; one item (the account-lead step) is flagged as a proposed addition that needs founder approval.

---

## 1. The five closest competitors (fixed)

Chosen because each is close to our goal: a non-collecting assistant that drafts reminders for approval, records promises, and holds reminders on disputes, for small service businesses.

| # | Competitor | Why it's in the five | Price shown | Source (accessed) |
|---|---|---|---|---|
| 1 | **CollectLean** | Small B2B teams; human edits each email; promise and dispute live on the invoice; CSV import; "not a consumer collections agency" | $19 / $39 / $69 per month | https://collectlean.com/ (2026-11-15) |
| 2 | **Recovr** | Promise or dispute holds reminders with a resume date; approve each reminder; rules assign an account manager | Demo only | https://recovr.eu/en/features/disputes-collections (2026-11-12) |
| 3 | **Paidnice** | Portal promise and query can pause reminders; Safe Mode holds every send; Xero/QuickBooks | From US$69/mo | https://www.paidnice.com/customer-payment-portal (2026-11-11) |
| 4 | **ezyCollect** | Customer promise pauses reminders; missed promise flagged to the team | Trial / demo | https://ezycollect.io/ (2026-11-12) |
| 5 | **Viktor** | AI drafts for approval ("review-first"), records promises, stops on disputes, hands to the account owner; names agencies | Free / $100/mo (credits) | https://viktor.com/blog/how-to-chase-unpaid-invoices-with-an-ai-employee (2026-11-12) |

## 2. Capability matrix

✔ = stated on vendor page · ◐ = partly / with conditions · ✘ = stated otherwise · — = not found on pages read (≠ "doesn't exist")

| Capability (from our brief) | CollectLean | Recovr | Paidnice | ezyCollect | Viktor |
|---|---|---|---|---|---|
| Human approval before a reminder sends | ◐ edit each, or let an approved template's sequence send | ✔ configurable, one by one or bulk | ◐ Safe Mode / drafts; rules can also run automatically | — (sends on schedule) | ✔ review-first by default |
| Promise to pay recorded | ✔ date + amount on invoice | ✔ | ✔ customer promise in portal | ✔ customer picks date in portal | ✔ |
| Promise holds reminders | ◐ implied ("start again" after date) | ✔ "paused until" date | ◐ "can" pause | ✔ | — |
| Alert when a promise is missed | — (reminders just restart) | ◐ "promise broken" shown | ◐ owner "can get an email" | ✔ flagged to team | ✔ brings the account back to you |
| Dispute holds reminders | ✔ pause that invoice | ✔ with reason + resume date | ◐ query "can" pause | — (becomes a task) | ✔ stops the cadence |
| Account lead gives a quick OK / Hold | — (no team features found) | ◐ account manager assigned by rules; one-click yes/no not described | — | ◐ step can be a task for the account manager | ◐ hands disputes to the account owner in Slack |
| Re-checks the invoice just before sending | — | — | — (syncs payments; frequency not stated) | — | — |
| Non-collecting (no fees, legal steps, collections) | ✔ | ✘ late fees, formal notices, bailiffs, collection partners | ✘ late fees, interest, solicitor letter | ✘ escalates to debt collection | ✔ late fees / collections left to a human |
| Easy start (published price, self-serve, small volumes) | ✔ | ✘ demo only, ~100+ invoices/month | ✔ but needs Xero/QuickBooks | ✘ demo-led | ✘ general AI agent you configure in Slack/Teams |
| Speaks to agencies / service firms | — (consulting example only) | — (accounting firms named) | ◐ "service, professional" businesses | — | ✔ "agencies and B2B services" |

## 3. Five pain hypotheses (from the matrix)

Each pain is something a small agency would *feel* if it used these tools. They are **hypotheses** until interviews and real user reviews confirm them.

### P1 — "Safe tools are heavy; simple tools aren't safe"
- **Evidence:** the tools with the strongest holds and approval (Recovr, ezyCollect, Viktor) are demo-led, built for higher volumes, or need configuring in Slack. The simple, self-serve ones (CollectLean, Paidnice Essentials) have fewer holds or rely on templates that send by themselves once approved.
- **Hypothesis:** a 3–30-person agency wants *careful* follow-up without a sales demo or setup project, and can't find both in one tool.
- **Test:** interview Q13–Q14 (time spent, tools tried and dropped); pilot metric "time to first approved reminder".

### P2 — "A promise is written down, but nobody notices when it's broken"
- **Evidence:** all five record promises, but handling after that differs: CollectLean just restarts reminders, Paidnice's alert is optional, Viktor doesn't state a hold.
- **Hypothesis:** promises are captured inconsistently (email, call, Slack) and missed promises are noticed days late.
- **Test:** H1, interview Q7–Q8; pilot metrics "promise kept rate" and "missed-promise follow-up lag".

### P3 — "The person who owns the client isn't asked"
- **Evidence:** none of the five gives a non-finance account lead a one-click OK / Hold / Disputed. Closest: Recovr and ezyCollect assign account-manager *tasks* inside the AR tool; Viktor hands disputes to the owner in Slack.
- **Hypothesis:** finance waits days for the account lead, or chases without asking and hits a sensitive moment.
- **Test:** H3, interview Q11–Q12; pilot metric "account-lead response time".

### P4 — "Approved doesn't mean still correct"
- **Evidence:** no vendor among the five describes re-checking the invoice right before sending. Approval happens on what the tool knew at draft time; Paidnice doesn't state its sync frequency.
- **Hypothesis:** reminders still reach clients who paid, part-paid, promised or disputed after the draft was approved — especially with CSV or periodic data.
- **Test:** H2, interview Q9–Q10; pilot metric "incorrect-reminder rate" and "blocked-send count".

### P5 — "Collections creep doesn't fit long-term clients"
- **Evidence:** three of the five add late fees, legal notices or debt collection (Recovr, Paidnice, ezyCollect).
- **Hypothesis:** agencies with retainer clients avoid tools that feel like debt collection and turn reminders off rather than risk the relationship.
- **Test:** H5, interview Q10 and Q14.

## 4. Core of the product

### Selling point (proposal)

> **"Chase late invoices without risking the client relationship. Nothing goes out without your OK, promises and disputes hold reminders automatically, and every reminder is re-checked before it sends."**
>
> Supporting promise: **AI only where it helps, so it stays affordable** (see §6).

Short version: **"Careful follow-up, made simple."**

### Why this core (one line per pain)

| Pain | Our answer |
|---|---|
| P1 Safe tools are heavy | Self-serve, published price, CSV import, first drafts in one afternoon |
| P2 Missed promises | Log a promise in seconds → reminders hold until date + grace → one alert if missed |
| P3 Account lead not asked | One-click OK to chase / Hold until date / Disputed for the account lead *(proposed addition — needs founder approval)* |
| P4 Approved but outdated | Final re-check just before each send (Nasreen's W4 decision) |
| P5 Collections creep | Gentle by design: no fees, threats, legal letters, collections or payments |

## 5. MVP core (inside the approved brief)

The brief's MVP boundary stays as approved. This orders it around the core loop: **import → hold rules → draft → approve → re-check → send → record.**

### Must have (the core loop)

| # | Feature | Brief item | Pain | Done when… (testable) |
|---|---|---|---|---|
| M1 | Invoice entry + CSV import; customers and contacts | Customer records; invoice entry/CSV import | P1 | A CSV of 20 synthetic invoices imports with errors reported per row |
| M2 | Invoice states incl. partial payments | Open/overdue/paid/disputed + partial | P4 | Balance = amount − recorded payments; $4,000 − $1,500 = $2,500 shown |
| M3 | Hold rules | Dispute/opt-out as stop/hold | P2, P4, P5 | No draft is created for paid, disputed, opted-out, on-hold, or promised-before-date+grace invoices |
| M4 | Payment promises + missed-promise alert | Payment promises | P2 | Promise holds reminders until date + grace; alert raised the next day if unpaid |
| M5 | Reminder drafts: template by default, AI for personalised cases, grounded in the record | AI drafts grounded in invoice records | P5 | Draft uses only record fields; contains no fee, threat or amount not in the record; template used if AI fails |
| M6 | Approval queue with "why this reminder" and bulk approve | Approval queue | P1, P4 | Nothing sends without a click, including templates; no auto-send sequences |
| M7 | Re-check just before sending | (supports approval queue + hold rules) | P4 | If status or balance changed since approval → blocked or re-drafted, never sent stale |
| M8 | Reminder schedule | Reminder schedule | P1 | Due-date rules create drafts on the right day (incl. weekends/timezones, to define) |
| M9 | Audit history | Audit history | P3, P4 | Every draft, approval, hold, block and send is logged with who and when |
| M10 | Dashboard summary | Dashboard summaries | P1 | Overdue total, held invoices, promises due, drafts awaiting approval, AI drafts used this month |
| M11 | AI usage log (internal) | Supports AI drafts | — | Tokens and cost recorded for every AI draft |

### Proposed addition (needs founder approval before building)
- **A1 — Account-lead one-click response:** OK to chase / Hold until date / Disputed, stored in the audit history. Answers P3, our most distinct idea. Not explicitly in the brief, so it is **not assumed in scope**.

### Explicitly out (from the brief)
Payment processing, holding funds, collections-agency behaviour, legal threats, invented fees, bank integrations, automatic chasing, replacing the accounting ledger, unrestricted auto-send.

## 6. Design principles: AI only when needed, low cost, human approval

### 6a. Use AI only where it adds value

| Job | Who does it | Why |
|---|---|---|
| Hold rules (paid, partial, disputed, promised, opted out, on hold) | **Plain code, never AI** | Must be exact, testable and the same every time |
| Balance after partial payments, due dates, schedule | **Plain code** | Arithmetic and dates must not be guessed |
| Pre-send re-check | **Plain code** | A safety gate can't depend on a model |
| Routine reminder (first or second nudge, nothing unusual) | **Template with record fields filled in** | Cheap, predictable, no AI call needed |
| Personalised reminder (long history, partial payment, past promise, tone change) | **AI draft**, grounded only in invoice-record fields | This is where AI saves real writing time |
| Rewrite tone on request ("make it warmer") | **AI, only when the user clicks** | Optional, user-triggered |
| Reading a client's reply to suggest "promise / dispute / paid" | **Later, not MVP** — AI *suggests*, human confirms | Useful but not core; must never change status on its own |

**Rule:** AI writes words; code makes decisions. If the AI is unavailable or fails a check, the user gets the template version — follow-up never stops because of AI.

### 6b. Keep AI cost low and visible

- Templates first; AI only for the personalised cases above.
- One AI call per draft; no automatic regenerations — "regenerate" is a user click.
- Send only the needed invoice fields to the model, not whole histories or documents.
- Use a small, low-cost model for drafting; a larger model only if testing shows the small one isn't good enough.
- A monthly AI-draft allowance per account, with the count shown on the dashboard. (Competitors already meter AI: CollectLean 30 / 100 drafts a month by plan; Viktor credit-based; Kolleno charges automated AI runs by token usage — vendor pages, 2026-11-12 to 15.)
- Log tokens and cost per draft from day one so pricing can be based on real numbers.

*Exact model and per-draft cost: to be measured in the build phase, not assumed here.*

### 6c. Human approval stays central (from the brief)

- **Nothing sends without a click** — templates and AI drafts alike. No "approve once, send forever" sequences.
- **Fast to approve:** one click per draft, bulk approve for a filtered list, and each draft shows *why* it exists ("14 days overdue · no promise · no dispute").
- **Edit before approve:** the user can change any wording; the edited version is what's logged and sent.
- **Approval is not the last check:** the pre-send re-check (M7) can still block an approved reminder if the record changed.
- **Everything recorded:** who approved, what changed, when it was sent (M9).

### How these change the MVP list

| MVP item | Change |
|---|---|
| M5 AI drafts | Becomes "template drafts by default; AI drafts for personalised cases, with template fallback" |
| M6 Approval queue | Add bulk approve and the "why this reminder" line; no auto-send sequences |
| M10 Dashboard | Add AI drafts used this month |
| New M11 | AI usage log: tokens and cost per draft (internal, for pricing) |

## 7. How we'll know we're right

| Pain | Interview questions | Pilot metric |
|---|---|---|
| P1 | Q13, Q14 | Time to first approved reminder |
| P2 | Q7, Q8 | Promise kept rate; missed-promise follow-up lag |
| P3 | Q11, Q12 | Account-lead response time |
| P4 | Q9, Q10 | Incorrect-reminder rate; blocked-send count |
| P5 | Q10, Q14 | Share of users who keep reminders switched on |

Interviews need founder approval before any outreach. Questions are in [01-buyer-and-workflow-research.md §6](01-buyer-and-workflow-research.md).
