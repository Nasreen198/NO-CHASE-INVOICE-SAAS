# UI redesign (D77): steps 2–5

Branch `claude/ui-redesign-2-9b1cc6`, on top of step 1 (commit 6f72b97). Colours unchanged: midnight blue and gold (D56).
Dark midnight is the default, light stays selectable (D77). Synthetic data only; nothing deployed, no migrations.

## Step 2: dashboard

The D75/D76 order is kept: five key figures, owed by age, To do today and Who to remind next, cash in, then the new
cards, then the daily check line.

- **Date range:** 7 days, 30 days, 90 days, or this month. The choice is remembered in the browser.
  - It changes: Collected, the cash-in chart, Paid after a reminder, the insights and Recent activity.
  - It doesn't change: money owed, owed by age, invoice status and average days late. These are as of today and
    say so ("As of today" on the money owed card).
  - While a new range loads, the old figures stay on screen, dimmed. Only the newest answer is shown.
- **API (`apps/api/src/routes-dash.ts`):**
  - `GET /dashboard/overview?range=7d|30d|90d|month`. With no range it uses 90d, as before. Any other value gets a
    400 `validation_failed` answer.
  - The answer covers the chosen period plus the period of the same length before it, never more than 365 days.
    `total_minor` is the period's total and `previous_total_minor` is the period before; the same split applies to the
    converted totals. `period` gives the dates.
  - New `GET /dashboard/recent?range=…`, read-only, for any member role. It uses the same `asUser` and row-level
    security pattern, and every query is filtered by the business. For the period it returns:
    - counts of payments, reminders sent, replies and invoices added;
    - paid after a reminder;
    - the latest 8 payments;
    - the latest 8 invoice events (holds, promises, disputes, issue/void, approvals, stopped sends).
  - Timestamps count by the business's own date (its time zone).
- **Key figures link to their pages:**

  | Figure | Opens |
  |---|---|
  | Money owed | open invoices |
  | Collected | paid invoices |
  | Promised this week | replies |
  | Paid after a reminder | approvals |
  | Average days late | priority |

  The Invoices page now reads and keeps `?status=`.
- **Collected** shows "up / down N% vs <previous total> before" when the previous period had money, and a sparkline.
- **Invoice status:** a donut with a tooltip (count and share) on hover or focus. Choosing a status lists its
  invoices with a "See all" link.
- **Approvals waiting:** drafts ready to approve, and blocked drafts with their reason, with Review or Fix links.
- **Insights:** short sentences built only from the figures on the page. A sentence is left out when its figures
  aren't there. There is no generated text. They cover:
  - collected compared with the period before;
  - the share of money owed that is overdue;
  - money more than 60 days late;
  - money expected in the next 4 weeks and how much of it is promised;
  - paid after a reminder;
  - activity counts.
- **Recent activity:** payments, bounced payments and invoice events, newest first, each linked to its invoice. A
  link goes to the audit log.
- **Every card** has a skeleton while loading, an empty state, and an error state with "Try again". Cards keep their
  height while loading.
- The chart dates are HTML text, so they stay readable on phones (fewer dates on phones).

## Step 3: lists and tables

- **Invoices:** cards below 1280 px (two columns from 768 px) and the table from 1280 px. Only one of them is
  rendered at a time (`useMedia`), so ids and links are never doubled. Recording a payment works in both.
- **Priority, Approvals, Clients, Replies, Audit and Ops:** skeleton rows, empty states and hover rows.
  - Ops shows one card per business on phones.
  - In a reminder, the invoices show as cards on phones.
- **Import:** the CSV preview keeps a deliberate sideways scroll inside its own labelled, focusable panel (a file
  preview needs its columns).
- Search, filters, paging and actions are unchanged.

## Step 4: forms, detail pages, Settings, sign-in, onboarding

- **Fields:** one style (`fieldClass` in `ui.tsx`) for every text box, dropdown and text area, with the same height,
  corners, hover and focus.
- **Sign-in and onboarding:** both use a shared frame (`AuthFrame`) with the logo, a card and a quiet gold glow.
  The main button is gold.
- **Invoice detail:** the lines show as cards on phones.
- **New invoice:** the item row (quantity, unit price, amount) uses the full width on phones.

## Security review fixes (asked for by the coordinator from the security session's report)

- **S-14:** the Supabase client never takes a session from the address bar (`detectSessionInUrl: false`, PKCE).
  Password sign-in is unchanged.
- **S-15:** the production build refuses a legacy `service_role` JWT as well as `sb_secret_…` keys
  (`secretKey()` in `vite.config.ts`, with a test).
- **S-19:** the invoice tab opened for the PDF has no `opener`. A test puts markup in every invoice and business field.
- **S-20:** the exchange-rates link is a link only when the address is `https:`.
- **S-21:** route ids are `encodeURIComponent`-ed before they go into API paths (invoice, client, draft and invoice
  form pages, and client emails).
- No new external origins: no new fonts, scripts or connections; this fits the stricter CSP.

## Step 5: checks

| Check | Result |
|---|---|
| `npx vitest run` (apps/web) | 40/40 (3 new: S-15 build guard, S-19 markup in every invoice field) |
| `npx vite build` (apps/web) | built (the chunk-size warning was there before) |
| `npx vitest run test/dash.test.ts` (apps/api, TEST project) | 9/9 (4 new: range, refused ranges, recent, short period) |
| `node scripts/prepare-edge.mjs` then `deno check index.ts` | clean |
| Screenshots: 375, 768, 1100 and 1440 px, dark and light, 16 pages plus invoice, client and draft detail (152 in all, Edge) | no sideways scrolling, no console errors (the first pass found 24 px on Settings → Business profile at 768 px: fixed, the form is one column below 1024 px) |
| Date range in a real browser (Edge) | every button requests `range=` on both endpoints and relabels the figures; Money owed opens `/invoices?status=open` with the filter set |
| WCAG AA contrast of new colour pairs (both themes) | lowest 5.22:1 (gold-green chip text in dark) |

The temporary Playwright files (`apps/web/e2e/redesign-*.ts`) were used against this branch's own API (port 8797) and
web app (port 5183), both pointing at the TEST project. They were deleted before the PR.

`a11y.test.tsx`: the dashboard mock now answers `/dashboard/overview?range=…` and `/dashboard/recent`. The dashboard
check accepts "Kite Studio" twice, because the client is now in Who to remind next and in Approvals waiting. That check
also unmounts its page, so the dashboard's new INV-007 and Kite Studio entries don't leak into the later pages' checks.
No wording expectation changed.
