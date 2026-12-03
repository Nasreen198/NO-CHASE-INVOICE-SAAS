# UI redesign Phase B: report (2026-12-04)

Branch `claude/ui-redesign-phase-b`, cut from PR #4 (`claude/ui-redesign-2-9b1cc6`). The audit before the work is in
`audit.md` next to this file. The reference image was inspiration only: colours stay midnight + gold (D56), and
"To do today" and "Who to remind next" keep their names (D75/D76). Synthetic data only; nothing deployed, no migrations,
nothing merged.

## 1. What changed

**Title bar (every page)**
- **Ctrl+K / ⌘K search** over invoices (`GET /invoices?q=`) and clients (`GET /clients/overview?q=`), plus "go to"
  pages (and New invoice / the imports for people who can use them).
  - It waits 250 ms after typing. Only the newest answer is shown, and older results are cleared as you type, so
    Enter never opens something for older words.
  - Arrow keys, Enter and Esc work. It has dialog and combobox semantics, and focus goes back where it was.
- **Bell:** what waits for a person, each line linking to where it is dealt with.
  - To do today (`/needs-you-today`, without plain "ready to chase", which is Who to remind next as in D76);
  - approvals waiting (`/reminders`, drafts and blocked ones);
  - new client emails (`/mail/new`, Admins and the Accounts team only).
  It loads with the page, on refresh and when opened; there's no timer.
- **Create menu:** New invoice, plus a menu with Import invoices (CSV) and Import payments (CSV). These are the
  existing actions only, for Admins and the Accounts team.
- **Phones:** the page name has its own line and the tools sit under it. The bell panel is full width under the
  title bar.

**Dashboard**
- A **6 months** period (`range=180d`; 180 days plus the 180 before = 360 ≤ the 365-day limit). API and test in
  `routes-dash.ts` / `dash.test.ts`.
- An icon on each key figure. Sparklines stay where there is real daily data (Collected); no figure has a made-up
  trend.
- The period buttons are inside the Cash in card too. They are the same setting as the page's buttons, so both always
  agree and every time-based figure changes. On phones the buttons are an even five-column row.

**Invoices list**
- Due from / due to filters and a sort order: due date (either way), balance (highest first, within each currency),
  client, invoice number.
- Both work on the rows loaded, up to 500 (the API page limit). The page says so when not every invoice is loaded.
  No API change.

**Invoice form**
- Four numbered groups: 1. Client, 2. Invoice details (number, currency, dates, PO), 3. Items, 4. Tax, totals and
  notes.
- Helper text: **Items** are the rows on this invoice; each picks a **service**, which is something you sell from
  your list, or Other. Changing an item never changes your services. There is no data-model change.
- The columns are **Quantity / Price each / Amount**. "Due on <date>" shows when you use payment terms.
- From 1280 px, a **live preview** sits beside the form (business, number, client, dates, PO, items, subtotal, tax,
  total, notes), with a **"Before you save"** checklist. A field with a wrong value is marked invalid. The "Check
  item 1" warning only appears once something is typed.
- Save as draft and issuing are unchanged: you issue from the invoice page.
- **Fill from an email or a description (AI)** is an optional, folded box at the top of a new invoice, using
  `POST /ai/invoice-draft`:
  - It fills editable fields only. A client name that matches an existing client picks that client; otherwise the
    new-client fields are filled. A `+` number goes back into the country list and the number box.
  - The fields in `needs_confirmation` are outlined in gold until you change them, and listed in words. Dropped
    values (`warnings`) are listed.
  - It never saves or issues.
  - When AI is off (`{ available: false }`), or the route isn't there yet, it says **"AI isn't set up yet"**. 429 and
    503 show the server's message.

**Priority, an action centre**
- For each client: rank, who, the money to chase (per currency, never added across currencies), **Why** (the
  ranking reason), **Before** (last reminder, last reply and open tasks, from `/clients/overview`), **Next** (prepare
  a reminder or review the waiting draft) and the invoices with days late.
- New section **"Overdue, not ready to chase"**: overdue invoices on hold or held back by a rule, each with *why not
  now* and *next*.

**Approvals (draft review)**
- A **Next** line for every state (draft, blocked, approved, waiting, failed, sent, cancelled).
- **Before this:** the client's earlier reminders and replies, from `/clients/:id`, with a link to the client page.
- Approval is unchanged and never skipped. The draft stays editable as before.

**Clients**
- The client page has five figures at the top: open invoices (and the oldest days late), invoiced, paid or credited
  (invoiced minus still owed, per currency), the last reminder, and the latest promise or request for more time.

**Replies**
- Category filter chips with counts, in three groups: About paying, Chasing stops, Needs an answer.
- The rule is stated on the page: **a message never marks an invoice paid**. "Says they paid" puts the invoice on hold;
  it's paid only when a payment is recorded or imported.

**Settings → Integrations**
- One card per integration, in a two-column grid, with a line saying the mailbox and accounting connections only read.
- Status, Sync now, the last sync, results, problems and history were already on the cards and are unchanged.

**Onboarding**
- An optional **Contact number** (country code plus number, the same rule as Settings). It's sent as `phone_e164`
  only when one is typed.

**Not built (later phase):** "Ask NoChase anything" / AI Copilot.

## 2. Files

| Area | Files |
|---|---|
| Title bar | `apps/web/src/components/HeaderTools.tsx` (new), `HeaderTools.test.tsx` (new), `AppShell.tsx`, `index.css` |
| Dashboard | `apps/web/src/pages/Dashboard.tsx`, `apps/api/src/routes-dash.ts`, `apps/api/test/dash.test.ts` |
| Invoices | `apps/web/src/pages/Invoices.tsx`, `InvoiceForm.tsx`, `apps/web/src/components/AiInvoiceDraft.tsx` (new) |
| Pages | `Priority.tsx`, `Drafts.tsx`, `Clients.tsx`, `Replies.tsx`, `Settings.tsx`, `Onboarding.tsx` |
| Tests | `apps/web/src/pages/a11y.test.tsx` (new Phase B checks; see 4) |
| Docs | `docs/implementation/ui-redesign/audit.md`, this report |

No `package.json`, lockfile, migration, `_headers` or other API file changed. No new external origin (CSP).

## 3. Implemented, tested, verified

| Item | Implemented | Automated test | Verified in a real browser (Edge, TEST project) |
|---|---|---|---|
| Ctrl+K search | yes | yes (keys, results, Enter opens the client, Esc, axe) | yes: Ctrl+K, "harbor" shows 2 invoices + 1 client, Enter opens, 375–1440 px |
| Bell | yes | yes (counts only real items, links, axe) | yes, phone panel full width |
| Create menu | yes | yes (3 items, links, axe) | yes |
| 6-month period | yes | API test (totals 50000 / previous 2500) | yes: every period button requests `range=` on both endpoints |
| Cash in period buttons | yes | via the browser check | yes: the card's 7 days sets the page's buttons too |
| Invoice sort and date filters | yes | yes (orders, from/to, clear, axe) | screenshots |
| Invoice form groups, preview, checklist | yes | yes (preview shows the total, Services/Items text, axe) | screenshots at 1440 (preview) and below (no preview) |
| AI invoice box | yes | yes (fills, outlines, clears on change, no POST /invoices, "AI isn't set up yet", axe) | box and "not set up" only: the backend route isn't on this branch's API |
| Priority action centre | yes | yes (Why, held section, axe) | screenshots |
| Draft review Next and Before this | yes | covered by the existing review check (axe) | screenshots |
| Client figures | yes | yes (figures, axe) | screenshots |
| Replies chips and rule | yes | yes (filter, aria-pressed, axe) | the rule in screenshots; the seed has no replies, so the chips were checked in tests only |
| Integration cards | yes | existing Settings checks (axe) | screenshots |
| Onboarding contact number | yes | yes (`phone_e164` sent when typed, left out when empty) | not in a browser: the seeded user already has a business |

## 4. Test results

| Check | Result |
|---|---|
| `npx vitest run` (apps/web) | **48/48** (8 files). New: 4 title-bar tools, invoices sort/filter, Phase B pages, onboarding number, AI box |
| `npx tsc --noEmit` (apps/web) | clean |
| `npx vite build` (apps/web) | built (the chunk-size warning was there before) |
| `npx vitest run test/dash.test.ts` (apps/api, TEST project) | **9/9**, including the 6-month period |
| `node scripts/prepare-edge.mjs` then `deno check index.ts` | clean |
| Screenshots: 375, 768, 1100 and 1440 px, dark and light, every page plus invoice, client and draft detail, and the title-bar tools (Edge) | no sideways scrolling, no console errors (16 pages × 4 widths × 2 themes, plus the detail pages, the title-bar tools and the date range) |

Test wording changed in `a11y.test.tsx`:
- the item labels are now "Item 1: Quantity" and "Item 1: Price each" (were "Qty" and "Unit price");
- the form total is shown twice (the totals box and the preview).

Two checks now unmount their page so the next one doesn't find two copies.

## 5. Bugs found and fixed during the work

- **Title bar at 768 px:** 32 px sideways scroll, and the page name was squeezed out. The search is now an icon below
  1024 px.
- **Bell on phones:** the panel ran off the left edge. It now hangs full width from the title bar.
- **Search:** results for older words stayed on screen while new ones loaded, so Enter could open "New invoice".
  Results now follow the words at once.
- **Search hint at 1100 px:** "Ctrl K" wrapped onto two lines.
- **Dashboard on phones:**
  - the five period buttons were 56 px too wide;
  - key-figure titles beside their icons broke into one-word lines. The icon now sits above the title on phones.
- **Invoice form:** "Check item 1" showed before anything was typed.
- **Integrations:** the first wording said every connection only reads, which isn't true for WhatsApp.

## 6. Risks

- **Merge order for the AI box and the onboarding number.** Both need the backend branch `ai-invoice-draft`
  (`POST /ai/invoice-draft`, `phone_e164` on `POST /businesses`, and migration `20261205000200`). They were built
  against that branch's README (commit 6533ede).
  - Until it is merged, the AI box says "AI isn't set up yet".
  - Until then, typing an onboarding number is refused by the current `POST /businesses`, which rejects unknown
    fields. Leaving the number empty works as before.
  - Merge the backend branch first, or together with this one.
- **Client-side sort and date filters** only see the loaded rows (at most 500). The page says so.
- **Extra reads:**
  - Priority reads `/clients/overview?limit=500` and `/invoices?status=open&limit=500`;
  - the draft review reads `/clients/:id`;
  - the bell reads three lists.
  A business with more than 500 clients sees "–" for the history of the others.
- **"Paid or credited"** on the client page is worked out (invoiced minus still owed). It isn't a list of payments.

## 7. Next steps

1. **Payment history on the client page:** needs a read endpoint (for example `GET /clients/:id/payments`). This is
   an API change outside my files, so it's for the coordinator.
2. **Server-side sort and due-date filters** on `GET /invoices`, so the list isn't limited to 500 loaded rows.
3. Merge `ai-invoice-draft`, then check the AI box with a real OpenRouter key on the TEST project (suggestions,
   outlines, 429 and 503).
4. Later phase: "Ask NoChase anything" / AI Copilot.
