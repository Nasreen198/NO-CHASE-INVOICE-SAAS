# D82 decision review: sending NoChase-made invoices to Xero

**For:** Razeen Shaheed. **Prepared:** 2026-12-15 by the developer session for Nasreen.
**Full plan:** `milestone.md` in this folder. **Register entry:** `decisions.md` D82.

## Already approved (Razeen, relayed by Nasreen in chat, 2026-12-15)
- **#1:** invoices made in NoChase may be created in Xero. This replaces D79 #7 ("not pushed").
- **#2:** besides Xero's Demo Company, push may run on Nasreen's own Xero test organisation "Nochase", which holds only made-up data, including from the live site. A customer's real books still need a separate yes.

## The details: confirmed as recommended (Nasreen, 2026-12-15)
Nasreen reported that Razeen approved "the details too". The details below were written afterwards, and Nasreen confirmed on 2026-12-15 that they're as recommended ("Yes, as recommended").

| # | Question | Recommended | What it means in practice |
|---|---|---|---|
| 3 | Who sends | **A person approves every invoice; nothing automatic.** Admin or Accounts team prepares, an Admin approves | Same as payments today |
| 4 | Status in Xero | **Draft** | The accountant approves it in Xero, so NoChase never posts revenue to the books by itself. Payments on it can be pushed once it's approved there |
| 5 | Which invoices | **Issued NoChase-made invoices only**, old ones too | Never NoChase drafts, voided, imported or synced invoices |
| 6 | Master after sending | **Xero** | Changes and voids happen in Xero and come back to NoChase |
| 7 | Number | **Keep NoChase's number** (e.g. NC-1006) | If Xero already has that number, it stops and a person decides |
| 8 | Client | Use the linked Xero contact, or the **one contact with the same name**, or **create it** (named in the approval) | Several contacts with the name: stops, a person picks |
| 9 | Account and tax | An Admin picks **one sales account** and matches each NoChase tax rate to a Xero tax rate | An unmatched rate stops the invoice with the reason |
| 10 | Totals | After sending, compare Xero's total with NoChase's | If Xero's rounding gives a different cent, it shows "total differs" before the accountant approves |
| 11 | Currency | **Only currencies the Xero organisation has** | Otherwise it stops with the reason |
| 12 | Voids and deletes | **Not sent from NoChase**; done in Xero | Like payment reversals today |
| 13 | Switches | The server switch plus **a separate business switch "Send invoices to Xero"**, off by default | Payments and invoices are switched on separately |
| 14 | Access in Xero | Add invoice and contact write access to the **existing push connection** | The Admin signs in to Xero once more |
| 15 | No duplicates | **Look up the invoice number in Xero** before every send and retry, plus Xero's idempotency key | The PO number stays in Xero's Reference, as on the PDF |

## What this allows and doesn't
- **Allows:** building it switched off, testing on the Demo Company, the audit, then the live site on the "Nochase" organisation.
- **Doesn't allow:** customers' real books, automatic sending, or sending voids and edits from NoChase.

## Risks accepted
- **A one-cent rounding difference** between NoChase and Xero. Shown, and fixed in the draft by the accountant.
- **A wrong contact picked by name** when two companies share a name. The approval shows the contact's email and address in Xero.
- **One tax rate per invoice,** as in NoChase today. Mixed tax lines wait for a later release.
