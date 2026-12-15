#!/usr/bin/env node
/**
 * Removes leftover data from earlier test runs on the TEST project (never the demo project).
 *
 *   node scripts/cleanup-test-data.mjs                 -> dry run: counts only, nothing is changed
 *   node scripts/cleanup-test-data.mjs --apply         -> deletes it
 *   node scripts/cleanup-test-data.mjs --hours 6 ...   -> only data older than 6 hours (default 2), so a test run
 *                                                         that is going on right now is not touched
 *
 * Why: every test run creates new synthetic businesses and sign-ins and leaves them behind. Hundreds of them make
 * the nightly check (01:30 UTC) queue a job per business, and the daily-check tests then wait behind that queue.
 *
 * What goes (all older than the cut-off):
 *   - every test business (all its members are @example.com test sign-ins), with everything in it (its audit log
 *     rows first: they block the delete on purpose). A business with any other sign-in is kept;
 *   - queued jobs of those businesses;
 *   - test sign-ins (…@example.com) that no longer belong to any business.
 * Everything else stays, including any sign-in that is not an @example.com test address.
 * The connection string comes from apps/api/.env.test and is never printed.
 */
import pg from "pg";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DEMO_REF = "ikaavqmrfbjlokujauag";
const root = resolve(import.meta.dirname, "..");
const unquote = (v) => v.trim().replace(/^(['"])(.*)\1$/, "$2");
const env = Object.fromEntries(readFileSync(join(root, "apps/api/.env.test"), "utf8").split(/\r?\n/)
  .filter((l) => l.includes("=") && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), unquote(l.slice(l.indexOf("=") + 1))]));

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const hi = args.indexOf("--hours");
const hours = hi >= 0 ? Number(args[hi + 1]) : 2;
if (!Number.isFinite(hours) || hours < 1) { console.log("--hours must be a number, at least 1"); process.exit(2); }

const url = env.TEST_DATABASE_URL ?? "";
const ref = env.TEST_PROJECT_REF ?? "";
if (!ref || !url.includes(ref) || url.includes(DEMO_REF) || ref === DEMO_REF) {
  console.log("Refusing: this only runs against the TEST project (TEST_DATABASE_URL must contain TEST_PROJECT_REF, never the demo project).");
  process.exit(2);
}

const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  const cutoff = (await c.query("select now() - make_interval(hours => $1::int) as t", [hours])).rows[0].t;
  // Only test businesses: one with any member whose sign-in is not an @example.com test address is kept (a person's own).
  const { rows: biz } = await c.query(
    `select b.id from public.businesses b where b.created_at < $1
        and not exists (select 1 from public.memberships m join auth.users u on u.id = m.user_id
                         where m.business_id = b.id and u.email not like '%@example.com')
      order by b.created_at`, [cutoff]);
  const ids = biz.map((b) => b.id);
  const count = async (sql, p) => (await c.query(sql, p)).rows[0].n;
  const stats = {
    businesses: ids.length,
    invoices: await count("select count(*)::int n from public.invoices where business_id = any($1::uuid[])", [ids]),
    audit_rows: await count("select count(*)::int n from public.audit_events where business_id = any($1::uuid[])", [ids]),
    queued_jobs: await count("select count(*)::int n from pgmq.q_nochase_jobs where message->>'business_id' = any($1::text[])", [ids]),
    businesses_kept: await count("select count(*)::int n from public.businesses where not (id = any($1::uuid[]))", [ids]),
  };
  const userSql = `from auth.users u where u.email like '%@example.com' and u.created_at < $1
      and not exists (select 1 from public.memberships m where m.user_id = u.id and not (m.business_id = any($2::uuid[])))`;
  stats.test_signins = await count(`select count(*)::int n ${userSql}`, [cutoff, ids]);
  stats.signins_kept = await count("select count(*)::int n from auth.users") - stats.test_signins;
  console.log(`${apply ? "Deleting" : "Dry run (nothing changed)"}: data older than ${hours} h on the test project`);
  console.log(JSON.stringify(stats, null, 1));
  if (!apply) { console.log("Run again with --apply to delete."); process.exit(0); }

  // Businesses in small batches, each in its own transaction (short locks; a failure keeps what was already done).
  let done = 0;
  for (let i = 0; i < ids.length; i += 20) {
    const batch = ids.slice(i, i + 20);
    await c.query("begin");
    try {
      // Lock the businesses first: a job running right now (the scheduled tick or a local API) could otherwise add an
      // audit row between the two deletes below; with the lock its write waits, then finds the business gone.
      await c.query("select id from public.businesses where id = any($1::uuid[]) order by id for update", [batch]);
      await c.query("delete from pgmq.q_nochase_jobs where message->>'business_id' = any($1::text[])", [batch]);
      await c.query("delete from public.audit_events where business_id = any($1::uuid[])", [batch]);
      await c.query("delete from public.businesses where id = any($1::uuid[])", [batch]);
      await c.query("commit");
      done += batch.length;
      process.stdout.write(`\rbusinesses deleted: ${done}/${ids.length}`);
    } catch (e) {
      await c.query("rollback");
      throw e;
    }
  }
  if (ids.length) process.stdout.write("\n");

  // Test sign-ins with no business left. Batches; a batch that fails (a row elsewhere still points at a user) is
  // retried one by one and the users that can't go are kept and counted.
  const { rows: users } = await c.query(`select u.id ${userSql}`, [cutoff, []]);
  let gone = 0, kept = 0;
  for (let i = 0; i < users.length; i += 100) {
    const batch = users.slice(i, i + 100).map((u) => u.id);
    try {
      gone += (await c.query("delete from auth.users where id = any($1::uuid[]) and email like '%@example.com'", [batch])).rowCount;
    } catch {
      for (const id of batch) {
        try { gone += (await c.query("delete from auth.users where id = $1 and email like '%@example.com'", [id])).rowCount; }
        catch { kept += 1; }
      }
    }
    process.stdout.write(`\rtest sign-ins deleted: ${gone}/${users.length}`);
  }
  if (users.length) process.stdout.write("\n");
  console.log(`done: ${done} businesses and ${gone} test sign-ins removed${kept ? `; ${kept} sign-ins kept (still referenced)` : ""}`);
} finally {
  await c.end();
}
