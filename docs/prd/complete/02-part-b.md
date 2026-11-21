# 11. Invoice Lifecycle and State Machine

## 11.1 Why the lifecycle matters

Every follow-up decision depends on knowing exactly where an invoice is in its life. If the status is wrong, the reminder is wrong. This chapter defines the states and how an invoice moves between them. It comes from the Task 2 state machine, updated to NoChase terms (the status `paid` is called `settled` from here on).

## 11.2 Why a layered model (design choice)

One status field cannot hold "overdue **and** partially paid **and** disputed" at the same time. Storing a status like "overdue" also goes stale the moment a client pays. NoChase therefore uses three layers:

| Layer | Stored or computed? | Values | Changed by |
|---|---|---|---|
| **1. Lifecycle** | Stored | `draft`, `open`, `settled`, `void` | Explicit events only: issue, payment, credit, void, reversal |
| **2. Date and payment position** | Computed every time from the record and today's date | `not_due`, `due_today`, `overdue` (+ days late), `partially_paid` | Never written by hand |
| **3. Holds and flags** | Stored, each with a reason, who set it, when, and an end date | claimed paid, promise, dispute, manual hold, missing PO, awaiting client approval, wrong contact, reopened needs review; contact opted out | Explicit user events; promise and hold expiry checked by code |

## 11.3 How the brief's states map to the model

| Brief state | NoChase representation |
|---|---|
| Draft | Lifecycle `draft` |
| Sent | Lifecycle `open` + position `not_due` |
| Open | Any `open` invoice: the umbrella for sent, overdue and partially paid |
| Overdue | `open` + `overdue` |
| Partially paid | `open` + something paid + balance > 0 (can also be overdue) |
| Paid | Lifecycle `settled` (balance ≤ 0) |
| Disputed | Open dispute on an `open` invoice |
| Void | Lifecycle `void` (terminal) |

## 11.4 The lifecycle diagram

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> open : issue / send
    draft --> void : discard
    open --> settled : balance reaches 0
    settled --> open : payment reversed
    open --> void : void (no payments)
    void --> [*]
```

Part payments and credit notes that leave a balance keep the invoice `open` (shown as *partially paid*).

## 11.5 Transition table

| From | Event | Guard (must be true) | To | Side effects |
|---|---|---|---|---|
| `draft` | Issue / send | Customer, currency, total > 0, issue date, due date ≥ issue date, valid contact | `open` | `issued_at` set; audit event |
| `draft` | Discard | No payments | `void` | Audit event |
| `open` | Payment recorded | Same currency; amount > 0 | `open` or `settled` | Balance recomputed; pending drafts withdrawn and re-checked; claimed-paid hold confirmed if balance = 0 |
| `open` | Credit note applied | Same currency; credit ≤ balance | `open` or `settled` | As for payment |
| `open` | Void | No payments and no credits recorded | `void` | Drafts cancelled; holds closed |
| `settled` | Payment reversed | Reversal matches a recorded payment | `open` | Hold "reopened, needs review"; no automatic reminder |
| `void` | Any | — | **Rejected** | Error "Invoice is void" |
| any | Edit amount or currency after issue | — | **Rejected** | Needs a credit note or a new invoice |

**Overpayment:** if payments + credits exceed the total, the invoice is `settled`, the balance is negative, and it is flagged "overpaid: needs review". NoChase never refunds or moves money.

## 11.6 Display status, in order of precedence

When several things are true at once, the highest item in this list is the label shown. All active holds are still listed on the invoice page.

1. `Void`
2. `Draft`
3. `Settled` (or `Settled: overpaid, needs review`)
4. `Disputed`
5. `On hold: <reason>` (opted out, client says paid, manual, missing PO, awaiting client approval, wrong contact, reopened)
6. `Promised: <amount> by <date>`
7. `Broken promise`, `Partially paid: overdue`, `Overdue (N days)`
8. `Partially paid`, `Due today`, `Sent: due <date>`

## 11.7 Invariants (always true; tested)

1. `void` is terminal.
2. A `draft` has no payments, credits or reminders.
3. Balance is never stored by hand; it is recomputed from payments, credits and reversals.
4. Payments and credits always match the invoice currency.
5. No reminder is sent for an invoice that fails the chase gate at send time.
6. Every state or hold change writes an audit event: who, when, what, why.
7. One business can never read or change another business's invoices.

# 12. Holds, Stop Conditions and the Chase Gate

## 12.1 What a hold is

A hold is a **recorded reason that stops reminders**. Every hold has a type, a reason, who set it and when. Most have an end date. Holds are how NoChase remembers what the client said.

## 12.2 Hold types

| Hold | Set by | Stops reminders? | Ends when | Then |
|---|---|---|---|---|
| Dispute | User records a dispute (reason required: scope, rate/hours, PO, wrong amount, other) | **Yes, always** | User resolves: *upheld* (credit note or void) or *rejected* (note) | Re-evaluated |
| Promise to pay | User records amount, date, channel | Yes, until promise date + grace (3 days) | Payment covers the promised amount (kept), or date + grace passes (broken) | Kept → closes; broken → chase with flag, one alert |
| Client says paid (F1) | User confirms a reply "already paid" | **Yes** | Payment recorded (verified), or check date passes (5 business days) | Not found → back to user, never auto-chased |
| Manual hold | User, with reason **and end date (required)** | Yes | End date reached, or released | "Hold ended: chase or hold again?" |
| Missing PO / awaiting client approval / wrong contact | User | Yes | User clears the reason | Suggested next step (ask for PO, check later, fix contact) |
| Reopened, needs review | System after a payment reversal | Yes | User reviews | Normal evaluation |
| Contact opted out | Client asks to stop | **Yes, for that contact** | Admin assigns another billing contact | Hard stop, like a dispute |

**Precedence:** dispute > opted out > client says paid > manual > promise > other reasons.

## 12.3 Stop conditions

A **stop condition** can only be ended by a person's decision. A waiting date alone never ends it.
- open dispute
- opted-out contact
- an unverified "client says paid" past its check date (needs a person)
- three unanswered reminders (escalation)

**There is no "send anyway" button for a stop condition.**

## 12.4 The chase gate (G1–G11)

A reminder may be drafted, approved or sent **only if every check passes**. The tenant check runs first. The others run in order, and the first failure is the reason shown.

| # | Check | If it fails |
|---|---|---|
| G11 | Invoice belongs to the current business (checked first) | Block; security event logged |
| G1 | Lifecycle is `open` | Block: "Not open (draft / settled / void)" |
| G2 | Balance > 0 | Block: "Nothing owed" |
| G3 | Overdue: today > due date in the business time zone | Wait: "Not due" |
| G4 | No open dispute | Block: "Disputed" |
| G5 | No active hold (manual, missing PO, awaiting approval, wrong contact, reopened) | Block with the hold reason |
| G6 | No open promise with today ≤ promised date + grace | Wait: "Promised" |
| G7 | No "client says paid" hold | Block: "Client says paid: checking" |
| G8 | Billing contact exists, valid email, not opted out | Block: "Contact opted out" / "Contact problem" |
| G9 | Payments imported within 3 days (freshness) | Warn at approval; block at send |
| G10 | No reminder to this customer in the last 7 days | Wait: "Reminded recently" |

## 12.5 When the gate runs

The gate runs **three times** for every reminder:
1. **When the draft is made.**
2. **When it is approved.**
3. **Immediately before sending (the final re-check, F4).**

Anything can change between those moments: a payment import, a reply, a hold expiring, a contact being edited.

## 12.6 How the rules interact (found by testing)

During Task 3 the reference tests found a real interaction. A broken promise becomes chase-eligible only **if payment data is also fresh**; otherwise G9 blocks first. This is correct behaviour: if payment data is old, the client may have paid. The acceptance tests now state this assumption.

## 12.7 Escalation

After **3 reminders with no reply or payment**, NoChase does **not** draft a 4th reminder. It creates a "Needs a person" task:
- "Call the client"
- "Check whether the invoice is correct"

**Escalation never means a harsher message, a fee or a legal step.**

# 13. Money Rules: Currency, Balances and Partial Payments

## 13.1 Why money rules need their own chapter

Asking for the wrong amount is the fastest way to lose a client's trust. Money in NoChase follows a few strict rules that are easy to test.

## 13.2 Currency

- **One currency per invoice**, as an ISO 4217 code. It cannot change after issue.
- **Supported:** all ISO 4217 currencies (developer decision 2026-11-22, CR-09 part CR-2). Each currency uses its own ISO 4217 exponent (0, 2 or 3 decimal places).
- **Payments and credits must use the invoice currency.** A mismatch is rejected with "Payment currency must match invoice currency (USD)".
- **No currency conversion (FX), ever.** Totals for different currencies are shown separately and never added together.

```note
**Changed 2026-11-22.** The earlier proposal (D7) listed seven currencies (INR, USD, GBP, EUR, AUD, SGD, AED), all with 2 decimal places. The developer decision of 2026-11-22 opens the product to all currencies for a worldwide launch.
```

## 13.3 Minor units

- Amounts are stored as whole numbers of minor units (for USD, cents): $1,500.00 → `150000`.
- **No floating-point arithmetic**, so there are no rounding errors.
- **Display** uses the business's locale (via `Intl`), e.g. $1,500.00. **CSV input** must be `1500.00`; any digit grouping (e.g. `1,500.00` or `1,50,000`) is rejected (Chapter 24).

## 13.4 Balance

**balance = total − Σ payments − Σ credit notes + Σ reversals**

The balance is recomputed every time; it is never typed in or stored by hand.

## 13.5 Partial payments (F10)

- **Partially paid** means something was paid or credited and the balance is > 0.
- **The reminder states** the original amount, the amount received and the **remaining balance**, and asks only for the remaining balance.
- **A late partial payment does not change the due date or the days late.** The invoice stays overdue while a balance remains.
- **On any payment or credit:**
  - pending drafts are withdrawn and regenerated
  - approved, unsent reminders are blocked at the re-check
  - the minimum gap from the last reminder still applies
- **Settled** only when the balance reaches zero.

## 13.6 Worked examples

| Case | Total | Payments | Credits | Balance | Status | Reminder asks for |
|---|---|---|---|---|---|---|
| A | $1,000.00 | — | — | $1,000.00 | Overdue | $1,000.00 |
| B | $1,000.00 | $400.00 | — | $600.00 | Partially paid: overdue | $600.00 (thanks for $400.00) |
| C | $1,000.00 | $400.00 + $600.00 | — | $0.00 | Settled | Nothing |
| D | $1,000.00 | $600.00 | $400.00 | $0.00 | Settled | Nothing |
| E | $500.00 | $550.00 | — | −$50.00 | Settled: overpaid, needs review | Nothing; no refund action |
| F | $1,500.00 | $1,500.00 then reversed | — | $1,500.00 | On hold: reopened, needs review | Nothing until reviewed |

## 13.7 Promises and money

- **Recording:** promise amount ≤ balance; promise date ≥ today; one open promise per invoice.
- **Kept:** payments since the promise was recorded ≥ the promised amount.
- **Not kept:** a part payment below the promised amount does not keep it. After the date + grace, it is broken for the remainder.

# 14. Due-Date and Overdue Rules

## 14.1 The rules

| Rule | Decision | Why |
|---|---|---|
| Due date | Stored on the invoice; if only terms are given, due = issue date + terms days | How agencies invoice ("Net 15/30") |
| Time zone | Evaluated in the **business's** time zone, chosen at sign-up (suggested from the browser; no country default) | Avoids "overdue" flipping at midnight UTC |
| Due today | Not overdue | Overdue starts the day after |
| Days late | today − due date, whole days | Used for priority and wording |
| Weekends and holidays | Due date is **not** moved; sends are scheduled on business days only | Moving a due date is a contract question |
| Changing a due date after issue | Allowed only with a reason; old value kept in the audit log | Extensions are common; history stays visible |
| Before-due reminders | Off in the MVP (proposed) | Keeps the first release simple and polite |

## 14.2 Boundary examples (tested)

| Due date | Evaluated | Position | Chase-eligible? |
|---|---|---|---|
| 2026-11-20 | 2026-11-19 | Not due | No: "Not due" |
| 2026-11-20 | 2026-11-20 | Due today | No: "Not due" |
| 2026-11-20 | 2026-11-21 | Overdue, 1 day | Yes (if nothing else blocks) |
| Issue 2026-10-14, terms 30 | — | Due 2026-11-13 | — |
| Issue 2026-10-14, terms 30, due 2026-11-15 | Import | — | Row error: "due_date and terms_days disagree" |

## 14.3 Time-zone example

- **Setup:** a business set to Asia/Tokyo (UTC+9) has an invoice due 2026-11-20.
- **At 2026-11-20 20:00 UTC:** it is already 2026-11-21 05:00 in Tokyo, so the invoice is **overdue by 1 day**.
- **The rule:** the business's local date always decides.

# 15. Communication Safety Policies

## 15.1 Why policies are product rules

These policies are **product choices enforced in code**, not legal standards. They make reminders safe and polite. They do not prove legal compliance (Chapter 16).

## 15.2 The policies

{{include path="docs/research/02-safety-and-acceptance-cases.md" from="| # | Policy |" to="**Forbidden phrase list"}}

## 15.3 Forbidden phrases (first test list)

Drafts are blocked if they contain any of these phrases (case-insensitive):
- legal action
- court
- solicitor
- lawyer
- attorney
- debt collector
- collection agency
- credit rating
- credit report
- bailiff
- late fee
- interest charge
- penalty
- final demand
- suspend your service

This is a starting list. Words common in business English in different regions, such as "legal notice", "recovery" and "interest", will be added after review.

## 15.4 Tone ladder

| Reminder | Tone | Example opening |
|---|---|---|
| 1st | Friendly | "Hope you're well. A quick reminder that invoice INV-104 for $600.00 was due on 31 Oct." |
| 2nd | Polite, clear | "Following up on INV-104. $600.00 is still outstanding. Could you let us know when we can expect payment?" |
| 3rd | Firm but polite | "INV-104 ($600.00) is now 21 days overdue. Please reply with a payment date, or let us know if anything is wrong with the invoice." |
| After 3rd | **No 4th reminder**; a task for a person | — |

# 16. Regional Rules: Worldwide and Legal Review Items

## 16.1 Why this matters even for a drafting tool

NoChase stores client contact details (often named people) and helps businesses send reminders. Its customers are small B2B service businesses anywhere in the world, and their clients may be in another country. Data protection, late-payment law and email rules may apply in each region. **This chapter records what authoritative sources say; it is not legal advice and does not claim compliance.**

## 16.2 Launch market and researched regions

- **Launch market: worldwide** (developer decision 2026-11-22, CR-09 part CR-1). Target customers are small B2B service businesses (agencies, consultancies, IT and professional services, roughly 3–50 people, 10–300 open invoices).
- **Researched regions (Task 2):** United States, United Kingdom, European Union, Australia and India. India is one of the five, not the launch market. The rules for each are in Section 16.4.
- **Other regions** have not been researched and need their own review before real client emails are sent there.
- **Hosting region:** EU (Frankfurt) is recommended for a worldwide launch, pending Razeen's sign-off (decision D9).

```note
**Changed 2026-11-22.** Earlier versions of this chapter treated India as the launch market and the other four regions as future markets. The developer decision of 2026-11-22 makes the launch worldwide. The India research below is unchanged; it is now one region among five.
```

## 16.3 What the product does about each item

These items apply across regions. The region tables in Section 16.4 give the sources.

| Item | Product response |
|---|---|
| Personal data of client contacts (UK GDPR, EU GDPR, India DPDP Act, Australian Privacy Act where not exempt) | Synthetic data only in the MVP; minimal fields; redaction before AI; hosting region EU (Frankfurt) recommended, pending Razeen (D9); processor terms to be drafted with a lawyer |
| Statutory late-payment interest (UK, EU, India) | **Never calculated, added or quoted** by NoChase |
| Commercial-email rules (US CAN-SPAM, UK PECR, EU ePrivacy, Australian Spam Act) | Reminders are transactional and factual: no marketing or promotional content (P9). Whether they qualify as transactional is an open legal question |
| Misleading-conduct rules (UK, EU, Australia) | Reminders state only facts from the invoice record (P1, P5, P6) |
| Cross-border transfer to OpenRouter (AI drafting) | Only redacted synthetic text and minimal facts; `data_collection: deny`; recorded as a legal question |
| Record retention (e.g. India GST 72 months; UK "not longer than necessary") | The customer's duty. The business can export its records; retention period configurable once legal advice is received |
| SMS/WhatsApp/calls | Not in the MVP; country rules (e.g. TCPA in the US, TRAI in India) and Meta rules to be researched before P2 |

## 16.4 Rules by region (from Task 2)

{{include path="docs/research/02-safety-and-acceptance-cases.md" from="### United States" to="### What this means for the product" shift="1"}}

#### India: further detail (earlier research)

These rows come from the earlier India research and add detail to the India table above.

| Topic | What the source says | Status | Source |
|---|---|---|---|
| DPDP Act 2023: roles | Data Fiduciary decides purpose and means; Data Processor processes on its behalf. Likely: the business = fiduciary for client contacts; NoChase = processor *(analysis, not legal advice)* | Act text not fetched directly (site blocked) | MeitY DPDP Act PDF |
| DPDP: cross-border transfer (s16) | Transfers allowed except to countries the government notifies as restricted | Official (search snippet) | MeitY DPDP Act PDF |
| DPDP Rules 2025: phased start | Notified Nov 2025; most duties (notice, consent, security, breach) start about 18 months later, around May 2027 | PIB release (snippet); exact phases from secondary sources | PIB press release |
| IT Act s43A / SPDI Rules 2011 | Remain until the DPDP repeal provision commences (~May 2027); mainly cover passwords, financial and health data | Official snippet + secondary dating | PIB parliamentary answer |
| MSMED Act 2006 s15–16 | Payment within agreed period, max 45 days; compound interest at 3× bank rate for registered micro/small suppliers | Official PDF unreadable; secondary text | DC-MSME legal framework |
| Email rules | No India-specific anti-spam email statute found (absence, not confirmation) | — | — |
| SMS / calls | TRAI TCCCPR covers SMS and voice; transactional/service carve-outs | Official | TRAI regulations |
| RBI recovery codes | Apply to regulated lenders and their agents, not to NoChase | Official (summary) | RBI master directions |
| GST record keeping | CGST s36: keep accounts and invoices 72 months from the annual return due date | Official | CBIC |

## 16.5 Open legal questions (for a lawyer in each launch region)

1. **Data roles:** is NoChase a processor for client contact data (Data Processor under India's DPDP Act) and a controller (Data Fiduciary in India) for its own account data? What must the processing contract with each business say?
2. **Basis for emailing contacts:** can a business rely on a contract or legal-obligation basis (GDPR Art 6(1)(b),(c)) or a "legitimate use" (DPDP s7) to email its clients' contact people about overdue invoices, or does it need notice and consent (DPDP s5–6)? Should NoChase supply a notice template?
3. **Email rules:** is a payment reminder a transactional or "service" message, or direct marketing, under CAN-SPAM (US), PECR (UK), each EU Member State's ePrivacy law and the Spam Act (Australia)? Does a logo, link or pay button change that?
4. **Statutory interest:** may reminder text mention statutory interest or fixed compensation (UK 1998 Act, EU Late Payment Directive Art 6, MSMED s16 or the MSME ODR portal)? Could that count as a legal demand, or be misleading, if the debt or supplier is not eligible?
5. **Debt collection:** could drafting reminders for others bring us under collection or money-lending rules (e.g. UK AJA 1970 s40, Australian RG 96, EU national laws)? What should the terms of service say?
6. **Sole traders:** when the client is a sole trader or individual, could the debt be a consumer debt (e.g. US FDCPA)? Which consumer rules then apply?
7. **Retention and erasure:** how long must invoices, reminder logs and approval records be kept (e.g. India GST 72 months), and how does that fit with "not longer than necessary"? Do DPDP log-retention and breach duties apply to us as processor?
8. **Cross-border:** is EU (Frankfurt) hosting, and AI processing of redacted text outside the customer's region, acceptable? Which transfer mechanisms are needed? Which law governs when the business and its client are in different regions?
9. **Australian exemption:** is the business exempt from the Privacy Act as a small business? Does the SaaS provider lose that exemption?
10. **India timing:** when do DPDP duties bind a business (phase-in to about May 2027)? Until then, which security practices should contracts reference?
11. **Frequency and tone:** what reminder frequency or tone could count as harassment or an unfair practice towards business debtors (FTC Act s5, ACL, RG 96 principles)?
12. **If WhatsApp or SMS is added:** country rules, e.g. consent under the TCPA in the US; DLT registration, template rules and whether overdue reminders are "service" messages under TRAI rules in India.

## 16.6 Limitations of this legal research

- **Five regions only:** the United States, United Kingdom, European Union, Australia and India. Customers in other regions need their own review.
- **Unreachable official sites:** several Indian government sites (MeitY, PIB, India Code) and UK sites (legislation.gov.uk, ico.org.uk) refused automated access, so some findings rest on search snippets of official URLs or on GOV.UK guidance. A person should re-check them in a browser.
- **Not covered:** US state laws, EU Member State laws, Indian sector rules (RBI) and Australian ACMA guidance were not researched. EU texts were read as originally published, not consolidated.
- **Before go-live:** nothing here replaces advice from a qualified lawyer in each launch region. No real client email is sent until that review is done.
