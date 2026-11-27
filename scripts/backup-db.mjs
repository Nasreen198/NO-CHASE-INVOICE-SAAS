#!/usr/bin/env node
/**
 * NFR-BACKUP / M7-T19: manual backup of a NoChase database (no pg_dump or Docker needed).
 *
 *   node scripts/backup-db.mjs demo            -> backups/demo-<time>/   (one JSON-lines file per table + manifest.json)
 *   node scripts/backup-db.mjs test
 *   node scripts/backup-db.mjs check <folder>  -> loads the files into a TEMPORARY schema on the TEST project,
 *                                                 compares every row count with the manifest, then drops it
 *
 * Read-only on the source (one read-only, repeatable-read transaction, so all tables are from the same moment).
 * The schema itself is in git (supabase/migrations); the manifest lists which migrations the source had, so a
 * restore is: apply the same migrations to an empty project, then load the files in the manifest's order.
 * Backups can contain contact emails: the backups/ folder is git-ignored; keep it off shared drives.
 * Connection strings come from apps/api/.env.test / .env.demo and are never printed.
 */
import pg from "pg";
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const env = (file) => Object.fromEntries(readFileSync(join(root, "apps/api", file), "utf8").split(/\r?\n/)
  .filter((l) => l.includes("=") && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()]));
const connect = async (target) => {
  const e = target === "demo" ? env(".env.demo") : env(".env.test");
  const url = target === "demo" ? e.DEMO_DATABASE_URL : e.TEST_DATABASE_URL;
  if (!url) throw new Error(`No database setting for ${target}`);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  return c;
};

/** Public tables in an order that respects foreign keys (parents first). */
async function tableOrder(c) {
  const { rows: tables } = await c.query("select tablename from pg_tables where schemaname = 'public' order by tablename");
  const { rows: fks } = await c.query(`
    select tc.table_name as child, ccu.table_name as parent from information_schema.table_constraints tc
      join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = 'public'
     where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and ccu.table_name <> tc.table_name`);
  const names = tables.map((t) => t.tablename);
  const deps = new Map(names.map((n) => [n, new Set(fks.filter((f) => f.child === n && names.includes(f.parent)).map((f) => f.parent))]));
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
    for (const t of order) {
      // one JSON object per line, values exactly as stored (bigint money as text, so nothing is rounded)
      const { rows } = await c.query(`select row_to_json(x)::text as j from public."${t}" x`);
      writeFileSync(join(dir, `${t}.jsonl`), rows.map((r) => r.j).join("\n") + (rows.length ? "\n" : ""));
      counts[t] = rows.length;
    }
    const { rows: mig } = await c.query("select version from supabase_migrations.schema_migrations order by version");
    await c.query("commit");
    const manifest = { target, taken_at: new Date().toISOString(), tables: order, counts, migrations: mig.map((m) => m.version) };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    console.log(`backup of ${target}: ${order.length} tables, ${total} rows, ${manifest.migrations.length} migrations -> ${dir}`);
  } finally {
    await c.end();
  }
}

/** Restorable? Load every file into a temporary schema on the TEST project and compare the counts. */
async function check(folder) {
  const dir = resolve(folder);
  if (!existsSync(join(dir, "manifest.json"))) throw new Error("No manifest.json in that folder");
  const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const c = await connect("test");
  const schema = `restore_check_${Date.now()}`;
  let ok = true;
  try {
    await c.query(`create schema ${schema}`);
    for (const t of m.tables) {
      if (!readdirSync(dir).includes(`${t}.jsonl`)) { console.log(`missing file: ${t}.jsonl`); ok = false; continue; }
      await c.query(`create table ${schema}."${t}" (like public."${t}")`);
      const lines = readFileSync(join(dir, `${t}.jsonl`), "utf8").split("\n").filter(Boolean);
      for (let i = 0; i < lines.length; i += 2000) {
        await c.query(`insert into ${schema}."${t}" select * from json_populate_recordset(null::${schema}."${t}", $1::json)`, [`[${lines.slice(i, i + 2000).join(",")}]`]);
      }
      const n = (await c.query(`select count(*)::int as n from ${schema}."${t}"`)).rows[0].n;
      if (n !== m.counts[t]) { console.log(`count differs for ${t}: file ${n}, manifest ${m.counts[t]}`); ok = false; }
    }
    console.log(ok ? `restore check PASS: ${m.tables.length} tables loaded, every row count matches` : "restore check FAILED");
  } finally {
    await c.query(`drop schema if exists ${schema} cascade`);
    await c.end();
  }
  if (!ok) process.exit(1);
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "demo" || cmd === "test") await backup(cmd);
else if (cmd === "check" && arg) await check(arg);
else { console.log("usage: node scripts/backup-db.mjs demo|test | check <folder>"); process.exit(2); }
