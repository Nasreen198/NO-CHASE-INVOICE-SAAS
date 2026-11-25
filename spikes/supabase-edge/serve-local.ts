// Spike: runs supabase/functions/api/index.ts as a real HTTP server on this computer (plain Deno),
// pointed at the TEST project, then calls it over HTTP. Prints no secrets.
import { createUser, localStack } from "../../apps/api/test/local.ts";
const st = localStack(); // test-project guards
Deno.env.set("SUPABASE_URL", st.apiUrl);
Deno.env.set("DATABASE_URL", st.apiDbUrl);
Deno.env.set("CORS_ORIGINS", "http://localhost:5173");
Deno.env.set("NODE_ENV", "test");
await import("../../supabase/functions/api/index.ts"); // Deno.serve on :8000
const base = "http://localhost:8000/functions/v1/api";
const show = async (label: string, r: Response) => console.log(label.padEnd(44), r.status, (await r.text()).slice(0, 70));
await show("GET /health", await fetch(`${base}/health`));
await show("GET /me (forged token)", await fetch(`${base}/me`, { headers: { authorization: "Bearer x.y.z" } }));
const u = await createUser("spike-http");
const H = { authorization: `Bearer ${u.token}`, "content-type": "application/json" };
await show("POST /businesses", await fetch(`${base}/businesses`, { method: "POST", headers: H, body: JSON.stringify({ name: "Spike HTTP", time_zone: "UTC", home_currency: "USD" }) }));
await show("GET /me", await fetch(`${base}/me`, { headers: H }));
await show("OPTIONS /me (CORS preflight, allowed origin)", await fetch(`${base}/me`, { method: "OPTIONS", headers: { origin: "http://localhost:5173", "access-control-request-method": "GET" } }));
const pre = await fetch(`${base}/me`, { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "GET" } });
console.log("CORS for a foreign origin".padEnd(44), pre.status, "allow-origin:", pre.headers.get("access-control-allow-origin"));
Deno.exit(0);
