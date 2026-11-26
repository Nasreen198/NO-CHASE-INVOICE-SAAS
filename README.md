# NoChase

*Zero Chasing. Faster Payments.*

NoChase is an invoice follow-up assistant for small B2B service businesses worldwide. It imports invoices and payments, works out the exact balance, decides whether a reminder is appropriate today, prepares one fact-checked reminder per client, gets a person's approval, re-checks everything just before sending, and tracks the reply or payment until the invoice is settled.

- **Status:** Milestone 1 (foundations) built and tested on branch `milestone-01-foundations`; since then, Milestones 2–4b built, audited and live. Plan: `docs/implementation/`.
- **Project:** supervised internship at Webverse Arena OPC Private Limited. Developer: Nasreen Banu A. Reviewer and approver: Razeen Shaheed.
- **Data:** synthetic only. No real customer data or real sending.

## Where things are

| Folder | Contents |
|---|---|
| `docs/prd/` | PRD v2.2 (`nochase-prd-v2.md`), Complete PRD v1.2 (`complete/` sources, built to `nochase-complete-prd-v1.pdf`), acceptance criteria |
| `docs/implementation/` | Implementation plan: planning report, decisions, architecture, integrations, risks, testing strategy, 7 milestone folders |
| `docs/design/` | Wireframes W1–W12, flowcharts, dashboard mockup (`ui/nochase-dashboard.html`) |
| `docs/architecture/` | Task 4 architecture, ERD and sequence diagram |
| `docs/research/` | Market, competitor, legal and change-request research |
| `docs/daily-reports/` | Task 1–4 reports (as submitted) |
| `docs/prompts/` | Prompt 1: PRD-to-implementation planning protocol |
| `fixtures/` | 20 synthetic invoices used as golden test data |
| `scripts/` | Reference rules, check scripts and PDF builders |

## Checks

Run from this folder (Python 3 with `reportlab` and `pypdfium2` for the PDF builders):

```
python scripts/check_task02.py
python scripts/check_task03.py
python scripts/check_task04.py
python scripts/check_nochase_prd.py
python scripts/check_cr09.py
```

## Confirmed tech stack (demo phase, free tiers)

React + Vite + TypeScript, Tailwind + shadcn/ui, Cloudflare Pages (web app, `https://nochase.pages.dev`), Node.js/Deno + Fastify running as a Supabase Edge Function (API; Milestone 4b, D42), pgmq + pg_cron (jobs), Supabase Postgres + Auth with row-level security, OpenRouter free models, Resend (email), Twilio (WhatsApp sandbox).

## Running the app locally

Requirements: Node 22+ (tested on 24), a Supabase project **used only for tests** (`nochase-test`).

1. `npm install`
2. Copy `apps/api/env.test.example` to `apps/api/.env.test` and fill it in from the test project (never commit it).
3. Apply the database migrations to the test project: `npx supabase db push --db-url "<session pooler URL>"`.
4. Create `apps/api/.env` (`SUPABASE_URL`, `DATABASE_URL`, `CORS_ORIGINS`, `PORT=8787`) and `apps/web/.env.local` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` = publishable key, `VITE_API_URL=http://127.0.0.1:8787`). Both files are git-ignored.
5. `npm run dev:api` and `npm run dev:web`, then open http://localhost:5173.

Tests: `npm run test -w @nochase/api` (against the test project; refuses to run against the demo project) and `npm run test -w @nochase/web`.

CI (`.github/workflows/ci.yml`) reproduces the production install and build (Cloudflare Pages for the web app, the Supabase Edge Function bundle for the API) on every push and runs the tests that need no database secrets.

Docker is optional: without `apps/api/.env.test`, the API tests fall back to a local Supabase started with `npx supabase start`.

## API as a Supabase Edge Function (Milestone 4b)
```powershell
node scripts/prepare-edge.mjs
deno run -A --unstable-sloppy-imports apps/api/test-edge/smoke.ts
```
The smoke run starts the function locally against the **test** project (`apps/api/.env.test`). Deploy steps: `docs/implementation/milestone-04b-supabase-edge-api/deploy-guide.md`.

