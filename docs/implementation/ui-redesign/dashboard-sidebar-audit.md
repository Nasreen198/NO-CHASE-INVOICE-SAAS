# Dashboard, sidebar and notification sound: audit (2026-12-08)

Branch `claude/dashboard-sidebar-sound`, from `main` after the 2026-12-05 rollout (PRs #4 to #7 merged). Nasreen's
brief mentions two dashboard screenshots; none were attached to the message, so this audit is from the code and from
this session's own screenshots of the TEST project.

## 1. Owed by age

**Today**
- `GET /dashboard/outstanding` groups **open invoices with a balance above zero** by **days past the due date**, in
  the business's time zone:
  - due today or later = not due;
  - 1–30, 31–60, 61–90 and 90+ days late.
- Amounts are the **remaining balance**, not the invoice total. This is correct.
- Each currency is added up on its own. A "≈" conversion into the home currency (e.g. INR) is added for display. It
  uses the latest stored rates, with source and date (Exchange Rate API), and is only shown when rates are fresh. A
  currency without a rate is listed under `not_converted`.
- The card is one slim bar with four coloured parts, a legend of amounts, per-currency chips and one line about the
  conversion.

**Problems**
- The card doesn't say what it measures: no "unpaid balance by days past due", and no total.
- The parts can't be clicked. There's no tooltip with the invoice count or what the group means.
- 61–90 and 90+ are merged into "60+" in the bar, but nothing says how 60+ is counted (61 days or more).
- The conversion is mentioned in small print. The main total reads as one "≈" figure without saying "in INR,
  converted".

## 2. Key figures (the five cards)

| Card | How it's worked out today | Verdict |
|---|---|---|
| Money owed | Sum of the unpaid balances of open invoices, converted into the home currency when rates are fresh, else one currency at a time | Valid. Say "converted into INR" and show the source and date. |
| Collected, <period> | Payments minus bounced payments with a paid date in the period, compared with the period before | Valid. It links to *paid invoices*, which isn't the same thing; it should open the cash-in list. |
| Promised this week | Open promises due in the **next 7 days** (amount capped at the balance), converted | Valid, but "this week" is really "next 7 days". It links to Replies; it should open the promised invoices. |
| Paid after a reminder | Of the invoices with a reminder **sent** in the period, how many are **settled now** | **Not reliable as a percentage.** It doesn't check that the money came after the reminder, or that a payment (not a credit note) settled it. The card also links to Approvals. |
| Average days late | Mean days late of invoices in the "Overdue" status group (holds, disputes and promises not counted) | Valid. It already says "Nothing is overdue" when there are none. |

The titles are 12.5 px in a muted colour, the same weight as the notes, so they read as secondary.

## 3. The rest of the dashboard

- **Insights** repeats figures shown elsewhere:
  - collected compared with before (the Collected card);
  - the overdue share (Money owed);
  - more than 60 days late (Owed by age);
  - expected in 4 weeks (Expected);
  - paid after a reminder (its card);
  - activity counts (Recent activity).
  It adds nothing new.
- **Cash in** (chart plus a list of payment days) is the only place showing *what was collected*. Keep it.
- **Expected, next 4 weeks:** the bars have hover titles only. You can't see which promises or invoices make up a week.
- **Invoice status:** clicking a slice lists up to 5 invoices in the card, with "See all". On hold, overdue and not
  due have no matching filter on the Invoices page.
- **To do today / Who to remind next / Approvals waiting:** already link to the invoice, the client or the draft.
- **Recent activity:** payments and invoice events. It overlaps with Cash in for payments.

## 4. Sidebar

**Today:** Dashboard, Invoices, Priority, Approvals, Clients, Replies, then an "Import" box (Import invoices, Import
payments), then demo mode, theme, Settings and Log out. Folding to icons is remembered. On phones the menu is a folded
icon rail that slides out (Nasreen, 2026-11-29).

**Asked for:**
- WORKSPACE: Dashboard, Invoices, Clients
- FOLLOW-UP: Priority Queue, Approvals, Replies
- FINANCIAL: Payments, Reports
- INTEGRATIONS: Xero
- SYSTEM: Activity Log, Settings

**What exists for each**

| Item | Existing page |
|---|---|
| Payments | `/payments` is the **import payments (CSV)** page. There is no list of recorded payments (no API for one). |
| Reports | **No page or route.** The existing pieces are the invoice CSV export (`/invoices/export.csv`), the ageing figures and cash-in history. |
| Xero | No dedicated route. Xero (and QuickBooks) is the Accounting card in **Settings → Integrations** (connect, Sync now, history). |
| Activity Log | `/settings/audit` (the audit log). |
| Import invoices | `/import`. It stays reachable from the Create menu in the title bar and from the Invoices page. |

## 5. Notification sound

- Nothing plays a sound today.
- The bell (title bar) reads three lists when the page opens, on refresh and when it's opened. There's no timer, so
  nothing would notice a new item while you sit on a page.
- Per-user preferences are stored in the browser (theme: `nochase-theme`, menu folding) or in the sign-in profile
  (your name). There's no per-user settings table.

## 6. Proposed corrections

1. **Owed by age**, as its own card:
   - a title and a one-line explanation;
   - the total;
   - four clickable groups (Not due yet, 1–30, 31–60, 60+ days overdue), each with its amount, invoice count and a
     tooltip;
   - currencies labelled: converted totals say "≈ in INR, converted at <source> rates of <date>" and keep the
     per-currency totals beside them;
   - with no usable rates, per-currency totals only.
   Clicking a group opens Invoices filtered to it (`?age=`).
2. **Key figures:** bold 14–15 px titles, a large value and small notes, all the same height.
   - Collected opens the Cash in list.
   - Promised opens the promised invoices.
   - Average days late opens the overdue invoices.
   - ~~Paid after a reminder, tightened~~ **Decided (Nasreen, 2026-12-08): replaced by "Reminders sent"**, the
     number of reminders sent in the period (`/dashboard/recent` → `counts.reminders_sent`). It makes no claim about
     what caused a payment. It opens Approvals, which lists recently sent reminders.
3. **Remove Insights** (all duplicates). Cash in, Expected and Recent activity stay.
4. **Interactions:**
   - Invoice status slices open the filtered invoice list.
   - Expected weeks open a list of their promises and invoices; `routes-dash.ts` adds the items.
   - Invoices gains `?age=` and `?view=` (overdue, not due, on hold, promised, draft/void). These run on the loaded open
     invoices, like the Phase B filters.
5. **Sidebar** in the groups:
   - **Decided (Nasreen, 2026-12-08):**
     - Reports is left out for now.
     - Payments becomes a new payments list. That needs a read endpoint outside the UI's files, so it waits for the
       coordinator's and Razeen's approval. Until then there's no FINANCIAL group.
     - Phones get a drawer opened from a menu button in the title bar, with no icon rail.
   - Xero goes to Settings → Integrations (the accounting card);
   - Activity Log goes to the audit log;
   - the Import box is removed (imports stay in the Create menu and on the Invoices page);
   - folding stays; phones get a drawer.
6. **Notification sound:**
   - **Settings → Appearance and sound:** on/off and a preview, saved in this browser like the theme.
   - **Sound:** a short two-note chime made in the browser (Web Audio), with no audio file and no new origin, so it fits
     the CSP.
   - **When it plays:** only after you have clicked or typed on the page. The bell checks every 2 minutes while the tab
     is visible, and plays once for a new client email, a new draft to approve, a new To do item or a failed
     accounting sync.
   - **No repeats:** each item is remembered by id in the browser.
   - The bell itself works the same with sound off.

## 7. Decisions (Nasreen, 2026-12-08)

| Question | Answer |
|---|---|
| Reports | Leave it out for now |
| Phone menu | A drawer from a menu button |
| Payments | A new payments list. The coordinator approved `GET /payments` the same day (Phase 2 plan step B2; no Razeen approval needed), so it's built: see the report |
| Paid after a reminder | Replace it with reminders sent |

## 8. Files likely to change

`apps/web/src/components/AppShell.tsx`, `HeaderTools.tsx`, a new `sound.ts`, `pages/Dashboard.tsx`,
`components/charts.tsx`, `pages/Invoices.tsx`, `pages/Settings.tsx`, the tests, and `apps/api/src/routes-dash.ts` with
`test/dash.test.ts` (the expected items). There are no migrations and no other API files.
