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
