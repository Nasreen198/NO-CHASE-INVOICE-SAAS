// Spike (2026-11-25): can the existing Fastify API run unchanged under Deno (the Supabase Edge Runtime engine)?
// Runs against the TEST project only (apps/api/.env.test, via the test helpers' guards). Prints no secrets.
import process from "node:process";
import { buildApp } from "../../apps/api/src/app.ts";
import { createVerifier } from "../../apps/api/src/auth.ts";
import { createPool } from "../../apps/api/src/db.ts";
import { createUser, localStack } from "../../apps/api/test/local.ts";

const t0 = performance.now();
const st = localStack(); // refuses to run unless .env.test is a test-only project (not the demo project)
const db = createPool(st.apiDbUrl);
const app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
await app.ready();
console.log("boot ms", Math.round(performance.now() - t0));

const health = await app.inject({ method: "GET", url: "/health" });
console.log("GET /health", health.statusCode);

const u = await createUser("spike-deno");
const auth = { authorization: `Bearer ${u.token}` };
const biz = await app.inject({ method: "POST", url: "/businesses", headers: auth, payload: { name: "Spike Co", time_zone: "UTC", home_currency: "USD" } });
console.log("POST /businesses", biz.statusCode);
const me = await app.inject({ method: "GET", url: "/me", headers: auth });
console.log("GET /me", me.statusCode, me.json().membership?.role);
const bad = await app.inject({ method: "GET", url: "/me", headers: { authorization: "Bearer not-a-token" } });
console.log("GET /me with a forged token", bad.statusCode);
console.log("cpuUsage available", typeof process.cpuUsage === "function");
await app.close();
await db.end();
