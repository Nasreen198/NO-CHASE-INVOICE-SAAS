# 36. Edge-Case Rules

## 36.1 How to read the rules

Each rule says what happens in an unusual situation. The guiding principle is **fail safe**: when in doubt, do not send. Show the reason and hand the decision to a person.

## 36.2 Rules E1–E9: data and money

| # | Situation | Rule |
|---|---|---|
| E1 | CSV has any invalid row | Nothing is committed; row-level errors shown |
| E2 | Amount with commas or currency symbol | Rejected with example format |
| E3 | Unsupported or invalid currency | Rejected (invalid vs unsupported messages differ) |
| E4 | Payment in a different currency from the invoice | Rejected; balance unchanged |
| E5 | Duplicate payment row | Rejected in preview |
| E6 | Overpayment | Settled + "overpaid: needs review"; no refund action |
| E7 | Payment reversal | Reopen with hold "reopened, needs review"; no automatic reminder |
| E8 | Credit note larger than balance | Rejected |
| E9 | Due date and terms disagree | Row error |

## 36.3 Rules E10–E18: people, timing and sending

| # | Situation | Rule |
|---|---|---|
| E10 | Client says paid, payment not imported | Hold until verified; never settle from the claim |
| E11 | Claim not verified by check date | Back to user; no automatic reminder |
| E12 | Dispute and opt-out together | Both must be cleared |
| E13 | Approved, then edited | Approval invalid; re-approve |
| E14 | Approved, then payment/dispute/hold | Blocked at final re-check |
| E15 | Payment data older than 3 days | Warn at approval; block at send |
| E16 | Recipient changed after approval | Blocked |
| E17 | Kill switch off or non-allowlisted recipient | Blocked; approval kept |
| E18 | Send provider error | `failed`; no automatic retry |

## 36.4 Rules E19–E24: dates and scheduling

| # | Situation | Rule |
|---|---|---|
| E19 | Due today | Not overdue |
| E20 | Server in UTC, business in another time zone | Business local date decides |
| E21 | Hold ends on a weekend | Eligible next day; send scheduled next business day |
| E22 | Promise date + grace boundary | Still held on the last grace day; eligible the day after |
| E23 | Daily job runs twice | No duplicate drafts or alerts |
| E24 | Daily job missed a day | Next run catches up |

## 36.5 Why "fail safe" is the guiding principle

A missed reminder costs a day. A wrong reminder costs a client relationship. NoChase is designed so that every uncertain case ends in a blocked send with a clear reason, never in a guessed send.

## 36.6 Edge cases from the acceptance criteria

{{include path="docs/prd/payments-acceptance-criteria.md" from="| ID | Edge case | Expected result |" to="## 3. Acceptance tests"}}

The fixture-based edge cases above use Task 3 terms: "paid" means settled, and the time-zone example uses Australia/Sydney. The rules are the same in NoChase.

# 37. User Stories

## 37.1 About the stories

- **Format:** fifteen stories in Given/When/Then form, each with concrete synthetic data and one expected result.
- **[ref] stories:** those marked [ref] are already executed by `scripts/check_task03.py` against the reference rules (74/74 checks pass, 2026-11-22).
- **Origin:** written in Task 3, so they use Task 3 status names ("paid" = settled).

## 37.2 Stories US-01 to US-15

{{include path="docs/prd/payments-acceptance-criteria.md" from="### US-01" to="## 2. Edge cases"}}

## 37.3 Stories mapped to personas and features

| Story | Persona | Feature(s) |
|---|---|---|
| US-01 Needs you today | Priya | F2, F5, F7 |
| US-02 Every invoice explains itself | Priya, Rahul | F2 |
| US-03 / US-04 Import | Rahul, Anita | — (import) |
| US-05 Overdue computed | — | F5 |
| US-06 Partial payment amount | Rahul | F10 |
| US-07 Record promise | Rahul | F5 |
| US-08 Broken promise | Priya | F5, F7 |
| US-09 One reminder per customer | Priya | F8 |
| US-10 Invented content blocked | Priya | F3 |
| US-11 Approve and send | Priya | F3, F4, F9 |
| US-12 Edit needs re-approval | Priya | F3 |
| US-13 Payment after approval | Priya | F4, F10 |
| US-14 Dispute hard stop | Rahul | F5 |
| US-15 Opt-out hard stop | Priya | F9 |

# 38. Acceptance Cases

## 38.1 About the acceptance cases

- **Groups:** thirty-five acceptance tests in seven groups (due dates, late partial payments, disputes, invalid currencies, cross-tenant access, fact checks, audit).
- **Format:** each row is one automated test with an expected result.
- **Assumption:** tests evaluated on a later date assume payment data was imported the day before (Chapter 12.6).

## 38.2 Acceptance tests

{{include path="docs/prd/payments-acceptance-criteria.md" from="### AT-DD: Due-date boundaries" to="## 4. Coverage against the brief"}}

```note
**AT-CU-04 changed on 2026-11-22.** PRD v1 accepted only 2-decimal currencies, so the test expected `JPY` to be rejected. Under D7 and C9 (worldwide launch, all active ISO 4217 currencies) `JPY` is accepted with 0 decimals and `KWD` with 3; AT-CU-04 now tests a non-money code (`XAU`). The reference rules and `check_task03.py` were updated the same day.
```

## 38.3 Additional NoChase acceptance cases (F1, F7, F8, F9 and sending)

| ID | Given | When | Expected |
|---|---|---|---|
| AT-F1-01 | inv-018 has claim "paid 17 Nov" | Payments CSV shows full payment | Settled; claim closed as verified |
| AT-F1-02 | Same claim | No payment by check date | Needs you today: "Payment not found"; no draft |
| AT-F1-03 | Claim recorded | Draft requested | Blocked: "Client says paid: checking" |
| AT-F7-01 | Two ready invoices, equal amount and days late, one broken promise | Priority list built | Broken promise ranked first; both rows show reasons |
| AT-F7-02 | Same inputs | List built twice | Identical order |
| AT-F8-01 | Customer with USD $600.00 and $250.00 ready | Draft | One draft; total $850.00 |
| AT-F8-02 | Customer with INR and USD invoices ready | Draft | One draft; two totals; no combined figure |
| AT-F9-01 | Contact email edited after approval | Send | Blocked: "Recipient changed" |
| AT-F9-02 | Billing contact `ap@realclient.com` (not allowlisted) | Send | Blocked: "Live sending not enabled" |
| AT-SND-01 | Approved reminder | Send called twice with same key | Exactly 1 email in test inbox |
| AT-SND-02 | Webhook with an invalid signature | Backend receives it | Rejected; nothing changed; logged |
| AT-SND-03 | Resend daily limit reached | Send | Status "waiting for quota"; 0 emails |
| AT-SND-04 | Contact with no WhatsApp opt-in | Send by WhatsApp | Blocked "No WhatsApp opt-in"; 0 messages |
| AT-SND-05 | Email sent this cycle | WhatsApp send for the same cycle | Blocked; one reminder per cycle |
| AT-JOB-01 | Daily job run twice same day | — | No duplicate drafts or alerts; 0 emails sent by the job |
| AT-ESC-01 | Invoice with 3 sent reminders, no reply or payment | Daily job | No 4th draft; task "Needs a person" |

## 38.4 Coverage

| Area | Tests |
|---|---|
| Due-date boundaries | AT-DD-01–07, E19–E22 |
| Late partial payments | AT-LP-01–05, US-06 |
| Disputes | AT-DS-01–06, US-14 |
| Invalid currencies | AT-CU-01–07 |
| Cross-tenant access | AT-XT-01–04 |
| Approval and re-check | US-11–13, AT-F9, AT-SND |
| Ten features | F1: AT-F1; F2: US-02; F3: AT-FC, US-10/12; F4: US-13; F5: US-07/08, AT-JOB; F6: US-15, redaction test; F7: AT-F7; F8: AT-F8; F9: AT-F9; F10: AT-LP |

# 39. Synthetic Test Data

## 39.1 Why synthetic data

The brief requires synthetic invoices and names. Synthetic data also lets us design one record per rule, so every rule has a test.

## 39.2 The 20 invoice fixtures

Evaluation date: 2026-11-20. The fixtures use the Task 2 status names (`paid` = settled).

{{csv path="fixtures/sample-invoices.csv" title="Fixtures"}}

## 39.3 How the data was checked

`scripts/check_task02.py` checks:
- 20 rows with unique IDs
- reserved example email domains only
- ISO currencies and integer amounts
- due date = issue date + terms
- every state covered
- two tenants present

It also runs the reference chase gate against every row. The result is 50/50 checks passing (Task 2). `scripts/check_task03.py` re-uses the same rules for the PRD stories and tests (74/74, 2026-11-22).

## 39.4 Data still to create for the build

- **More currencies in fixtures:** most current rows are USD; add EUR, GBP and AUD rows for the worldwide launch (developer decision 2026-11-22).
- **A payments CSV:** including duplicates and a reversal.
- **A messy export (e.g. from Tally or a spreadsheet):** with digit grouping (`1,500.00`, `1,50,000`) and `DD/MM/YYYY` dates, to test the error messages.
- **A second customer with two ready invoices:** to test F8.

# 40. Analytics and Success Measures

## 40.1 Product events

{{include path="docs/prd/nochase-prd-v2.md" from="| Event | Properties |" to="### 12.2"}}

## 40.2 Product usage metrics

- Invoices imported and tracked; active unpaid invoices.
- Reminders drafted, approved, sent; approval rate; edit rate.
- Sends blocked at re-check, by reason. This is the safety net working, so it should **not** be minimised blindly.
- Send failures; quota waits.
- Responses recorded; AI suggestion acceptance (P1).
- Follow-up actions completed on or before the review date.

## 40.3 Business outcome metrics (observational)

- Promises kept or broken.
- Partial payments.
- Invoices settled.
- Median days from due date to settlement, compared with the business's own previous period from their export.

## 40.4 What we can and cannot claim

Settlement time depends on clients, season and invoice mix. A small pilot **cannot prove** NoChase made payments faster. Before/after numbers are reported as signals. Causation is claimed only if a proper comparison is designed and approved, for example matched invoices or a control group.

## 40.5 Quality gates and pilot targets

{{include path="docs/prd/nochase-prd-v2.md" from="| ID | Criterion | Target | Measured by |" to="### 3.6"}}

## 40.6 Pilot plan (proposed, needs founder approval)

1. **Recruit** 3–5 ICP businesses after interviews.
2. **Baseline (2 weeks):** their current follow-up time and overdue snapshot.
3. **Pilot (6 weeks):** NoChase with **synthetic or consented** data; sending to test inboxes or founder-approved addresses only.
4. **Weekly 5-question check-in:**
   - time spent
   - wrong-reminder incidents
   - blocked sends that were correct
   - ease
   - would they pay
5. **Exit interview.**

# 41. Risk Register and Incident Handling

## 41.1 How to read the register

- **Severity:** impact if it happens.
- **Likelihood:** for the MVP.
- **Mitigation:** what we do now.
- **Unresolved:** what still worries us.

## 41.2 Risks

{{include path="docs/prd/nochase-prd-v2.md" from="| Risk | Severity | Likelihood |" to="---"}}

## 41.3 Incident handling playbook

| Step | Action | Owner |
|---|---|---|
| 1 Detect | User report, blocked-send spike, job failure alert, security event | Anyone |
| 2 Contain | Admin turns off sending (kill switch); for platform issues, revoke the Resend / Twilio keys | Admin / developer |
| 3 Assess | Audit log: what was sent, to whom, which rule should have blocked it | Developer |
| 4 Fix | Correct the rule; add a regression test from the incident | Developer |
| 5 Inform | Tell the affected business what happened and what changed | Founder |
| 6 Learn | Add to the risk register; review in the weekly check-in | Team |

**Severity levels:**
- **Sev-1:** a wrong reminder sent, or cross-tenant exposure. Same-day response.
- **Sev-2:** a blocked send that should have gone; a job failure.
- **Sev-3:** UI issues.
