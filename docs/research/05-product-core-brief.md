# 05 — Product Core Brief: Competitors, Pain Points and Solutions

- **Date:** 2026-11-15
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen
- **Status:** Draft for review. Desk research only — **no interviews yet**; every pain point is a hypothesis. Items marked *Needs approval* are outside the approved brief and are not assumed in scope.
- **Sources:** detailed evidence and links in [03-competitor-landscape-and-gaps.md](03-competitor-landscape-and-gaps.md) and [04-core-pains-selling-point-and-mvp.md](04-core-pains-selling-point-and-mvp.md) (vendor pages accessed 2026-11-10 to 2026-11-15).

---

## 1. What we're building (from the project brief)

A **non-collecting** follow-up assistant for small service businesses that bill other businesses by invoice. It organises invoices, prepares professional reminders for a person to approve, and records promises to pay. It never takes payments, charges fees, threatens, or sends on its own.

**Customer:** owner-led agencies and consultancies, 3–30 people, roughly 10–150 open invoices a month, no dedicated credit controller. **Users:** founder, ops manager or bookkeeper, and account leads.

## 2. Competitors

### 2a. The five closest (fixed)

| Competitor | Why it's one of the five | Where it falls short of our goal |
|---|---|---|
| **CollectLean** (closest) | Small B2B teams; non-collecting; you can edit each email; promises and disputes live on the invoice; CSV import; $19–$69/mo | An approved template's sequence can send on its own; no missed-promise alert; no account-lead step; agencies not named |
| **Recovr** | Promise and dispute hold reminders with a resume date; approve each reminder; account managers assigned | Demo only; built for ~100+ invoices/month; adds late fees, formal notices, bailiffs, collection partners |
| **Paidnice** | Customer promise and query can pause reminders; Safe Mode; Xero/QuickBooks; from US$69/mo | Reminder rules can run automatically; late fees and solicitor letters; needs Xero/QuickBooks |
| **ezyCollect** | Customer promise pauses reminders; missed promise flagged | Sends automatically; demo-led; escalates to debt collection |
| **Viktor** | AI drafts for approval; records promises; stops on disputes; hands back to account owner; names agencies | A general AI assistant you set up in Slack/Teams, not a ready product; no reminder pause after a promise stated |

### 2b. Others (for context)
- **Simple reminder apps:** NowPaid, Invoice Reminder, Paidly, InvoiceSherpa — easy and cheap, but mostly send automatically with no holds.
- **Bigger AR platforms:** Chaser, Upflow, Kolleno, CreditorWatch Collect, Satago, Gaviti — for finance teams, pricier, often with collections features.
- **What customers use today:** Xero / QuickBooks built-in reminders, agency tools (Productive.io, Harvest, Plutio, FreshBooks), and manual email + spreadsheets.

## 3. Pain points (hypotheses)

### From the five competitors
| # | Pain point | Example (synthetic) |
|---|---|---|
| P1 | **Safe tools are complicated; simple tools aren't safe** | Sam wants to chase 12 invoices today. One tool needs a demo next week; the other auto-sends — including to a client who promised Friday |
| P2 | **Promises are written down but forgotten** | Acme promised $2,500 by 20 Nov on a call. On 25 Nov nobody has noticed it wasn't paid |
| P3 | **The person who knows the client isn't asked** | Finance sends Brightline a firm reminder on the day the account lead is closing their renewal |
| P4 | **Approved, but no longer correct** | A $2,500 reminder is approved Monday morning; Monday afternoon's import shows $1,000 more was paid |
| P5 | **Feels like debt collection** | A 3-year client gets "Late fee of $50 applied. Further action may follow" and calls the founder upset |

### Additional ones we included
| # | Pain point | Example (synthetic) |
|---|---|---|
| P6 | **AI used everywhere costs money and can make mistakes** | Every reminder is AI-written, including simple ones; one draft quotes the wrong amount; monthly AI bill grows with volume |
| P7 | **Messages go out with no human check** | An automatic sequence emails a client during a sensitive conversation; nobody saw it first |
| P8 | **Pauses are forgotten** | Someone pauses an invoice "for now"; it sits untouched for six weeks |
| P9 | **Nobody knows why an invoice is waiting** | The spreadsheet says "overdue"; nobody remembers there was a dispute |
| P10 | **Approving on old data** | Reminders are approved when the last payment import was four days ago |

## 4. Solutions — one per problem

| Pain | Our solution | How it works (example) | Status |
|---|---|---|---|
| P1 | **Easy *and* careful** | Sign up yourself, published price, upload a CSV, first drafts the same afternoon; safety rules on by default | In MVP |
| P2 | **Promise pauses reminders + missed-promise alert** | Log "Acme, $2,500, 20 Nov" in seconds → reminders wait until 20 Nov + grace → one alert if unpaid | In MVP |
| P3 | **Key-client switch + account-lead one click** | Brightline marked "key client" → reminder waits for Priya: [OK to chase] [Hold until date] [Disputed] | *Needs approval* |
| P4 | **Final check just before every send** (Nasreen's W4 decision) | Balance changed $2,500 → $1,500 → draft re-made and back to the queue; paid/disputed/opted out → blocked | In MVP |
| P5 | **Gentle by design** | No fees, threats, legal letters, collections or payments; drafts use only invoice facts | In MVP |
| P6 | **AI only when needed** | Code decides holds, amounts, dates; templates for routine reminders; AI only for personalised cases; template if AI fails; AI usage and cost logged | In MVP |
| P7 | **Nothing sends without a click** | Every reminder, template or AI, needs approval; bulk approve; each draft shows *why* ("7 days overdue · no promise · no dispute") | In MVP |
| P8 | **Every hold has an end date** | Can't pause without a reason and a date; on that date the invoice returns: "Hold ended — chase or hold again?" | In MVP |
| P9 | **Every invoice shows why it's waiting** | "⏸ Waiting: promised $2,500 by 20 Nov" · "⛔ Held: disputed" · "▶ Ready to chase" | In MVP |
| P10 | **Fresh-data warning** | "Payments last imported 4 days ago — import now before approving?" | In MVP |
| P2, P4 | **Three reply buttons in reminders** | [I've already paid] [I'll pay on…] [I have a question] → pause, record promise, or hold; shows only that one invoice, handles no money | *Needs approval* |

## 5. The rules behind every solution

1. **Code decides, AI writes.** Holds, amounts and dates are exact code; AI only drafts wording.
2. **Templates first, AI for special cases.** Keeps cost low and output predictable.
3. **A person approves every message.** And the system checks again before sending.
4. **Gentle and non-collecting.** No fees, threats, collections or money handling.
5. **Synthetic data only** in development and demos; tenants never see each other's invoices.

## 6. Core of the product — to be chosen by the developer

Candidates, with suggestion:

| Option | Core message | Unique among the five? |
|---|---|---|
| **A (suggested)** — P9 + P8 + P10 | "You always know why an invoice is waiting, nothing is forgotten, and nothing is approved on old data" | High; all inside the MVP |
| **B** — P4 + P3 | "Every reminder is re-checked before it sends, and the account lead is asked first for key clients" | High; P3 needs approval |
| **C** — P7 + P6 | "Nothing goes out without your OK, and AI is used only where it helps" | Medium |

**Working selling point:** *"Chase late invoices without risking the client relationship."*

## 7. Next steps

1. Developer chooses the core (section 6).
2. Ask Razeen to approve or reject the two *Needs approval* items (account-lead one click, reply buttons).
3. With founder approval, interviews to test P1–P10 (questions in 01 research doc §6).
4. Turn the chosen core into status and hold rules with test cases (partial payments, promise + grace, dispute, opt-out, hold expiry).
