/**
 * Audit finding V1-06 (2026-11-23): the ISO 4217 currency table and its database rules.
 * Runs against the TEST project (apps/api/.env.test). Every write is rolled back.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type pg from "pg";
import { ISO_CURRENCIES } from "../src/currencies.js";
import { asBrowser, createUser, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let owner: pg.Pool;
let user: Awaited<ReturnType<typeof createUser>>;

/** Runs statements as the owner inside one transaction that is always rolled back; returns "ok" or the error. */
async function tryRolledBack(fn: (c: pg.PoolClient) => Promise<unknown>): Promise<string> {
  const c = await owner.connect();
  try {
    await c.query("begin");
    await fn(c);
    return "ok";
  } catch (e) {
    return (e as Error).message;
  } finally {
    await c.query("rollback").catch(() => undefined);
    c.release();
  }
}

/** Creates a business, a customer and an invoice in the given currency/exponent. */
async function invoiceIn(c: pg.PoolClient, currency: string, exponent: number) {
  const biz = randomUUID(), cust = randomUUID(), inv = randomUUID();
  await c.query("insert into businesses (id, name, time_zone, home_currency) values ($1,'Currency test','UTC','USD')", [biz]);
  await c.query("insert into customers (id, business_id, name) values ($1,$2,'Client')", [cust, biz]);
  await c.query(`insert into invoices (id, business_id, customer_id, invoice_number, currency, currency_exponent, total_minor, issue_date, due_date)
                 values ($1,$2,$3,'INV-1',$4,$5,1000,'2026-10-01','2026-10-31')`, [inv, biz, cust, currency, exponent]);
  return { biz, inv };
}

beforeAll(async () => {
  owner = ownerPool();
  user = await createUser("currencies");
});
afterAll(async () => { await owner?.end(); });

describe("V1-06: currency reference table", () => {
  it("holds the official ISO 4217 money currencies, identical to the app's list", async () => {
    const { rows } = await owner.query<{ code: string; exponent: number }>("select code, exponent from public.currencies order by code");
    expect(rows.length).toBeGreaterThanOrEqual(150);
    expect(Object.fromEntries(rows.map((r) => [r.code, r.exponent]))).toEqual({ ...ISO_CURRENCIES });
  });

  it("has the right exponents for 0- and 3-decimal currencies", async () => {
    const { rows } = await owner.query<{ code: string; exponent: number }>("select code, exponent from public.currencies");
    const exp = Object.fromEntries(rows.map((r) => [r.code, r.exponent]));
    for (const c of ["KWD", "BHD", "OMR", "JOD", "TND", "LYD", "IQD"]) expect(exp[c], c).toBe(3);
    for (const c of ["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XOF", "XAF", "XPF", "PYG", "RWF", "BIF", "DJF", "GNF", "KMF", "VUV"]) expect(exp[c], c).toBe(0);
    for (const c of ["USD", "EUR", "GBP", "INR", "AUD", "CAD", "SGD", "AED", "ZAR", "BRL"]) expect(exp[c], c).toBe(2);
  });

  it("does not include metals, test codes, funds or 4-decimal units", async () => {
    const { rows } = await owner.query("select code from public.currencies where code = any($1)", [["XAU", "XAG", "XDR", "XTS", "XXX", "CLF", "UYW", "UYI", "BOV", "XAD", "USN"]]);
    expect(rows).toEqual([]);
  });

  it("is readable by a signed-in user but cannot be changed by the browser", async () => {
    const r = await asBrowser<{ n: number }>(owner, user.id, "select count(*)::int n from public.currencies");
    expect(r.rows[0]!.n).toBeGreaterThanOrEqual(150);
    const w = await tryRolledBack(async (c) => {
      await c.query("select set_config('role','authenticated',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user.id })]);
      await c.query("update public.currencies set exponent = 2 where code = 'JPY'");
    });
    expect(w).toMatch(/permission denied/i);
  });

  it("is not readable by signed-out visitors (anon)", async () => {
    const w = await tryRolledBack(async (c) => {
      await c.query("set local role anon");
      await c.query("select 1 from public.currencies limit 1");
    });
    expect(w).toMatch(/permission denied/i);
  });

  it("the API role cannot change it either", async () => {
    const w = await tryRolledBack(async (c) => {
      await c.query("select set_config('role','api_user',true), set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: user.id })]);
      await c.query("insert into public.currencies (code, exponent, name) values ('ZZZ', 2, 'Fake')");
    });
    expect(w).toMatch(/permission denied/i);
  });
});

describe("V1-06: the database enforces currency and exponent", () => {
  it("accepts JPY/0, USD/2, KWD/3 and INR/2 invoices", async () => {
    for (const [c, e] of [["JPY", 0], ["USD", 2], ["KWD", 3], ["INR", 2]] as const) {
      expect(await tryRolledBack((cl) => invoiceIn(cl, c, e)), `${c}/${e}`).toBe("ok");
    }
  });
  it("refuses a wrong exponent (JPY/2, USD/0, KWD/2)", async () => {
    for (const [c, e] of [["JPY", 2], ["USD", 0], ["KWD", 2]] as const) {
      expect(await tryRolledBack((cl) => invoiceIn(cl, c, e)), `${c}/${e}`).toMatch(/invoices_currency_iso_fk/);
    }
  });
  it("refuses unknown and non-money codes on invoices (ZZZ, XAU, XTS)", async () => {
    for (const c of ["ZZZ", "XAU", "XTS"]) {
      expect(await tryRolledBack((cl) => invoiceIn(cl, c, 2)), c).toMatch(/invoices_currency_iso_fk/);
    }
  });
  it("refuses an unknown home currency for a business", async () => {
    const r = await tryRolledBack((c) => c.query("insert into businesses (name, time_zone, home_currency) values ('Bad','UTC','ZZZ')"));
    expect(r).toMatch(/businesses_home_currency_iso_fk/);
  });
  it("refuses changing a business's home currency to a non-money code", async () => {
    const r = await tryRolledBack(async (c) => {
      const { biz } = await invoiceIn(c, "USD", 2);
      await c.query("update businesses set home_currency = 'XAU' where id = $1", [biz]);
    });
    expect(r).toMatch(/businesses_home_currency_iso_fk/);
  });
  it("refuses changing an invoice to a mismatched exponent", async () => {
    const r = await tryRolledBack(async (c) => {
      const { inv } = await invoiceIn(c, "USD", 2);
      await c.query("update invoices set currency = 'JPY' where id = $1", [inv]);
    });
    expect(r).toMatch(/invoices_currency_iso_fk/);
  });
});
