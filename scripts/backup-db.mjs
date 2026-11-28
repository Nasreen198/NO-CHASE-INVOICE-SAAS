#!/usr/bin/env node
/**
 * NFR-BACKUP / M7-T19: manual backup of a NoChase database (no pg_dump or Docker needed).
 *
 *   node scripts/backup-db.mjs demo            -> backups/demo-<time>/   (one JSON-lines file per table + manifest.json)
 *   node scripts/backup-db.mjs test
 *   node scripts/backup-db.mjs check <folder>  -> checks the backup can be restored: every link between tables points
 *                                                 at a row that is in the backup; for a TEST backup also that every file
 *                                                 loads into a TEMPORARY schema on the TEST project with its row count
 *                                                 (demo data is never copied into the test project)
 *
 * What is backed up (read-only, one repeatable-read transaction, so everything is from the same moment):
 *   - every table in the public schema;
 *   - auth.users: id, email and created_at only (no passwords or tokens; sign-ins are re-created by the operator);
 *   - private.staff (who may open the staff health screen).
 * The schema is in git (supabase/migrations); the manifest lists the source's migrations. Restore = apply the same
 * migrations to an empty project, re-create the sign-ins with the same ids, then load the files in the manifest's
 * order. Backups can contain contact emails: backups/ is git-ignored; keep it off shared drives.
 * Connection strings come from apps/api/.env.test / .env.demo and are never printed.
 */
import pg from "pg";
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const NAME = /^[a-z_][a-z0-9_]*$/; // table names from a manifest are checked before use (audit M7-18)
const q = (id) => { if (!NAME.test(id)) throw new Error(`Unexpected table name: ${id}`); return pg.escapeIdentifier(id); };
const unquote = (v) => v.trim().replace(/^(['"])(.*)\1$/, "$2");
const env = (file) => Object.fromEntries(readFileSync(join(root, "apps/api", file), "utf8").split(/\r?\n/)
  .filter((l) => l.includes("=") && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), unquote(l.slice(l.indexOf("=") + 1))]));
const connect = async (target) => {
  const e = target === "demo" ? env(".env.demo") : env(".env.test");
  const url = target === "demo" ? e.DEMO_DATABASE_URL : e.TEST_DATABASE_URL;
  if (!url) throw new Error(`No database setting for ${target}`);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  if ((await c.query("select current_user as u")).rows[0].u !== "postgres") throw new Error("The backup needs the owner login (it must see every row)");
  return c;
};

/** Extra tables outside public: file name -> query. */
const EXTRA = {
  auth_users: "select id, email, created_at from auth.users",
  private_staff: "select * from private.staff",
};

/** Foreign keys of the public schema (incl. those pointing at auth.users), as file -> file links. */
async function foreignKeys(c) {
  const { rows } = await c.query(`
    select cl.relname as child, a.attname as child_col,
           case when pn.nspname = 'auth' and pc.relname = 'users' then 'auth_users' else pc.relname end as parent,
           pa.attname as parent_col
      from pg_constraint k
      join pg_class cl on cl.oid = k.conrelid join pg_namespace cn on cn.oid = cl.relnamespace
      join pg_class pc on pc.oid = k.confrelid join pg_namespace pn on pn.oid = pc.relnamespace
      join lateral unnest(k.conkey, k.confkey) as u(ck, pk) on true
      join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.ck
      join pg_attribute pa on pa.attrelid = k.confrelid and pa.attnum = u.pk
     where k.contype = 'f' and cn.nspname = 'public' and (pn.nspname = 'public' or (pn.nspname = 'auth' and pc.relname = 'users'))
       and array_length(k.conkey, 1) = 1`);
  return rows;
}

/** Public tables in an order that respects foreign keys (parents first). */
async function tableOrder(c) {
  const { rows: tables } = await c.query("select tablename from pg_tables where schemaname = 'public' order by tablename");
  const fks = await foreignKeys(c);
  const names = tables.map((t) => t.tablename);
  const deps = new Map(names.map((n) => [n, new Set(fks.filter((f) => f.child === n && names.includes(f.parent) && f.parent !== n).map((f) => f.parent))]));
  const out = [];
  while (out.length < names.length) {
    const next = names.filter((n) => !out.includes(n) && [...deps.get(n)].every((p) => out.includes(p)));
    if (!next.length) { out.push(...names.filter((n) => !out.includes(n))); break; } // a cycle: keep the rest as is
    out.push(...next);
  }
  return out;
}

async function backup(target) {
  const c = await connect(target);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const dir = join(root, "backups", `${target}-${stamp}`);
  mkdirSync(dir, { recursive: true });
  try {
    await c.query("begin isolation level repeatable read read only");
    const order = await tableOrder(c);
    const counts = {};
    const dump = async (file, sql) => {
      // one JSON object per line; numbers are written exactly as stored (bigint money stays exact in the file)
      const { rows } = await c.query(`select row_to_json(x)::text as j from (${sql}) x`);
      writeFileSync(join(dir, `${file}.jsonl`), rows.map((r) => r.j).join("\n") + (rows.length ? "\n" : ""));
      counts[file] = rows.length;
    };
    for (const [file, sql] of Object.entries(EXTRA)) await dump(file, sql);
    for (const t of order) await dump(t, `select * from public.${q(t)}`);
    const { rows: mig } = await c.query("select version from supabase_migrations.schema_migrations order by version");
    await c.query("commit");
    if (Object.values(counts).every((n) => n === 0)) throw new Error("Every table came back empty: wrong project or login? Nothing to keep.");
    const manifest = { target, taken_at: new Date().toISOString(), extra: Object.keys(EXTRA), tables: order, counts, migrations: mig.map((m) => m.version) };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(`backup of ${target}: ${order.length} tables + sign-ins + staff, ${total} rows, ${manifest.migrations.length} migrations -> ${dir}`);
  } finally {
    await c.end();
  }
}

/** Restorable? (1) every link between tables points at a row in the backup; (2) every file loads with its row count. */
async function check(folder) {
  const dir = resolve(folder);
  if (!existsSync(join(dir, "manifest.json"))) throw new Error("No manifest.json in that folder");
  const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const files = new Set(readdirSync(dir));
  const read = (t) => readFileSync(join(dir, `${q(t)}.jsonl`.replace(/"/g, "")), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const c = await connect("test");
  let ok = true;
  const fail = (msg) => { console.log(msg); ok = false; };
  try {
    // leftovers of an interrupted check
    const { rows: old } = await c.query("select nspname from pg_namespace where nspname like 'restore\\_check\\_%'");
    for (const o of old) await c.query(`drop schema ${pg.escapeIdentifier(o.nspname)} cascade`);

    // (1) links between tables (incl. sign-ins): checked in the files themselves
    for (const t of [...(m.extra ?? []), ...m.tables]) if (!files.has(`${t}.jsonl`)) fail(`missing file: ${t}.jsonl`);
    const data = Object.fromEntries([...(m.extra ?? []), ...m.tables].filter((t) => files.has(`${t}.jsonl`)).map((t) => [t, read(t)]));
    let links = 0;
    for (const f of await foreignKeys(c)) {
      if (!data[f.child] || !data[f.parent]) { if (data[f.child]?.length) fail(`no backup of ${f.parent}, needed by ${f.child}.${f.child_col}`); continue; }
      const have = new Set(data[f.parent].map((r) => String(r[f.parent_col])));
      const missing = data[f.child].filter((r) => r[f.child_col] !== null && r[f.child_col] !== undefined && !have.has(String(r[f.child_col])));
      links += 1;
      if (missing.length) fail(`${missing.length} row(s) of ${f.child}.${f.child_col} point at ${f.parent} rows that are not in the backup`);
    }

    // (2) every public table loads (column layout of the test project, same migrations) with the manifest's count.
    //     Only for TEST backups: demo data is never copied into the test project, even temporarily.
    if (m.target !== "test") {
      console.log(ok ? `restore check PASS (links): ${links} links between tables all point at rows in the backup; load test skipped for a ${m.target} backup (run it on a test backup)` : "restore check FAILED");
      if (!ok) process.exitCode = 1;
      return;
    }
    const schema = `restore_check_${Date.now()}`;
    await c.query(`create schema ${pg.escapeIdentifier(schema)}`);
    try {
      for (const t of m.tables) {
        if (!data[t]) continue;
        await c.query(`create table ${pg.escapeIdentifier(schema)}.${q(t)} (like public.${q(t)})`);
        for (let i = 0; i < data[t].length; i += 2000) {
          await c.query(`insert into ${pg.escapeIdentifier(schema)}.${q(t)} select * from json_populate_recordset(null::${pg.escapeIdentifier(schema)}.${q(t)}, $1::json)`,
            [JSON.stringify(data[t].slice(i, i + 2000))]);
        }
        const n = (await c.query(`select count(*)::int as n from ${pg.escapeIdentifier(schema)}.${q(t)}`)).rows[0].n;
        if (n !== m.counts[t]) fail(`count differs for ${t}: loaded ${n}, manifest ${m.counts[t]}`);
      }
    } finally {
      await c.query(`drop schema if exists ${pg.escapeIdentifier(schema)} cascade`);
    }
    console.log(ok
      ? `restore check PASS: ${links} links between tables all point at rows in the backup; ${m.tables.length} tables loaded with matching counts`
      : "restore check FAILED");
  } finally {
    await c.end();
  }
  if (!ok) process.exit(1);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "demo" || cmd === "test") await backup(cmd);
else if (cmd === "check" && arg) await check(arg);
else { console.log("usage: node scripts/backup-db.mjs demo|test | check <folder>"); process.exit(2); }
