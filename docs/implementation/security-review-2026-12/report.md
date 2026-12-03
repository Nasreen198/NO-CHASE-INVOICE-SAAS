# Security review 2026-12

**Scope:** NoChase on `main` at `20fdab8` (M11 Xero merged). Reviewed: API (`apps/api/src`), all 36 migrations, the web app (`apps/web`, read only), `_headers`, and dependencies. Branch: `claude/security-review-2026-12-f1d7c2`.
**Method:** OWASP API Top 10 plus web checks. Code was read route by route. RLS policies and grants were traced to their final state and then checked against the **test** project's live catalog. The web app had a separate read-only pass. `npm audit` was run.
**Safety:** synthetic data only. The new migration was applied to the **test** project only (`mpdnixnagdmbesrpcbcn`). The demo project (`ikaavqmrfbjlokujauag`) and real accounts were not touched. Nothing was deployed.

## Summary

| Severity | Found | Fixed here | Open |
|---|---|---|---|
| P0 critical | 0 | – | – |
| P1 high | 0 | – | – |
| P2 medium | 2 | 2 | 0 |
| P3 low | 12 | 4 | 8 (frontend, product decision, or Supabase-side) |
| P4 info / hardening | 12 | 3 | 9 (5 open, 3 accepted, 1 product decision) |

- **Tenant isolation holds everywhere.** Every route checks the role before reading input. Every route filters by the caller's business, and RLS repeats that filter. Another business's ids answer 404, and almost all of them are logged.
- **Browsers can't write.** Browsers have read-only access to their own business. No `private` function is reachable through PostgREST. Every security-definer function pins `search_path = ''` and is granted to one role only.
- **The fixes are defence in depth.** Each one makes the database enforce rules the API already keeps. The exception is S-02, which made the browser's Delete buttons fail.

## Findings

Status: **Fixed** (in this branch, with a test in `apps/api/test/security-2026-12.test.ts`), **Open** (with a recommendation and an owner), or **Accepted**.

### P2

**S-02: The browser was refused every DELETE call** (Fixed)
- **Where:** `apps/api/src/app.ts:166`. CORS listed only `GET, POST, PATCH`.
- **Scenario:** these calls use DELETE:
  - Disconnect the mailbox (`Mailbox.tsx:108`)
  - Disconnect the accounting tool (`Accounting.tsx:123`)
  - Remove a service (`Services.tsx:42`)
  - Discard a draft invoice (`InvoiceDetail.tsx:119`)

  The browser's preflight is answered without DELETE, so the browser blocks them. An Admin can't revoke NoChase's access to the mailbox or books from the app, and the grant stays live at Composio. This was found by reading the code and confirmed with a preflight test. **The live site was not checked** (no demo access in this review).
- **Fix:** `DELETE` added to the CORS methods.
- **Test:** S-02 (DELETE preflight allowed for the web origin; refused for any other origin).

**S-07: "Admin-only approval" and "who approved" were enforced only in the API** (Fixed)
- **Where:**
  - The `approvals` insert/update policies, created in a loop at `supabase/migrations/20261122000100_foundations.sql:362-379`.
  - The API check at `apps/api/src/sending.ts:184-187`.
- **Scenario:** a bug in any route that writes `approvals` would let a Member, acting as `api_user`:
  - insert an approval naming an Admin;
  - approve while Admin-only approval is on;
  - set `invalidated_at = null` to bring back an expired or revoked approval.

  The send step would then accept it.
- **Fix:** migration `20261205000100_security_hardening.sql`.
  - The insert policy requires `approved_by` = the caller, and an Admin when `admin_only_approval` is on.
  - `api_user` can update only `invalidated_at` and `invalidated_reason`.
  - A trigger keeps an invalidated approval invalidated.
- **Test:** S-07. Also checks that the normal approve route still works and records the caller.

### P3

**S-04: A foreign id in bulk approve was not logged** (Fixed)
- **Where:** `apps/api/src/routes-m5.ts:73`.
- **Scenario:** `POST /reminders/approve-bulk` with another business's reminder ids answered "skipped: Not found" but wrote no security event. That breaks FR-01 AC3, and probing went unnoticed.
- **Fix:** the route now uses `notFoundLogged`, like every other route. The answer to the user is unchanged.
- **Test:** S-04. Checks that the event is logged in the caller's business, that the other business's draft is untouched, and that an unknown id logs nothing.

**S-08: Deliveries could be rewritten** (Fixed)
- **Where:**
  - Update policy and grant from the foundations loop.
  - `private.emails_sent_today()` (migration 1700), which counts deliveries across all businesses.
- **Scenario:** through an API bug, a Member could:
  - flip `sent` to `failed`, freeing the account-wide Resend quota, so other businesses would hit the limit;
  - change `recipient`;
  - claim an attempt in someone else's name.

  Each of these also falsifies the record of what was sent.
- **Fix:** migration `20261205000100`.
  - `api_user` can update only `result, attempted_at, error, completed_at, claimed_by`.
  - A trigger allows only two changes: `pending → unknown`, and a retry (`pending/failed/unknown → pending`) claimed by the caller.
  - Inserts must be `pending` and claimed by the caller.
  - `private.complete_delivery` runs as the owner, so the trigger doesn't apply to it.
- **Test:** S-08 (refused cases, plus the three writes the API makes) and the m5 suite.

**S-09: Audit events could be backdated** (Fixed)
- **Where:** `audit_events` grant, `foundations.sql:388`.
- **Scenario:** the append-only log accepted an explicit `at` from `api_user`.
- **Fix:** column-level insert grant without `at`.
- **Test:** S-09.

**S-10: Every signed-in browser, Viewers included, could read Composio's mailbox connection ids** (Fixed)
- **Where:** `20261130002900_m10_client_email.sql:26`. This was V10-A5, accepted at P4.
- **Scenario:** `GET /rest/v1/mail_connections?select=connected_account_id,pending_account_id`. Migration 3300 had already narrowed this for `accounting_connections`.
- **Fix:** column-level select for `authenticated`. The web app doesn't read this table directly. The API (`api_user`) still reads everything.
- **Test:** S-10.

**S-11: pg_net is open to every role, and the V4b-04 fix never took effect** (Open: Nasreen / Supabase)
- **Where:** migration `20261125001400_m4b_audit_fixes.sql:6-8` revokes pg_net access from `public, anon, authenticated, api_user, nochase_api`.
- **What the test project actually shows:**
  - `net.http_post/http_get/http_delete` are executable by PUBLIC.
  - `net.http_request_queue` and `net._http_response` grant **all** privileges to PUBLIC.
  - Schema `net` grants USAGE to PUBLIC, `anon` and `authenticated`.
- **Why the revoke did nothing:** the grants were made by `supabase_admin`. The revoke ran as `postgres`, which is not the grantor. A revoke `granted by supabase_admin` fails with "grantor must be current user" (tried on the test project inside a rolled-back transaction).
- **Scenario:** anyone who can run SQL as any app role could:
  - send web requests from the database (SSRF);
  - read the job secret while a `jobs_tick` request sits in the queue;
  - read job responses.

  Running SQL as an app role takes SQL injection (none found: every query is parameterised) or a leaked `nochase_api` password. **There is no browser path** unless `net` is added to the API's exposed schemas.
- **Recommendation:**
  1. Nasreen: in both projects, open **Settings → API → Exposed schemas** and confirm it is only `public` (and `graphql_public`), never `net` or `private`.
  2. Ask Supabase support to revoke PUBLIC on `net.*` for these projects, or accept the risk and record the decision.
  3. Fix the M4b validation report's V4b-04 entry, which says this was fixed.
- **Test:** an `it.todo` marks it in S-11.

**S-12: An Admin can add any free sign-in to their business without consent, and errors reveal sign-ins** (Open: product decision, Razeen)
- **Where:** `private.team_add` (`20261127002000_m6_audit_fixes.sql:41-57`); `apps/api/src/routes-m6.ts:306-318`.
- **Scenario:**
  - Someone who has signed up but has no business yet can be pulled into another business.
  - V6-04 already unified the "no sign-in" and "already in a business" answers, but a successful add still shows that the email has a free sign-in.
- **Recommendation:** invitations the person accepts (a pending-invite table; the membership is created on acceptance). Until then, keep sign-up closed in the cloud projects (see S-18).

**S-13: A business left with no members can be claimed** (Open: product decision)
- **Where:** membership insert policy, `20261122000200_fix_membership_policy.sql:16-21`; the `memberships.user_id` cascade.
- **Scenario:** deleting the only Admin's sign-in leaves the business with no members. Anyone without a business who knows its id could then insert themselves as Admin. This needs an API bug that accepts a `business_id` (today the server generates it).
- **Recommendation:** add `businesses.created_by` and check it in the policy, or change the cascade to `on delete restrict`. This changes how sign-ins are deleted, so it is Razeen's call.

**S-14: Login CSRF through tokens in the URL** (Open: frontend session)
- **Where:** `apps/web/src/lib/supabase.ts:5`, `createClient(url, key)` with the defaults (`detectSessionInUrl: true`, implicit flow).
- **Scenario:** a link to `https://nochase.pages.dev/#access_token=<attacker's>&refresh_token=…` signs the victim into the attacker's account. An Admin who then connects Gmail/Outlook or QuickBooks/Xero links their own mailbox or books to the attacker's business.
- **Fix (frontend):** `createClient(url, key, { auth: { detectSessionInUrl: false, flowType: "pkce" } })`. The app only uses password sign-in.

**S-15: The build guard doesn't catch a legacy `service_role` key** (Open: frontend session)
- **Where:** `apps/web/vite.config.ts:12` rejects `sb_secret_…` only.
- **Scenario:** a legacy `eyJ…` service-role JWT put in `VITE_SUPABASE_ANON_KEY` would ship to every browser and bypass RLS.
- **Fix:** also fail when the key is a JWT whose payload has `role: "service_role"`. Simpler still: require `sb_publishable_…`.

**S-16: "Who did it" columns are not pinned to the caller** (Open: recommendation)
- **Where:** `recorded_by`, `created_by`, `done_by`, `released_by`, `confirmed_by`, `handled_by`, `started_by`, `connected_by` in the business-table policies.
- **Scenario:** an API bug could attribute an action to someone else. `audit_events.actor`, `approvals.approved_by` and `deliveries.claimed_by` are pinned.
- **Recommendation:** pin each one with a `with check (<col> = private.current_user_id())`, or a BEFORE INSERT trigger that fills it in. Check the daily job's system actor (`private.daily_job_actor`) first. This was left out here because each table needs its own check against the jobs.

**S-17 (V10-S1, still open): Composio sign-ins ask for more access than NoChase uses** (Open: Nasreen, before real customers)
- NoChase only reads (`READ_TOOLS` in `accounting.ts:61`; the mail calls in `mail.ts`).
- Composio's managed apps request broad scopes. Narrowing them needs **your own OAuth app** for each provider in its Composio auth config. Steps are below.

**S-18: Open sign-up** (Open: Nasreen to confirm)
- **Where:** `supabase/config.toml:177,222` has `enable_signup = true` (local).
- **Scenario:** if sign-up is also open in the cloud projects, anyone can create a sign-in, create a business (`POST /businesses`), and probe `POST /team`.
- **Recommendation:** Supabase → **Authentication → Sign In / Providers**: turn off "Allow new users to sign up" for the demo (Nasreen creates accounts). Confirm the setting in both projects.

### P4 (information and hardening)

| ID | Where | Note | Status |
|---|---|---|---|
| S-03 | `app.ts` onSend | API answers had no CSP or framing protection. Added `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and `X-Frame-Options: DENY`. | **Fixed** (test S-03) |
| S-05 | `csv.ts:73` | The invoice export didn't neutralise `\|` or a leading line break. The audit export (`routes-m6.ts:48`) did. Aligned. | **Fixed** (test S-05) |
| S-06 | `apps/web/public/_headers` | `connect-src` allowed any `*.supabase.co` project (a way to send data out), plus an unused `wss:`. Now pinned to the demo project; HSTS, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin` and `upgrade-insecure-requests` added. Fonts and Supabase still allowed. Composio and provider sign-ins are full-page navigations, so the CSP doesn't apply to them. **If the web app is ever built against another project, add its host.** | **Fixed** (test S-06; not checked on the live site, which needs a deploy) |
| S-19 | `invoicePdf.ts:80-97` | The invoice opens in a same-origin `about:blank` popup through `document.write`. Escaping (`esc()` on every field) is complete, and the popup inherits the app's CSP (no inline script). Suggest a frontend test with `<img onerror>` / `"><script>` in every field, and `w.opener = null`. | Open (frontend) |
| S-20 | `Dashboard.tsx:253` | `href={conv.source_url}` comes from the API (a constant today). Hard-code it or allow `https:` only. | Open (frontend) |
| S-21 | e.g. `InvoiceDetail.tsx:134`, `Mailbox.tsx:167` | Route params are put into API paths without `encodeURIComponent` / a UUID check. | Open (frontend) |
| S-22 | `routes-m6.ts:100`, `routes-m9.ts:221` | A foreign id for tasks or services gets a 404 but is not logged (there are no `task_business` / `service_business` lookups). | Open: add two owner-lookup functions in a later migration |
| S-23 | `db.ts:64-69` | Without `DATABASE_CA_CERT` the database certificate isn't verified. Nasreen: confirm the function secret is set in both projects. | Open (check) |
| S-24 | `app.ts:229` | Unexpected errors are logged whole. Postgres errors can include row values in `detail` (logs only, never sent to users). | Accepted |
| S-25 | `routes-m10.ts:34-37`, `routes-m11.ts` | Admins see Composio's short error text (≤200 characters; no mail data or keys). | Accepted |
| S-26 | `auth.ts` | An access token stays valid until it expires (Supabase default, 1 h) after sign-out; the `session_id` isn't checked against Supabase. | Accepted |
| S-27 | `routes-m6.ts:276` | Members and Viewers read the full audit log, including `before`/`after` (e.g. emails, addresses). | Product decision (Razeen) |

## Checked and fine
- **Authorisation:** all route files (`routes-m2` to `m11`, `dash`, `app.ts`).
  - The role is checked before the body is read.
  - Every query is parameterised and filtered by `mm.businessId`, with RLS underneath.
  - Settings column names come only from a fixed list.
  - `/ops/health` is staff-only through `private.is_staff()`.
  - `/jobs/run` compares a SHA-256 of the secret in constant time and answers 503 without a secret.
- **Composio webhook** (`routes-m10.ts:285-341`, `mail.ts:235-249`):
  - HMAC-SHA256 over `id.timestamp.body`, compared in constant time.
  - 5-minute window.
  - 64 KB body limit, read before the signature check.
  - An unsigned or forged request gets 401 before any database access.
  - Replays within the window are harmless: `private.mail_event` stores `on conflict (business_id, provider_message_id) do nothing`.
  - A forged connection id needs a valid signature; with one, an unknown or disconnected id or a non-client sender stores nothing.
  - Only the two new-message triggers are read.
- **Limits:**
  - Global 300 requests per minute per IP, keyed on `cf-connecting-ip` (never `X-Forwarded-For`).
  - Tighter per-route limits on writes, AI, imports and exports.
  - 64 KB body (4 MB for imports); `statement_timeout` 10 s.
- **Input:**
  - Strict JSON schemas or manual checks reject unknown fields.
  - UUID checks on ids; search terms escaped for `ilike`.
  - Gmail/Outlook query addresses filtered by `SAFE_EMAIL` and quoted.
  - Subject without line breaks; sender name passed through `safeName`.
- **CSV exports:** both are formula-neutralised and are only downloaded by the browser.
- **XSS:** no `dangerouslySetInnerHTML`, `innerHTML`, `eval` or `srcdoc`. Mail previews are rendered as text.
- **Secrets:**
  - The browser gets only the URL, publishable key, API URL and region.
  - Nothing secret is in `src`, `public` or `index.html`.
  - `.env*` files are git-ignored.
  - Request logs drop query strings.
  - Provider errors are trimmed to 200 characters.
- **CORS:** exact origins only, no credentials.
- **Open redirects:** none. Composio redirects are checked as `https:` on `*.composio.dev`.
- **Auth:** JWKS with ES256/RS256 only; issuer and audience checked; anonymous sign-ins refused.
- **RLS:**
  - Every public table has RLS on.
  - `anon` has nothing; `authenticated` has SELECT only.
  - The only view (`invoice_balances`) is `security_invoker`.
  - pgmq and Vault are closed to app roles.
  - No dynamic SQL except constant `format('%I')`.
- **Dependencies:** `npm audit` on the workspace lockfile (api + web, 313 packages) found **0 vulnerabilities**.

## S-17: Narrowing the sign-in scopes (Nasreen's steps)

Composio's managed apps can only ask for the scopes Composio's own app is approved for. To narrow them, each provider needs **your own OAuth app**, with its client id and secret and the scopes below entered in that provider's **Composio auth config**. Existing connections stay on their old auth config, so every business reconnects afterwards.

**Gmail** (read only):
1. **Create the OAuth client.** In Google Cloud Console, create (or pick) a project.
   - Go to **APIs & Services → Library** and enable the **Gmail API**.
   - Go to **APIs & Services → OAuth consent screen** and set the app up as **External**, with the app name, support email and privacy policy URL.
   - Under **Data access**, add only these scopes: `https://www.googleapis.com/auth/gmail.readonly`, `openid`, `https://www.googleapis.com/auth/userinfo.email`.
   - Go to **Credentials → Create credentials → OAuth client ID → Web application**.
   - Under **Authorized redirect URIs**, add the callback URL that Composio shows when you create a custom auth config.
2. **Create the Composio auth config.** In Composio's dashboard, open **Auth Configs → Create → Gmail**.
   - Choose **Use your own developer app**.
   - Paste the client id and secret.
   - Set **Scopes** to exactly the three above.
   - Save, and copy the new auth config id (`ac_…`).
3. **Point NoChase at it.** Put the new id in the function secret `COMPOSIO_GMAIL_AUTH_CONFIG_ID`, in **test** first: `npx supabase secrets set --project-ref <test-ref> COMPOSIO_GMAIL_AUTH_CONFIG_ID=ac_…`.
   - In the test app, connect a test mailbox.
   - Check Settings, a client's emails, a new-email alert, and Disconnect.
   - Then do the same for demo.
4. **Know Google's rules.** `gmail.readonly` is a **restricted** scope. While the app is in **Testing**, only the test users you list can sign in, and their sign-ins expire after 7 days. Going to **Production** needs Google's verification and a yearly third-party security assessment (CASA). Start that before real customers.

**Outlook** (read only):
1. **Register the app.** In Microsoft Entra admin center, go to **App registrations → New registration**.
   - Choose accounts in any organisational directory and personal Microsoft accounts.
   - Set the redirect URI to Composio's callback URL.
2. **Set the permissions.** Under **API permissions → Microsoft Graph → Delegated**, add `Mail.Read`, `User.Read` and `offline_access`, and remove anything else.
   - Under **Certificates & secrets**, create a client secret.
3. **Create the Composio auth config.** **Auth Configs → Create → Outlook → Use your own developer app**: the client id and secret, with scopes `Mail.Read User.Read offline_access`. Then set `COMPOSIO_OUTLOOK_AUTH_CONFIG_ID`, test first, as above.

**Xero** (read only):
1. **Create the app.** At developer.xero.com, go to **My Apps → New app (Web app)**, with Composio's callback as the redirect URI.
2. **Set the scopes.** Use `openid profile email offline_access accounting.invoices.read accounting.payments.read accounting.settings.read`.
   - Apps created after 2 March 2026 use Xero's granular scopes. Older apps used `accounting.transactions.read`.
   - Add `accounting.contacts.read` only if the sync reads contacts.
3. **Point NoChase at it.** In Composio: **Auth Configs → Create → Xero → own app**, with these scopes. Then set `COMPOSIO_XERO_AUTH_CONFIG_ID`.

**QuickBooks:** Intuit has **no read-only scope**. `com.intuit.quickbooks.accounting` always allows writes. Read-only is enforced in NoChase's code (the `READ_TOOLS` list, test M11-T07). Use your own Intuit app with only `com.intuit.quickbooks.accounting` (no payments scope) and tell customers plainly that access is read only by design, not by permission.

Sources: [Composio: controlling scopes](https://docs.composio.dev/docs/controlling-scopes), [Composio: managed vs own app](https://docs.composio.dev/docs/authentication/custom-app-vs-managed-app), [Composio: Google OAuth production readiness](https://docs.composio.dev/kb/guide/platform-google-oauth), [Xero granular scopes FAQ](https://developer.xero.com/faq/granular-scopes). Check the exact screen names in each console when doing it: consoles change.

## For other sessions (files this review doesn't own)
- **Frontend redesign session:** S-14, S-15, S-19, S-20, S-21, with the suggested fixes above.
- **Backend session:** none required. `routes-m11.ts` has the same patterns as m10 and is fine. S-22 (logging foreign task/service ids) needs a migration plus `routes-m6`/`m9` edits; it is left for a later pass.
- **Docs (`decisions.md`, `changelog.md`, M4b validation report):** record that S-11 reopens V4b-04, and that S-10 closes V10-A5.

## Not checked
- **The live sites** (demo or test Pages/Edge): headers, CORS preflight and the CSP were checked from code and tests only, not on `nochase.pages.dev` after a deploy. After deploying, check: sign-in, fonts, the invoice PDF, Composio connect/disconnect, and the console for CSP errors.
- **Cloud project settings** that only the dashboard shows: exposed schemas, sign-up, auth rate limits, the SMTP/email templates, Vault contents, function secrets (including `DATABASE_CA_CERT`).
- **Composio's own security,** Resend, OpenRouter (not configured), and the exchange-rate provider.
- **Load and denial-of-service testing** (limits were reviewed, not stress-tested). **Supabase Auth** brute-force settings.
- **The web app's runtime behaviour in a browser.** That pass was code review only.
- **The demo project:** the new migration is **not** applied there. Apply it after this PR passes review (back up first, as earlier milestones did).

## Tests run
- `npx tsc --noEmit -p .` (apps/api): clean.
- `npx vitest run test/security-2026-12.test.ts`: **11 passed, 1 todo (S-11)**, against the test project.
- Regression, after the migration was applied to the test project: m5 (sending), m1-audit (headers, limits, CORS), m2 (import, export), m10 (mailbox, webhook), m6 (replies, audit, team): **5 files, 144/144 passed**.
- `node scripts/prepare-edge.mjs` then `deno check index.ts` in `supabase/functions/api`: clean.
- `npm audit` (workspace): 0 vulnerabilities.
- The migration was applied to the test project with `apply-migration-test.mjs` (in this folder), which refuses any URL that isn't the test project. It is recorded in `supabase_migrations.schema_migrations` as `20261205000100`.
