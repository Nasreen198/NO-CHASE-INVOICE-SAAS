// M4b-T07 (deployed TEST project): a job queued in the database is run by pg_cron -> pg_net -> /jobs/run, with no help.
//   node apps/api/test-edge/cron-check.mjs
// M4b-T07: a job queued directly (test project) is run by pg_cron -> pg_net -> deployed /jobs/run, with no help.
import pg from "pg";
process.loadEnvFile(new URL("../.env.test", import.meta.url));
if (process.env.TEST_DATA_ALLOWED !== "yes") throw new Error("test project only");
const strip = (u) => u.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
const p = new pg.Pool({ connectionString: strip(process.env.TEST_DATABASE_URL), ssl: { rejectUnauthorized: false }, max: 1 });
const c = await p.connect(); // no signed-in user here: an empty claims context (the API always has one)
await c.query("select set_config('request.jwt.claims', '{}', false)");
const id = (await c.query(`select private.job_enqueue('noop', '{"by":"cron-check"}')::text id`)).rows[0].id;
c.release();
console.log("queued job", id, "at", new Date().toISOString());
const t0 = Date.now(); let done = false;
while (!done && Date.now() - t0 < 150_000) {
  await new Promise((r) => setTimeout(r, 10_000));
  done = (await p.query("select count(*)::int n from pgmq.a_nochase_jobs where msg_id = $1::bigint", [id])).rows[0].n === 1;
}
console.log(done ? `PASS: ran by itself after ${Math.round((Date.now() - t0) / 1000)} s` : "FAIL: not run within 150 s");
const runs = await p.query("select status, return_message, start_time from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname = 'nochase-jobs-tick' order by start_time desc limit 3");
console.log("last cron runs:", JSON.stringify(runs.rows.map((r) => [r.status, String(r.return_message).slice(0, 60)])));
const net = await p.query("select status_code, left(coalesce(error_msg, ''), 80) err from net._http_response order by created desc limit 3");
console.log("last pg_net calls:", JSON.stringify(net.rows));
await p.end();
