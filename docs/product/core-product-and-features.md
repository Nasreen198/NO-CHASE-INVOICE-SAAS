# Core Product and Features: AI Invoice Follow-Up & Payment Recovery SaaS

- **Developer:** Nasreen Banu A
- **Reviewer/approver:** Razeen
- **Date:** 2026-11-19
- **Status:** Draft for review. Based on desk research only (docs 01–08). **No interviews, no product trials.** Every pain and opportunity is a hypothesis until tested.
- **Source research:** docs/research/01-competitor-comparison.md (finalised competitors, read 2026-11-19), docs/research/07-three-concepts-competitor-research.md and docs/research/08-deep-product-research-and-7-day-mvp.md (all sources dated and linked there)

```callout
**The product in one sentence:** an invoice follow-up assistant for small agencies that **never chases a client who already paid** and **always knows why an invoice is waiting**. It drafts polite reminders, a person approves every one, and the system checks again just before sending.
```

## 1. What we are building

A **non-collecting** follow-up assistant for small service businesses that bill other businesses by invoice. It organises open invoices, explains why each one is unpaid, prepares professional reminders for a person to approve, and records promises to pay.

**It is not:**
- an accounting system
- a payment gateway
- a debt-collection tool
- an auto-sender

It never takes payments, never charges fees, never threatens a client, and never sends a message on its own.

## 2. Who it is for

| | Description |
|---|---|
| **Customer** | Owner-led B2B agencies and consultancies, 3–30 people, using Xero, QuickBooks or spreadsheets, no credit controller |
| **Main user** | Usually **one person** handles everything: the founder, ops manager or bookkeeper |
| **Volume** | Roughly 10–150 open invoices a month |
| **Not for** | Firms with a credit-control team, B2C businesses, anyone who wants late fees, debt collection or payment processing |

## 3. The problem we solve

| Pain | Example (synthetic) | Evidence |
|---|---|---|
| Reminders reach clients who already paid | Acme paid $2,500 by bank transfer on Friday; Monday's reminder still goes out | Strong: Xero and QuickBooks community forums; InvoiceSherpa reviews |
| Nobody knows *why* an invoice is waiting | The sheet says "overdue"; nobody remembers there was a dispute | Medium: Xero has no dispute flag (user request open since 2013) |
| Invoices get forgotten or paused for ever | Paused "for now", untouched for six weeks | Hypothesis |
| Wrong amount or wrong person | Reminder ignores a $1,000 part-payment, or goes to the CEO | Medium: QuickBooks and Xero forums |
| Too many emails to one client | Acme gets four separate reminders on one day | Medium: InvoiceSherpa reviews |
| Tools feel like debt collection | "Late fee applied. Further action may follow." | Medium: fees and legal letters in Chaser, Paidnice, InvoiceSherpa |

## 4. Core idea and design principles

**Core idea: follow-up you can trust.** A safety layer sits in front of every reminder:
- already-paid claims are held
- every unpaid invoice has a reason
- every draft is fact-checked
- everything is re-checked before sending

| Principle | What it means in practice |
|---|---|
| **Code decides, AI writes** | Holds, amounts, dates and statuses are exact code rules. AI only helps with wording and reading replies |
| **Templates first, AI only when needed** | Routine reminders use templates; AI is used for personalised cases. Keeps cost low and output predictable; AI usage is logged |
| **A person approves every message** | No auto-send mode. Nothing reaches a client unseen |
| **Check again before sending** | Paid, partial, held, claimed paid, disputed, opted out, recipient and data age are re-checked at send time |
| **Gentle and non-collecting** | No fees, threats, legal letters, collections or money handling |
| **Disputes and opt-outs stop everything** | Both are hard stop/hold conditions |
| **Safe data** | Synthetic data in development and demos; tenants never see each other's invoices |

## 5. Core features: the locked top 10 (MVP)

| # | Feature | What it does | Example | Type | 7-day MVP |
|---|---|---|---|---|---|
| 1 | **"Already paid?" hold** | Client says they paid → reminders stop until the payment is confirmed | "Paid Friday, ref 4471" → *Claimed paid: checking* → confirmed on next import | Strong differentiator | Fully working |
| 2 | **Why unpaid + next step** | Every unpaid invoice shows one reason and a suggested next step | "Missing PO: ask Brightline for the PO number" | Potential differentiator | Fully working |
| 3 | **Approval + fact-checked drafts** | Draft shows why and which facts; mismatched numbers can't be approved | "$2,500 · INV-104 · facts match" | Useful improvement | Fully working |
| 4 | **Final re-check before sending** | Anything changed since approval blocks the send | Balance $2,500 → $1,500 → back to approval | Useful improvement | Fully working |
| 5 | **Next action + dated holds** | No hold without a reason and an end date; nothing forgotten | "Needs you today: 3 invoices" | Useful improvement | Fully working |
| 6 | **Paste a client reply** | AI suggests the status and quotes the sentence; you confirm | "Half on the 20th" → Promise $1,250, 20 Nov | Useful improvement | Limited (paste, no inbox) |
| 7 | **Priority list that explains itself** | Ranks who to chase first, with the reason | "$4,800 · 21 days late · promise missed" | Useful improvement | Fully working |
| 8 | **One combined reminder per client** | One polite email lists all of a client's open invoices | INV-101, 104, 109 in one email | Useful improvement | Fully working |
| 9 | **Right-recipient check** | Shows exactly who receives it; billing contact per client | To: accounts@acme.example | Useful improvement | Fully working |
| 10 | **Partial payments handled correctly** | Thanks the client and asks only for the remaining balance | "Thanks for the $1,000. $1,500 remains" | Expected (must be exact) | Fully working |

```note
**Honest view:** AI drafting, human approval, gentle tone and promise tracking are now **expected**. Solido, DueKind and CollectLean already offer most of them. What we hope sets us apart is **#1, #2 and #5 together**: already-paid holds, a reason on every invoice, and nothing left without a next step.
```

## 6. Business promises (alongside the product)

| Promise | What we commit to | Status |
|---|---|---|
| **Wrong-reminder protection** | If our system sends a reminder that breaks a rule it should have enforced (for example the invoice was marked paid, held or disputed in our app), we notify you, help you send a correction, and give a service credit. It does **not** cover data you imported wrongly, email delivery, or whether clients pay | Needs approval |
| **Flat, simple pricing** | One monthly price; no % of recovered money; no per-email overage; team included | Needs approval (price not set) |
| **Free health check, then a full trial** | Upload a CSV and see invoices with no owner, holds with no end date and likely already-paid replies; then try every feature with usage caps; optional "why not?" question if you don't buy | Later (trial hook) |
| **Your data is yours** | Export everything any time | Policy |

## 7. What we are not building now, and why

| Feature | Why later | Revisit when |
|---|---|---|
| AI voice calls | US FCC ruling (2024): AI voices need prior consent; UK rules need a lawyer's view; per-minute cost; counts as live customer communication; competitors already have it | Legal review and founder approval |
| Gmail / Outlook inbox reading | Google requires a security review for reading mail (weeks, yearly); test mode is limited to 100 users who re-authorise every 7 days; some buyers prefer "can't read my mail" | Paste-a-reply proves demand |
| PDF invoice extraction | AI can invent an amount or date, which is the mistake we promise to avoid | After CSV and Xero/QuickBooks sync |
| Xero / QuickBooks live sync | App review and OAuth work; the real fix for stale CSV data | Next after MVP |
| Referral rewards, loyalty credits | Growth tools, not reasons to buy; need fraud rules and accounting care | After first paying customers |
| Key-client switch (account-lead step) | Dropped: in a small business one person usually handles everything | Only if interviews show account leads are involved |
| Rewards for clients who pay early | Changes the agency's invoice and tax; close to "invented fees" | Not planned |

**Permanently out of scope (project brief):**
- payment processing
- custody of funds
- collections-agency behaviour
- legal threats
- bank integrations
- automatic debt chasing
- replacing accounting software
- real money transfers
- unrestricted auto-send

## 8. Where we stand against competitors

**Finalised closest competitors.** These four were the closest five we fixed, with Viktor removed because it is a general AI assistant, not an invoice product. Solido and DueKind were found later and are the closest of all. Full table with sources: docs/research/01-competitor-comparison.md, "Finalised closest competitors" (pages read 2026-11-19).

| Product | Why it is close | Where it falls short of our goal | Entry price |
|---|---|---|---|
| **Solido** (closest overall) | Agencies and consultancies; own Gmail/M365 mailbox; Xero/QBO payment sync; promise and dispute holds; owners | Rules can auto-send; no lapsed-promise alert; no "customer says paid" flow; free-text dispute reasons only; Xero/QBO only | $49/mo, card for trial |
| **DueKind** | Agencies and freelancers; every send approved, no autosend mode; send-only mailbox | No ledger sync; disputes not found; how invoices get marked paid not described | Free; $9.99; $24.99 |
| **CollectLean** | Small B2B teams; promises and disputes on the invoice; CSV on all plans; clients can upload proof of payment | Approved sequences send on their own; no missed-promise alert found; no reasons beyond dispute | $19 / $39 / $69 |
| **Recovr** | Promise and dispute holds with a reason and resume date; approval optional; AI inbox | Built for ~100+ invoices/month; adds late fees, lawyer letters, bailiffs, collection agency; no Xero/QBO found | Quote after demo |
| **Paidnice** | Client can promise or raise a query in a portal; reminders can pause; optional Draft mode to approve each action | Policies can run automatically; late fees and solicitor letters; needs Xero/QBO | US$69/mo |
| **ezyCollect** | Promise pauses reminders; Dispute / Pause / Custom statuses with expiry | Automation-first; syncs once a day by default; payments, credit scores and collections | Quote / trial |

**Other products for context:**

| Product | Overlap | How we differ (hypothesis) |
|---|---|---|
| **Chaser** | Reminders; sync before each send | Simpler, cheaper, no collections; already-paid and reasons |
| **Upflow, Kolleno** | Promise and dispute tracking for finance teams | Built for small teams at a small-team price; no payments or collections |
| **Xero / QuickBooks built-in** | Free automatic reminders; Xero JAX "Payment Follow Ups" announced as coming soon | Per-client holds with reasons; no chasing of claimed-paid clients; dispute flag |

**How we differ from all six:** a **"customer says paid → hold and check"** state, **reasons beyond promise and dispute** (missing PO, awaiting approval, wrong contact) with a next step, **approval as the only mode**, and a final re-check before every send. All of this works from CSV without needing Xero.

```warning
**Main risks:**
- Solido or DueKind could copy the already-paid hold.
- Xero's coming AI follow-ups could make basic chasing free.
- CSV-only data goes stale.
- Willingness to pay (~$20–50/month) is unverified; DueKind starts at $9.99.

Our lasting edge has to be **trust and workflow**, not AI drafting.
```

## 9. MVP scope (7 days)

**In the MVP:**
- CSV import and manual entry
- statuses and reasons in code
- holds with end dates
- template-first drafts with fact-check
- approval queue
- final re-check
- paste-a-reply
- explained priority
- combined reminders
- recipient check
- partial payments
- audit log
- export

**MVP limits:**
- synthetic data only
- reminders sent to **test inboxes only**
- no billing
- no live accounting sync
- not production-hardened (authentication, security review and deliverability come later)