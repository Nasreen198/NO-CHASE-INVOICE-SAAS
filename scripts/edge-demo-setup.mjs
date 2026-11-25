// Milestone 4b switch, run by Nasreen: prepares the DEMO project for the API Edge Function (decision D42).
//   node scripts/edge-demo-setup.mjs
// 1. Writes apps/api/.env.edge-demo (git-ignored) with CORS_ORIGINS, CLIENT_IP_HEADER and a fresh JOBS_SECRET.
//    DATABASE_URL is kept if already filled in; otherwise a placeholder line is written for you to fill
//    (the demo's restricted nochase_api login, the same as Render's DATABASE_URL but with port 6543).
// 2. Stores the job address and the same secret in the DEMO project's Vault.
// Prints no secret values.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";

const root = resolve(import.meta.dirname, "..");
process.loadEnvFile(resolve(root, "apps/api/.env.demo"));
const ref = process.env.DEMO_PROJECT_REF ?? "";
if (!ref || !process.env.DEMO_DATABASE_URL?.includes(ref)) throw new Error("Refusing: DEMO_DATABASE_URL must belong to DEMO_PROJECT_REF");

const file = resolve(root, "apps/api/.env.edge-demo");
const old = existsSync(file) ? Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)])) : {};
const dbFilled = !!old.DATABASE_URL && !old.DATABASE_URL.startsWith("PASTE");
if (dbFilled) {
  const u = new URL(old.DATABASE_URL);
  if (!u.username.startsWith("nochase_api.") || !u.username.endsWith(ref) || u.port !== "6543") {
    throw new Error(`DATABASE_URL in ${file} must be the demo's nochase_api login (user nochase_api.${ref}) on port 6543`);
  }
}
const secret = randomBytes(32).toString("base64url");
writeFileSync(file, [
  `DATABASE_URL=${dbFilled ? old.DATABASE_URL : "PASTE the demo nochase_api URL here (from Render's DATABASE_URL, port changed to 6543)"}`,
  "CORS_ORIGINS=https://nochase-web.onrender.com",
  "CLIENT_IP_HEADER=cf-connecting-ip",
  `JOBS_SECRET=${secret}`,
  "",
].join("\n"), { mode: 0o600 });
console.log(`1/2 wrote ${file} (git-ignored)${dbFilled ? "" : " -- fill in DATABASE_URL before uploading"}`);

const strip = (u) => u.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
const pool = new pg.Pool({ connectionString: strip(process.env.DEMO_DATABASE_URL), ssl: { rejectUnauthorized: false }, max: 1 });
try {
  const who = (await pool.query("select current_user as u")).rows[0].u;
  if (who !== "postgres") throw new Error(`DEMO_DATABASE_URL logs in as "${who}"; it must be the owner login (postgres.${ref}).`);
  const put = async (name, value) => {
    const { rows } = await pool.query("select id from vault.decrypted_secrets where name = $1", [name]);
    if (rows[0]) await pool.query("select vault.update_secret($1, $2)", [rows[0].id, value]);
    else await pool.query("select vault.create_secret($1, $2)", [value, name]);
  };
  await put("nochase_jobs_url", `https://${ref}.supabase.co/functions/v1/api/jobs/run?forceFunctionRegion=eu-west-1`);
  await put("nochase_jobs_secret", secret);
  console.log("2/2 stored the job address and secret in the demo project's Vault");
} finally {
  await pool.end();
}
console.log(dbFilled
  ? `\nNext: npx supabase secrets set --project-ref ${ref} --env-file apps/api/.env.edge-demo`
  : `\nNext: open ${file}, replace the DATABASE_URL placeholder, save, then run this script again.`);
