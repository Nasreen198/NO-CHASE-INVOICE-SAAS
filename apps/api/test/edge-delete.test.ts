/**
 * V12-A20 (2026-12-10): the Supabase Edge Runtime hands a DELETE without a body to the server as a chunked request with
 * no content type. Fastify refused it (415 "The request could not be read"), so "Disconnect" failed on the TEST
 * project while every local test passed. No database: the requests stop at sign-in.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createPool } from "../src/db.js";

let app: FastifyInstance;
beforeAll(async () => {
  app = await buildApp({ db: createPool("postgres://nobody:none@127.0.0.1:1/none"), verify: async () => { throw new Error("not used"); }, corsOrigins: [] } as never);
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
