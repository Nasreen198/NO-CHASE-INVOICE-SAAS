# 03 — Competitor Landscape and Gaps (Day 2)

- **Date researched:** 2026-11-12 (Chaser, Paidnice, Upflow, Kolleno and InvoiceSherpa from 2026-11-10/11)
- **Status:** Desk research only. **No interviews have been run.** Every gap below is a *hypothesis to test*, not a proven weakness.
- **Builds on:** [01-competitor-comparison.md](01-competitor-comparison.md), [02-verification-and-extended-competitors.md](02-verification-and-extended-competitors.md)
- **Product focus:** the **easy end** of invoice follow-up — a simple, non-collecting assistant small agencies can set up quickly and trust.

## How to read this

- Facts come from each vendor's own pages, read through a summarising fetch tool, so wording is close but not verbatim.
- "Not found" means not on the pages read. It does **not** mean the product lacks the feature.
- No product was trialled and no user reviews were read yet.
- Vendor statements about late fees or legal steps are recorded as features only; no legal rules are inferred.

---

## 1. Competitors ranked by closeness to our goal

Our goal: a non-collecting follow-up assistant that drafts reminders for approval, records promises to pay, and holds reminders on disputes.

| # | Product | Closeness | Why it's close | Price shown | Main source |
|---|---|---|---|---|---|
| 1 | Recovr (Belgium) | Very close | Dispute or promise holds reminders with a reason and resume date; approve each reminder before it sends; rules assign accounts to an account manager | Not shown (demo) | https://recovr.eu/en/features/disputes-collections |
| 2 | CollectLean | Very close | Small B2B teams; dispute pauses that invoice's reminders; edit every email before it sends; CSV import on all plans; promise logged, reminders restart if the date passes | $19 / $39 / $69 per month | https://collectlean.com/ |
| 3 | Paidnice | Very close | Portal promise date; promises and queries *can* pause reminders; Safe Mode holds every send | From US$69/mo | https://www.paidnice.com/customer-payment-portal |
| 4 | ezyCollect (Sidetrade) | Close | Customer picks a promise date; reminders pause; missed promise flagged to the team | Not shown (trial/demo) | https://ezycollect.io/ |
| 5 | Upflow | Close | AI logs promise dates and disputes; "ask before sending" mode; shared inbox | Quote only | https://upflow.io/features/cash-collection |
| 6 | CreditorWatch Collect (ex-Debtor Daddy) | Close | Automatic or manual approvals; team notes; call queue | Not shown (trial / contact sales) | https://creditorwatchcollect.com.au/ar-software/ |
| 7 | Chaser | Medium | Pause per invoice; payment data synced before every reminder | £199/mo (monthly billing) | https://www.chaserhq.com/features/email |
| 8 | InvoiceSherpa | Medium | Small businesses, agencies named; email + SMS reminders | $49–$199/mo + 1% of invoices paid | https://www.invoicesherpa.com/pricing |
| 9 | Satago (UK) | Medium | Small businesses; reminders from your own email; Xero/QuickBooks/Sage | £45 / £80 / £200 per month | https://www.satago.com/satago-for-business/ |
| 10 | Kolleno | Further | Tracks promises; task if a promise is missed; built for CFOs | $545/user/mo (annual billing) | https://www.kolleno.com/collections-task-management/ |
| 11 | Gaviti | Further | Dispute hub, task assignment, any ERP; mid-market | Quote only | https://gaviti.com/ |

---

## 2. Gaps we can use (hypotheses)

Each gap: what we saw → what an *easy* product could do instead.

### G1 — The account lead is left out
- **Seen:** Kolleno, Upflow and Gaviti build roles and tasks for finance teams. Recovr assigns accounts to an account manager; ezyCollect can turn a step into an account-manager task. None of the eleven describes a non-finance account lead giving a quick yes/no on chasing.
- **Easy-end opportunity:** a one-click **OK to chase / Hold until date / Disputed** for the person who owns the client relationship, with the answer stored on the invoice. No login-heavy workflow, no task queue to learn.
- **Test with:** H3, interview Q11–Q12.

### G2 — Promises are written down but not always acted on
- **Seen:** Xero stores an expected payment date, but nothing says it affects reminders. CollectLean logs a promise and its wording implies reminders wait until the date ("If Friday passes… the reminders start again"; corrected 2026-11-15), but no missed-promise alert is shown. Upflow and Kolleno log promises with no pause stated. Chaser, Satago, CreditorWatch Collect and Gaviti: no promise feature found.
- **Easy-end opportunity:** record a promise in seconds (date, amount, who said it) and reminders hold automatically until the date plus grace, with one alert if it's missed. Paidnice, ezyCollect and Recovr already do this, so it's a **must-have to match**, explained simply.
- **Test with:** H1, interview Q7–Q8.

### G3 — Reminders go out automatically by default
- **Seen:** ezyCollect, Satago, InvoiceSherpa, Chaser and FreshBooks describe automatic sending, no approval step found. Paidnice gates only AI-drafted replies; its reminder rules can run on their own.
- **Easy-end opportunity:** **nothing sends without a click.** One approval queue: read the draft, approve or hold. Calm for agencies that fear a reminder reaching a valued client at a bad moment.
- **Test with:** H2, interview Q9–Q10.

### G4 — Reminders can reach clients who already paid
- **Seen:** every product stops only once payment is *recorded*: Xero once matched, QuickBooks once marked paid, CreditorWatch Collect syncs every 24 hours.
- **Easy-end opportunity:** a plain-language check right before each send: "Paid? Disputed? Promised? Last updated 3 days ago — re-import first?" (workflow W4).
- **Test with:** H2, pilot metric "incorrect-reminder rate".

### G5 — Many go far beyond gentle follow-up
- **Seen:** Recovr (formal notices, lawyers, bailiffs, collection partners), CreditorWatch Collect (collection referral on commission), Satago (invoice finance), Kolleno and Gaviti (credit checks, skip-tracing), Paidnice / Satago / InvoiceSherpa (late fees), InvoiceSherpa (1% of every invoice paid).
- **Easy-end opportunity:** a deliberately **gentle, relationship-safe** tool: no fees, no threats, no debt collection, no money handling. Easier to understand, easier to trust, nothing to configure that could go wrong.
- **Test with:** interview Q14 (why people dropped or avoided tools).

### G6 — Agencies aren't the main audience
- **Seen:** most speak to finance teams, CFOs or broad "SMBs" (Kolleno, Upflow, Gaviti, ezyCollect). CollectLean doesn't name agencies. Only InvoiceSherpa and Productive.io name them.
- **Easy-end opportunity:** agency words and flows out of the box: retainers and milestones, the account-lead step, reminder tone that protects the relationship.
- **Test with:** segment questions Q1–Q3.

### G7 — Prices are hidden or high
- **Seen:** Upflow, Kolleno, Gaviti, Recovr, ezyCollect and CreditorWatch Collect hide prices behind demos or sales. Kolleno starts at $545 per user/month; Chaser at £199/month.
- **Easy-end opportunity:** one simple published price, sign up without a sales call. (CollectLean at $19 and Paidnice at $69 show low prices exist, so simplicity, not price alone, has to win.)

### G8 — Built for volume and heavy setup
- **Seen:** Recovr targets companies sending around a hundred invoices a month or more; Upflow, Kolleno and Gaviti are built for finance teams with onboarding hours and ERP connections.
- **Easy-end opportunity:** set up in an afternoon for 10–150 invoices: import a CSV, review the first drafts, done.
- **Test with:** H4, H5, interview Q13.

---

## 3. What "easy end" means for the MVP (proposal)

| Principle | Concrete rule | Gap |
|---|---|---|
| Nothing surprising goes out | Every reminder needs one approval click | G3 |
| One place to look | One list: overdue invoices, each with status, owner, next step | G1, G2 |
| Seconds, not forms | Log a promise or dispute in under 30 seconds | G2 |
| Ask the right person | Account lead answers OK / Hold / Disputed in one click | G1 |
| Check before every send | Paid, partial, disputed, promised, opted out, stale data | G4 |
| Gentle by design | No fees, threats, collections or payment handling | G5 |
| Speak agency | Retainer and milestone examples; relationship-safe tone | G6 |
| Start without sales | Published price; CSV import; first drafts on day one | G7, G8 |

---

## 4. Next steps to turn gaps into evidence

1. **Interviews** (after founder approval): Q11–Q12 for G1, Q7–Q8 for G2, Q9–Q10 for G3/G4, Q14 for G5, Q13 for G8.
2. **User reviews:** read G2 / Capterra reviews of Paidnice, Chaser, ezyCollect and CollectLean by hand (automated access is blocked) and log real complaints with dates.
3. **Trials:** CollectLean and ezyCollect offer free trials; with founder approval, check approval, promise and dispute flows using synthetic data only.

## Sources (accessed 2026-11-12 unless noted)

- Recovr: https://recovr.eu/en , /en/features/disputes-collections , /en/features/invoice-follow-up , /en/features/automations , /en/pricing
- CollectLean: https://collectlean.com/
- ezyCollect: https://ezycollect.io/ , /accounts-receivable-software/
- CreditorWatch Collect: https://creditorwatchcollect.com.au/ , /ar-software/ , /pricing/ , /collect/
- Satago: https://www.satago.com/satago-for-business/ , /solutions/credit-control/
- Gaviti: https://gaviti.com/ , /product/a-r-collections-management/ , /product/dispute-management-deductions/ , /pricing/
- Chaser, Paidnice, Upflow, Kolleno, InvoiceSherpa, Xero, QuickBooks: see 01 and 02 docs (accessed 2026-11-10/11)
