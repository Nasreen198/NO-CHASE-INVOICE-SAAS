/**
 * A database connection that breaks WHILE a request or job holds it must fail only that request or job, never the
 * process (found 2026-12-08: the local API exited with an unhandled `read ECONNRESET` 'error' event from a checked-out
 * pg client after ~75 minutes). The reset is made real here: the connection's socket is destroyed with an ECONNRESET
 * error, which goes through pg's own path (connection.js reportStreamError -> client.js _handleErrorEvent -> 'error').
 * Without a listener on the client, Node (and vitest) would report an uncaught exception.
 * TEST project only, synthetic data.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import type pg from "pg";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, withTransaction, type Db } from "../src/db.js";
import { createUser, localStack } from "./local.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let db: Db;
let app: FastifyInstance;
let user: Awaited<ReturnType<typeof createUser>>;

/** Destroy the connection's socket as a peer reset would. */
function resetSocket(client: pg.PoolClient): void {
  const stream = (client as unknown as { connection: { stream: { destroy(err: Error): void } } }).connection.stream;
  stream.destroy(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET", errno: -4077, syscall: "read" }));
}

const me = () => app.inject({ method: "GET", url: "/me", headers: { authorization: `Bearer ${user.token}` } });

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl, 2);
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  user = await createUser("dbreset");
});
afterAll(async () => { await app?.close(); await db?.end(); });

describe("a connection reset while checked out fails only its holder", () => {
  it("gives every checked-out connection an error listener (any db.connect() caller)", async () => {
    const c = await db.connect();
    expect(c.listenerCount("error")).toBeGreaterThan(0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pending = c.query("select pg_sleep(5)");
    resetSocket(c);
    const err = await pending.then(() => null, (e: Error) => e);
    expect(err?.message).toMatch(/ECONNRESET/);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/dropped while in use: read ECONNRESET/));
    warn.mockRestore();
    c.release(err ?? undefined);
    // The pool goes on serving with a fresh connection.
    expect((await db.query<{ n: number }>("select 1 as n")).rows[0]?.n).toBe(1);
  });

  it("withTransaction rejects, throws the broken connection away, and the next one works", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(withTransaction(db, null, async (tx) => {
      const pending = tx.query("select pg_sleep(5)");
      resetSocket(tx);
      return pending;
    })).rejects.toThrow(/ECONNRESET/);
    warn.mockRestore();
    expect(db.totalCount).toBe(db.idleCount); // nothing left checked out; the broken one is gone, not idle
    const n = await withTransaction(db, null, async (tx) => (await tx.query<{ n: number }>("select 2 as n")).rows[0]?.n);
    expect(n).toBe(2);
  });

  it("the API answers again after a request's connection is reset mid-request", async () => {
    expect((await me()).statusCode).toBe(200);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // Break the next connection the moment a request checks it out.
    db.once("acquire", (client: pg.PoolClient) => setImmediate(() => resetSocket(client)));
    const broken = await me();
    warn.mockRestore();
    expect(broken.statusCode).toBeGreaterThanOrEqual(500);
    const again = await me();
    expect(again.statusCode).toBe(200);
    expect(again.json().user.id).toBe(user.id);
  });
});
