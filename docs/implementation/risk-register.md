# Risk Register (risk-register.md)

Starts from PRD v2.1 §14 and adds the planning-audit findings (2026-11-22). Levels: Critical / High / Medium / Low.

| ID | Risk | Type | Impact | Likelihood | Mitigation | Owner | Milestone | Status |
|---|---|---|---|---|---|---|---|---|
| R-01 | Views expose other tenants' rows (RLS bypass) | Security | Critical | High if not handled | security_invoker views; tests through every view | Developer | M1 | Open |
| R-02 | Reminder sent after payment / dispute / opt-out | Product safety | High | Medium | Final re-check; freshness rule; hard stops; tests AC-04/05/10 | Developer | M5 | Open |
| R-03 | Incorrect balance (partial, credit, reversal, currency) | Data integrity | High | Low | Integer maths; Dinero.js; fixtures; JPY/KWD tests | Developer | M2 | Open |
| R-04 | Duplicate sends (double click, job rerun, retry) | Integrity | High | Medium | Idempotency keys; unique constraint on deliveries; job keys | Developer | M5–M6 | Open |
| R-05 | AI invents facts or unsafe wording | Product safety | High | Medium | Facts snapshot; fact + policy check; templates default; P1 only | Developer | M7 | Open |
| R-06 | Resend recipient restriction | Integration | High | Certain | D10: account inbox + simulation addresses | You | M5 | Open |
| R-07 | WhatsApp sandbox can't use templates | Integration | High | Certain | WhatsApp on hold (CHG-11) | You | — | Closed (on hold) |
| R-08 | Reply capture contradiction | Product | High | Certain | D12 / CHG-02 | You | M6 | Open |
| R-09 | Architecture / data-model drift | Execution | High | High | D13, CHG-01, CHG-04 before M1 | You | M1 | Open |
| R-10 | Market decision (India vs worldwide) | Product / legal | High | — | Decided: worldwide (C9, 2026-11-22); legal review per launch region | You | M1 | Closed |
| R-11 | Render sleep: cold starts, interrupted or late jobs | Platform | Medium | High | Warm-up, small idempotent jobs, button, loading states | Developer | M1, M6 | Open |
| R-12 | Supabase pause, no backups | Platform | Low | Medium | Demo checklist; manual dump | You | M7 | Open |
| R-13 | Shared AI quota exhausted | Free tier | Medium | Medium | D15 caps; fallbacks | Developer | M7 | Open |
| R-14 | Supabase Auth email limited to team members | Platform | Medium | Certain | D14 dashboard users | You | M1 | Open |
| R-15 | Legal questions unresolved in each launch region (data protection, late-payment wording, retention) | Legal | Medium | — | Synthetic data; no fee/interest text; no compliance claims | Razeen | All | Open |
| R-16 | 7-day timeline, one developer | Execution | High | High | P0 first; M7 optional; Green Gates | You | All | Open |
| R-17 | Developer confirmation mistaken for founder approval | Governance | Medium | Medium | "Decided by" recorded on every decision | Developer | All | Open |
| R-18 | Webhook spoofing (Twilio, Resend events) | Security | High | Low | Signature verification; schema checks; idempotent handlers | Developer | M5, M7 | Open |
| R-19 | Wrong recipient | Product safety | High | Low | F9 checks; hash includes recipient; allowlist | Developer | M4–M5 | Open |
| R-20 | Google Fonts sees visitors' IP addresses (EU privacy) | Privacy | Low | Certain | Accepted for the demo (D20); revisit before a pilot with real users | You | M7 | Accepted |
| R-21 | A payment recorded twice in the books (retry after Xero's 6-minute idempotency window, a repeated job, or the same payment typed into Xero by hand) | Data integrity | High | Medium | One push row per payment; one send at a time; `Idempotency-Key`; `NoChase P-<code>` marker looked up before any new key; same-amount check; tests M12-T02/T05/T10/T11 | Developer | M12 (plan) | Open (not built) |
| R-22 | NoChase writes to a real organisation's books | Safety | Critical | Low | D79 needs Razeen; manual approval per item; two switches off by default; Xero Demo Company only; separate write-enabled auth config | You / Razeen | M12 (plan) | Open (not built) |
| R-23 | Composio's proxy route (needed for `Idempotency-Key` and `Retry-After`) changes or isn't on our plan; the older route is marked legacy | Integration | Medium | Medium | Prove it with a read-only GET first; fallback: `XERO_CREATE_PAYMENT` with the marker look-up before every retry | Developer | M12 (plan) | Open |
| R-24 | Xero's daily limit on a free app plan (1,000 calls per tenant, not 5,000) | Integration | Medium | Low | About 4–12 calls per pull and 3 per push; cap of 100 pushes a day per business; `Retry-After` honoured | You | M11, M12 | Open |
| *(Renumbered 2026-12-16 at the merge with `main`: the WhatsApp risks were R-21 to R-25 on the M13 branch and are now R-25 to R-29, because `main` already uses R-21 to R-24 for the Xero push.)* | | | | | | | | |
| R-25 | Meta locks or restricts the WhatsApp Business account on day one, with no reason given (seen: error 131031, 2026-12-10) | Integration | High | Medium | Settings shows Meta's error; WhatsApp is optional and email is the fallback; no automatic retry; the Meta unlock request is Nasreen's | Nasreen | M13 | Open |
| R-26 | Meta does not approve the reminder template, or approves different wording | Integration | Medium | Medium | Only clients who wrote in the last 24 hours can be reached; the template wording is fixed in one place and submitted as written | Developer | M13 | Open |
| R-27 | Our fixed replies are sent without per-message approval (an exception to PRD rule 2) | Product safety | Medium | Certain | D82 for Razeen; fixed wording only; kill switch, allowlist, window and the one daily limit apply; **no off-switch exists yet** (V13-01; corrected 2026-12-15, this row first said it could be switched off). **Approved by Razeen 2026-12-16 (D82, relayed), on condition that a per-business off-switch is built: built 2026-12-16 (Settings, Sending); default **off** since D87 (2026-12-16)** | Nasreen | M13 | Mitigated |
| R-28 | WhatsApp has no duplicate protection (no idempotency key), so a lost answer could mean a double message | Product safety | Medium | Low | Delivery row before the call; an unclear outcome is never retried; a person checks the phone | Developer | M13 | Mitigated |
| R-29 | A client's WhatsApp reply is mistaken for a confirmed promise, hold or payment | Product safety | High | Low | Replies are proposals; approval runs the existing rules; no reply marks an invoice paid (tested) | Developer | M13 | Mitigated |
| R-30 | An invoice created twice in Xero, or for the wrong client | Data integrity | High | Low | One live row per invoice; key saved before the call; number looked up before every new send; the Admin sees the contact; a contact not seen is never used; tests M14-T07 to T10 | Developer | M14 | Mitigated; M14-L01 created one invoice and one payment, once each (2026-12-16). (R-25 to R-29 are used on `milestone-13-whatsapp`.) |
| R-31 | An invoice in Xero can't be voided or unlinked in NoChase after Xero is disconnected or changed (V14-08) | Operations | Medium | Low | Documented; an Admin "unlink" action is proposed | Razeen | M14 | Open |
| R-32 | TEST and the live site use one Xero app and one Xero user: revoking a sign-in on one can end the other's (V14-26) | Integration | Medium | Medium | Replaced sign-ins are no longer revoked; Disconnect still is; a separate Xero app for the live site is proposed | Nasreen | M14 | Open |
