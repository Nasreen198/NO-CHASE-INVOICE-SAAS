# 08: Deep Product Research: Top 10 Selling Points and a 7-Day MVP

- **Date:** 2026-11-18
- **Developer:** Nasreen Banu A · **Reviewer:** Razeen
- **Status:** Desk research only. **No interviews, no product trials.** Every opportunity below is a hypothesis.
- **Method:**
  - Four research agents ran web searches and page fetches across 20+ products, regulators and platform docs.
  - Key claims were re-fetched where sources conflicted.
  - G2, Capterra and GetApp blocked direct fetching, so all review evidence comes from **search snippets**.
- **Builds on:** docs 01–07 in this folder.

**Evidence labels used throughout**

| Label | Meaning |
|---|---|
| **DOC** | Vendor help or product docs describing behaviour (strongest vendor evidence) |
| **MKT** | Vendor marketing, pricing or app-store page written by the vendor. A claim, not proof |
| **REV** | Independent review, forum or community post |
| **OFFICIAL** | Regulator or platform rules (FCC, ICO, Google, Microsoft, Stripe) |
| **Obs** | Our own analysis or hypothesis |

"Not found" means **not found on the pages read**. It does not mean the feature is missing.

---

## 1. Executive summary

**Plain-language finding:** most of what we discussed already exists, and two products sit very close to our idea:

| Product | Already offers | Price | Evidence |
|---|---|---|---|
| **Solido** | Agencies; AI-drafted reminders, each approved before sending; sends from your own Gmail/M365; promise holds; dispute parking; per-client hold | $49 / $199 / $499 per month; Xero only; card for trial | MKT, Xero listing + pricing page |
| **DueKind** | Agencies and freelancers; "no autosend without approval"; send-only Gmail/Outlook; promise tracking; no threats or late-fee scares | Free / $9.99 / $24.99 per month | MKT, homepage |

So **"AI drafts + human approval + gentle tone + promise tracking" is no longer a differentiator.** It is the entry ticket.

**What still looks open, with evidence:**
1. **"Customer says they've already paid" handling.**
   - This is the most common real complaint: reminders reaching clients who paid (Xero and QuickBooks forums; InvoiceSherpa reviews).
   - No product we read documents a pending-verification state that pauses reminders and keeps "claimed paid" separate from "confirmed paid".
2. **One "why unpaid + next step" status covering all reasons.**
   - Reasons covered: dispute, missing PO, waiting for client approval, wrong contact, promise, broken promise.
   - Competitors' reason lists cover disputes only.
3. **Nothing left behind.** Every invoice has an owner, a next action and a dated hold, with easy handover. This is well built only in mid-market tools (Upflow, Kolleno).
4. **Trust promises nobody makes.**
   - A published wrong-reminder policy with service credits: **no competitor found offers one**.
   - Flat pricing with no recovery commission. InvoiceSherpa takes 1% of paid invoices; Paidifi and Chaser's collections have success fees.

**Recommendation:**
- Build a **"follow-up you can trust"** product for agencies. The core is a safety layer in front of every reminder:
  - Already-paid claims are held.
  - Every unpaid invoice gets a reason.
  - Everything is re-checked before sending.
  - Every invoice has an owner and a next step.
- Back it with two business promises: a wrong-reminder credit policy and no commission.
- **Postpone** these:
  - voice calls (consent law, cost)
  - Gmail inbox reading (Google restricted-scope security review)
  - PDF extraction
  - referral and loyalty programmes
- All of this fits a **7-day connected MVP using CSV import and synthetic data**.

**Conflicts with the approved project brief (needs Razeen's decision):**
- The Day 1 task note excludes "unrestricted auto-send" and requires founder authorisation for "live customer communications" and "sensitive integrations". Voice calls and Gmail access both fall under that.
- The original plan was **10 working days**; this task says **7**. We should confirm which applies.

---

## 2. Market and competitor analysis

### 2a. Competitor profiles (14 points condensed)

**Name checks:**
- **ZeroDue:** not found (domains fail, no search results).
- **Outpero:** an Indian AI telecalling tool, not an invoice product.
- **Zeeg:** a scheduling tool with a payment-reminder use case.
- **Viktor:** a general AI employee in Slack/Teams.
- **GetUnpaid:** resolves to a product called "Unpaid".

| Product | Target | Purpose | Approval before send | AI | Voice | Email | Paid detection | Promise / dispute | Price | Trial | Referral | Complaints (REV) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Solido** | Agencies, consultancies (AU/NZ) | Relationship-safe Xero follow-up | ✔ "Every reminder is approved before it sends" (MKT) | Drafts | n/f | Own Gmail / M365 | Read-only Xero sync | Promise hold ✔, dispute park ✔ | $49 / $199 / $499 per month + per-email overage | 30 days, card required | n/f | None found (1 review) |
| **DueKind** | Freelancers, agencies, consultants | Approval-first receivables assistant | ✔ "No autosend without approval" (MKT) | Drafts, writing-style profile | n/f | Own Gmail/Outlook, **send-only, can't read mail** | n/f (manual/CSV) | Promise ✔, dispute n/f | Free (25 sends) / $9.99 / $24.99 | 30 days Solo, no card | n/f | No reviews found |
| **Paidnice** | Xero/QBO small businesses | Policies for reminders, fees, portal | Optional: Draft mode approves each action; Active sends on schedule (MKT) | Reads replies, logs promises/queries, drafts replies | Staff calls, recorded and transcribed (Pro) | Own domain on Pro; shared inbox | Xero/QBO sync | Portal promise/query ✔, broken-promise status ✔ | From $69/mo by invoice volume | First 20 actions free | n/f | Wrong fees from a misconfigured rule (Capterra snippet) |
| **Chaser** | UK SMB to mid | Automated AR chasing | No gate; "Forewarn" heads-up only (DOC) | Reply drafts, intent detection, risk bands | Human click-to-call + scripted "Auto-call" | Own Gmail/Outlook | Xero sync hourly + **before each reminder** | Expected date pauses ✔; dispute = workaround schedule (DOC) | £199 / £599 / £899 per month | 10 days | Accountant partner programme | Add-on cost; reply-address confusion; inaccurate payer ratings |
| **Upflow** | SMB–mid finance teams | AR platform | AI skills Off / Suggest / Auto (DOC) | Dispute and promise suggestions | Human calls, per-minute billing | Gmail beta, Outlook sync | **Bank feed + remittance matching** | ✔ (DOC) | Quote (~$440+/mo, 3rd-party) | Free dashboard only | Referral partners | Spam deliverability; payment issues |
| **Kolleno** | Mid-market | AR platform | Not found | Draft promises from email | Calls + recording; AI calls disputed | Gmail/M365 OAuth | ERP sync | ✔ (DOC) | $545–995 per user/mo | Demo | Revenue-share partners | Hard for less technical users |
| **ezyCollect** | AU SMB–mid | Collections | Not found | "Aimie" next-best-action; AI calls "coming soon" | Call queue | n/f | ERP sync | ✔ (DOC) | ~$125–550/mo (conflicting) | 14 days | **$300–500 per referral (published)** | Few |
| **CollectLean** | Small B2B | Simple AR | "Sending is yours" (MKT) | n/f | "Phone" channel | n/f | QBO/Xero/Stripe + **customer "send proof"** | Promises ✔, disputes logged | $19 / $39 / $69 | 14 days, no card | n/f | Few reviews |
| **Recovr** | EU SME–enterprise | AR + legal collection | "Your team approves every action" (MKT) | Smart Inbox, drafts | **AI voice agent** secures commitments | Own domain | n/f | Hold with reason + resume date | Quote | Conflicting | Accounting-firm page | Hard to find actions (FR reviews) |
| **NowPaid** | Freelancers, agencies | AI follow-up | ✘ auto on schedule (MKT) | Drafts from invoice + notes | n/f | "Sent via NowPaid" | Manual mark-paid | Dispute status; promise n/f | ~$19/mo, $190/yr, $399 lifetime | 14 days, no card | n/f | Beta, no reviews |
| **InvoiceSherpa** | Firms, agencies | Reminders + payments | n/f | n/f | n/f | Own domain | QBO/Xero/Clio | Instalments | $49–199/mo **+1% of paid invoices** | 14 days | Link exists | **"Sends emails you didn't mean to send"**, bugs (G2 3.1) |
| **Paidly** | Freelancers, agencies | Reminders | Auto, can pause/edit | Extracts from forwarded email/PDF; matches payment emails | n/f | n/f | **Forwarded confirmation email** | n/f | Not listed | Free start | n/f | No reviews |
| **Invoice Reminder** | Solo/small | Simple reminders | "Set & forget" (conflicting) | n/f | n/f | Replies to your email | Manual | n/f | Not visible | 7 days | n/f | None found |
| **Unpaid (GetUnpaid)** | Small business | Reminders + collection | Auto | n/f | Calls on Pro | Branded sender | QBO/Xero every 2 h + Stripe link | n/f | $49 / $99 / $199 | 14 days | n/f | None found |
| **Paidifi** | SMB/mid B2B incl. agencies | **AI voice collections** | Rules + human hand-off | Conversational calls | ✔ | n/f | n/f | Commitments, disputes → team | Base + optional **success fee** | Demo | n/f | None found |
| **Zeeg** | Scheduling users | Reminder + AI phone call | n/f | Phone agent saves promise + transcript | ✔ €49 per 250 min | Email/SMS | Checkbox / webhook | Promise ✔ | €12–40 per user + voice | Free plan (no workflows) | Partner programme | n/f |
| **Viktor** | Any team | General AI employee | Confirms sensitive actions | General | n/f | Slack/Teams | Via integrations | n/f | $100/mo team | Free credits | n/f | Not invoice-specific |
| **Xero / QBO (native)** | Everyone | Accounting | Auto (Xero 5 max, QBO 3); QBO agent: you approve the schedule; **Xero JAX "Payment Follow Ups" coming soon** | Drafts (QBO agent) | — | — | Own ledger | **Xero: no dispute flag** (idea open since 2013, ~540 votes) | Included | — | Xero refer-a-friend 30% × 12 months | Paid clients get reminders; can't exclude one client (REV forums) |

Sources for every row are in §12.

### 2b. What buyers find attractive (Obs, from positioning plus reviews)
- **Small-business tools:**
  - Cheap and quick to start (DueKind free, NowPaid lifetime deal, CollectLean $19).
  - Feels safe: approval, no threats.
  - Sends from your own mailbox so replies come back to you.
- **Larger tools:**
  - Bank or accounting accuracy (Chaser checks before each send; Upflow bank matching).
  - Done-for-you service (Chaser Care).
  - Forecasting.

---

## 3. Competitor feature comparison

✔ found · ◐ partial / conditional · ✘ not found on pages read

| Capability | Solido | DueKind | Paidnice | Chaser | CollectLean | NowPaid | Recovr | Upflow |
|---|---|---|---|---|---|---|---|---|
| Approval before every send | ✔ | ✔ | ◐ Draft mode | ✘ | ✔ | ✘ | ✔ | ◐ |
| Sends from own mailbox | ✔ | ✔ | ◐ Pro | ✔ | ✘ | ✘ | ◐ domain | ✔ |
| AI drafts from invoice data | ✔ | ✔ | ✔ | ✔ | ✘ | ✔ | ✔ | ✔ |
| Promise pauses reminders | ✔ | ◐ tracks | ✔ | ✔ | ✔ | ✘ | ✔ | ✔ |
| Dispute hold | ✔ | ✘ | ✔ query | ◐ workaround | ✔ | ◐ status | ✔ | ✔ |
| **Reasons beyond dispute** (PO, approval, contact) | ✘ | ✘ | ◐ PO number | ✘ | ✘ | ✘ | ◐ | ◐ custom |
| **"Customer says paid" pending state** | ✘ | ✘ | ✘ | ✘ | ◐ send proof | ✘ | ✘ | ◐ remittance |
| Re-check right before send | ◐ sync | ✘ | ◐ sync | ✔ | ◐ sync | ✘ | n/f | ◐ |
| Owner + next action per invoice | ✘ | ✘ | ◐ | ◐ tasks | ✘ | ✘ | ✔ | ✔ |
| Reads client replies (AI) | n/f | ✘ by design | ✔ | ✔ | ✘ | ✘ | ✔ | ✔ |
| Voice calls | ✘ | ✘ | ◐ human | ◐ scripted | ◐ | ✘ | ✔ AI | ◐ human |
| Fees / legal / collections | ✘ | ✘ | ✔ | ✔ | ✘ | ✘ | ✔ | ◐ |
| Works without Xero/QBO (CSV) | ✘ | ✔ | ✘ | ◐ | ✔ | ✔ | ✘ | ✘ |
| Wrong-reminder guarantee | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| Entry price / month | $49 | $0–9.99 | $69 | £199 | $19 | ~$19 | quote | quote |

---

## 4. Common features vs actual opportunities

| Category | Items | Evidence strength |
|---|---|---|
| **Common / expected** (must have, but won't sell the product) | Automated or scheduled reminders; AI-written emails; invoice-aware drafting; human approval (Solido, DueKind, CollectLean, Recovr, Paidnice Draft); promise tracking; sending from own mailbox; gentle tone; CSV import; free trial | Strong: many MKT/DOC sources |
| **Exists but costly or complex** (room to do it simpler) | AI reading replies (Paidnice, Chaser, Upflow, Kolleno); owners/tasks/timeline (Upflow, Kolleno); forecasting (Chaser Complete, Kolleno); AI voice (Recovr, Paidifi, Zeeg) | Strong (DOC/MKT) |
| **Opportunity: problems not solved well** | (a) Already-paid claims; (b) full "why unpaid" reasons + next step; (c) nothing-left-behind ownership for small teams; (d) explained priority | (a) **Strong problem evidence** (Xero/QBO forums, InvoiceSherpa reviews) + **medium gap evidence** (absence on pages read). (b)–(d) medium |
| **Opportunity: trust promises** | Wrong-reminder credit policy; no commission; data export / switch without losing history | Gap: none found among 18 tools (medium; absence). Demand: indirect (complaints about wrong sends, fees) |
| **Not an opportunity right now** | Voice agent; Gmail inbox reading; referral; loyalty | Exists or is costly to do safely; see §6 |

---

## 5. Customer pain points and buying motivations

### Pains with evidence

| Pain | Example (synthetic) | Evidence |
|---|---|---|
| Reminder sent to a client who already paid | Acme paid $2,500 by bank transfer on Friday; on Monday the reminder still goes out | REV: QBO community threads; Xero idea ("stress if they have paid"); Chaser syncs before each send *because* of this (MKT) |
| Unwanted sends | Tool emails a client during a sensitive renewal | REV: InvoiceSherpa "sends emails you didn't mean for it to send" |
| Can't pause one client / see who's paused | Brightline is mid-dispute but still in the sequence | REV: QBO "exclude a specific customer… unavailable"; Xero ideas forum; Chaser review |
| No dispute flag in the accounting tool | Notes hidden, nobody sees it in the list | REV: Xero idea, ~540 votes, open since 2013 |
| Fees and add-ons cost too much | Collections add-on, 1% of every paid invoice | REV: Chaser (Software Advice); MKT: InvoiceSherpa 1% |
| Reply address confuses clients | Client replies to a vendor address | REV: Chaser Capterra snippet |
| Opaque risk scores | "High risk" with no reason | DOC: Chaser predictor shows a band, no reason; REV: G2 "payer ratings inaccurate" |

### Buying motivations (Obs: our analysis, to test in interviews)

| Question | Our answer |
|---|---|
| **Notice us** | "The invoice follow-up tool that never chases a client who already paid." A specific, painful promise, not "AI-powered" |
| **Try us** | No card; import a CSV in minutes; see your own "why unpaid" list on day one |
| **Trust us** | Nothing sends without approval; every draft shows its facts and reason; a written wrong-reminder policy |
| **Prefer us** | Covers what Solido/DueKind don't: already-paid holds, full reasons, owners and next steps; works without Xero |
| **Pay** | Saves the owner's weekly chasing time; avoids one embarrassing reminder to a key client |
| **Stay** | History, owners and holds live here; a weekly "nothing left behind" summary |
| **Recommend** | Agencies talk to their bookkeepers and other agencies. A simple referral credit later (§6) |

---

## 6. Analysis of all proposed ideas

Ratings: **Expected** = common feature · **Improvement** = useful · **Differentiator** = potential · **Strong** = evidence-supported differentiator · **Promise** = business-level selling promise.

| # | Idea | Exists already? | Verdict | 7-day? |
|---|---|---|---|---|
| 1 | **AI voice agent** | Yes: Recovr AI calls, Paidifi, Zeeg (€49 per 250 min); Chaser scripted calls; ezyCollect coming soon | **Expected in mid-market, not a differentiator.** Calls cost ~$0.08–0.20/min (Retell/Bland/Vapi pricing, OFFICIAL vendor). FCC 24-17 says AI voices are "artificial" under TCPA, so prior express consent and caller identification apply (OFFICIAL). UK PECR automated-call consent covers corporate subscribers for *marketing*; whether a reminder is marketing is a lawyer question (OFFICIAL, ICO). Also falls under "live customer communications" in our task rules | **No.** Postpone. Possible later version: AI summarises calls *your staff* make |
| 2 | **Gmail payment-context verification** | Reading replies exists (Paidnice, Chaser, Kolleno, Upflow, Recovr) | **The idea is an improvement; the "claim vs confirmed" part is a differentiator.** Gmail read scopes are **restricted**: security assessment by an empanelled assessor, re-verified yearly, "several weeks"; test users only (100 max, tokens expire after 7 days) (OFFICIAL, Google). DueKind sells "can't read your mail" as a *privacy* benefit, so inbox access may deter some buyers | **Limited version.** Paste or forward a reply → AI suggests "claims paid / promise / dispute / question". No inbox OAuth |
| 3 | **Invoice-aware AI drafting** | Yes: Solido, DueKind, NowPaid, Paidnice, Chaser | **Expected.** Our improvement: a fact-check that blocks any draft whose numbers or dates don't match the record | **Yes**, from CSV/manual data. PDF extraction later (Textract ~$0.01/page; LLMs can invent fields) |
| 4 | **Intelligent priority with reasons** | Risk bands exist (Chaser, ezyCollect, Paidnice score), no plain reasons found | **Improvement → differentiator** if explained ("$4,800 · 21 days late · broken promise") | **Yes**, rule-based. No ML |
| 5 | **No-abandoned-invoice protection** | Owners/tasks in Upflow/Kolleno (mid-market); not in Solido/DueKind | **Differentiator for small teams** | **Yes** |
| 6 | **Relationship protection** | Solido, DueKind, Paidnice queries | **Expected** (the basic form). Different only if combined with #2 and the reasons list | **Yes** (holds + "needs a person" flag) |
| 7 | **Follow-up mistake protection** | No guarantee/SLA/credit policy found for any of 18 tools | **Promise.** Must be bounded: credit for *our* errors only, never delivery or recovery guarantees | **Yes** as a written policy + incident log; credits handled manually |
| 8 | **Continuity and handover** | Upflow/Kolleno reassign owners | **Improvement** (part of #5) | **Yes** (reassign + timeline) |
| 9 | **Referral rewards** (subscriber refers a business) | ezyCollect publishes $300–500 per referral; Xero 30% × 12 months (OFFICIAL) | **Growth tool, not a reason to buy.** Needs paid-conversion trigger, 30–60 day hold, clawback, self-referral checks | **No.** Later, via a referral tool or Stripe |
| 10 | **Loyalty credits / price lock** | No vendor offers a price lock (pages read); annual discounts 10–20% common | **Promise** (price lock is cheap to offer; credits create accounting liability) | **No** (policy text only) |
| — | **Rewards for end customers who pay** | Early-payment discounts exist: Chaser, Upflow (DOC), Paidnice (MKT) | **A different system.** It reduces the *agency's* invoice to its client, with tax/accounting effects (Chaser DOC notes tax recalculation). Not a SaaS reward. Close to "invented fees / money handling" | **No.** Keep out; needs Razeen + accountant |
| 11 | **Free pilot of every plan** | Reverse trials exist (Poyar, Verna REV: ~20% conversion lift claim) | **Conversion tactic, not a reason to buy.** Abuse control: one trial per domain, usage caps, AI draft cap (Stripe Radar trial-abuse docs, OFFICIAL) | **Limited**: one trial with all features + caps |
| 12 | **Feedback when not subscribing** | Standard (Stripe cancellation reasons, OFFICIAL) | **Expected practice** | **Yes**: one optional question at trial end |

### Business-level selling points

| Item | Classification |
|---|---|
| No-Wrong-Reminder Commitment | **Strong promise**: backed by the safety checks |
| Follow-Up Reliability Monitor | Improvement: the "nothing left behind" summary |
| Personalised setup / migration | **Promise**: cheap to offer at small scale; Chaser and Recovr charge for onboarding |
| Switch without losing history | **Promise**: CSV import of past notes |
| Transparent AI decisions | **Differentiator**: every draft shows why and which facts |
| Human support and escalation | Expected |
| No surprise billing | Promise: Solido charges per-email overage |
| No recovery commission | **Promise**: InvoiceSherpa 1%, Paidifi success fee |
| Data export and ownership | Expected, but say it loudly |
| Follow-Up Health Check | Improvement: a free one-time check on an imported CSV makes a good trial hook |
| Customer Communication Health | Improvement (later) |
| Flexible team access | Expected (Solido charges by users) |
| Loyalty Price Lock | Promise (later) |
| Annual Account Review | Promise (later; manual) |
| Free pilot without payment commitment | Expected (most offer no-card trials; Solido requires a card) |

---

## 7. Top 10 ranked selling points

**Ranking logic:** strength of evidence for the problem × how open the gap is × whether a small agency would pay × 7-day feasibility.

### 1. "Already paid?" hold: never chase a client who says they paid
- **Explanation:** when a client replies "I've paid", the invoice moves to **Claimed paid: checking**. All reminders stop until someone confirms against the next payment import, or a set date passes.
- **Problem:** the top complaint across Xero/QBO forums: reminders reach clients who already paid.
- **Example:** Acme replies "Paid Friday, ref 4471." Sam pastes the reply, the AI suggests "claims paid", and Sam confirms. The invoice shows "⏸ Claimed paid 14 Nov, check on next import". Monday's CSV shows the payment, so it closes as paid.
- **Why pay:** one wrong reminder to a key client costs more than a year's subscription in goodwill.
- **Competitors:** they rely on sync timing (Chaser before each send; Solido/Unpaid sync). CollectLean has "send proof", Upflow remittance matching (mid-market), Paidly matches confirmation emails.
- **Our difference:** "claimed" and "confirmed" are kept separate, with an explicit hold state and expiry.
- **Evidence:** problem **strong** (REV forums, multiple); gap **medium** (absence on pages read).
- **Difficulty:** low–medium.
- **7-day:** **Fully working** (paste reply; manual or CSV confirm).
- **Class:** **Strong, evidence-supported differentiator.**

### 2. Every unpaid invoice shows *why* and the next step
- **Explanation:** one reason per invoice from a short list: Not yet chased · Promised (date) · Broken promise · Disputed · Missing PO · Waiting for client approval · Wrong contact · Claimed paid · On hold (date). Each reason has a default next step.
- **Problem:** spreadsheets say "overdue" but not why. Xero has no dispute flag (~540 votes since 2013).
- **Example:** "⛔ Missing PO: ask Brightline for PO number (template ready)".
- **Why pay:** ends "who knows what's going on with this one?" across the team.
- **Competitors:** reason codes are dispute-only (Upflow, Kolleno, HighRadius). Paidnice captures PO numbers. Solido parks disputes.
- **Our difference:** non-dispute reasons are first-class, each with a next step, at small-business price.
- **Evidence:** medium (DOC/MKT reason lists; Xero forum).
- **Difficulty:** low.
- **7-day:** **Fully working.**
- **Class:** **Potential differentiator.**

### 3. Nothing sends without approval, and every draft shows its facts and reason
- **Explanation:** approval queue; each draft shows "why now" plus the invoice facts used. A fact-check blocks drafts whose amounts or dates don't match the record.
- **Problem:** unwanted sends (InvoiceSherpa REV); AI inventing numbers.
- **Example:** draft card: "7 days overdue · no promise · no dispute · $2,500 · INV-104 ✔ facts match". Approve or edit.
- **Why pay:** safety. **But Solido and DueKind already do approval.**
- **Our difference:** the visible fact-check and reason, not approval itself.
- **Evidence:** strong that approval exists; medium for the fact-check gap.
- **Difficulty:** low–medium.
- **7-day:** **Fully working.**
- **Class:** approval is **Common / expected**; fact-check is a **Useful improvement.**

### 4. Final re-check right before sending
- **Explanation:** at send time, code re-checks paid / partial / disputed / promised / claimed-paid / on hold / opted out / data age. Any change blocks the send or sends the draft back to the queue.
- **Problem:** gap between approval and sending (W4 decision); stale data.
- **Example:** approved Monday 9:00; at 14:00 import shows $1,000 paid. Draft goes back: "Balance changed $2,500 → $1,500".
- **Competitors:** Chaser syncs before each reminder (MKT); others rely on periodic sync.
- **Our difference:** covers holds and claims too, with a stale-data warning for CSV users.
- **Evidence:** medium.
- **Difficulty:** low.
- **7-day:** **Fully working.**
- **Class:** **Useful improvement.**

### 5. Nothing left behind: owner, next action and dated holds
- **Explanation:**
  - Every open invoice has an owner and a next action date.
  - A hold can't be set without a reason and an end date.
  - A daily list shows "needs you today".
  - Reassigning an owner keeps the whole timeline.
- **Problem:** forgotten pauses, staff leaving, invoices with no owner.
- **Example:** Priya leaves; her 14 invoices move to Sam with notes, promises and history intact.
- **Competitors:** Upflow, Kolleno and Recovr have owners and tasks (mid-market, $440+). Not found in Solido, DueKind or NowPaid.
- **Evidence:** medium.
- **Difficulty:** low–medium.
- **7-day:** **Fully working** (simple version).
- **Class:** **Potential differentiator** for small teams.

### 6. Paste a client reply, get the right status
- **Explanation:** paste or forward a client email. The AI classifies it as claims paid / promise (date, amount) / dispute / missing PO / question / other, and quotes the sentence it used. A person confirms.
- **Problem:** manual logging of replies; replies sit in inboxes.
- **Example:** "We'll pay half on the 20th" → suggested: Promise, $1,250, 20 Nov (quoted). Confirm.
- **Competitors:** Paidnice, Chaser, Upflow, Kolleno and Recovr read inboxes automatically.
- **Our difference:** no inbox access needed (privacy, no Google security review); feeds #1 and #2.
- **Evidence:** strong that the feature exists; the difference is mainly access and privacy.
- **Difficulty:** medium (AI + tests).
- **7-day:** **Limited but demonstrable.**
- **Class:** **Useful improvement.**

### 7. Wrong-reminder promise with service credits (bounded)
- **Explanation:**
  - The commitment: if our system sends a reminder that breaks a rule it should have enforced (e.g. invoice marked paid, disputed, held or claimed-paid in our app), we notify you, help you send a correction, and credit one month.
  - It does **not** cover wrong data you imported, email delivery, or whether clients pay.
- **Problem:** fear of embarrassing mistakes; no competitor offers any such policy.
- **Example:** an incident log shows the event, the rule that failed and the credit issued.
- **Why pay:** reduces the risk of trying a new tool.
- **Evidence:** gap medium (none found in 18 tools); demand indirect.
- **Difficulty:** policy is easy; incident log is low.
- **7-day:** **Limited**: policy text + audit/incident log; credits manual.
- **Class:** **Business-level selling promise.** Needs Razeen's approval: it is a billing commitment.

### 8. Flat, simple pricing: no commission, no per-email overage, team included
- **Explanation:** one monthly price by open-invoice volume; no % of recovered money; no surprise overage.
- **Problem:** InvoiceSherpa 1% of paid invoices; Paidifi/Chaser success fees; Solido per-email overage; Kolleno per user.
- **Example:** "$29/month, up to 150 open invoices, 5 users. No commission, ever." (**Illustrative only; pricing is Razeen's decision.**)
- **Evidence:** strong (MKT pricing pages).
- **Difficulty:** none (policy).
- **7-day:** **Yes** (pricing page; billing later).
- **Class:** **Business-level selling promise.** DueKind is already cheap, so price alone won't win.

### 9. Explained priority list
- **Explanation:** rule-based order: amount × days overdue × broken promises × client history. Each row says why: "1st: $4,800 · 21 days late · promise missed 14 Nov".
- **Problem:** opaque risk bands (Chaser DOC; G2 "ratings inaccurate").
- **Evidence:** medium.
- **Difficulty:** low.
- **7-day:** **Fully working.**
- **Class:** **Useful improvement.**

### 10. Free Follow-Up Health Check on your own data, then a full-feature trial
- **Explanation:**
  - Upload a CSV before signing up for anything paid.
  - Get a one-page check: "38 open invoices · 9 with no owner · 4 on hold with no end date · 3 likely already-paid claims to review".
  - Then a trial with all features (caps on AI drafts), and an optional "why not?" question at the end.
- **Problem:** buyers can't judge a tool without their own data. Covers the free pilot and feedback ideas.
- **Competitors:** trials are common (7–30 days); Solido requires a card; no data health check found.
- **Evidence:** trials strong; health check gap medium.
- **Difficulty:** low (reuses #2 and #5).
- **7-day:** **Limited** (report screen; no billing).
- **Class:** **Useful improvement / acquisition tactic.**

---

## 8. Why customers would choose our product

- **vs Solido:**
  - Works without Xero (CSV first; Xero/QBO later).
  - Already-paid holds.
  - Full reasons including PO, approval and contact.
  - Owners and next steps.
  - No per-email overage; no card for trial.
- **vs DueKind:**
  - Payment status and holds, not just sending.
  - Disputes and reasons.
  - Team ownership.
  - Pre-send re-check.
- **vs Paidnice / Chaser:**
  - No fees, legal letters or collections.
  - Cheaper.
  - Approval is the only mode, not an option.
- **vs Xero / QBO reminders:**
  - Can pause one client and see why.
  - Doesn't chase claimed-paid clients.
  - Has a dispute flag.

**One-line pitch:** *"The invoice follow-up tool for agencies that never chases a client who already paid, and always knows why an invoice is waiting."*

**Risks to this pitch (be honest):**
- Solido or DueKind could add an already-paid state quickly.
- Xero's JAX "Payment Follow Ups" (coming soon) could make basic AI chasing free inside Xero.

Our lasting edge has to be **trust and workflow** (reasons, holds, ownership, promises we stand behind), not AI drafting.

---

## 9. Seven-day MVP scope and development plan

**Product built in 7 days:**
- **Data:** CSV import + manual entry; synthetic data only.
- **Core features:** reasons, holds, owners, approval queue with fact-checked drafts, pre-send re-check, paste-a-reply classifier.
- **Visibility:** explained priority, audit log, health-check screen.
- **Sending:** to **test inboxes only**. Live client sending needs founder approval.

| Day | Build | Result you can demo |
|---|---|---|
| 1 | Data model (business, client, invoice, payment, promise, hold, owner, event); CSV import with validation; seed synthetic agency data | Import 40 synthetic invoices |
| 2 | **Status and reason engine in code** (paid, partial, promised + grace, broken, disputed, missing PO, approval pending, wrong contact, claimed-paid, hold with end date) + unit tests | Every invoice shows a reason + next step |
| 3 | Templates + AI drafting (templates first, AI only for personalised cases, template fallback) + **fact-check** + AI usage log | Drafts appear with facts and "why now" |
| 4 | Approval queue (single + bulk) + **pre-send re-check** + send to test inbox (SMTP sandbox) + audit log | Approve → re-check blocks a changed invoice |
| 5 | **Paste-a-reply classifier** (claims paid / promise / dispute / PO / question) with quoted evidence + human confirm → feeds holds | Paste "paid Friday" → Claimed-paid hold |
| 6 | Owners, reassign with history, "needs you today", explained priority, health-check screen, data export | Handover demo; health check on CSV |
| 7 | End-to-end tests (partial payment, promise + grace, dispute, opt-out, hold expiry, stale data, claimed-paid), fix bugs, demo script, wrong-reminder policy text + incident log | One connected demo flow |

**Scope labels for the top 10:**

| # | Selling point | MVP status |
|---|---|---|
| 1 | Already-paid hold | Fully working |
| 2 | Why + next step | Fully working |
| 3 | Approval + fact-check | Fully working |
| 4 | Pre-send re-check | Fully working |
| 5 | Nothing left behind | Fully working (simple) |
| 6 | Paste-a-reply | Limited but demonstrable |
| 7 | Wrong-reminder promise | Limited (policy + log) |
| 8 | Flat pricing | Pricing page only |
| 9 | Explained priority | Fully working |
| 10 | Health check + trial | Limited (no billing) |

**Not production-ready after 7 days:**
- authentication hardening
- multi-tenant security review
- real email deliverability
- billing
- Xero/QBO sync

---

## 10. Features to postpone, and why

| Feature | Why later | Condition to revisit |
|---|---|---|
| AI voice agent | Consent and caller-ID rules (FCC 24-17; ICO PECR), per-minute cost, "live customer communications" rule; competitors already have it | Lawyer review + founder approval; consider call *summaries* for human calls first |
| Gmail/Outlook inbox reading | Restricted scopes need a security assessment (weeks, ~$540+/yr, REV), 7-day token expiry in testing; privacy concern | After paste-a-reply proves demand |
| Gmail send-from-own-mailbox | `gmail.send` is a sensitive scope that needs Google verification; Microsoft publisher verification | Week 2–3 |
| PDF invoice extraction | Hallucination risk; needs a confidence check | After CSV works; Xero/QBO API is better |
| Xero / QBO sync | OAuth + app review; also fixes stale data | Next after MVP |
| Referral programme | Needs paid conversion, hold period, clawback, fraud checks | After first paying customers |
| Loyalty credits / price lock | Accounting liability; pricing is Razeen's decision | After pricing is set |
| End-customer early-payment rewards | Changes the agency's invoice, tax effects; near "invented fees" | Probably never in this product |
| Forecasting / risk scores | Needs payment history | After 2–3 months of data |

---

## 11. Risks, assumptions and unanswered questions

**Risks:**
- **Close competitors:** Solido and DueKind already own "approval-first for agencies". We must win on already-paid, reasons and ownership, which they could copy.
- **Platform risk:** Xero JAX Payment Follow Ups (coming soon) may cover basic AI chasing for free.
- **CSV only means stale data.** Mitigation: stale-data warnings and the pre-send re-check. The real fix is Xero/QBO sync.
- **Wrong-reminder promise:** if it is worded loosely, it becomes a liability. It needs Razeen and possibly legal review.
- **Evidence weakness:** complaints mostly come from Xero/QBO forums and search snippets. Small-tool absence is "not found on pages read", not proof.

**Assumptions:**
- Agencies feel the already-paid and why-waiting pains strongly enough to switch.
- Pasting replies is acceptable effort.
- Agencies will pay ~$20–50/month. Unverified; DueKind is $9.99.

**Questions for Razeen:**
1. Is the timeline 7 or 10 days?
2. May the MVP send to real client inboxes, or test inboxes only?
3. Approve the wrong-reminder credit policy wording and pricing direction?
4. Any Gmail or voice work at all in this phase? (Both are excluded or need authorisation under the Day 1 rules.)
5. Founder approval for interviews and competitor trials (Solido, DueKind, CollectLean) using synthetic data?

---

## Addendum: Locked MVP top 10 (developer decision, 2026-11-18)

**Changes from §7:**
- **Removed:** key-client switch (one person usually handles everything in a small business).
- **Added:** combined reminder, right recipient and partial payment, which fix real complaints.
- **Kept as business promises, not MVP builds:** wrong-reminder policy (needs Razeen), flat pricing (Razeen's decision), health check (later trial hook).
- **Narrowed #5:** owners and handover are no longer the focus; it is now next action plus dated holds.

| # | Selling point | Example | Class |
|---|---|---|---|
| 1 | **"Already paid?" hold** | Acme: "Paid Friday" → ⏸ Claimed paid: checking → confirmed on next import | Strong differentiator |
| 2 | **Why unpaid + next step** | "⛔ Missing PO: ask Brightline for PO number" | Potential differentiator |
| 3 | **Approval + fact-checked drafts** | "$2,500 · INV-104 ✔ facts match"; mismatch can't be approved | Expected + improvement |
| 4 | **Final re-check before sending** | Balance changed $2,500 → $1,500 → back to queue | Useful improvement |
| 5 | **Next action + dated holds** | No hold without an end date; "Needs you today: 3" | Useful improvement |
| 6 | **Paste a reply → right status** | "Half on the 20th" → Promise $1,250, 20 Nov (quoted) | Useful improvement |
| 7 | **Explained priority** | "1st: $4,800 · 21 days late · promise missed" | Useful improvement |
| 8 | **One combined reminder per client** | One email listing INV-101, 104, 109 | Useful improvement |
| 9 | **Right-recipient check** | To: accounts@acme.com (billing contact) | Useful improvement |
| 10 | **Partial payments handled correctly** | "Thanks for the $1,000. $1,500 remains" | Expected, must be exact |

**7-day build sequence (one connected product, synthetic data, test inboxes only)**

| Day | Build | Covers |
|---|---|---|
| 1 | Data model, CSV import with validation, billing contact per client, synthetic seed data | 9 |
| 2 | Status and reason engine in code: paid, partial, promised + grace, broken, disputed, missing PO, approval pending, wrong contact, claimed paid, hold with end date; unit tests | 1, 2, 5, 10 |
| 3 | Templates + AI drafting (templates first, AI fallback), fact-check, combined per-client reminder | 3, 8, 10 |
| 4 | Approval queue (single + bulk), pre-send re-check, recipient preview, send to test inbox, audit log | 3, 4, 9 |
| 5 | Paste-a-reply classifier with quoted evidence + confirm → holds and promises | 1, 6 |
| 6 | "Needs you today" list, explained priority, hold expiry, export | 5, 7 |
| 7 | End-to-end tests (partial, promise + grace, dispute, claimed paid, hold expiry, stale data, wrong recipient), bug fixes, demo script | All |

## 12. Sources and evidence (accessed 2026-11-16 to 2026-11-18)

**Closest competitors**
- **Solido:**
  - https://apps.xero.com/uk/function/debtor-tracking/app/solido (MKT)
  - https://solido.ai/pricing (MKT)
- **DueKind:** https://duekind.com (MKT)
- **NowPaid:**
  - https://nowpaid.io (MKT)
  - https://www.producthunt.com/products/nowpaid (REV)
- **Paidly:**
  - https://paidly.pages.dev/ (MKT)
  - https://www.producthunt.com/products/paidly-2 (REV)
- **Invoice Reminder:** https://invoicereminder.co/ (MKT)
- **Unpaid:** https://getunpaid.com (MKT)
- **Paidifi:**
  - https://paidifi.com (MKT)
  - https://paidifi.com/pricing (MKT)
- **Zeeg:** https://zeeg.me/en/use-cases/payment-reminders (MKT)
- **Outpero:** https://outpero.com (MKT)
- **Viktor:**
  - https://viktor.com (MKT)
  - https://viktor.com/blog/how-to-chase-unpaid-invoices-with-an-ai-employee (MKT)
- **InvoiceSherpa:**
  - https://www.invoicesherpa.com/pricing (MKT)
  - https://g2.com/products/invoicesherpa/reviews (REV snippet)
  - https://www.capterra.com/p/154446/InvoiceSherpa/reviews/ (REV snippet)

**Established tools**
- **Chaser:**
  - Pricing:
    - https://www.chaserhq.com/pricing (MKT)
    - https://www.chaserhq.com/chaser-detailed-pricing-breakdown (MKT)
  - Calls:
    - https://www.chaserhq.com/features/in-app-phone-calls (MKT)
    - https://www.chaserhq.com/features/auto-call (MKT)
  - Email:
    - https://help.chaserhq.com/email-integrations (DOC)
    - https://help.chaserhq.com/send-replies (DOC)
  - Chasing behaviour:
    - https://help.chaserhq.com/stop-or-pause-chasing (DOC)
    - https://help.chaserhq.com/forewarn-emails (DOC)
    - https://help.chaserhq.com/predict-late-payments (DOC)
    - https://help.chaserhq.com/early-payment-discounts (DOC)
  - Partners and listing:
    - https://www.chaserhq.com/partners (MKT)
    - https://apps.xero.com/us/app/chaser (MKT)
  - Reviews: https://www.softwareadvice.com/debt-collection/chaser-profile/reviews (REV snippet)
- **Paidnice:**
  - https://www.paidnice.com/pricing (MKT)
  - https://apps.xero.com/au/app/paidnice (MKT)
  - https://www.paidnice.com/customer-payment-portal (MKT)
  - https://www.capterra.co.uk/software/254868/paidnice (REV snippet)
- **Upflow:**
  - https://docs.upflow.io/en-us/collection-and-collaboration/emails/collection-agents (DOC)
  - https://docs.upflow.io/en-us/collection-and-collaboration/live-calls/live-calls-pricing (DOC)
  - https://upflow.io/pricing (MKT)
  - https://upflow.io/partners (MKT)
- **Kolleno:**
  - https://help.kolleno.com/en/articles/6360964-connecting-your-email-to-kolleno (DOC)
  - https://help.kolleno.com/en/articles/12883857-ai-detection-of-promise-to-pays-explained (DOC)
  - https://www.kolleno.com/pricing/ (MKT)
  - https://www.kolleno.com/partnerships/ (MKT)
- **ezyCollect:**
  - https://ezycollect.io/partners/ (MKT)
  - https://lp.ezycollect.io/ai-augmented-collections/ (MKT)
- **CollectLean:** https://collectlean.com/ (MKT)
- **Recovr:**
  - https://www.recovr.eu/en/features/recovr-ai (MKT)
  - https://www.recovr.eu/en/tarifs (MKT)

**Native tools and forums**
- **Xero:**
  - Dispute-flag idea: https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/44960557-sales-invoices-flag-as-in-dispute-query (REV)
  - JAX announcement: https://blog.xero.com/product-updates/xerocon-london-2026-agentic-era-small-business-finance/ (MKT)
  - Refer-a-friend: https://www.xero.com/ie/campaign/refer-a-friend/faqs/ (OFFICIAL)
- **QuickBooks:**
  - https://quickbooks.intuit.com/learn-support/en-us/payments/qbo-sending-email-reminders-to-paid-customers/00/1304163 (REV)
  - https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/get-started-payments-agent/L5y4ix9cA_US_en_US (DOC)

**Feasibility and regulation**
- **FCC Declaratory Ruling 24-17:** https://docs.fcc.gov/public/attachments/FCC-24-17A1.pdf (OFFICIAL)
- **ICO business-to-business marketing:** https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/business-to-business-marketing/ (OFFICIAL, via snippet)
- **Google Gmail scopes:**
  - https://developers.google.com/workspace/gmail/api/auth/scopes (OFFICIAL)
  - https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification (OFFICIAL)
  - https://support.google.com/cloud/answer/15549945 (OFFICIAL)
- **CASA security review pricing:** https://www.switchlabs.dev/post/casa-tier-2-tier-3-security-review-providers-pricing-and-the-cheapest-option (REV)
- **Microsoft user consent:** https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent (OFFICIAL)
- **Voice platform pricing:**
  - https://www.retellai.com/pricing
  - https://www.bland.ai/pricing
  - https://vapi.ai/pricing
- **Invoice extraction pricing:**
  - https://aws.amazon.com/textract/pricing/ (OFFICIAL)
  - https://cloud.google.com/document-ai/pricing (OFFICIAL)
- **Stripe:**
  - https://docs.stripe.com/radar/free-trial-abuse (OFFICIAL)
  - https://docs.stripe.com/customer-management/cancellation-page (OFFICIAL)
- **Reverse trials:**
  - https://www.elenaverna.com/p/reverse-trials-examples (REV)
  - https://kylepoyar.substack.com/p/your-guide-to-reverse-trials (REV)
