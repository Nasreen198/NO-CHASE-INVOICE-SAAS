# Milestone 7: AI, WhatsApp, Clients page, hardening and demo (milestone.md)

- **Status:** Planned 2026-11-27. Starts after the M6 gate (🟡, passed) and once **D50 (WhatsApp provider)** is chosen.
- **Branch:** `milestone-07-ai-whatsapp-clients`.
- **Scope change (CHG-18, D51, D52, Nasreen 2026-11-27):**
  - WhatsApp is back.
  - A Clients page is added.
  - Both are built together with the original M7 work, in **one milestone with three parts (A, B, C)**, with one audit and one Green Gate at the end.
- **Part B (WhatsApp) deferred (Nasreen, 2026-11-27):** "build everything except for WhatsApp for now". The Kapso sandbox (D50) needs Razeen's OK and a free-credit check; a free "click to chat" button (no account, sent from the person's own WhatsApp) was offered as an alternative. M7 now builds **A and C**; B gets its own step later.
- **Free only:** no paid plan, paid number or paid AI. Going live with real clients would need a real WhatsApp number and Meta's per-message fees. That is a later decision, not part of M7.

## Goal
- **A. AI and hardening:** AI suggests what a pasted or WhatsApp reply means and offers friendlier reminder wording. A person always confirms, and per-business caps apply. Then the end-to-end browser tests, the demo checklist and a manual backup.
- **B. WhatsApp:** reminders go out by WhatsApp to clients who agreed, with the same approval and final re-check as email. Client replies and delivery status come back into NoChase by themselves.
- **C. Clients page:** one list of all clients, and one page per client with everything about them.

## Requirements
| Part | Requirements |
|---|---|
| A | FR-17 (AI suggestion), FR-12 (AI wording), FR-23 (AI cap, D15), REQ-SEC-002, NFR-BACKUP; M6-T12 (end-to-end browser test, carried over) |
| B | FR-16 (WhatsApp part), FR-27 (WhatsApp part), PRD §9.7, REQ-SEC-002 (webhook signatures), AT-SND-04/05 |
| C | D51 (Clients page); FR-21 (views); FR-18 (contact opt-out shown and kept) |

## Dependencies
- **M6 gate:** passed (🟡).
- **D50:** WhatsApp provider chosen. Recommended: Meta's WhatsApp Cloud API test number (free).
- **D15:** approved (AI cap: 10 per business per day, global stop at 45).
- **Acceptance criteria:** the ones below must be approved before work starts.
- **Assets (Nasreen creates them; agents never create accounts):**
  - AS-09 (new): Meta developer account and app, test number and verified tester phones;
  - AS-10: OpenRouter key and free model;
  - AS-11: demo notice text.

## Scope
### A. AI and hardening (original M7)
- **In:**
  - Contact details are removed from a pasted or WhatsApp reply before it goes to the AI: emails and phone and other long numbers (bank, card, account numbers).
  - The AI suggests the reply's category and the sentence it is based on, with a fixed JSON format. A person confirms or changes it.
  - AI rewording of a reminder; the fact check runs again on the result.
  - The per-business AI cap.
  - AI down or capped → the manual form still works.
  - End-to-end browser tests (Playwright) for S1–S4 at 1440 and 375 px.
  - Demo checklist; manual database backup.
- **Out:** paid AI. The AI never changes data, approves or sends.

### B. WhatsApp (free test setup)
- **In:**
  - **Contacts:** a phone number in international format, and a **WhatsApp opt-in** recorded with date, who and how. WhatsApp is never used without the opt-in.
  - **Channel per client:** email or WhatsApp, chosen on the draft. Still **one reminder per client per cycle across both channels**.
  - **Sending through the same steps as email:**
    - approval bound to the content, then the final re-check (hard stops, payments up to date, minimum gap);
    - kill switch, allowlist (`WHATSAPP_ALLOWLIST`: only the verified tester phones), daily limit, idempotency.
  - **The 24-hour window:**
    - Inside it (the client wrote in the last 24 hours), the reminder goes as normal text.
    - Outside it, a template is needed. If the test account has no approved template, the send is **refused with a clear reason** ("WhatsApp needs the client to have written in the last 24 hours"), with no retry loop.
  - **Incoming messages (Meta webhook to the Edge Function, signature checked before anything is read):**
    - each message is matched to the contact by phone number;
    - it appears on the **Replies** page as "new, not yet recorded", and on the client and invoice pages;
    - a person picks the meaning, with the AI suggestion from part A;
    - **STOP** opts the contact out of WhatsApp.
  - **Delivery status** (sent, delivered, read, failed) updates the delivery.
  - **Answering from NoChase:** a person can type an answer to the client inside the 24-hour window. It is the person's own message, kill switch and allowlist apply, and it is audited.
  - A **demo notice** on WhatsApp screens: "Test number, verified test phones only".
- **Out:**
  - a real WhatsApp number;
  - paid templates or messages;
  - marketing messages;
  - group chats;
  - media (only text in and out; any other message is shown as "message type not supported").

### C. Clients page (D51)
- **In:**
  - **List:** search; what each client owes in each currency (never added together); open invoices; days late; last reminder (and channel); last reply; flags (opted out, WhatsApp on, task waiting).
  - **One page per client:**
    - contacts (email, phone, WhatsApp opt-in and opt-out, billing contact);
    - invoices with status;
    - reminders sent by either channel;
    - replies, including incoming WhatsApp;
    - open tasks;
    - actions: record a reply, prepare a reminder, Open in Gmail, open the WhatsApp chat;
    - a link to this client's audit log.
  - The menu item "Clients" stops showing "Soon".
- **Out:** editing a client's name or merging clients. That stays with imports.

## Implementation tasks
| Area | Work |
|---|---|
| Database (new migrations) | **contacts:** phone, WhatsApp opt-in (when, by whom, how), WhatsApp opt-out. **deliveries:** channel. **whatsapp_messages:** incoming and outgoing text, linked to the contact and reply, with RLS. **ai_calls:** counts for the cap. **Hard-stop and one-per-cycle rules:** cover both channels |
| Backend | `WhatsAppProvider` (Meta Cloud API) plus a fake for tests. GET and POST `/webhooks/whatsapp`: verify handshake, signature check, messages and status. PATCH `/contacts/:id/whatsapp` (opt-in, opt-out). Send by channel. POST `/whatsapp/reply` (answer within 24 h). POST `/responses/suggest` (AI). AI wording. GET `/clients` (list) and `/clients/:id` |
| Frontend | Contact phone and WhatsApp opt-in. Channel on drafts and approval. "New WhatsApp replies" on Replies, with the AI suggestion. Answer box. Clients list and client page. Demo notice |
| Integrations | Meta WhatsApp Cloud API (test number), OpenRouter (free model) |
| Security | Webhook signature (app secret) checked before reading. The verify token is never logged. Tokens live in Supabase secrets, typed by Nasreen. Incoming text is data, never instructions (AI prompt injection). Phone allowlist in the demo |

## Acceptance criteria (to approve before work starts)
| # | Part | Criterion |
|---|---|---|
| 1 | B | WhatsApp to a contact **without opt-in** is refused (AT-SND-04) |
| 2 | B | Email and WhatsApp for the same client in the same cycle: the second is refused (AT-SND-05) |
| 3 | B | Every hard stop (dispute, opt-out, "client says paid", payments out of date, minimum gap) blocks WhatsApp exactly as it blocks email |
| 4 | B | Outside the 24-hour window with no approved template: a clear refusal, nothing sent, no retry loop |
| 5 | B | A phone not on the allowlist (demo) never receives anything; the kill switch off means nothing is sent |
| 6 | B | A webhook with a wrong or missing signature is refused, and nothing is stored |
| 7 | B | An incoming message from a known contact appears in Replies within a minute; one from an unknown number is stored as "unknown sender" with no client data shown |
| 8 | B | "STOP" opts the contact out of WhatsApp; no WhatsApp reminder can be approved or sent to them afterwards |
| 9 | B | One approval gives one WhatsApp message, even with retries or duplicate webhooks (idempotency) |
| 10 | A | Text sent to the AI contains no email or long number; the AI never changes data until a person confirms |
| 11 | A | AI cap reached or AI down: the manual reply form works the same |
| 12 | C | Clients list and client page show amounts per currency (never added), match the invoice data, and respect roles and tenants (a foreign client id gives 404) |
| 13 | All | Full regression green; the end-to-end browser test S1–S4 passes at 1440 and 375 px; demo checklist complete |

## Free setup (what costs nothing)
| Item | Free how |
|---|---|
| WhatsApp (D50, recommended) | Meta Cloud API **test number**: free, no payment method, up to 5 verified tester phones |
| AI | OpenRouter free models (D15 caps) |
| Hosting, database, email | Unchanged: Supabase free, Cloudflare Pages free, Resend free |

**Not free (later, needs a decision):** a real WhatsApp number for real clients, and Meta's per-message fees. Since 1 October 2026, Meta charges template messages even inside the 24-hour window. Each number gets 1,000 free normal (service) messages a month; after that, service messages are charged too.

## Risks
R-05, R-07 (WhatsApp templates: on the free test number, reminders rely on the 24-hour window), R-13, R-18, and these new ones:
- **R-19:** the test number is limited to 5 verified phones.
- **R-20:** Meta can change the test-number rules or prices.

See `../risk-register.md`.

## Open questions
- **D50:** provider choice.
- **AS-11:** demo notice text.
- Whether the free test account allows a **custom reminder template**. To be checked during setup; without one, reminders work only inside the 24-hour window.

## Definition of done
Built, tested, verified with evidence, documented, traced, and passed through the Green Gate. No silent changes to approved decisions.
