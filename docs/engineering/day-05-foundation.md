# Day 5: account foundation and invoice data model

- **Developer:** Nasreen Banu A · **Approver:** Razeen Shaheed
- **Phase:** Build (Day 5 of 10)
- **Written:** 2026-12-08

## How to read this document

The foundation the Day 5 brief asks for was built earlier, in **Milestone 1** (2026-11-22/23), after the founder approved the Task 4 design. Later milestones hardened it:
- **M2:** CSV import and money parsing.
- **M4b:** the API moved to a Supabase Edge Function.
- **M9:** invoice entry with items.

This document maps each Day 5 requirement to the code that meets it and records the checks run **today, 2026-12-08**. It changes no approved decision. Three things were added today:
- `apps/api/env.example`
- `apps/web/env.example`
- `apps/api/test/day05-restart.ts`

## 1. Scope map

| Day 5 requirement | Where it is | Status |
|---|---|---|
| Secure web SaaS with authentication | Supabase Auth (email + password). The API checks every token against the project's public keys (`apps/api/src/auth.ts`) | Built (M1) |
| Organization membership | `businesses` + `memberships` (role admin / member / viewer, one business per user in the MVP) | Built (M1) |
| Company settings (currency, time zone) | `POST /businesses`, `GET/PATCH /settings` (`apps/api/src/app.ts`); Settings page | Built (M1, M8) |
| Migration scripts | `supabase/migrations/` (38 files; a change always goes in a new file) | Built |
| Synthetic seed accounts | Test helpers create synthetic users and businesses on each run (`apps/api/test/local.ts`). Synthetic sample files are in `fixtures/demo/`. See §6 | Built (see note) |
| Tenant-scoped customer CRUD | `GET /clients`, `GET /clients/:id`, new client with an invoice, `PATCH /clients/:id/address`, billing contact change. See §7 for delete | Built except delete (by design) |
| Invoice schema and basic entry | `invoices` + `invoice_lines`; `POST /invoices`, draft edit, issue; New invoice page | Built (M1, M9) |
| Server-side auth, authorization and validation | Every route checks the token, the role and its input on the server; the database enforces row-level security as a second layer | Built |
| Amounts stored accurately | Whole minor units in `bigint` columns (§8) | Built |
| `env.example`, setup steps, cross-org isolation test | `apps/api/env.example`, `apps/web/env.example` (**new today**); README "Run it locally"; `test/m1.test.ts` + `test/day05-restart.ts` | Done |
| No payments or email sender | No payment processing exists. An email sender was added later in M5, with approval; it is **off** unless `RESEND_API_KEY` is set, and the kill switch defaults to off | Within scope |

## 2. Authentication

- **Sign-in:** Supabase Auth issues a signed access token (JWT).
- **Checking the token** (`apps/api/src/auth.ts`):
  - The API checks the signature against the project's public keys (JWKS, asymmetric).
  - It refuses expired tokens (30 s tolerance), anonymous sign-ins, tokens for other roles, and HS256 tokens.
  - A missing, forged or tampered token gets **401**.
- **The browser** holds only the publishable key. The build refuses a secret key (`apps/web/vite.config.ts`, tested in `apps/web/src/lib/buildGuard.test.ts`).

## 3. Organizations, membership and authorization

- **Where the business comes from:** the API takes it from the signed-in user's membership, never from the request. A request can't choose another business.
- **Roles:** checked on the server for each route (`requireRole`). Admins change settings. Admins and members create invoices. Viewers only read.
- **Two layers of tenant isolation:**
  1. Every API query runs as the database role `api_user` with the user's id. Row-level security on every table and view (`security_invoker` views) shows only that business's rows.
  2. The API's own database login, `nochase_api` (decision D17), can only switch into `api_user`. A bug in a query can't bypass row-level security.
- **Another business's id gets 404, not 403**, so a user can't even tell the id exists. The attempt is written to the audit log as a security event.
- **The browser can't write to the database directly;** writes go through the API.

## 4. Company settings

- **Time zone:** must be a real IANA zone (e.g. `Asia/Kolkata`). Unknown zones are refused.
- **Home currency:** an ISO 4217 code from the currency table.
- **Other settings:** each has its own range in the database (for example grace days 0–14).
- **Who changes them:** only an Admin. Each change is audited with its before and after values.
- **"Today"** is worked out in the business's time zone, so an invoice becomes overdue on the business's local date, not UTC.

## 5. Data model (Day 5 tables)

| Table | Key columns | Notes |
|---|---|---|
| `businesses` | name, time_zone, home_currency, settings | The organization |
| `memberships` | user_id (primary key), business_id, role | One business per user in the MVP |
| `customers` | business_id, name | Name unique per business, ignoring case |
| `contacts` | customer_id, email, phone_e164, is_billing, opted_out | One billing contact per client |
| `invoices` | business_id, customer_id, invoice_number, currency, currency_exponent, total_minor `bigint`, issue_date `date`, due_date `date`, lifecycle | Number unique per business |
| `invoice_lines` | invoice_id, position, description, quantity `numeric(12,3)`, unit_price_minor `bigint`, line_total_minor `bigint` | A line must belong to an invoice of the **same business** (composite foreign key) |

Every link between tables includes `business_id`, so the database itself refuses a link across businesses.

## 6. Migrations and seed data

- **Migrations:** `supabase/migrations/*.sql`, applied with `npx supabase db push --db-url "<test project session pooler URL>"`. Rules:
  - A change is always a new file.
  - Migrations go to the test project first, and to demo only after the tests pass.
- **Seed accounts:** synthetic users and businesses are created **on each test run** (`createUser()` in `apps/api/test/local.ts`), with random addresses at `example.com`, on the **test project only**. The helper refuses to run against the demo project. No fixed seed accounts with passwords are kept in the repository, deliberately: a committed password would be a credential in the repository.
- **Sample data:** `fixtures/demo/*.csv` (synthetic invoices, payments, a file with errors, a bounced payment), described in `fixtures/demo/README.md`.

## 7. Customers (tenant-scoped)

| Operation | How | Notes |
|---|---|---|
| Create | With a new invoice (`POST /invoices` with `new_client`), or CSV import | Name, contact name, a valid email and phone are required |
| Read | `GET /clients`, `GET /clients/:id` | Own business only; another business's id gets 404 |
| Update | `PATCH /clients/:id/address`; billing contact change (Admin) | Audited |
| Delete | **Not offered** | A client's invoices, reminders and audit history must stay. Archive and restore are planned (gap report Phase C) |

## 8. Money: no float rounding

- **How amounts are stored:** as whole numbers of the currency's smallest unit (paise, cents) in `bigint` columns. Every invoice also stores its currency and the number of decimals (`currency_exponent`: 0, 2 or 3).
- **How typed amounts are read:** as text and converted with whole-number arithmetic (`parseAmount`, `apps/api/src/money.ts`). An amount is never a floating-point number.
  - "2500.5" becomes 250050.
  - "1,00,000", "₹500", "-5" and "1.234" (too many decimals for INR) are refused.
- **Quantity** is `numeric(12,3)`, an exact decimal type. A line total is worked out in whole numbers: quantity in thousandths × unit price.
- **Totals are computed on the server.** The browser's preview is for display only.
- **Currencies are never mixed:** a payment must be in its invoice's currency, and totals are kept per currency.

Why: in floating point, `0.10 + 0.20 = 0.30000000000000004`. Today's check saves an invoice with items of 0.10, 0.20 and 2.5 × 1234.56. It gets back exactly **308670 paise**, both when saved and after a restart.

## 9. Setup

1. `npm install` (Node 22 or later).
2. Copy the example files and fill them in from the **test** Supabase project. Never use the demo project.
   - `apps/api/env.example` → `apps/api/.env`
   - `apps/api/env.test.example` → `apps/api/.env.test`
   - `apps/web/env.example` → `apps/web/.env.local`
3. Apply the migrations to the test project: `npx supabase db push --db-url "<test project session pooler URL>"`.
4. `npm run dev:api` and `npm run dev:web`, then open http://localhost:5173 and sign in with a user of the test project.

Every `.env*` file is git-ignored. The example files hold placeholders only.

## 10. Verification run today (2026-12-08)

All runs used the **test** project. One caveat: this checkout also holds uncommitted Phase A changes from another work session (`git status`); none of them touch sign-in, membership, customers or money storage.

### 10.1 Sign-in, organization boundaries and money tests

```
cd apps/api
npx vitest run test/auth.test.ts test/db.test.ts test/m2-unit.test.ts test/currencies.test.ts test/m1.test.ts test/m1-audit.test.ts
```

**Result:** 6 files, **126 passed, 2 failed** (128 tests).
- **What passed:**
  - Token checks.
  - Business creation and roles.
  - Isolation through every table and view.
  - 404 for another business's ids, with an audit entry.
  - The browser can't write directly; the audit log can't be changed.
  - Settings validation.
  - The money parsing and currency rules.
- **The 2 failures** are both background-job tests (M1-T11): *"a queued no-op job is run exactly once"* and *"a failing job is retried…"*. The test's job was not processed within the test's 20 s window. The cause is the test project's queue, not the code. It held about 200 nightly jobs, one per synthetic business left by earlier test runs, and the scheduled runner handles one of those per minute, so the test's job waited behind them. The runner itself was healthy: every scheduled call in the last 30 minutes answered 200 and finished one job. The demo project's queue was empty, and its nightly jobs had finished by 01:32 UTC. Read-only checks.
  - **Fix (approved by Nasreen the same day):** the old synthetic data was cleared, and the whole M1 file was re-run; see §10.4.

### 10.2 Records survive a restart, amounts exact, cross-org isolation

```
cd apps/api
npx tsx test/day05-restart.ts write   # process 1: creates, then closes the app and database pool and exits
npx tsx test/day05-restart.ts read    # process 2: a new app and pool read everything back
```

**Result:** 13/13 checks passed, in two processes (ids 28680 and 9808).
- The invoice and client created by business A were read back by the new process.
- The total is exactly 308670 paise, and the item prices are exactly 10, 20 and 123456.
- Business B gets **404** for A's invoice and client, and A's client is not in B's list.
- No token gets **401**.
- Every money column in `public` is `bigint`.

### 10.3 No credentials, personal data or bank data in the repository

A scan of every tracked file (plus today's new files):
- **Secret env files:** all real `.env*` files and `supabase/signing_keys.json` are git-ignored; none is tracked.
- **Key patterns:** none found. The patterns covered Supabase secret keys, JWTs, OpenRouter, Resend and Composio keys, database URLs with passwords, and private keys. The single `sb_secret_` match is the fake value `sb_secret_abc123` in the test that proves the build refuses secret keys.
- **Bank and card data:** no IBAN or IFSC codes. The card-like numbers are the published test card `4111 1111 1111 1111`, a made-up number in the test that checks card numbers are removed before text goes to the AI, plus timestamps and test ids.
- **Email addresses:** only synthetic domains (`*.example.com`, `x.com` and similar in validation tests, and `realclient.com` in a PRD example of a blocked recipient). No personal mailboxes.

### 10.4 Test data cleanup and re-run

Nasreen approved clearing the old synthetic data. `node scripts/cleanup-test-data.mjs` (dry run first, then `--apply`) removed, from the **test** project only:
- 337 test businesses older than 2 hours, with their 15,652 invoices and queued jobs;
- 606 `@example.com` test sign-ins.

Two fixes were made to the script first:
- **It now keeps any business with a real (non-`@example.com`) member.** The dry run showed it would also have deleted one such business, "SVT Logistics"; it was kept.
- **It locks each batch of businesses before deleting.** A job running at the same moment had added an audit row between the two delete steps, so one batch failed and rolled back. 280 businesses had already gone; the rest went on the second run.

Afterwards, a dry run finds nothing left to delete, and the 7 kept businesses and 11 real sign-ins are untouched.

`npx vitest run test/m1.test.ts`: **54 passed (54)**, including both job tests that failed in §10.1.

## 11. Open items

1. **Test data grows with every run.** Run `node scripts/cleanup-test-data.mjs` (dry run, then `--apply`) before long test sessions.
2. **Customer delete** is not offered; archive and restore are planned (Phase C). Confirm with the founder.
3. **Fixed seed accounts:** if the founder wants named demo logins, Nasreen creates them in the test project. Agents never create accounts with credentials.
