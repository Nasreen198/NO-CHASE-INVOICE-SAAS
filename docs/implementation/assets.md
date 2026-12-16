# Asset Requirements (assets.md)

Everything here is provided by you (or Razeen). **No substitutes will be created.** Credentials are entered by you directly into Render and Supabase; they are never pasted into chat or committed.

| # | Asset | Why it is needed | Format / spec | Used in | Milestone | Blocks? | Provider |
|---|---|---|---|---|---|---|---|
| AS-01 | Approved UI design prompt + reference | Visual direction for every screen (hard gate) | Prompt text + approval of `docs/design/ui/nochase-dashboard.html` or your own references | All screens | M1 | **Yes** | You |
| AS-02 | Logo or approval of the text mark "N NoChase" | Header, login, favicon | SVG, square mark + wordmark; favicon 32×32 PNG | App shell | M1 | No (text mark meanwhile, if approved) | You |
| AS-03 | Supabase project | Database, Auth | Project URL; region per D9; keys entered by you | Everything | M1 | **Yes** | You |
| AS-04 | Render account + GitHub repo access | Deploys | Static site + web service | Deploy | M1 | **Yes** | You |
| AS-05 | Demo users | Login and role tests | 2 businesses × (Admin, Member, Viewer); team-member emails or dashboard-created users (D14) | Auth, RLS tests | M1 | Yes | You |
| AS-06 | Synthetic data | Golden tests and demo | `fixtures/sample-invoices.csv` (exists); `fixtures/demo/` sample import files (added 2026-11-23 at Nasreen's request) | Import, rules | M2 | No (exists) | Existing |
| AS-07 | Reminder template wording | Drafts must use your wording | Plain text for: first, follow-up, partial, broken promise, PO request; placeholders for facts only | Drafts | M4 | Yes | You. Wording written 2026-11-23 (`apps/api/src/templates.ts`, from the PRD §20.4 example and policies P1–P10). **Approved by Nasreen on 2026-11-23** |
| AS-08 | Resend account + API key; the account's own email as the test inbox | Email sending | Key entered by you | Sending | M5 | Yes | You |
| AS-09 | Kapso account (Google sign-up, done 2026-11-27), a project for NoChase, the sandbox number joined from each tester phone, the project API key, the sandbox phone number id, and a webhook secret you invent (secrets typed only into Supabase secrets) | WhatsApp demo (D50). Dropped 2026-12-16 (D79 point 5), then **needed again the same day, for testing only (D88)**. Set-up: `milestone-13-whatsapp/kapso-sandbox-setup.md` | Tester phones in E.164; each sends its 6-character code to the sandbox | WhatsApp | M7 | Only for WhatsApp | You |
| AS-10 | OpenRouter key + chosen free model | AI suggestions | Key entered by you; model id | AI | M7 | Only for AI | You |
| AS-11 | Demo disclaimer / privacy notice text | Login page and footer | Short text | Login | M7 | No | You / Razeen |
| AS-12 | Business sender name and reply-to email for the demo business | Email headers | Name + email | Sending | M5 | Yes | You |
