/**
 * Decision D17: the API logs in as `nochase_api`, which can only switch into `api_user`.
 * Needs TEST_API_DATABASE_URL in apps/api/.env.test (pooler user nochase_api.<test-ref>).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPool, type Db } from "../src/db.js";
import { localStack } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let api: Db;
beforeAll(() => {
  api = createPool(localStack().apiDbUrl, 1);
});
afterAll(async () => {
  await api?.end();
});

describe("D17: the API's database login cannot bypass row-level security", () => {
  it("the restricted API login is configured for the tests", () => {
    expect(localStack().apiLoginConfigured, "set TEST_API_DATABASE_URL in apps/api/.env.test").toBe(true);
  });
  it("logs in as nochase_api: no RLS bypass, not a superuser", async () => {
    const r = await api.query("select current_user as u, r.rolbypassrls as b, r.rolsuper as s from pg_roles r where r.rolname = current_user");
    expect(r.rows[0]).toEqual({ u: "nochase_api", b: false, s: false });
  });
  it("cannot read business data before switching to api_user", async () => {
    await expect(api.query("select count(*) from public.businesses")).rejects.toThrow(/permission denied/);
  });
  it("can switch to api_user (and then RLS applies)", async () => {
    const c = await api.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('role','api_user',true), set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: "00000000-0000-0000-0000-000000000000" })]);
      const r = await c.query("select count(*)::int n from public.businesses");
      expect(r.rows[0].n).toBe(0);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
  for (const role of ["postgres", "authenticated", "service_role"]) {
    it(`cannot switch to ${role}`, async () => {
      const c = await api.connect();
      try {
        await c.query("begin");
        await expect(c.query(`set local role ${role}`)).rejects.toThrow(/permission denied/);
      } finally {
        await c.query("rollback").catch(() => undefined);
        c.release();
      }
    });
  }
});
