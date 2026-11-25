# Proposal: run the API on Supabase Edge Functions instead of Render (D42)

**Asked by:** Nasreen, 2026-11-25. **For:** Razeen's decision.

**Spike:** branch `spike-supabase-edge`. It used the **test** project only and synthetic data, and deployed nothing.

## Short answer
**It works, and it's smaller than a rewrite.**
- Our **existing API code ran unchanged** under Deno, the engine behind Supabase Edge Functions.
- It connected to the test database and passed every check below.
- The move is mainly a thin wrapper (`supabase/functions/api/index.ts`) plus moving the background jobs.
- **What it gives us:** no more Render server that sleeps (Render takes up to a minute to wake), and everything in one provider (Supabase).

## What was tested
These ran on a computer outside the EU, against the test database in the EU.

| Check | Result |
|---|---|
| Existing Fastify API, `pg`, `jose` and our rules running under Deno 2.8 | Works unchanged |
| Sign-in token check (JWKS) | Real token accepted; forged token → 401 |
| Row-level security and `withUser` (restricted `nochase_api` login) | Works; writes and reads as the user |
| Tenant separation | Business B gets **404** on business A's invoice and sees **0** of A's 5,000 invoices |
| Real HTTP through the Edge entry file (`Deno.serve`) | Health 200, sign-in, write, read |
| CORS | Allowed origin OK; a foreign origin gets no permission |
| Bundle for upload (without our `node_modules`) | **2.1 MB** (limit 5 MB server-side, 20 MB from the CLI) |

## CPU time against Supabase's limit
Supabase allows **2 s of CPU per request**; waiting for the database doesn't count. The table shows the CPU each request used, with 5,000 invoices in one business:

| Request | CPU |
|---|---|
| Import preview, 5,000 invoice rows | 250 ms |
| Import commit, 5,000 rows | 234 ms |
| Payments import, preview and commit (1,000 rows) | 63 ms + 171 ms |
| Dashboard overview (rules over all 5,000) | 219 ms |
| Priority list | 266 ms |
| Needs you today | 125 ms |
| Sidebar counts | 125 ms |
| Invoice list (100) | 15 ms |

**Every request is under about 0.3 s, so there's a wide margin under 2 s.**
- **Wall time:** 3–17 s here, almost all of it the long distance to the EU database.
- **In Supabase:** the function would run next to the database, so wall time should drop a lot. The limit is 150 s on the free plan.
- **To re-measure** once the function is deployed to the test project.

## What's still open
| Item | Why | Who |
|---|---|---|
| **Deploy the function to the test project and repeat the tests** | Real Edge Runtime, real cold start and real latency. Needs a Supabase CLI login and function secrets | **Nasreen** (agents don't sign in) |
| **Background jobs** | pg-boss needs a server that keeps running. Replace it with **pg_cron** (daily job) and **Supabase Queues/pgmq** (sending). Plan before Milestone 5 so sending is built once | Planned work |
| **Client IP for rate limiting** | Which header Supabase's edge sets for the real client IP (today Render's Cloudflare sets `cf-connecting-ip`). Without it, the rate limit can't tell users apart | Check on deploy |
| **Database pooler** | Use Supabase's transaction pooler (port 6543). `withUser` uses transaction-local settings and `pg` uses unnamed statements, so it fits; confirm on deploy | Check on deploy |
| **Type-checking under Deno** | Add the `@types/pg` mapping to `deno.json` (110 type warnings without it; our Node type-check already covers this code) | Small |
| **Free-plan pause** | A free Supabase project pauses after 7 days unused. That's the same as today | Known |

## Options for Razeen
- **A. Keep the API on Render.**
  - Free plan: it sleeps, with up to a 1-minute wait.
  - Always-on: about $7/month.
  - No work.
- **B. Move the API to Supabase Edge Functions (recommended if he wants one provider and no sleeping):**
  - About **1 week**: wrapper, deploy and re-test on the test project, rate-limit header, plus replacing pg-boss with pg_cron and Queues.
  - Then a re-audit, as its own small milestone **before Milestone 5**.
  - Free plan covers 500,000 calls a month.
- **C. Move it to Cloudflare Workers.**
  - Costs about $5/month.
  - Bigger change: Cloudflare doesn't host our database, so it needs Hyperdrive or another connection layer.
  - Not recommended now that B is proven.

**The web app** can go to Cloudflare Pages (D41, prepared and paused) whichever API option is chosen.
