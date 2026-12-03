# NoChase

*Zero Chasing. Faster Payments.*

NoChase is an invoice follow-up assistant for small B2B service businesses. It brings in invoices and payments and works out each exact balance. It decides whether a reminder is appropriate today, prepares one fact-checked reminder per client, and waits for a person to approve it. Just before sending it checks everything again, then tracks the reply or payment until the invoice is settled. Rules decide; AI only suggests.

- **Project:** supervised internship at Webverse Arena OPC Private Limited. Developer: Nasreen Banu A. Reviewer and approver: Razeen Shaheed.
- **Data:** synthetic only. No real customer data, and no real sending: emails go only to the account's own test inbox, and the kill switch is off by default.
- **Status (2026-12-04):** Milestones 1–11 (plus 4b and 10b) are built, audited and live on the demo. The UI redesign, Zoho Books and a security review are in progress. Details: [`docs/implementation/implementation.md`](docs/implementation/implementation.md).

## What it does now
- **Invoices in:** CSV import (invoices, customers, payments); invoices created in NoChase (draft → issue → void, PDF through the browser's Save as PDF); read-only sync from QuickBooks or Xero through Composio (Zoho Books in progress).
- **Rules:** exact balances with partial payments and credit notes in every ISO currency's own decimals; explained statuses; dated holds, promises, disputes and opt-outs; a priority list with reasons.
- **Reminders:** one fact-checked draft per client, a recipient check, a person's approval, a final re-check, then sending by email through Resend. A daily check prepares drafts (it never sends) and hands clients to a person after three unanswered reminders.
- **Replies:** record a reply by hand, or with an AI suggestion (redacted text, a person confirms). The business mailbox (Gmail or Outlook, read only, through Composio) shows each client's emails live and lists new ones to record.
- **Dashboard:** money owed (converted into the home currency for display only, with the rates' date), To do today, Who to remind next, cash in, the audit log, Team roles (Admin, Accounts team, Viewer) and Settings.
- **Not built:** WhatsApp (on hold, D55).

## Stack
- **Web:** React + Vite + TypeScript and Tailwind, on Cloudflare Pages (`https://nochase.pages.dev`).
- **API:** Fastify, running as a Supabase Edge Function.
- **Database:** Supabase Postgres + Auth with row-level security; jobs on pg_cron + pgmq.
- **Services:** Resend (email), Composio (mailbox and accounting tools, read only), ExchangeRate-API (rates), OpenRouter (AI, optional).

## Where things are
| Folder | Contents |
|---|---|
| `apps/api/` | API (`src/`), API tests (`test/`), Edge smoke and load scripts (`test-edge/`) |
| `apps/web/` | Web app (`src/`), unit and accessibility tests, Playwright browser tests (`e2e/`) |
| `supabase/migrations/` | Database migrations (new changes always go in a new file) |
| `docs/implementation/` | Roadmap, decisions, change log, requirements map, testing strategy, one folder per milestone |
| `docs/prd/`, `docs/design/`, `docs/architecture/`, `docs/research/` | PRD, wireframes, early architecture, research |
| `fixtures/` | 20 synthetic golden invoices and demo sample files |
| `scripts/` | Reference rules, Python checks, edge set-up, backup and test-data clean-up |

## Run it locally
You need Node 22 or later, and a Supabase project used **only for tests**. Never point local runs or tests at the demo project.

1. `npm install`
2. Copy `apps/api/env.test.example` to `apps/api/.env.test` and fill it in from the test project. Then apply the migrations to it: `npx supabase db push --db-url "<test project session pooler URL>"`.
3. Create `apps/api/.env` (`SUPABASE_URL`, `DATABASE_URL`, `CORS_ORIGINS`, `PORT=8787`) and `apps/web/.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` = the publishable key, `VITE_API_URL=http://127.0.0.1:8787`). Both point at the test project.
4. `npm run dev:api` and `npm run dev:web`, then open http://localhost:5173.

Every `.env*` file is git-ignored. Never commit one or paste its contents anywhere.

## Run the tests
API tests run against the test project and refuse to run against the demo project. The shared remote test database is slow, so run API files one at a time (each file sets its own timeouts and creates its own users and businesses):

```powershell
cd apps/api; npx vitest run test/m5.test.ts
```

- Whole API suite: `npm run test -w @nochase/api`. Files run one after another; expect several minutes.
- Web unit and accessibility tests: `npm run test -w @nochase/web`.
- Browser tests (Playwright, Microsoft Edge, 1440 and 375 px): `npm run e2e -w @nochase/web`. They need `apps/api/.env` and `apps/web/.env.local` pointing at the test project.
- Python reference checks: `npm run checks`.
- Edge function smoke run: `node scripts/prepare-edge.mjs`, then `deno run -A --unstable-sloppy-imports apps/api/test-edge/smoke.ts`.
- Test runs leave synthetic users and businesses behind. Clean them up with `node scripts/cleanup-test-data.mjs`: a dry run by default, `--apply` to delete.

CI (`.github/workflows/ci.yml`) builds the web app and the Edge Function bundle on every push, and runs the tests that need no database secrets.

Docker is optional: without `apps/api/.env.test`, the API tests use a local Supabase started with `npx supabase start`.

## Deploying
Only Nasreen deploys, after a milestone's Green Gate: test project first, then demo. Steps: `docs/implementation/milestone-04b-supabase-edge-api/deploy-guide.md` and `docs/implementation/hosting-cloudflare.md`.
