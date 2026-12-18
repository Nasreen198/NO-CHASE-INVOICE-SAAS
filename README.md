# NoChase

*Zero Chasing. Faster Payments.*

NoChase is an invoice follow-up assistant for small B2B service businesses. It brings invoice and payment information together, calculates outstanding balances, identifies appropriate follow-ups, and prepares fact-checked reminders for human review. Before a reminder is sent, the system checks the invoice and recipient again. It then helps the business track replies, promises, disputes, and payment progress.

**Rules decide whether a follow-up is appropriate. AI assists with drafting; it does not replace business rules or human approval.**

- **Project:** Supervised internship project at Webverse Arena OPC Private Limited.
- **Developer:** Nasreen Banu A.
- **Reviewer:** Razeen Shaheed.
- **Demo:** [nochase.pages.dev](https://nochase.pages.dev)
- **Repository:** [Nasreen198/NO-CHASE-INVOICE-SAAS](https://github.com/Nasreen198/NO-CHASE-INVOICE-SAAS)
- **Data and delivery:** The demo uses synthetic customer and invoice data. Production verification did not send real email or WhatsApp messages. Delivery protections, recipient allowlists, consent/STOP checks, holds, and kill switches are part of the safety design.

## Current production status

**Last audited: 19 December 2026**

- **Frontend:** Deployed to Cloudflare Pages at [nochase.pages.dev](https://nochase.pages.dev), from commit `d0ccfba`.
- **API:** Supabase Edge Function `api` version 45 is active in the demo project.
- **Database:** Demo migrations `001–010` have been applied.
- **GitHub CI:** The workflow for the production `main` commit completed successfully.
- **Browser checks:** Authenticated read-only smoke checks passed in Chrome 159 and Microsoft Edge 159. Firefox and Safari were not tested in this audit.
- **Test/build checks:** API unit tests 165/165 passed; web tests 156/156 passed; API and web typechecks and production builds passed.

This status describes the audited demo deployment. It does not mean every write, delivery, or third-party integration flow has been exercised in production.

## Main capabilities

- **Invoice and customer records:** Invoice entry and CSV import, customer records, invoice status tracking, and payment/partial-payment information.
- **Balances and follow-up rules:** Outstanding balance calculations, overdue status, payment promises, disputes, opt-outs, holds, and follow-up eligibility checks.
- **AI-assisted reminders:** Drafts grounded in invoice records, with approval and final pre-send validation safeguards.
- **Approval and activity tracking:** Review workflow, audit history, follow-up summaries, and dashboard priorities.
- **Invoice details and PDFs:** Invoice detail editing with validation safeguards, PDF preview, and original-PDF handling where an original is available. Generated PDFs are subject to completeness and reconciliation checks; incomplete imported invoice details must not be silently presented as a complete invoice.
- **Email and WhatsApp safeguards:** Consent and recipient restrictions, opt-out/STOP handling, holds, rate limits, duplicate prevention, and delivery kill switches. Real delivery is restricted to approved test recipients; synthetic demo contacts must not receive real messages.
- **Xero:** Read-only connection and sync status are available in the demo. Invoice/payment push functionality is gated by administrative approval and configuration switches. No Xero sync or push was triggered during the final read-only production audit.

## What was verified — and what was not

The final production smoke checks verified sign-in, dashboard summaries, invoice and client lists, Xero connection status, and the in-app PDF preview in Chrome and Edge. The checks were read-only.

The following flows were **not tested in the final production audit**: saving invoice edits, uploading original PDFs, sending email or WhatsApp messages, approving or rejecting queued items, inbound WhatsApp auto-replies, Xero sync/push operations, and changing settings. The API database-backed integration test suite was also not run in that audit. Do not interpret these items as independently production-verified.

## Technology stack

- **Frontend:** React, Vite, TypeScript, Tailwind CSS.
- **Hosting:** Cloudflare Pages.
- **API:** Fastify deployed as a Supabase Edge Function.
- **Database and authentication:** Supabase Postgres and Supabase Auth, with row-level security.
- **Background work:** PostgreSQL scheduling and queue components.
- **Integrations and services:** Xero through the accounting integration layer, email/WhatsApp delivery providers, exchange-rate data, and an optional AI model provider.

## Repository layout

| Path | Contents |
|---|---|
| `apps/api/` | API source, unit tests, and Edge Function test utilities |
| `apps/web/` | React application, component tests, and browser tests |
| `supabase/migrations/` | Database schema and policy migrations |
| `docs/implementation/` | Implementation notes, decisions, milestone records, and troubleshooting |
| `docs/prd/`, `docs/design/`, `docs/architecture/`, `docs/research/` | Product requirements, design, architecture, and research |
| `fixtures/` | Synthetic invoice fixtures and demo sample files |
| `scripts/` | Development, validation, and test-support scripts |

## Run locally

You need Node.js 22 or later and a Supabase project used **only for development and tests**. Never point local runs or tests at the production demo project.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `apps/api/env.test.example` to `apps/api/.env.test` and fill it with credentials for your dedicated test project. Apply migrations to that test project using the instructions in the Supabase project setup documentation.

3. Create local environment files for the API and web app using the example templates and the test project's URL and publishable/anon key. Set the local API URL to `http://127.0.0.1:8787`.

4. Start the API and web development servers:

   ```bash
   npm run dev:api
   npm run dev:web
   ```

5. Open [http://localhost:5173](http://localhost:5173).

Keep all real credentials in local environment files. Do not commit `.env` files or paste secret values into issues, logs, or documentation.

## Tests and validation

Run commands from the repository root unless otherwise stated.

- API tests: `npm run test -w @nochase/api`
- Web tests: `npm run test -w @nochase/web`
- API typecheck/build: use the scripts defined in `apps/api/package.json`.
- Web typecheck/build: use the scripts defined in `apps/web/package.json`.
- Python/reference checks: `npm run checks`
- Browser tests: `npm run e2e -w @nochase/web` (requires local test-project configuration).

The final audit recorded **165/165 API unit tests** and **156/156 web tests** passing, with API/web typechecks and production builds passing. Those are results from the recorded audit run, not a guarantee that tests will pass in every local environment. Database-backed integration tests were not run in that final audit.

## Deployment and safety

The live demo is hosted at [https://nochase.pages.dev](https://nochase.pages.dev). Deployments and database changes must follow the project's documented review and verification process. Do not run migrations, trigger real message delivery, or perform Xero write operations against the demo without explicit authorization and the required safeguards.

For implementation details, decisions, and operational notes, see the `docs/` directory.
