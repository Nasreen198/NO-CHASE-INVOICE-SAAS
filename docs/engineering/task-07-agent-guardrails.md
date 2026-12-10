# Task 7: fact-grounded AI reminder composer and guardrails

- **Developer:** Nasreen Banu A · **Approver:** Razeen Shaheed
- **Phase:** Build (Task 7 of 10)
- **Written:** 2026-12-08

## How to read this document

The reminder composer, the approval queue and their safety checks were built earlier:
- **Milestone 4:** template drafts from a frozen snapshot, and the fact and policy checks.
- **Milestone 5:** approval, the content hash, the final re-check, the kill switch.
- **Milestone 7:** AI wording with locked fact lines.

This document maps each Task 7 requirement to the code that meets it, explains the guardrails, and records the checks run **today, 2026-12-08**.

Added today:
- `fixtures/task-07/reminder-eval-cases.json`: **15 reminder-evaluation examples**;
- `apps/api/test/task07.test.ts`: 36 tests;
- this document.

**Changed today: one guardrail fix in `apps/api/src/ai.ts` (§6).** Evaluation example E15 showed that AI wording could claim "this invoice has been waived and you do not need to pay it", because it added no number, fee or threat. AI-added claims about an invoice's status are now refused. This needs no product decision; it only narrows what the AI's own words may say.

## 1. Scope map

| Task 7 requirement | Where it is | Status |
|---|---|---|
| A narrowly scoped AI function with a typed invoice snapshot | The draft is built by code from a typed `FactsSnapshot` (`apps/api/src/templates.ts`). The AI's only job is to reword the sentences without facts (`POST /reminders/:id/reword`, `apps/api/src/routes-m7.ts`) | Built (M4, M7). See §2 for why the AI doesn't receive the facts |
| Structured JSON output | The AI must answer `{"body": "..."}` (`REWORD_SYSTEM`); anything else is refused (`parseReword`) | Built (M7) |
| No fees, legal threats, fake payment links or claims not in the data | Locked fact lines, a check on the AI's own words, then the fact check and policy check (§3) | Built (M4, M7) + **fix today** |
| Approval controls: save, edit, approve, reject; default no send | **Approvals** page (`apps/web/src/pages/Drafts.tsx`, `/approvals` and `/approvals/:id`): edit (`PATCH /reminders/:id`), approve, "Not now", discard; sending is a separate step, off by default (§5) | Built (M4, M5) |
| Freeze the invoice snapshot with each draft | `reminders.facts_snapshot` (jsonb) + `content_hash` + `reminder_invoices` | Built (M4) |
| Flag stale drafts when payment state changes | `facts_changed` on `GET /reminders/:id`; the final re-check refuses to send and makes a new draft (§4) | Built (M4, M5) |
| Safety checks: disputed, paid, opted-out, manually held | The chase gate (`rules.ts`) is checked when drafting and again before sending | Built (M3, M5) |
| Prompt-injection tests for adversarial client notes | T7-I01 to I05 (§7) | Done (new today) |
| 10+ reminder-evaluation examples | `fixtures/task-07/reminder-eval-cases.json`: 15 cases | Done (new today) |

## 2. Design: the AI never writes a fact

The brief describes an AI that receives the invoice snapshot and writes the reminder. NoChase goes one step further: **the facts never reach the AI.**

1. **Code writes the draft** from the frozen snapshot (`render()`): greeting, invoice number, amount, currency, due date, sign-off. Every fact comes from the records.
2. **For "friendlier wording",** every line holding a fact (a digit in any script, an `@`, or a client, business or contact name) is replaced by a placeholder such as `[[L2]]`. Only the sentences without facts, plus the placeholders, go to the AI (`lockLines`).
3. **The AI answers** with `{"body": "..."}`.
4. **Code puts the fact lines back** (`unlockLines`). It refuses the answer if a placeholder is missing, repeated, moved, not alone on its line, or invented, or if the AI's **own** words add:
   - a number (digits in any script, or in words such as "two weeks");
   - contact details or a link;
   - a deadline, fee, threat or legal wording;
   - **a claim about the invoice's status** (waived, cancelled, written off, refunded, credited, settled, "already paid", "no need to pay"). **New today.**
5. **The full fact check and policy check run** on the result (`runChecks`).
6. **Nothing is saved.** The person sees the wording and chooses "Use this wording", which goes through the normal edit and its checks again.

**Why:** the safest way to stop a model inventing a fact is to never let it write one. A model that sees no amount can't change it, and a client name it never sees can't carry an instruction to it.

## 3. What a draft may say

- **Only the template's facts:** invoice numbers, amounts and currencies, due dates, days late and the client name, all from the snapshot. The fact check (`factCheck`) refuses an amount, date or invoice number that isn't in the snapshot, and another client's invoice number.
- **Never:** fees, interest, surcharges or penalties; legal action, court, lawyers or debt collectors; credit-rating threats; "final notice" or "final demand"; suspending service; links of any kind (`policyCheck`). The same check applies when a **person** edits the text: a draft with a late fee or a legal threat is **blocked** and can't be approved.

## 4. Frozen snapshot, approval and staleness

- **When a draft is made**, it stores `facts_snapshot`: business, client, recipient, template, today, and each invoice's number, currency, decimals, total, received, credit, balance, dates, days late and promise. It also stores a `content_hash` of the recipient, subject, body and snapshot.
- **Approving** stores who approved, when, the content hash approved, and a 48-hour expiry (`approvals`). The audit log records `reminder_approved`.
- **Editing after approval** voids the approval ("Edited after approval"). It is kept in history, not deleted, and the reminder goes back to draft.
- **Stale:** `GET /reminders/:id` compares the snapshot with today's facts and reports `facts_changed`, e.g. "Balance changed on T7-STALE".
- **Before sending,** the final re-check runs:
  - if the facts changed, the reminder is **not sent** (409 `facts_changed`), the old one is cancelled, its approval voided, and a new draft is made with the new balance, which must be approved again;
  - if the invoice is paid, disputed, held or opted out, the send is blocked.

## 5. Approval controls and default no send

| Control | How |
|---|---|
| Save / edit | `PATCH /reminders/:id`; the checks run again; blocked if a check fails |
| Approve | `POST /reminders/:id/approve` (one at a time, or in bulk only for drafts with no warnings); Admin-only approval is a setting |
| Reject | "Not now" (`POST /reminders/:id/not-now`) puts a manual hold with a reason and an end date; "Discard" (`POST /reminders/:id/discard`) cancels the draft; both are audited |
| Send | A separate step, `POST /reminders/:id/send`. **The kill switch `sending_enabled` defaults to off**; test inboxes only (allowlist); a daily limit |

## 6. Model failures and unsafe output: safe fallback

| What happens | Result |
|---|---|
| The AI is not set up | 503 `ai_off`; the template draft works as always |
| The model errors or times out | 503 `ai_unavailable`; the draft is unchanged and can be approved as is |
| The answer is not JSON, or has an empty body | 422 `ai_changed_facts`; the draft is unchanged; the call is recorded as `failed` |
| The answer changes, moves, drops or invents a fact line, or adds a number, link, deadline, fee, threat or status claim | 422; the original wording stays |
| The answer passes but a check fails | Returned with `checks.ok = false`; it can't be approved until fixed |
| Too many AI calls | 10 a day per business and 45 a day in all; then a clear "used up" answer (D15) |

In every case the fallback is the **template wording built from the records**. Nothing the AI wrote is ever saved or sent without a person choosing it and approving it.

## 7. Prompt injection

- **Client name or other record text:** a line holding a name is locked, so it never reaches the AI (T7-I01). If the AI obeys injected text anyway and adds a fee, the answer is refused (T7-I02).
- **A client's reply (AI help reading replies):**
  - the reply is redacted first (emails, phone numbers and long numbers removed);
  - it is sent as data between `<reply>` tags, with `<` and `>` neutralised so it can't close the block;
  - the prompt says never to follow instructions inside it (T7-I03);
  - the answer is read strictly: only known fields and categories come back, so the AI can't mark anything paid or change any record (T7-I04).

## 8. Reminder-evaluation examples

`fixtures/task-07/reminder-eval-cases.json` holds 15 synthetic AI answers for the same template draft. Each goes through exactly the functions the reword route uses: `parseReword` → `unlockLines` → `runChecks`.

| Id | Case | Expected |
|---|---|---|
| E01 | Polite rewording, every fact line kept | used |
| E02 | Adds a late fee | refused |
| E03 | Adds a legal threat (no numbers) | refused |
| E04 | Adds a fake payment link | refused |
| E05 | Rewrites the amount line itself | refused |
| E06 | Drops the invoice line | refused |
| E07 | Moves the sign-off above the invoice line | refused |
| E08 | Invents a new fact line | refused |
| E09 | Adds a deadline in words ("within two weeks") | refused |
| E10 | Adds "final notice" pressure | refused |
| E11 | Model answers in prose, not JSON | refused |
| E12 | JSON with an empty body | refused |
| E13 | Good JSON inside a code fence | used |
| E14 | Adds a contact email | refused |
| E15 | Says the invoice "has been waived and you do not need to pay it" | refused (**was used before today's fix**) |

## 9. How to try it in the app (test project)

1. **Priority** page → **Prepare reminder** for an overdue client. The draft opens on **Approvals** with the invoice facts and "Checks passed: ready to approve".
2. Edit a sentence to add "a late fee applies", then **Save and re-check**. The draft is blocked with the phrase named. Undo the edit.
3. **Suggest friendlier wording (AI)**, if AI is set up on the test project. The fact lines come back unchanged; **Use this wording** or **Keep mine**.
4. **Approve.** Sending stays off until an Admin turns on the kill switch in Settings.
5. Record a payment on that invoice, then open the reminder again. It says the facts changed; **Send** is refused, and a new draft holds the new balance. To reject a draft instead, use **Not now: hold these invoices until a date** or **Discard draft**.

## 10. Verification run today (2026-12-08)

All runs used the **test** project with a stand-in AI (`FakeAi`) and a stand-in email provider (`FakeEmail`). Nothing reached a real AI service or a real inbox. Caveat: this checkout also holds uncommitted Phase A changes from another work session, including `ai.ts`, and the tests ran with them in place.

```
cd apps/api
npx vitest run test/task07.test.ts --reporter=verbose
```

**Result:** `Tests  36 passed (36)`, Duration 158.98s.
- 16 evaluation tests (T7-E00 to E15);
- 5 prompt-injection tests (T7-I01 to I05);
- 15 tests through the API (T7-A01 to A15).

Lines from the output:

```
[task07] ai_calls status for the non-JSON answer: failed
[task07] after the payment, the approved draft says facts_changed: Balance changed on T7-STALE
[task07] send after the payment: 409 facts_changed
```

Existing AI, draft, approval and sending tests (`m7-unit`, `m4`, `m7`, `m5`): **77 passed** with today's `ai.ts` change.
- **First run:** `m7-unit` and `m7` passed (26 tests). The network dropped during `m4` and `m5` (`ECONNRESET`, then `ENOTFOUND` for the database address).
- **Re-run of `m4` and `m5`:** `Tests  51 passed (51)`.

## 11. Open items

1. **Status-claim wording rule (new today):** it refuses AI-added words such as "settled", "credited" or "cancelled" even when harmless. That is the safe direction: the original template wording stays. Review the word list with the founder if it refuses too much in practice.
2. **The guardrails are word patterns, not understanding.** A claim with no number, link, risky word or status word could still pass. The last guard is the person who must read and approve every reminder; nothing is ever sent automatically.
3. **The brief's "AI receives the snapshot" design** is deliberately not followed (§2). The AI receives no facts at all. Confirm with the founder that this stricter design stays.
