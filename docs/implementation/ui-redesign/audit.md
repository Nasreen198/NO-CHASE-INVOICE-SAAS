# UI redesign Phase B: audit before the work (2026-12-04)

Branch `claude/ui-redesign-phase-b`, cut from PR #4 (`claude/ui-redesign-2-9b1cc6`). Reference: a deep navy + gold
dashboard (Nasreen). It is inspiration only: colours stay midnight + gold (D56), and the names "To do today" and "Who to
remind next" stay (D75/D76).

## What exists (after PR #4)

**Title bar**
- The page name, and the greeting on the dashboard.
- A New invoice button and the account menu.
- No search, no notifications.

**Dashboard**
- Five key figures that link to their pages; only Collected has a sparkline, from its daily payments.
- A date range: 7 days, 30 days, 90 days, this month.
- Owed by age, To do today, Who to remind next, Cash in (with expected next 4 weeks), the invoice status donut,
  approvals waiting, insights from real figures, recent activity, and the daily check line.

**Invoices list**
- Server search (`q`) and status filter. The order is fixed (due date) and there are no date filters.
- Cards below 1280 px.

**Invoice form**
- Client, number, currency, dates, PO, items, tax, notes, and a totals box.
- There is no preview. The "Services" and "Items" wording isn't explained.

**Priority**
- A ranked list with the reason and invoice chips.
- What happened before (last reminder, last reply, open tasks) isn't shown, although `/clients/overview` has it.

**Approvals**
- A list, and a review page: client, recipient, invoices, the editable draft, checks, approve and send.
- The client's earlier reminders and replies aren't shown, although `/clients/:id` has them.

**Clients**
- A list with owed, late, reminder state and last reply.
- A client page with contacts, invoices, reminders, replies, tasks and emails. Payment history isn't listed.

**Replies**
- The list and the record form. The categories show as pills, with no filter.

**Settings and integrations**
- A side menu of sections.
- Mailbox and accounting cards that show status, last sync, problems and history.

**Onboarding**
- Name, time zone, currency and accounts email. There is no contact number.

**AI**
- The AI wording help on drafts exists (FR-12). AI is off until an OpenRouter key is added.

## Problems

1. There is no quick way to jump to an invoice or client from anywhere.
2. Nothing tells a person, outside the dashboard, that something waits for them.
3. The dashboard can't show longer cash-in trends: the longest period is 90 days.
4. The invoice list can't be sorted or filtered by date.
5. People confuse "Services" (what you sell) with "Items" (rows on this invoice).
6. In Priority and Approvals, what happened before has to be looked up on the client page.
7. Replies can't be filtered by category.

## Changes (frontend; API only in `routes-dash.ts`)

**Title bar**
- **Ctrl+K / ⌘K search** over invoices (`GET /invoices?q=`) and clients (`GET /clients/overview?q=`), plus "go to"
  actions. It is keyboard-first.
- **A bell listing real items:**
  - To do today (`/needs-you-today`);
  - approvals waiting (`/reminders`);
  - new client emails (`/mail/new`, for Admins and the Accounts team).
  Each item links to its page.
- **A Create menu** with the existing actions only: new invoice, import invoices, import payments.

**Dashboard**
- A 6-month period added to the same validated `range` (180 days plus 180 before = 360 ≤ 365 days).
- An icon on each key figure.
- The period buttons are inside the Cash in card too.

**Invoices**
- Due-date filters (from and to) and a sort order: due date, balance, client, number.
- Both run on the loaded rows (up to 500, the API's page limit), and the page says so when not every invoice is
  loaded. No API change.

**Invoice form**
- Grouped sections (client and dates, items, tax and totals, notes).
- Helper text explains Services and Items.
- A live preview of the invoice beside the form on wide screens.

**Priority and Approvals**
- Priority as an action centre: who, which invoices, how much, why, the last reminder and reply, open tasks, what's
  next.
- The draft review gains "Before this": the client's earlier reminders and replies. It never bypasses approval.

**Clients and Replies**
- Clients: summary figures at the top of the client page.
- Replies: category filter chips with counts, and the rule stated plainly: a message never marks an invoice paid.

**Waiting for the backend session**
- The AI invoice box, against `POST /ai/invoice-draft`. It shows "AI isn't set up yet" when AI is off.
- The onboarding contact number: the field name isn't confirmed yet.

## Files
`apps/web/src/components/AppShell.tsx` and a new `HeaderTools.tsx` (search, bell, Create menu); `pages/Dashboard.tsx`,
`Invoices.tsx`, `InvoiceForm.tsx`, `Priority.tsx`, `Drafts.tsx`, `Clients.tsx`, `Replies.tsx`; `apps/api/src/routes-dash.ts`
and `test/dash.test.ts` (the 180d range).

## Risks

- **Load:** search and the bell add a few small reads.
  - Search waits 250 ms after typing and drops stale answers.
  - The bell loads when the page opens and on refresh, not on a timer.
- **Client-side sorting** only sees the loaded rows (at most 500). This is stated on the page; server-side sorting is
  a later API change.
- **Viewers:** they don't see client emails in the bell (`/mail/new` refuses them) or the Create menu.
- **Not building now:** "Ask NoChase anything" / AI Copilot is a later phase.
