# Milestone 4b: deploy the API to the TEST project (for Nasreen)

These steps need your Supabase login, so agents don't do them. **Test project only.** The demo project comes after the audit and your go.

Never paste secret values into chat, git or screenshots. Where a step says "a long random secret", make one with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## 1. Sign in to the Supabase CLI (once)
```powershell
npx supabase login
```

## 2. Vault secrets for the job tick (test project, SQL editor)
The jobs migration (`20261125001300_jobs_pgmq.sql`) is already applied to the test project. pg_cron runs `private.jobs_tick()` every minute, and it does nothing until these two secrets exist. In the **test** project → SQL editor:
```sql
select vault.create_secret('https://<test-ref>.supabase.co/functions/v1/api/jobs/run', 'nochase_jobs_url');
select vault.create_secret('<JOBS SECRET: a long random secret>', 'nochase_jobs_secret');
```

## 3. Function secrets (test project)
Use the same JOBS SECRET as in step 2. `DATABASE_URL` is the **restricted** `nochase_api` login, the same as `TEST_API_DATABASE_URL` in `apps/api/.env.test`, but through the **transaction pooler, port 6543**.

```powershell
npx supabase secrets set --project-ref <test-ref> DATABASE_URL="<nochase_api … :6543 …>" CORS_ORIGINS="http://localhost:5173" JOBS_SECRET="<same JOBS SECRET>"
```

## 4. Deploy
```powershell
node scripts/prepare-edge.mjs
npx supabase functions deploy api --project-ref <test-ref>
npx supabase functions deploy headers-probe --project-ref <test-ref>
```

## 5. Find the client-IP header, then tell me what it shows
Open `https://<test-ref>.supabase.co/functions/v1/headers-probe` in a browser. It lists header **names** only, for example `x-forwarded-for: looks like IP(s)`. Tell me what it shows. I'll pick the header and you set it:
```powershell
npx supabase secrets set --project-ref <test-ref> CLIENT_IP_HEADER="<header name>"
npx supabase functions delete headers-probe --project-ref <test-ref>
```

## 6. I run the checks against the deployed function
Once you tell me it's deployed, I'll run the smoke tests (health, sign-in, tenant separation, CORS, jobs) against `https://<test-ref>.supabase.co/functions/v1/api`. Then the 5,000-invoice load test, reading CPU time from **Edge Functions → api → Logs/Metrics**. You may need to share a screenshot of the CPU numbers, with no secrets in it.

## Later: after the gate, with your go
1. Repeat steps 2–4 on the **demo** project, with `CORS_ORIGINS` set to the web app's address.
2. Apply the migration to the demo project; I do that after the test project passes.
3. Set the web app's `VITE_API_URL` to `https://<demo-ref>.supabase.co/functions/v1/api`, and update the CSP `connect-src` (I change the files).
4. Check the live site (read-only), then remove the Render API service.
