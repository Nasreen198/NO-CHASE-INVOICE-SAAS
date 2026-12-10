import pg from "pg";

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

/**
 * TLS for cloud databases. If DATABASE_CA_CERT (Supabase's CA certificate, PEM text) is set, the server
 * certificate is verified; otherwise the connection is encrypted but the server is not verified (demo only).
 */
export function sslFor(url: string): pg.ConnectionConfig["ssl"] {
  const local = url.includes("127.0.0.1") || url.includes("localhost");
  if (local) return undefined;
  const ca = process.env.DATABASE_CA_CERT;
  if (ca) return { ca, rejectUnauthorized: true };
  if (process.env.NODE_ENV !== "test") {
    console.warn("DATABASE_CA_CERT not set: database connection is encrypted but the server certificate is not verified");
  }
  return { rejectUnauthorized: false };
}

/** Strip sslmode from the URL so the explicit ssl setting above is the one that applies. */
function cleanUrl(url: string): string {
  return url.replace(/([?&])sslmode=[^&]*&?/, "$1").replace(/[?&]$/, "");
}

export function createPool(databaseUrl: string, max = 5, connectTimeoutMs = 10_000): Db {
  const pool = new pg.Pool({
    connectionString: cleanUrl(databaseUrl),
    max,
    ssl: sslFor(databaseUrl),
    keepAlive: true,
    // Close idle connections before the cloud pooler drops them.
    idleTimeoutMillis: 30_000,
    // Never wait forever for a free connection (finding V1-02): fail the request instead.
    // Edge Functions pass more: a cold worker opens its first pooler connection, which took >10 s in the M4b test.
    connectionTimeoutMillis: connectTimeoutMs,
  });
  // An idle connection can be reset by the server or pooler (ECONNRESET). Without this handler,
  // node-postgres re-emits the error and Node exits the whole process. The pool replaces the connection.
  pool.on("error", (err) => {
    console.warn(`database connection dropped (will reconnect): ${err.message}`);
  });
  // A connection that is checked out has no pool listener (pg-pool removes it on checkout), so a reset socket
  // while a request or job holds it also crashed the process (found 2026-12-08 after ~75 min of local use).
  // Every connection gets its own listener once, when it is first made: the error then fails only the queries of
  // whoever holds it (pg rejects them), and the pool discards the connection when it is released.
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      console.warn(`database connection dropped while in use: ${err.message}`);
    });
  });
  return pool;
}

/**
 * Run `fn` in a transaction on one checked-out connection. `setup` runs first, inside the transaction
 * (e.g. set_config for role, claims and statement time). If the connection breaks (reset, terminated) or the
 * rollback fails, it is released with the error so the pool throws it away instead of handing it out again.
 */
export async function withTransaction<T>(
  db: Db,
  setup: { sql: string; params?: unknown[] } | null,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  const onError = (err: Error) => { broken ??= err; };
  client.on("error", onError);
  try {
    await client.query("begin");
    if (setup) await client.query(setup.sql, setup.params);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch((e: unknown) => { broken ??= e instanceof Error ? e : new Error(String(e)); });
    throw err;
  } finally {
    client.removeListener("error", onError);
    client.release(broken);
  }
}

/**
 * Run `fn` in a transaction as the signed-in user: role `api_user` plus the user's JWT claims,
 * so every row-level-security policy applies exactly as written in the migration.
 */
export async function withUser<T>(db: Db, claims: Record<string, unknown>, fn: (tx: Tx) => Promise<T>): Promise<T> {
  // One round trip: switch to api_user, attach the JWT claims, cap statement time (all transaction-local).
  return withTransaction(db, {
    sql: "select set_config('role', 'api_user', true), set_config('request.jwt.claims', $1, true), set_config('statement_timeout', '10s', true)",
    params: [JSON.stringify(claims)],
  }, fn);
}
