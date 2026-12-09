# New invoice page: report (2026-12-09)

These changes refine the existing two-column form and live preview without rebuilding the page. The colours stay midnight blue and gold (Nasreen's choice; the brief said teal). There are no API, database or calculation changes, and nothing is sent from this page.

| Area | Change | Where |
|---|---|---|
| Client | Existing / New client is a two-way switch. The existing client box is now **searchable** by name or email: arrow keys move, Enter picks, Esc closes. Picking a client shows their **saved details** from the client record (contact, email, contact number, address), with a link to edit them on the client page. | `components/ClientPicker.tsx`, `GET /clients`, `GET /clients/:id` |
| Required / optional | Required fields show a red *. Optional ones say "(optional)". The note at the top explains the *. | `Field` in `components/ui.tsx` (new `need` and `error` props) |
| AI | "Fill from an email" is renamed **Create with AI**. You paste an email or describe the work, then **Suggest invoice details** fills the form for review. Each "please confirm" field is a button that jumps to it. Saving an AI-filled invoice needs the tick "I've checked the details NoChase suggested." Nothing is saved or issued from the AI box. | `components/AiInvoiceDraft.tsx`, `POST /ai/invoice-draft` (unchanged) |
| Items & services | The section is renamed **Items & services**. Each line is one box, **"Select an item or enter a description"**: it suggests your services and the common ones, and you can type any product or service. Columns are Quantity, Unit price and Amount, with "2 × $1,500.00" under the amount. **+ Add line item** adds a row and puts the cursor in it. Remove takes the row out (not the last one). Rows keep stable keys, so removing a middle row doesn't mix up values. | `pages/InvoiceForm.tsx` |
| Preview | Sticky beside the form from 1280 px, and easier to read: the invoice number, Bill to with the email, quantity × price under each line, and Total due. Below 1280 px it's a **Preview invoice** panel you open, with the total in its header. | `pages/InvoiceForm.tsx` |
| Validation | Inline messages appear under a field once you leave it, and under every field after you try to save. They cover client fields, the invoice number, the issue date, terms (0–365 days), the due date (not before the issue date), quantity (above 0, up to 3 decimals), unit price (the currency's decimals) and the tax rate (0–100, up to 2 decimals). **Before you save** lists what's open; each item is a **Fix** button that jumps to the field. Save goes to the first problem and says how many are left. The rules are the same as the API's (`lib/invoiceMath.ts`). | `pages/InvoiceForm.tsx` |
| Buttons | **Save invoice draft** is the main button and **Cancel** the second, in a bar that stays at the bottom of the screen. There is no send or reminder step. | |
| Unsaved changes | Once you've typed something, Cancel, any link in NoChase, and closing or reloading the tab ask first. The browser's back button isn't covered: the app uses BrowserRouter, which can't block it. | `pages/InvoiceForm.tsx` |
| Contact number | "Used for WhatsApp later" is gone. It now says "Kept with the client's contact details." | |
| Page title | The page title reads "New invoice" (it said "Invoices"); the edit page says "Edit draft invoice". | `components/AppShell.tsx` |

**Needs a decision:** the contact number stays **required** for a new client. The API requires it (D72, `new_client.phone`), so making it optional would need a backend change and a product decision.

**No product list:** NoChase has a list of services, not products. Products are typed into the same box.

## Checks
- Web tests: 66 passed. The invoice form tests were updated, and a new test covers the searchable client list, the saved details, required-field messages and a complete new client saving the draft. The AI test now also checks the jump buttons and the confirm tick.
- The type check and production build pass.
- Microsoft Edge against the TEST project, signed in as a synthetic business:
  - **Full flow:** I searched and picked a client, added two lines and removed one, set tax, saw a bad price's inline message, used Fix, and confirmed save was blocked. Cancel asked before leaving. The draft saved and opened on its invoice page with $3,000 + 10% = $3,300.
  - **Sizes:** 1440, 1100, 768 and 375 px, light and dark: no sideways scrolling and no console errors.
- The runs left two synthetic draft invoices in the TEST project, INV-0001 and INV-0002 for Harbor Logistics.
