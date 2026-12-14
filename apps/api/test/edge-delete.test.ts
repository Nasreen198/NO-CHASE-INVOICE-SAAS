/**
 * V12-A20 (2026-12-10): the Supabase Edge Runtime hands a DELETE without a body to the server as a chunked request with
 * no content type. Fastify refused it (415 "The request could not be read"), so "Disconnect" failed on the TEST
 * project while every local test passed. No database: the requests stop at sign-in.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createPool } from "../src/db.js";

const WEB = "http://localhost:5173";
let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp({ db: createPool("postgres://nobody:none@127.0.0.1:1/none"), verify: async () => { throw new Error("not used"); }, corsOrigins: [WEB] } as never);
  await app.ready();
});
afterAll(async () => { await app?.close(); });

describe("a DELETE as the Edge Runtime sends it", () => {
  const routes = ["/accounting/connection", "/mail/connection", "/accounting/push/connection", "/services/11111111-1111-4111-8111-111111111111",
    "/invoices/11111111-1111-4111-8111-111111111111"];
  it.each(routes)("%s: chunked with no content type reaches the route (sign-in is asked for), never 415", async (url) => {
    const r = await app.inject({ method: "DELETE", url, headers: { "transfer-encoding": "chunked" }, payload: "" });
    expect(r.statusCode).not.toBe(415);
    expect(r.json().message).not.toBe("The request could not be read.");
  });
  it("a POST with a body type the API doesn't read is still refused", async () => {
    const r = await app.inject({ method: "POST", url: "/accounting/sync", headers: { "transfer-encoding": "chunked", "content-type": "application/xml" }, payload: "<x/>" });
    expect(r.statusCode).toBe(415);
  });
});

/**
 * V12-A21 (2026-12-15): PUT /accounting/push/settings was refused by the browser on the TEST project because CORS
 * allowed only GET, POST, PATCH and DELETE. Every method a route uses must pass the browser's preflight.
 */
describe("the browser may call every route's method", () => {
  const src = join(__dirname, "..", "src");
  const used = new Set<string>();
  for (const f of readdirSync(src).filter((n) => n.endsWith(".ts"))) {
    for (const m of readFileSync(join(src, f), "utf8").matchAll(/\bapp\.(get|post|put|patch|delete)\(/g)) used.add(m[1]!.toUpperCase());
  }
  it("finds the methods the routes use", () => { expect([...used].sort()).toEqual(expect.arrayContaining(["DELETE", "GET", "PATCH", "POST", "PUT"])); });
  it.each(["DELETE", "GET", "PATCH", "POST", "PUT"])("preflight for %s from the web app is allowed", async (method) => {
    const r = await app.inject({ method: "OPTIONS", url: "/accounting/push/settings",
      headers: { origin: WEB, "access-control-request-method": method, "access-control-request-headers": "authorization,content-type" } });
    expect(r.statusCode).toBeLessThan(300);
    expect(r.headers["access-control-allow-origin"]).toBe(WEB);
    expect(String(r.headers["access-control-allow-methods"]).split(",").map((x) => x.trim())).toContain(method);
  });
  it("every method used by a route is in the allowed list", async () => {
    const r = await app.inject({ method: "OPTIONS", url: "/health", headers: { origin: WEB, "access-control-request-method": "GET" } });
    const allowed = String(r.headers["access-control-allow-methods"]).split(",").map((x) => x.trim());
    for (const m of used) expect(allowed).toContain(m);
  });
});
