# Top menu redesign: report (2026-12-09)

Nasreen asked for a new layout that combines two reference designs, with the menu at the top, less text, and a responsive, interactive and clean look. She approved an interactive preview first and chose to **keep the midnight blue and gold colours**.

## What changed

| Area | Change |
|---|---|
| Menu | The side menu is gone. A navy bar across the top holds Dashboard, Invoices, Clients, Follow-up (a short list: Priority Queue, Approvals, Replies), Payments and Xero, with search, the bell, New invoice and the account menu on the right. |
| Phones and tablets (< 1024 px) | The menu button opens the whole menu as a drawer, which also holds the theme switch, Settings and Log out. Esc, a tap outside or a link closes it. |
| Account menu | The round initial opens your name and email, the business and role, Light/Dark, Settings, Activity log and Log out. |
| Page title | Each page name (or "Good Morning…" on the dashboard) sits above the page, not in a card. |
| Dashboard | Rearranged: five key figures; To do today beside Owed by age; Who to remind next beside Approvals waiting; Cash in beside Expected; Invoice status beside Recent activity. There is one period switch (the duplicate in Cash in is gone). The data, calculations and links are unchanged. |
| Text | Shortened page introductions and help lines on Dashboard, Priority, Approvals, Payments, Replies, Activity log, Settings, Xero and the integration cards. Warnings and safety notes stay. |
| Look | Rounder cards (18 px), larger key-figure icons, and a quieter dark-mode To do today card. |
| Removed | The "fold the menu to icons" setting (there is no side menu to fold) and `lib/nav.ts`. |

Not changed: the API, the data, the routes and the colour palette (still midnight blue and gold, D56).

## Checks

- Web tests: 64 passed (9 files). Tests for the menu were rewritten for the top bar, the Follow-up list, the account menu and the drawer; the dashboard tests follow the shorter wording.
- Type check and production build pass.
- Microsoft Edge against the TEST project, signed in as a synthetic business:
  - Dashboard, Invoices, Priority, Payments, Xero and Settings > Appearance at 1440, 1100, 768 and 375 px: no sideways scrolling and no console errors.
  - The Follow-up list, account menu, bell and drawer each open and lead to their pages, in light and dark.

## Not checked

The live demo signed in (it needs Nasreen's sign-in after deployment).

# Dashboard: follow-up workspace (2026-12-09, second step)

Nasreen approved the plan and chose to keep gold as the accent (not teal).

| Section | Built from |
|---|---|
| Header: greeting, date, period switch | AppShell greeting and the existing period switch. New invoice stays in the top bar (no second button). |
| Money: Outstanding, Collected, Promised this week | The existing figures. "Next 4 weeks" on the Promised card opens the old Expected chart. |
| **Follow-up workspace**, the strongest block | Four queues with live counts; picking one shows its list in place. **Approvals**: `/reminders`, with Review or Fix. **Promises**: promise items from `/needs-you-today` plus this week's promised payments. **Replies**: `/mail/new` (Admins and Members) and `/responses?limit=5`. **To do**: the rest of `/needs-you-today` and the task list. |
| Priority follow-ups | `/priority` as a table (a list below 1024 px). It shows the client, invoices, balance, days late and the API's reason. Filters: All, No draft yet, Draft waiting. **Remind** drafts the email for approval; **Review** opens the draft. |
| Receivables health | The former Owed by age. Each group opens Invoices filtered by age. |
| Follow-up performance | Reminders sent, client replies and payments (`/dashboard/recent` counts), average days late, and the Cash in chart. |
| Recent activity, daily check | Unchanged. |

**Removed:** the Invoice status donut. Receivables health and the Invoices page filters (`?view=`) already show the same thing; only the dashboard count of paid and draft/void invoices goes.

**Not added:** "Paid after a reminder" (ruled unreliable on 2026-12-08) and any other new figure. The API, approval rules, safety checks and database are unchanged. Nothing is sent without approval.

**Accessibility fix:** the Remind, Review and Fix buttons now carry full labels (e.g. "Remind Kite Studio"). Before this, screen readers could run the words together.

**Checks:** web tests 65 passed, including a new one for the workspace queues and priority filters. The type check and build pass. In Edge against TEST: the dashboard at 1440, 1100, 768 and 375 px, light and dark, had no sideways scrolling and no console errors. The period switch, all four queues, Next 4 weeks, the Draft waiting filter, a Receivables group and the Outstanding link were each clicked and worked.
