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

## Render
| Item | Detail |
|---|---|
| Purpose | Static site (web app) only. The API service was **retired on 2026-11-25** (suspended by Nasreen) after the switch to Supabase Edge Functions (D42) |
| Auth / env | Render account; secrets as environment variables |
| Limits | Free web service sleeps after 15 min without requests, about 1 min to wake; 750 instance-hours/month |
| Failure behaviour | Cold start → login warm-up `GET /health`, loading placeholders; a sleeping service delays pg-boss schedules → "Run daily job now" |
| Monitoring | Render logs; structured JSON logs; job summary on the dashboard |
| Cost if upgraded | Starter (always on): founder approval |

**Render facts learned in Milestone 1 (2026-11-22/23):**
- `fromService ... property: host` gives the *internal* service name (e.g. `nochase-api`), not the public `onrender.com` address. Public URLs are set explicitly in `render.yaml`.
- Service environment variables also apply at **build** time: with `NODE_ENV=production`, `npm ci` skips devDependencies (TypeScript), so builds use `npm ci --include=dev`. CI reproduces this.
- Render sets `RENDER=true`; the API then listens on all interfaces and trusts Render's proxy for client IPs (rate limits).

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
| Data sent | Redacted, synthetic text and the facts snapshot only |
| Auth | `OPENROUTER_API_KEY`; model name `OPENROUTER_MODEL` (a `:free` model) |
| Limits | Free models: 20 requests/min, 50/day **per account** (from PRD §11; not re-checked today) |
| Controls | Per-business cap 10/day, global stop 45/day (D15); JSON schema output; validation by code |
| Failure / fallback | 429/402/5xx/invalid JSON → templates or the manual form |
| Privacy | `data_collection: deny`; free endpoints may log prompts, so no real client text |
| Lock-in | Low: model name is a setting |
