# Pending approvals for Razeen: WhatsApp (M13) and the migration order with Xero (M12)

**For:** Razeen Shaheed (founder approval).
**Prepared:** 2026-12-15 by a Claude session for Nasreen. **Status: draft for Nasreen to check before it goes to Razeen.**
**Answered (all relayed by Nasreen in chat):** topic 3 (who pays Meta) on 2026-12-15, confirmed on 2026-12-16: **NoChase pays**. On 2026-12-16 Razeen's answer to everything else was **"approved as recommended"**, so each choice below that I recommended is recorded as his choice, with the conditions I attached to it. He added that **the subscription price can be fixed later**. I did not answer anything for him: every entry is his answer as Nasreen relayed it, and the build work that follows is **not done yet**.

**How to answer.** For each topic, tick one choice (or write your own under "Other"), add any conditions, and mark **Approved**, **Rejected** or **Needs revision**. As for D79 (Xero) on 2026-12-10, an answer relayed by Nasreen in chat is fine: write "relayed by Nasreen" and the date. The register at the end collects all the answers on one page.

---

## 0. Read this first: what is checked, and what is not

**Where the facts come from.** Everything was read from the repository, the test project (read-only queries), the Xero branch (read with `git`, nothing checked out) and Meta's public documentation. Where a fact could not be checked, it is marked **NOT VERIFIED**.

**Things you should know before reading the topics:**

1. **Two different decisions are both called D79.** On this line (WhatsApp), D79 is "connect WhatsApp through Meta's Cloud API". On the Xero branch (`milestone-12-xero-two-way`, PR #14), D79 is "let NoChase push approved items to Xero", which you approved on 2026-12-10. Both exist; they were written in parallel and the clash only shows when the branches meet. Topics 3 and 4 and Part B use **"D79 (WhatsApp)"** and **"D79 (Xero)"** to keep them apart. Which one is renumbered is item B8.
2. **Some of the evidence is not committed yet.** The D82 row in `decisions.md`, the corrected wording in `milestone.md`, the fixes for V13-03 / 05 / 06 / 08 / 11 / 24 and the new migration `20261214000300` are in the working tree only (nothing committed, pushed or deployed).
3. **The Xero documents are not on this checkout or on `main`.** They exist only on the branch `milestone-12-xero-two-way`. I read them from there.
4. **The demo project's own migration table was not queried** (the demo project is for health and read-only checks only). Statements about the demo project rest on the documents and on the deployed API, and are marked.
5. **Meta's pricing page was read through a tool that summarised part of it.** I mark which statements were quoted word for word and which come from the summary. Please treat Meta's own page as the authority: <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing>
6. **A wording correction (topic 5).** The tap-after-STOP workflow was described to me as "the item waits for human review". The code shows the item is **hidden** from the Replies list until the client writes something. Topic 5 states what really happens.
7. **"PRD rule 2".** The M13 documents call the approval requirement "PRD rule 2". I could not find a numbered rule with that wording. The nearest PRD text is goal **PG2** ("Every reminder is accurate, approved and re-checked", `docs/prd/nochase-prd-v2.md` line 137) and the safety line at line 927 ("every send passes approval ... and the final re-check"). I cite those.

## At a glance

**Status 2026-12-16:** all five topics and the smaller items are answered ("approved as recommended"; topic 3: option A, NoChase pays). The register at the end has each answer.

| # | Topic | Registry ID | The question in a line | My recommendation (details in each topic) | Needs your answer before |
|---|---|---|---|---|---|
| 1 | Automatic WhatsApp replies | **D82** / V13-01 | May fixed, predefined replies go out without a person approving each one? | **A**: yes, for the eight fixed texts, with an off-switch built | any live WhatsApp use |
| 2 | One phone, several businesses | V13-02 (no D-number yet) | What happens to a typed reply and to STOP when the same number belongs to contacts in several businesses? | **STOP: opt out everywhere. Ordinary replies: route when clear, hold when not** | any real client is messaged |
| 3 | Who pays Meta | **D79 (WhatsApp)** | Does NoChase pay Meta for every business, or does each business? | **B for production** (each business its own WhatsApp account); **A for the test and demo period only**. **Answered 2026-12-15, relayed by Nasreen: A, recovered through the subscription (see topic 3).** | the pilot, and before Meta onboarding goes further |
| 4 | Migration order | V13-18 (no D-number yet) | In what order do the Xero and WhatsApp database changes reach the demo project? | **Xero's two files first, then WhatsApp's three**, applied together | the first demo deploy of either milestone |
| 5 | A tap after STOP | V13-06 / V13-10 (no D-number yet) | Is the current behaviour acceptable? | **Needs a small change: keep the pause, make the item visible** | live use |

Part B below lists **eight smaller decisions** I found while reading the documents. They are not in the five topics, but they are also waiting on you.

---

# Part A: the five topics

## Topic 1. Automatic WhatsApp replies: D82 / V13-01

**Registry:** `decisions.md` **D82** (row added 2026-12-15, **uncommitted**). Finding **V13-01** in `milestone-13-whatsapp/validation-report.md`. Plan text: `milestone-13-whatsapp/milestone.md`, "What each choice does" and the D82 paragraph. Also `implementation-report.md` §6, `risk-register.md` R-27 (was R-23 before the merge with `main`), `issues.md` M13-30.
**Related rule:** PRD goal PG2 and line 927 (see note 7 above), and non-negotiable 4 in `docs/prompts/02-nochase-milestone-audit-prompt.md` ("Every send needs an approval bound to the content hash and a final re-check").

### What happens today
- **Reminders are never automatic.** Each one is a draft, a person approves its exact words, and it is re-checked just before sending. That is unchanged.
- **Replies to a client's action are automatic.** When a client taps a button or writes back, NoChase sends a fixed reply at once, with no person approving that individual message. It is not only button taps: a typed date, an unreadable date and STOP also trigger one. These are the eight fixed texts (word for word, from `apps/api/src/whatsapp.ts`):

| When | Text sent |
|---|---|
| Client taps **I will pay** | "Thank you. On what date will you pay? For example: 20 December" |
| Client taps **Need more time** | "No problem. By what date do you need? You can add a short reason. For example: 20 December, waiting for my own client's payment" |
| Client taps **I have a query** | "Please write your question and we will get back to you." |
| Client taps **Already paid** (after More options) | "Thank you for letting us know. What date did you pay? If you have a transaction reference, please add it. For example: 12 December, reference 48213" |
| The date the client typed cannot be read (once) | "Sorry, we could not read that date. Please write it like this: 20 December" |
| Client taps **More options** | "What would you like to do?" with two buttons: **Already paid** and **Stop WhatsApp** |
| Client has sent their details | "Thank you. We have noted your reply and *[business name]* will review it." |
| Client sends **STOP** (or taps Stop) | "You will not receive any more WhatsApp messages from *[business name]*." |

- **None of the texts contains invoice facts, amounts, links or threats.**
- **Safeguards that do apply to every automatic reply:** the sending kill switch must be on; the WhatsApp connection must be set up; the phone must be on the test-phone allowlist; the client's 24-hour window must be open; the one shared daily limit must not be reached. If any says no, the reply is recorded as "skipped" with the reason. A contact who has switched WhatsApp off gets none except the STOP confirmation (fix V13-06, uncommitted).
- **There is no off-switch.** The earlier M13 documents said the replies "can be switched off with no other change". That was wrong. It is corrected in `milestone.md`, `implementation-report.md` and R-27 (2026-12-15; R-23 before the merge with `main`). Turning the replies off today needs a code change.
- **The requirement expects approval.** The plan asked for this as an exception. You have not decided it.

### Risk if it stays as is
- It is an exception to "every message is approved" for messages under NoChase's and the business's name.
- A wording mistake in one of the eight texts reaches every business at once.
- Each reply counts toward the one shared daily limit and, on Meta's side, toward service-message billing (see topic 3: Meta's page says each business phone number gets 1,000 free service messages a month from 2026-10-01 and charges after that; with one shared number that allowance is shared by every business).

### Choices
- **A. Fixed, predefined replies may be sent automatically** (the eight texts above, as approved by you word for word).
- **B. Every customer-facing reply waits for a person's approval.** A tap would then be recorded and nothing would be sent until a person writes or approves a reply. The 24-hour window can close while it waits. The STOP confirmation is also a message: you would need to say whether it is exempt.
- **C. Other:** for example, automatic only for the STOP confirmation and the "More options" menu, while the questions wait for approval.

### My recommendation (separate from the choices)
**A, on four conditions:** (1) you approve the eight texts word for word, and any later change needs your approval; (2) a **per-business off-switch is built** (none exists), so this decision can be reversed without a code change; (3) the other safeguards stay (kill switch, allowlist, window, shared limit, no reply after STOP); (4) the STOP confirmation always goes.
**Why:** the client started the exchange by tapping a button we offered; the texts are fixed and hold no facts, links or threats; with B a tap would look like a broken button, and the window may close before a person replies. **Why not simply B:** it is the strictest reading of the rule and costs only convenience, so choose it if the rule should have no exceptions.

### Your answer
**Choice:** ☒ A
**Conditions or changes:** the four conditions of my recommendation: (1) the eight texts exactly as listed above, and any later change needs Razeen's approval; (2) a per-business off-switch is built (none existed; **built 2026-12-16**); (3) kill switch, allowlist, window, shared daily limit and no reply after STOP stay; (4) the STOP confirmation always goes
**Decision:** ☒ Approved ☐ Rejected ☐ Needs revision
**Name, date, how received:** Razeen, relayed by Nasreen in chat, 2026-12-16 ("approved as recommended")

---

## Topic 2. One phone number, several businesses: V13-02

**Registry:** finding **V13-02** (no D-number yet) in `validation-report.md` (also audit findings B-01, B-02, A-11, C-01). Code: `private.whatsapp_route` in migrations `20261214000100` and `20261214000200`; `stopWhatsApp` in `apps/api/src/whatsapp-flow.ts`. **No fix was made** (not approved).

### What happens today
- **Taps are safe.** A button carries the number of the reminder it belongs to, so it reaches the right business.
- **Typed text, including a typed STOP, carries no reminder.** NoChase sends it to the business that most recently sent a WhatsApp message to that number (across all businesses). If no message was ever sent, it goes to the contact with the latest recorded opt-in (again across all businesses).
- **STOP opts out one contact in one business** only: that business's contact is switched off, its open questions are dismissed and its waiting WhatsApp reminders are withdrawn. Email is untouched, as intended.
- **The sender number is shared**, so the client's STOP is addressed to "NoChase" and not to one business.

### Risk
- **STOP not honoured everywhere.** The same phone is a contact in business A and business B. The client replies STOP to A's reminder, but B sent last. B is opted out; **A is not and can keep sending**. The same happens between two customers of one business that share a number.
- **A client's words in the wrong place.** The client taps "I will pay" on A's reminder, then types "20 December". The text goes to B (the most recent sender), B's staff see A's client's words, and the client gets a thank-you naming B.
- **Opt-out can be undone for a new contact.** A new contact created with the same number can be given a fresh opt-in by a team member; nothing links the earlier STOP to the number. *(Reported by the audit review from the code; not run.)*
- **"Manual review" has no home yet.** To hold an ambiguous message for review, someone must be able to read it. A business must not see another business's client's words, and there is **no platform-level review queue today** (the existing review list belongs to a business). Choice B below therefore needs something new to be built.

### The rule I need, separately for the two cases

**2a. Ordinary replies (typed text, not STOP)**
- **A. Route by a stated rule:** first to the business that has an open question for that number; if exactly one business has ever messaged that number, to it; **otherwise treat it as ambiguous (see B)**.
- **B. Hold every message that could belong to more than one business** for manual review: it is shown to no business until resolved.
- **C. Other / keep today's "latest sender" rule.**

**2b. STOP**
- **A. STOP opts the number out across every associated business** (a phone-level rule), immediately.
- **B. An ambiguous STOP is held for manual review.** Consequence: until a person acts, **the client's STOP is not honoured**; reminders from the other business(es) can still go out. This conflicts with "STOP is immediate".
- **C. Other / keep today's behaviour** (opt out only the most recent sender).

### My recommendation (separate from the choices)
- **2b STOP: A.** The client addressed the one NoChase number, honouring it everywhere errs on the side of the client, and it keeps "STOP is immediate". The cost is that a business can lose WhatsApp for a client because of a STOP aimed at another business, and there is no "START" re-opt-in built, so the client would need to agree again through each business. Email is unaffected.
- **2a ordinary replies: A, falling back to B only when more than one business could match.** Where exactly one business can be the answer, route it. Where not, hold it where no business can read it. That second case **needs a platform-level queue to be built**; until it exists, the safe stop-gap is a fixed reply asking the client to answer using the buttons on the specific reminder.
- This topic **disappears in large part if topic 3 is answered B** (each business with its own WhatsApp number): a client's STOP would go to the number it was sent to.

### Your answer
**2a choice:** ☒ A  **2b choice:** ☒ A
**Conditions or changes:** as recommended. 2a routes a reply only when exactly one business can be the answer, and otherwise holds it where no business can read it; that **needs a platform-level review queue to be built**, and until it exists a fixed reply asks the client to answer using the buttons on the specific reminder (**that reply's wording needs Razeen's approval**, as for D82). 2b opts the number out in every business, immediately; email is unaffected
**Decision:** ☒ Approved ☐ Rejected ☐ Needs revision
**Name, date, how received:** Razeen, relayed by Nasreen in chat, 2026-12-16 ("approved as recommended")

---

## Topic 3. Who pays Meta's messaging fees: D79 (WhatsApp)

**Registry:** `decisions.md` **D79 (WhatsApp)**, point 3 ("Meta's per-message fees (paid by each business)"). Also `integration.md` line 105 ("Cost if real: Meta's per-message fees, paid by each business: founder approval before any pilot"), `milestone-13-whatsapp/milestone.md` ("Not built": real numbers per business, Embedded Signup, business verification, **per-message billing**; and "Needs Razeen"), `issues.md` M13-18, `risk-register.md` R-25 to R-29 (R-21 to R-25 before the merge with `main`).
**Pricing:** the PRD says "Flat subscription pricing: one monthly price; no commission; no per-email charges", **"Price not decided"** (`docs/prd/complete/07-part-f.md` line 45). I found **no cost-recovery or pricing model for WhatsApp fees anywhere in the project documents**.

### What D79 says, and what was built
- **D79 (WhatsApp) says** each business pays its own Meta messaging fees. Nasreen decided to build. *Update 2026-12-15: Razeen confirmed the route ("whatsapp connects through meta only", relayed by Nasreen); at the time this request was drafted the log said "Razeen's OK pending".*
- **M13 uses one shared NoChase WhatsApp number and one WhatsApp Business Account (WABA).** There is no per-business sign-up (Embedded Signup is "not built").
- **Meta bills the WABA.** Meta's pricing page says it bills per delivered message and that **messages from a client to a business are not charged**. Quoted word for word: "Businesses are only charged when a message is delivered." *From the part of the page I could only read as a summary:* billing is through Meta Business Suite, each WhatsApp business account has its own payment method and spend limits, and the charge goes to the account that sent the message. Our own check on 2026-12-15 agrees: Meta's Health Status API reports the **WABA** as BLOCKED with a payment-method error (141006, "will block business initiated conversations"). The phone number itself is fine.
- **So, as built, NoChase would bear the Meta charges for every business.** The current implementation **does not satisfy D79 (WhatsApp)**.

### Facts about Meta's models (from Meta's pages; partly summarised, please check)
- **Each business has its own WABA** (a vendor onboards it through *Embedded Signup* as a "Tech Provider"). The pages say the client provides its own payment method and **Meta bills the client directly**. NoChase would then bill separately for its own service.
- **Credit line:** a "Solution Partner" can share a line of credit with onboarded clients. Then the businesses pay the partner, and **the partner is the "Bill To Party", receives an aggregated invoice, pays Meta, and is liable for all spend on that credit line.**
- **One account for many unrelated businesses:** the pages I read **do not say** whether one WABA or phone number may serve many unrelated businesses. They say a WABA must belong to one business portfolio, and they describe the older "on behalf of" ownership model as **deprecated and no longer possible**. **NOT VERIFIED either way. Meta should confirm in writing that the shared-number design is allowed before production.**
- **Test numbers:** whether a payment method is needed for Meta's test number is **not stated** on the pages I read.
- **Free allowances:** replies inside a client's 24-hour window are "service messages": 1,000 free per business phone number per month from 2026-10-01, then charged (quoted from the page). Rates, categories and dates change; the page lists rate-card changes from 2027-01-01.

### Risk
- **Cost without a recovery model.** NoChase carries every business's WhatsApp cost, with flat subscription pricing "not decided" and "no per-email charges" in the PRD. No cost estimate exists, and I have not invented one.
- **Policy risk.** If Meta does not allow a shared WABA for unrelated businesses, the whole shared-number design fails.
- **D79 (WhatsApp) as written is not what is built.** If you approve D79 as written, M13 is not finished.

### Choices
- **A. NoChase owns the one shared WABA and pays Meta**, with a separately approved customer pricing / recovery model.
- **B. Each customer connects its own WhatsApp Business Account and number and pays Meta directly.** *This needs real architecture and integration changes; it is not a switch:* NoChase would have to be set up as a Meta Tech Provider (app review, business verification of NoChase); an Embedded Signup flow; **per-business WhatsApp credentials** stored securely (today there is one set); incoming messages routed by *which business's number received them* (today the receiving number is ignored); one approved reminder template **per business account**; settings, daily limits, the allowlist and the Settings tile reworked per business. I have **not** estimated the effort. It would also largely remove topic 2.
- **C. Another approved arrangement** (for example a credit line with NoChase invoicing the businesses, which makes NoChase liable for their spend, or a hybrid: A for the pilot, B for general availability).

### Razeen's answer, relayed by Nasreen (2026-12-15)
Nasreen relayed Razeen's answer: "nochase will pay and collect from vendor through subscription". I read "vendor" as the businesses that use NoChase. That is **option A**: NoChase owns the one shared WhatsApp account, pays Meta, and recovers the cost through its subscription. It fits what is built today (one shared account). It **amends D79 (WhatsApp) point 3** ("paid by each business"): a dated note is on the D79 row in `decisions.md`, and the original wording is kept as history. His answer does not say anything about the test/demo-only question, the price, or the overall approval of the route (item B1).

**What option A still needs (these come from the option itself; Razeen did not state them):**
1. **A subscription price that covers the cost.** The PRD says flat pricing, "no per-email charges" and "Price not decided". Meta charges per delivered message, so cost grows with use while a flat subscription does not. No cost estimate exists and I have not invented one.
2. **Limits so one business cannot cost more than it pays.** Today there is one daily limit for the whole account. Per-business limits and a per-business count of messages sent are **not built** (the count could be read from the existing delivery records; the report and the caps would be new work). Meta's free allowance for replies (1,000 service messages a month per number, per Meta's page) is also shared by every business.
3. **Meta's written confirmation** that one WhatsApp account may serve many unrelated businesses. Meta's pages I read do not say.
4. **The WABA's payment method fixed** (error 141006), with the payment method that will carry these charges. Only Nasreen can do that.
5. **Documents:** D79 point 3 is amended by a dated note in `decisions.md`, and `integration.md` line 105 now says NoChase pays (both 2026-12-15); the original wording is kept as history. Topic 2 (shared phone numbers) **stays fully open**: with A, every business keeps sharing one number.

### My recommendation (separate from the choices)
*Written before Razeen answered. He chose A, so this is now advice, not an open choice; the risks above still apply.*
- **B as the production arrangement**, because it is what D79 (WhatsApp) already says, it is the model Meta's pages document for a vendor serving many businesses, NoChase carries no cost or credit liability, and it removes the shared-phone problem (topic 2).
- **A only for the test and demo period**, with NoChase paying for a handful of test messages and **no customer pricing**, which is already how it is built. That needs the WABA's payment method fixed (error 141006), which only Nasreen can do. Check Meta's billing page first, because I could not confirm whether the test number needs a card.
- **Do not approve the shared WABA for real customers (A) until Meta confirms in writing that it is allowed and you have approved a recovery model.**
- This is a recommendation about direction. Choosing B starts a new milestone's worth of planning; it should be planned and estimated before you commit to dates.

### Your answer
**Choice:** ☒ A  (his words as relayed: "nochase will pay and collect from vendor through subscription")
**For the test / demo period only:** not needed: NoChase pays throughout. **Confirmed 2026-12-16 (Nasreen): "its nochase is gonna pay"**, replacing my recommendation of B for production
**Conditions or changes:** none stated. **Subscription price: to be fixed later (Razeen, relayed 2026-12-16).** Open follow-ups, not stated by Razeen: per-business limits (not built); Meta's written confirmation about the shared account
**Decision:** ☒ Approved (option A, as relayed) ☐ Rejected ☐ Needs revision
**Name, date, how received:** Razeen, relayed by Nasreen in chat, 2026-12-15

---

## Topic 4. Migration order: Xero (M12) and WhatsApp (M13): V13-18

> **Update 2026-12-16, after this request was written:** PR #14 (Xero) was **merged into `main`** at 12:37 (`ca96f8d`). The table below describes the state of 2026-12-15. See D85 in `decisions.md` for what changed: the order O1 still holds, `main` now carries Xero's files, M13 must merge `main`, and the demo project's table must be read.

**Registry:** finding **V13-18** (no D-number yet) in `validation-report.md`; `issues.md`. Xero side, on branch `milestone-12-xero-two-way` (PR #14): `docs/implementation/milestone-12-xero-two-way-sync/` (`milestone.md`, `implementation-report.md`, `validation-report.md`, `next-steps.md`, `d79-decision-review.md`).

### What was inspected, and what it shows
| | Xero push (M12, branch) | WhatsApp (M13, this branch) |
|---|---|---|
| **Files** | `20261210000100_m12_xero_push.sql`, `20261210000200_m12_audit_fixes.sql` | `20261214000100_m13_whatsapp.sql`, `20261214000200_m13_route_fallback.sql`, `20261214000300_m13_audit_fixes.sql` *(uncommitted)* |
| **Touches** | the accounting connection and push tables, three trigger helpers, the job-queue helpers | contacts, deliveries, the hold-type list, the three WhatsApp tables, the delivery and routing functions |
| **On the test project** | **recorded** (verified live, read-only) | `0100`, `0200` recorded; `0300` applied 2026-12-14 |
| **On the demo project** | **NOT VERIFIED live.** The Xero implementation report (2026-12-10) says "the demo project gets neither the migration nor the code" | **NOT applied**: the applier only accepts the test project, and the new WhatsApp routes answer 404 on the demo API today |
| **Branch state** | 29 commits ahead of and 4 behind `main`; **not merged** | on its own branch, not merged |

**Verified results:**
1. **No shared database object.** I compared the objects each set creates or changes (tables, functions, types). **The overlap is empty.** Neither set uses anything the other creates.
2. **Timestamps already give one order:** Xero `1210…` before WhatsApp `1214…`. The **test project already holds exactly that order**: `20261210000100`, `20261210000200`, `20261214000100`, `20261214000200`, `20261214000300`. The full 41-file API test run of 2026-12-14 (752 tests) passed against it. *That shows the two sets coexist in the database. It does not show the two code lines work together:* the Xero code is not in the WhatsApp branch.
3. **A trial merge (nothing was merged) of the two code lines finds five text conflicts, none in the SQL:** `apps/api/src/app.ts`, `apps/api/test/m12.test.ts` (both lines added a different file with this name), `apps/web/src/pages/Audit.tsx`, `docs/implementation/decisions.md`, `docs/implementation/risk-register.md`. `server.ts` and the edge entry file merge cleanly. *(Run on the committed state; my uncommitted fixes also touch `app.ts`.)*
4. **The decision-ID clash** (both lines use D79 for different things) will be a conflict in `decisions.md`.

**NOT VERIFIED / incomplete:** the demo project's live migration table; whether the two *code* lines work together; whether PR #14 has changed since I read the branch. **Because of these I am not proposing a renumbering, and I did not invent any migration.** The order below uses only the existing version numbers.

### Risk
- If WhatsApp's files reach the demo project **first**, Xero's two older files would later arrive **out of order**. The database tool refuses that unless forced, and the recorded order would no longer match the file order. There is no SQL conflict, so it can be done, but it needs a written exception.
- The Xero branch's own rule says the demo project gets **neither** its migration **nor** its code until the live proof on the Xero Demo Company is done and its audit is updated. Applying Xero's migration early would lift that rule for the migration only.

### Choices (all use the existing version numbers; none renumbers a file)
- **O1. Combined timestamp order, applied together:** `20261210000100` → `20261210000200` → `20261214000100` → `20261214000200` → `20261214000300`. Needs both branches merged first (five conflicts to resolve) and your agreement that Xero's two migrations may reach the demo project **before** its live proof (they change nothing while its two push switches are off).
- **O2. WhatsApp first, Xero later out of order**, with a documented exception (forced apply) when Xero ships. Keeps Xero's "nothing on demo yet" rule.
- **O3. Renumber the WhatsApp files after Xero's.** *I do not recommend it:* they are already applied and recorded on the test project under their current numbers, so renaming would split the test project's record from the files.

### My recommendation (separate from the choices)
**O1.** It is the order the version numbers and the test project already use, it needs no exception, and the Xero migration is inert while its switches are off. If you want to keep Xero's "demo gets nothing until the live proof" rule, **O2** is the next best. In both cases the order is only a plan until the demo project's real table is read.

### Your answer
**Choice:** ☒ O1
**May Xero's migrations reach demo before its live proof?** ☒ Yes ☐ No
**Conditions or changes:** as recommended: the order remains a plan until the demo project's migration table has been read and the two branches are merged (five text conflicts)
**Decision:** ☒ Approved ☐ Rejected ☐ Needs revision
**Name, date, how received:** Razeen, relayed by Nasreen in chat, 2026-12-16 ("approved as recommended")

---

## Topic 5. A tap after STOP: V13-06 / V13-10

**Registry:** findings **V13-06** (fixed in the working tree, uncommitted) and **V13-10** (open) in `validation-report.md`; `issues.md` M13-26. No D-number yet.

### What happens today
Before fix V13-06 (what is committed): after a client sends STOP, a later tap on an old button **still** received an automatic question. With fix V13-06 (uncommitted), **no automatic reply is sent** to a contact who has switched WhatsApp off. What the tap still does:

1. **It creates an item that is "collecting".** The item waits for details the client was never asked for.
2. **"I have a query" and "Already paid" also pause reminders for those invoices at once** (a "customer query" or "client says paid" hold). "I will pay" and "Need more time" pause nothing.
3. **The item is hidden.** The Replies list shows only items past the "collecting" stage (`listItems` filters them out). It becomes visible only if the client then **writes** something. If the client writes nothing, the item stays hidden indefinitely and **the pause stays on with nobody told**. The only place a person can still see it is the held invoice itself ("Customer query" in the to-do list; for "client says paid", only after its check date: *the second part is from the audit review, the first I confirmed in `rules.ts`*).
4. **This is not specific to STOP.** The same hidden state happens whenever a client taps and then never writes (finding V13-10, open).

### Risk
An invoice can stay paused, and a client's query or payment claim can go unseen, with no one prompted to act. The client has already stopped WhatsApp, so a question cannot be sent back on that channel.

### Choices
- **A. Accept as it is** (hidden item, pause stays, no reply).
- **B. Show it, do not pause:** a tap after STOP appears at once in Replies as a note ("tapped after STOP; no question was sent; contact them by email or phone") and creates no pause.
- **C. Show it, and keep the pause** for "I have a query" and "Already paid": the same note, visible at once, with today's pause so reminders stop until a person looks.
- **D. Ignore it:** no item, no pause (the client has opted out of WhatsApp).

### My recommendation (separate from the choices)
**C.** A tap after STOP can still be a real query or a payment claim, and the pause protects the client from a wrong chase. The fix is to make the item visible so the pause cannot be forgotten. **Decide topic 5 together with the general hidden-item problem (V13-10),** because the same change would solve both. It needs a small code change after your answer.

### Your answer
**Choice:** ☒ C
**Also fix the general case (client taps, never writes)?** ☒ Yes ☐ No
**Conditions or changes:** as recommended: show the item at once in Replies as a note, and keep the pause for "I have a query" and "Already paid"
**Decision:** ☒ Approved ☐ Rejected ☐ Needs revision
**Name, date, how received:** Razeen, relayed by Nasreen in chat, 2026-12-16 ("approved as recommended")

---

# Part B: smaller decisions I found that are also waiting

**Answered 2026-12-16 ("approved as recommended", relayed by Nasreen):** every item below is approved as I recommended; see the register for each. Nothing else on this page is open.

These are **not** in the five topics. I list them so that nothing is waiting unnoticed; skip any you want Nasreen to decide. Each gives my short recommendation; none is decided.

| ID | Question | Where it is recorded | Current behaviour | Recommendation (mine) |
|---|---|---|---|---|
| **B1: D79 (WhatsApp)** | Approval of the route itself: Meta's Cloud API directly, replacing Kapso (D50) and "on hold" (D55). **ANSWERED 2026-12-15: "whatsapp connects through meta only" (Razeen, relayed by Nasreen).** **Point 5, "the Kapso account is kept as a fallback": dropped (Nasreen, 2026-12-16: "kapso dropped").** **Later on 2026-12-16 Razeen agreed (relayed by Nasreen) to Kapso's sandbox for testing and the demo only: D88.** | `decisions.md` D79 (the old status "Razeen's OK pending" is kept, struck through) | Built and tested with fakes only; nothing sent to Meta | Confirmed. Kapso fallback dropped (2026-12-16) |
| **B2: D81 #4, #5, #6** | Confirm three details that were built differently from the recorded defaults: #4 the client's words are kept on the reply item (not only until handled); #5 one shared daily limit, default **100** (D81 said 20); #6 **one** reminder template with four quick replies (D81 said five templates). | `decisions.md` D81 ("as built", added 2026-12-15, uncommitted) | As built | Accept as built; the limit is a setting (`DAILY_SEND_LIMIT`) |
| **B3: Template wording** | Approve the reminder template wording **before Meta sees it** (D81 #6). The text: "Hello, this is a friendly payment reminder from {{1}}. {{2}} has an outstanding balance of {{3}}, {{4}}. If you have already paid or need anything else, please choose an option below. Thank you." Category Utility, English, four quick-reply buttons: I will pay, Need more time, I have a query, More options. | `milestone-13-whatsapp/milestone.md` ("The client's journey", "Template to submit to Meta") | Not submitted; Meta's own approval is also needed | Approve, or send me your changes |
| **B4: STOP words (V13-20)** | A whole-message **"cancel"** or **"end"** is treated as a permanent WhatsApp opt-out that a person cannot reverse, but "please stop", "stop whatsapp" and "STOP ALL" are **not** recognised and go to review while reminders continue. | `validation-report.md` V13-20; `whatsapp.ts` | STOP, UNSUBSCRIBE, CANCEL, END, QUIT, whole message only | Keep the five words; consider also treating "stop whatsapp" and "please stop" as STOP. **Changing what STOP means needs your approval** |
| **B5: One client can use up the shared limit (V13-12)** | Every message from a client creates an item and a fixed reply, all counted against the one daily limit shared by every business's reminders. | `validation-report.md` V13-12 | No per-sender cap | Add a per-number cap and keep some of the daily budget for reminders |
| **B6: Account health shown to every business (V13-16)** | One Meta error (even one client's "not on WhatsApp", 131026) is stored once and shown as "Needs attention" on every business's Settings tile. `GET /whatsapp/status` also returns the platform-wide "sent today" count to every signed-in user. | `validation-report.md` V13-16 | Global record | Show a business only its own failures; keep the platform count for staff |
| **B7: M12 questions V12-08 and V12-12** | **V12-08:** may a bounced payment be recorded in NoChase while Xero or QuickBooks is connected? **V12-12:** is the browser's copy of the AI suggestion good enough for the record, or should the API keep the suggestion it returned? | `milestone-12-gap-fixes/validation-report.md` lines 199 to 200 | Built the safer way: no / browser's copy | Keep as built unless you disagree |
| **B8: The D79 clash** | Both lines call a different decision D79. One must be renumbered when they meet. | `decisions.md` (this line) against `decisions.md` on `milestone-12-xero-two-way` | Not renumbered; no existing decision was changed to write this | Keep D79 for the Xero decision you already approved on 2026-12-10 and renumber the WhatsApp one at merge, with a cross-reference. Counting every place that cites it is a task for Nasreen |

*Not a question for you now, for the record:* the Xero push is approved (D79 Xero, 2026-12-10) and switched off everywhere. Switching it on for any real organisation needs the live proof on the Xero Demo Company, an updated audit gate and "Razeen's approval (D79 #14)" (`next-steps.md`).

---

# Part C: decision register

Leave "Razeen's answer", "Approved / rejected / needs revision" and "Date" blank. They are to be filled in by Razeen, or by Nasreen as relayed, never by the author of this draft. **Nothing is marked approved.**

| Decision ID | Question | Razeen's answer | Approved / rejected / needs revision | Date | Follow-up implementation required (depends on the answer) |
|---|---|---|---|---|---|
| **D82** / V13-01 | May the eight fixed replies be sent automatically (A), or must every customer-facing reply wait for approval (B)? | **A**, with the four conditions (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | **A:** build a per-business off-switch; record the approved wording; **B:** build a reply-approval queue and remove auto-send |
| **V13-02, ordinary replies** | A route by a stated rule, hold only when ambiguous; B hold every shared-number message; C other | **A**: route when exactly one business can be the answer, otherwise hold (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | **A/B:** a routing rule; **a platform-level review queue where no business sees another's client** |
| **V13-02, STOP** | A opt out the number in every business; B hold an ambiguous STOP; C other | **A**: opt the number out in every business (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | **A:** a phone-level suppression record checked at opt-in and at send; a test with one phone in two businesses |
| **D79 (WhatsApp)**, fees | A NoChase owns the shared WABA and pays; B each business its own account; C other. Test/demo period only: NoChase pays? | **A: "nochase will pay and collect from vendor through subscription"** (relayed by Nasreen). Test/demo-only question: not answered | ☒ Approved (option A) ☐ ☐ | 2026-12-15 | Price and per-business limits (not built); Meta's written confirmation about the shared account; Nasreen fixes the WABA payment method (error 141006); update the D79 row and `integration.md` (done 2026-12-15) |
| **V13-18** | Migration order O1, O2 or O3; may Xero's migrations reach demo before its live proof? | **O1**; Xero's migrations may reach demo before its live proof: **yes** (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | Merge or order the branches; resolve five text conflicts; read the demo project's migration table; apply in the approved order, with the code |
| **V13-06 / V13-10** | Tap after STOP: A as is, B show and no pause, C show and keep the pause, D ignore; and the general hidden-item case | **C**; the general hidden-item case also fixed (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | **B/C/D:** a small change in the reply flow and the Replies list, with tests |
| **D79 (WhatsApp)**, route | Approve the Meta Cloud API route (B1) | **"whatsapp connects through meta only"** (relayed by Nasreen) | ☒ Approved ☐ ☐ | 2026-12-15 | Recorded in `decisions.md` (done). D50 and D55 are superseded as D79 says. Kapso fallback (D79 point 5) dropped, recorded 2026-12-16 (Nasreen's words) |
| **D81 #4 to #6** (B2) | Accept the three as-built differences | Accepted as built (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | Update the D81 status |
| **Template wording** (B3) | Approve the reminder template text | Approved as written in `milestone.md` (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | Submit to Meta (Nasreen); wording changes are code and tests |
| **V13-20** (B4) | Keep the five STOP words; add more? | Keep the five STOP words (approved as recommended). The extra phrases were only "consider": not decided | ☒ Approved ☐ ☐ | 2026-12-16 | Only if you change the words |
| **V13-12** (B5) | A per-number cap; reserve part of the limit for reminders | A per-number cap, and part of the daily limit reserved for reminders (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | A small code change and a test |
| **V13-16** (B6) | Show each business only its own failures | Each business sees only its own failures; the platform count for staff (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | A change to the status route and the tile |
| **V12-08** (B7) | Bounced payments while Xero or QuickBooks is connected | Keep as built: no (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | None if kept as built |
| **V12-12** (B7) | Source of the AI suggestion record | Keep as built (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | None if kept as built |
| **D79 ID clash** (B8) | Which line keeps D79 | Xero keeps D79; the WhatsApp one is renumbered at merge (approved as recommended) | ☒ Approved ☐ ☐ | 2026-12-16 | **Not done in the merge of `main` (2026-12-16):** `main` already keeps both as D79 and tells them apart by label ("D79 (Xero)", "D79 (WhatsApp)"). To confirm whether labels are enough or the WhatsApp one is still renumbered. A second clash is expected on **D82** (the M14 plan branch uses it for a Xero decision) |

---

# Part D: what stays a technical task for Nasreen (no decision from Razeen needed)

- Review, then commit and push the uncommitted fixes, the D82 row, the new migration file and this document.
- **Build the approved changes** (decisions D82 to D86): ~~the per-business off-switch for the automatic replies~~ (built 2026-12-16); the phone-level STOP rule and the shared-number routing, with a platform-level review queue; showing a tap after STOP (and any item that never gets details) in Replies at once; the per-number cap and the reserved share of the daily limit; each business seeing only its own failures. Each needs tests and a fresh audit.
- **Wording that still needs Razeen's approval:** the stop-gap reply for an ambiguous shared-number message (D83).
- The subscription price is deferred ("can be fixed later"). Still to do: the per-business message count and limits (not built) and Meta's written confirmation about the shared account.
- Run the whole 41-file API test set again before any commit gate (only the affected files were re-run after the latest fixes).
- Meta: fix the WABA payment method (error 141006), start business verification, and subscribe the app to the `messages` webhook after the WhatsApp API is deployed to the test project and its secrets are set. The credentials are entered by Nasreen only.
- Read the demo project's real migration table (read-only) before any order is approved, and check PR #14's current state.
- Resolve the five text conflicts and the D79 numbering when the two branches meet.
- ~~The small `m13` test-helper change that stops the daily-check test from hitting a rate limit (M13-33).~~ Done 2026-12-15.
- Anything that follows from Razeen's answers (the right-hand column of the register).

---

## Evidence and references

- **This line:** `docs/implementation/decisions.md` (D79, D80, D81, D82); `docs/implementation/milestone-13-whatsapp/` (`milestone.md`, `validation-report.md`, `implementation-report.md`, `issues.md`, `test.md`); `docs/implementation/risk-register.md` (R-25 to R-29, formerly R-21 to R-25); `docs/implementation/integration.md` (WhatsApp section, line 105); `docs/prd/nochase-prd-v2.md` (PG2, line 137; line 927); `docs/prd/complete/07-part-f.md` (line 45); `docs/prompts/02-nochase-milestone-audit-prompt.md` (section 2).
- **Xero line (branch `milestone-12-xero-two-way`):** `docs/implementation/decisions.md` (D79 Xero); `docs/implementation/milestone-12-xero-two-way-sync/` (`milestone.md`, `d79-decision-review.md`, `implementation-report.md`, `validation-report.md`, `next-steps.md`); `supabase/migrations/20261210000100_m12_xero_push.sql`, `20261210000200_m12_audit_fixes.sql`.
- **M12 gap fixes (on `main`):** `docs/implementation/milestone-12-gap-fixes/validation-report.md` (V12-08, V12-12).
- **Live evidence:** read-only queries on the test project (2026-12-14 and 2026-12-15); Meta's Health Status output of 2026-12-15 (`issues.md` M13-18); a trial merge computed without changing any branch.
- **Meta:** [Pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) (partly summarised by the reader), [WhatsApp business accounts](https://developers.facebook.com/documentation/business-messaging/whatsapp/whatsapp-business-accounts), [Credit lines](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/share-and-revoke-credit-lines), [Solution providers overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/overview), [Health status](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/health-status/), [Error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes).

**Not found, flagged instead of guessed:** a numbered "PRD rule 2"; any pricing or cost-recovery model for WhatsApp fees; the demo project's live migration table; whether Meta allows one WABA to serve many unrelated businesses; whether Meta's test number needs a payment method.
