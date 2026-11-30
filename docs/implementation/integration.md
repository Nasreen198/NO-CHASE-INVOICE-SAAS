# Integrations (integration.md)

**Providers come from the developer-confirmed stack (D1, D5; founder sign-off pending).**
- **Facts marked "official"** were read on the provider's own pages on 2026-11-22.
- **Credentials:** names only. You create every account and enter every key yourself.

## Supabase (Postgres + Auth)
| Item | Detail |
|---|---|
| Purpose | Data, RLS, login, direct screen reads |
| Data sent / received | All app data; user emails (synthetic and team members only) |
| Auth method | Supabase JWT (asymmetric keys, verified by the API via JWKS); anon key in the browser; service key only in the API |
| Env vars | `SUPABASE_URL`, `SUPABASE_ANON_KEY` (frontend), `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (session pooler) (backend) |
| Limits (official) | Free projects pause after 7 days of low activity (restore within 1 year); direct connection is IPv6-only on Free; built-in Auth email only to team members, about 2/hour; no automatic backups |
| Errors / fallback | Paused project → restore from dashboard; demo checklist pings it; manual `pg_dump` before demos |
| Security | RLS on every table; `security_invoker` views; service key never in the browser |
| Testing | Local Supabase for RLS tests (two users, two businesses) |
| Lock-in | Low: standard Postgres; Auth is the main dependency |
| Cost if upgraded | Pro plan (backups, no pausing): founder approval |

## Supabase Edge Functions (API, decision D42, Milestone 4b)
| Item | Detail |
|---|---|
| Purpose | Runs the NoChase API (`supabase/functions/api`, the Fastify app from `apps/api/src` copied by `scripts/prepare-edge.mjs`) |
| Auth / env | Function secrets `DATABASE_URL` (restricted `nochase_api`, transaction pooler 6543), `CORS_ORIGINS`, `JOBS_SECRET`, `CLIENT_IP_HEADER`; `SUPABASE_URL` provided. `verify_jwt = false`: the app verifies tokens itself |
| Limits (Supabase docs, 2026-11-25) | 2 s CPU per request, 150 s wall clock (free), 256 MB memory, 5 MB server-side bundle; 500,000 invocations/month free. Measured CPU ≤ ~0.3 s at 5,000 invoices |
| Jobs | pgmq queue `nochase_jobs`; pg_cron `nochase-jobs-tick` every minute → `private.jobs_tick()` → pg_net POST `/jobs/run` with the Vault secrets `nochase_jobs_url` / `nochase_jobs_secret` |
| Deploy | `docs/implementation/milestone-04b-supabase-edge-api/deploy-guide.md` (test project first) |

## ExchangeRate-API open access (exchange rates, decision D57, Milestone 8)
| Item | Detail |
|---|---|
| Purpose | Daily rates so the dashboard can show totals converted into the home currency (display only, CHG-20) |
| Data sent / received | Sent: nothing but the base code "USD" in the URL. Received: about 160 rates per day |
| Endpoint / auth | `GET https://open.er-api.com/v6/latest/USD`; no account, no key |
| Terms | Free; asks for a visible credit ("Rates by Exchange Rate API"), shown under the dashboard figures; updates once a day |
| Called by | The `fx_refresh` background job only: queued with the nightly check (01:30 UTC), or once by the operator after a deploy (`select private.enqueue_fx_refresh()`) |
| Checks | 10 s time limit; answer over 1 MB, not JSON, `result` not `success`, base not USD, no update time or fewer than 100 currencies → refused, nothing saved (audit V8-A2, A7) |
| Storage | `public.fx_rates` (units per 1 USD, per day, 30 days kept); written only through `private.fx_save` by the worker login |
| Failure / fallback | Rates older than 7 days aren't used; the dashboard then shows one currency at a time with a note. Failed runs show on the staff health screen (`private.fx_status`, V8-A1) |
| Lock-in | None: any daily rates source in the same "per USD" shape can replace it |
| Cost if upgraded | Not needed for daily rates |

## Composio (business mailbox, read only; decision D67, Milestone 10)
| Item | Detail |
|---|---|
| Purpose | Connect one business mailbox (Gmail first, Outlook next) so NoChase can show each client's emails and list new client emails to confirm. **Read only:** reminders are still sent by NoChase through Resend |
| Data sent / received | Sent: Composio's connection id, the business id (as Composio's user id), Gmail search queries made of the client's contact emails. Received: message headers, subject and a text preview, shown and then forgotten. **Nothing of the email is stored in NoChase**, only markers (message id, sender, time, client) |
| Auth | REST v3.1 at `https://backend.composio.dev/api/v3.1` with header `x-api-key`. Composio's managed Google sign-in (no Google review needed for the demo; the consent screen shows "Composio"). Tokens stay at Composio |
| Calls | `POST /connected_accounts/link`, `GET /connected_accounts/{id}`, `DELETE /connected_accounts/{id}?revoke_on_delete=true`, `POST /tools/execute/{slug}` for `GMAIL_GET_PROFILE`, `GMAIL_FETCH_EMAILS`, `GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID` |
| Webhook | `POST /webhooks/composio`: `webhook-id`, `webhook-timestamp`, `webhook-signature` (HMAC-SHA256, base64, over `id.timestamp.body`), 5-minute tolerance; unsigned or wrong → 401; the trigger is `GMAIL_NEW_GMAIL_MESSAGE` (about 1–2 minutes after the mail lands) |
| Env vars (function secrets, set by Nasreen) | `COMPOSIO_API_KEY`, `COMPOSIO_GMAIL_AUTH_CONFIG_ID`, `COMPOSIO_WEBHOOK_SECRET`, `WEB_APP_URL` (where the sign-in returns). Without them, email is simply off |
| Free tier | Hobby plan: about 100,000 tool calls and 50,000 trigger events a month per recent sources (older pages say 20,000); check the live pricing page |
| Privacy | Email content passes through Composio (US; SOC 2 Type II); its "Don't store data" setting is switched on; standard plans don't promise zero retention. Synthetic data and test mailboxes only in the demo |
| Failure | Composio down or the mailbox signed out: the client page and the new-email list say so plainly; everything else in NoChase works |
| Live test (2026-11-30) | Passed on the test project: link, status, `GMAIL_GET_PROFILE`, `GMAIL_FETCH_EMAILS`, `GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID`, `POST /trigger_instances/GMAIL_NEW_GMAIL_MESSAGE/upsert` (needs `user_id` = business id), signed webhook in about 30 s. Scopes: Composio's default Gmail config asks for full mail plus contacts and profile; narrow to read-only before real customers |
| Lock-in | Medium: an adapter (`apps/api/src/mail.ts`) keeps Composio behind one interface |

## Cloudflare Pages (web app, decision D41)
| Item | Detail |
|---|---|
| Purpose | Hosts the static web app at `https://nochase.pages.dev` (live since 2026-11-26) |
| Auth / env | Cloudflare account (Nasreen), connected to the GitHub repository; builds `main`. Build env: `NODE_VERSION=24`, `VITE_API_URL` (demo Edge Function), `VITE_API_REGION=eu-west-1`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable key only) |
| Build | `npm ci --include=dev && npm run build -w @nochase/web`, output `apps/web/dist` |
| Security headers | `apps/web/public/_headers` (CSP: the browser talks only to `*.supabase.co`) |
| Limits | Free plan: 500 builds a month; never sleeps. Preview builds per branch can't call the API (CORS lists exact addresses) |
| Steps | `docs/implementation/hosting-cloudflare.md` |

## Render: retired
- **Retired 2026-11-26 (D41):** the API service and the static site were deleted by Nasreen.
- **Repository:** `render.yaml` removed.
- **Records:** earlier milestone reports still describe the Render period.

## Resend (email)
| Item | Detail |
|---|---|
| Purpose | Send approved reminder emails |
| Data sent | Recipient, subject, body, reply-to (business email), sender name, idempotency key |
| Data received | Message id; delivery events by webhook (verified) |
| Auth | API key (`RESEND_API_KEY`), server only |
| Limits (official) | Free: 3,000/month, 100/day, 3 domains; **without a verified domain, only the account's own email can receive**; inbound mail counts towards the monthly quota |
| Idempotency | `draft_id:content_hash` |
| Retry | No automatic retry; user retry re-runs the final re-check |
| Timeout | 10 s, then `failed` |
| Sandbox | Simulation addresses `delivered@`, `bounced@`, `complained@resend.dev` for tests |
| Fallback | Daily limit → "Waiting for quota" until the next day |
| Lock-in | Low: behind `EmailProvider`; Amazon SES later |

## Twilio (WhatsApp): ON HOLD
**On hold (Razeen, 2026-11-23):** WhatsApp is not core and is not built in the MVP; it is a post-MVP extra. Nothing below is set up or built; kept for later.
| Item | Detail |
|---|---|
| Purpose | Demo WhatsApp reminders to joined testers; replies and delivery status |
| Data sent | Tester phone (E.164), message text, idempotency key |
| Auth | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, sandbox number; signature check on webhooks |
| Limits (official) | Sandbox: **custom templates not allowed**; free-form only within 24 h after the tester's last message; session expires 3 days after joining; 1 message every 3 s; testing only, not production; trial 100 WhatsApp messages; sandbox activated in the legacy Console |
| Webhooks | Inbound messages (replies, STOP) and status callbacks, signature-verified |
| Failure behaviour | Error 63015 (not joined) → `failed` "Tester not joined"; outside window → blocked "Window closed: ask tester to message the sandbox" |
| Fallback | Email |
| Lock-in | Medium: behind `WhatsAppProvider`; Meta Cloud API later |
| Cost if real | Registered sender + per-message charges: founder approval |

## OpenRouter (AI, P1)
| Item | Detail |
|---|---|
| Purpose | Reply category suggestion; wording suggestion |
| Data sent | **Reply suggestion:** the reply after redaction (emails, phones, UPI/PAN/GSTIN/IBAN, long numbers and links removed; dates and normal amounts kept) plus FACTS = today's date and the client's open invoices (number, currency, balance), **no names or emails**. **Wording:** only the lines without facts. Every line with a name, number or email stays in NoChase as a placeholder (M7). Nothing is stored except a call count with model and token counts |
| Auth | `OPENROUTER_API_KEY`; model name `OPENROUTER_MODEL` (a `:free` model) |
| Limits | Free models: 20 requests/min, 50/day **per account** (from PRD §11; not re-checked today) |
| Controls | Per-business cap 10/day, global stop 45/day (D15); JSON schema output; validation by code |
| Failure / fallback | 429/402/5xx/invalid JSON → "AI help isn't available", and the manual form works. No key or model set → "AI help isn't set up" (AI off) |
| Privacy | `provider.data_collection: deny`; free endpoints may log prompts, so no real client text. **To check at setup (V7-09):** with "deny", some `:free` models may have no allowed provider. If every call fails, pick a `:free` model that has one; don't drop "deny" |
| Lock-in | Low: model name is a setting |
