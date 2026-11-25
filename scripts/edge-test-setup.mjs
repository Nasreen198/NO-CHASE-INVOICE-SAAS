// Milestone 4b helper, run by Nasreen: prepares the TEST project for the API Edge Function.
//   node scripts/edge-test-setup.mjs
// 1. Writes apps/api/.env.edge-test (git-ignored): DATABASE_URL = TEST_API_DATABASE_URL on port 6543
//    (transaction pooler), CORS_ORIGINS, and a fresh random JOBS_SECRET.
// 2. Stores the job address and the same secret in the TEST project's Vault (replacing any earlier ones).
// Prints no secret values. Refuses anything but the test project.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const root = resolve(import.meta.dirname, "..");
process.loadEnvFile(resolve(root, "apps/api/.env.test"));
const e = process.env;
const ref = e.TEST_PROJECT_REF ?? "";
if (e.TEST_DATA_ALLOWED !== "yes" || !ref || (e.DEMO_PROJECT_REF && e.DEMO_PROJECT_REF === ref)) throw new Error("Refusing: not the test project");
if (!e.TEST_API_DATABASE_URL?.includes(ref) || !e.TEST_DATABASE_URL?.includes(ref)) throw new Error("Refusing: database URLs must belong to the test project");

const apiDb = e.TEST_API_DATABASE_URL.replace(/:5432\//, ":6543/");
if (!apiDb.includes(":6543/")) throw new Error("Could not switch the API database URL to port 6543 (transaction pooler)");
const secret = randomBytes(32).toString("base64url");
const file = resolve(root, "apps/api/.env.edge-test");
writeFileSync(file, `DATABASE_URL=${apiDb}\nCORS_ORIGINS=http://localhost:5173\nJOBS_SECRET=${secret}\n`, { mode: 0o600 });
console.log(`1/2 wrote ${file} (git-ignored)`);

const strip = (u) => u.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
const pool = new pg.Pool({ connectionString: strip(e.TEST_DATABASE_URL), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const who = (await pool.query("select current_user as u")).rows[0].u;
  if (who !== "postgres") {
    throw new Error(`TEST_DATABASE_URL in apps/api/.env.test logs in as "${who}", but it must be the OWNER login (postgres.${ref}, session pooler, port 5432). Restore it from the Supabase dashboard (Connect), then run this again.`);
  }
  // Create, or update in place if it already exists (vault.update_secret keeps the same id).
  const put = async (name, value) => {
    const { rows } = await pool.query("select id from vault.decrypted_secrets where name = $1", [name]);
    if (rows[0]) await pool.query("select vault.update_secret($1, $2)", [rows[0].id, value]);
    else await pool.query("select vault.create_secret($1, $2)", [value, name]);
  };
  // forceFunctionRegion: run the job call next to the database (eu-west-1), like the web app does (x-region).
  await put("nochase_jobs_url", `https://${ref}.supabase.co/functions/v1/api/jobs/run?forceFunctionRegion=eu-west-1`);
  await put("nochase_jobs_secret", secret);
  console.log("2/2 stored the job address and secret in the test project's Vault");
} finally {
  await pool.end();
}
console.log(`\nNext: npx supabase secrets set --project-ref ${ref} --env-file apps/api/.env.edge-test`);
