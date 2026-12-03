// Applies ONE migration file to the TEST Supabase project and records it in supabase_migrations.schema_migrations,
// in one transaction. Never the demo project: the URL must contain TEST_PROJECT_REF and not DEMO_PROJECT_REF.
//   node docs/implementation/security-review-2026-12/apply-migration-test.mjs supabase/migrations/<file>.sql
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const pg = createRequire(resolve(root, "package.json"))("pg");
process.loadEnvFile(resolve(root, "apps/api/.env.test"));
const { TEST_DATABASE_URL: url = "", TEST_PROJECT_REF: ref = "", DEMO_PROJECT_REF: demo = "ikaavqmrfbjlokujauag", TEST_DATA_ALLOWED } = process.env;
if (TEST_DATA_ALLOWED !== "yes" || !ref || !url.includes(ref) || url.includes(demo) || ref === demo) {
  throw new Error("Refusing: TEST_DATABASE_URL must belong to the test project (never the demo project).");
}
const file = process.argv[2];
const m = /^(\d{14})_(.+)\.sql$/.exec(basename(file ?? ""));
if (!m) throw new Error("Give a migration file named <14 digits>_<name>.sql");
const sql = readFileSync(resolve(root, file), "utf8");

const c = new pg.Client({ connectionString: url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, ""), ssl: { rejectUnauthorized: false } });
await c.connect();
try {
  const { rows } = await c.query("select 1 from supabase_migrations.schema_migrations where version = $1", [m[1]]);
  if (rows.length) { console.log(`${m[1]} is already applied to the test project`); process.exit(0); }
  await c.query("begin");
  await c.query(sql);
  await c.query("insert into supabase_migrations.schema_migrations (version, name, statements) values ($1, $2, $3)", [m[1], m[2], [sql]]);
  await c.query("commit");
  console.log(`applied ${m[1]}_${m[2]} to the test project (${ref})`);
} catch (e) {
  await c.query("rollback").catch(() => undefined);
  console.error(`not applied: ${e.message}`);
  process.exitCode = 1;
} finally {
  await c.end();
}
