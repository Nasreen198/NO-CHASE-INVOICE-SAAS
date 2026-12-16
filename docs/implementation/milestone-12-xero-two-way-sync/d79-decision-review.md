# D79 decision review: should NoChase write to Xero?

**For:** Razeen Shaheed (founder approval). **Prepared:** 2026-12-09 by the developer session for Nasreen.
**Full plan:** `milestone.md` in this folder. **Register entry:** `decisions.md` D79.
**Outcome (2026-12-10):** approved by Razeen, as relayed by Nasreen in chat ("approved by razeen"); items 1–14 as recommended.

## The question in one paragraph
Today NoChase only **reads** Xero (D69 #1, decided by Nasreen on 2026-11-30; D78 repeats it). Invoices, clients and payments come in every morning and on "Sync now". Nothing goes back. When a person records a payment in NoChase that Xero doesn't have, the Xero page lists the gap and someone types it into Xero by hand. D79 asks whether NoChase may **send approved payments to Xero**. A person would approve each one, and nothing would be sent automatically. **D69 stays in force until you decide.** If you approve, D69 is marked "replaced by D79 #1" with your name and the date. Nothing is changed silently.

## How to answer
For each item: **Approve**, **Approve with a change** (say which), or **Decline**. If you decline #1 or #2, everything else falls away and NoChase stays read only.

## The 14 items
| # | Question | Recommended | What it means in practice | If you choose otherwise |
|---|---|---|---|---|
| 1 | Replace "read only" with "push approved items" | **Approve** | NoChase can record a payment in Xero. Xero stays the system of record for amounts, dates and clients | Decline: NoChase stays read only and this milestone stops. People keep retyping payments into Xero |
| 2 | Push policy | **A person approves every item; never automatic** | No job, rule or AI ever sends or approves on its own. A wrong push needs a human mistake, and the person is recorded | Automatic push: faster, but one bad import or bug writes to the books with no one checking |
| 3 | Who prepares and who approves | **Admin and Accounts team prepare; only an Admin approves. One Admin may do both** | Small teams aren't blocked | "Two different people": safer, but a one-person business can't push at all |
| 4 | What is pushed first | **Payments only**: those a person recorded in NoChase, on invoices that came from the connected Xero organisation | The smallest useful step. Payments are the cause of today's "Xero doesn't show it yet" gap | Adding credit notes or invoice changes now: more ways to get the books wrong before payments are proven |
| 5 | Reversing a pushed payment | **Not pushed.** NoChase asks a person to delete it in Xero | Deleting in Xero changes the books and may affect a bank reconciliation. That is the bookkeeper's call | Push the delete: quicker, but NoChase would undo entries in the books |
| 6 | Invoice changes (a later release) | **Due date and reference only**, each approved, after payments are proven | Xero allows these even on part-paid invoices. Amounts and lines stay Xero's | Broader edits risk overwriting the accountant's work |
| 7 | Invoices made in NoChase | **Not pushed** | NoChase-made invoices stay in NoChase. NoChase doesn't become an invoicing system of record | Pushing them as Xero drafts: a separate, larger decision |
| 8 | Conflicts | **Xero wins** | If the invoice changed in Xero after the push was prepared, the push stops until someone checks and approves again | "NoChase wins" could overwrite what an accountant just did |
| 9 | Overpayment | **Never** | Xero itself refuses a payment above the amount owing. NoChase checks first and explains | — |
| 10 | Bank account | **One Xero bank account, chosen by an Admin** | Payments land in a predictable account | Choosing per payment: more clicks, more mistakes |
| 11 | Switches | **Two switches, both off by default**: one on the server, one per business | Either switch stops all sending at once. Approved items wait | One switch: less control in an incident |
| 12 | Access level in Xero | **A separate connection with write access, used only when push is switched on** | Businesses that don't push never give NoChase write access. Switching on means signing in to Xero again | One connection with write access for everyone: simpler, but more access than needed |
| 13 | Where it runs | **Xero Demo Company only** until you approve real data | No real books are touched during build and testing | — |
| 14 | Payment reference | **"NoChase P-" plus a short code**, in front of any reference the person typed | Lets NoChase find its own payment again, so a retry can never create a second one. Visible in Xero | Without it, NoChase can't rule out duplicates after Xero's 6-minute retry window |

## What approval does and doesn't allow
- **Allows:** building the payment push on the test project, switched off, and testing it on the Xero Demo Company. Then the usual audit and Green Gate.
- **Doesn't allow:**
  - real organisations' books;
  - switching it on for the demo project before the audit passes;
  - invoice changes (#6) before a separate yes;
  - anything automatic.

## Risks you are accepting (and how they are reduced)
- **A payment recorded twice in Xero.** Reduced by:
  - one push per payment;
  - Xero's retry key;
  - NoChase's own marker, looked up before any retry;
  - checks just before sending;
  - the morning sync flagging any "possible duplicate".

  What remains: someone types the same payment into Xero by hand in the minutes between approval and sending. The morning sync lists it, and a person deletes one.
- **Writing to the wrong books.** Reduced by the Demo Company only (#13), every call naming the organisation, and the two switches.
- **Xero's daily limit:** 1,000 calls per organisation on a free Xero app plan. A push uses about 3 calls; there is a cap of 100 pushes a day.

## Not for you (Nasreen's technical answers)
- the Xero app plan;
- the Composio plan and whether our key may use its raw-request route;
- what access the current Xero connection grants.

These are in `next-steps.md`.
