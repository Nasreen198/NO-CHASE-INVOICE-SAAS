/**
 * Milestone 4b smoke tests (M4b-T02/T03/T04/T06 and the jobs route): runs the Edge Function entry
 * (supabase/functions/api/index.ts) as a real HTTP server under Deno, pointed at the TEST project.
 *   node scripts/prepare-edge.mjs && deno run -A --unstable-sloppy-imports apps/api/test-edge/smoke.ts [baseUrl]
 * With a baseUrl (e.g. the deployed test function) it tests that instead of a local server.
 * Synthetic data only; prints no secrets. Exit code 1 if any check fails.
 */
import { createUser, localStack, ownerPool } from "../test/local.ts";

const st = localStack(); // refuses anything but the test project
const remote = Deno.args[0];
// Remote: the jobs secret comes from apps/api/.env.edge-test (written by scripts/edge-test-setup.mjs); never printed.
function readEdgeEnv(): Record<string, string> {
  try {
    const text = Deno.readTextFileSync(new URL("../.env.edge-test", import.meta.url));
    return Object.fromEntries(text.split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  } catch {
    return {};
  }
}
const edgeEnv = readEdgeEnv();
const SECRET = remote ? (edgeEnv.JOBS_SECRET ?? "") : `smoke-${crypto.randomUUID()}`;
if (!remote) {
  Deno.env.set("SUPABASE_URL", st.apiUrl);
  Deno.env.set("DATABASE_URL", st.apiDbUrl);
  Deno.env.set("CORS_ORIGINS", "http://localhost:5173");
  Deno.env.set("JOBS_SECRET", SECRET);
  Deno.env.set("CLIENT_IP_HEADER", "x-test-client-ip");
  Deno.env.set("NODE_ENV", "test");
  await import("../../../supabase/functions/api/index.ts"); // Deno.serve on :8000
}
const base = (remote ?? "http://localhost:8000/functions/v1/api").replace(/\/$/, "");
let failed = 0;
const check = (id: string, ok: boolean, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${id}${detail ? `  (${detail})` : ""}`); if (!ok) failed++; };
const go = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, init);
const json = (r: Response) => r.json().catch(() => ({}));

// T02: health and sign-in
check("T02 health 200", (await go("/health")).status === 200);
check("T02 forged token 401", (await go("/me", { headers: { authorization: "Bearer x.y.z" } })).status === 401);
const [a, b] = await Promise.all([createUser("edge-a"), createUser("edge-b")]);
const H = (u: { token: string }) => ({ authorization: `Bearer ${u.token}`, "content-type": "application/json" });
const mk = (u: { token: string }, name: string) => go("/businesses", { method: "POST", headers: H(u), body: JSON.stringify({ name, time_zone: "UTC", home_currency: "USD" }) });
check("T02 real token: create business 201", (await mk(a, "Edge A")).status === 201);
await mk(b, "Edge B");
const me = await json(await go("/me", { headers: H(a) }));
check("T02 /me as admin", me.membership?.role === "admin");

// T03: tenant separation through the function
const csv = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status\nE-1,Edge Client,AP,ap@edge.example.com,USD,100.00,,2026-10-01,,,";
const prev = await json(await go("/imports/invoices", { method: "POST", headers: H(a), body: JSON.stringify({ csv }) }));
await go(`/imports/${prev.batch_id}/commit`, { method: "POST", headers: H(a), body: "{}" });
const inv = (await json(await go("/invoices?limit=1", { headers: H(a) }))).items?.[0];
check("T03 A imported an invoice", !!inv?.id);
const cross = await go(`/invoices/${inv.id}/detail`, { headers: H(b) });
check("T03 B gets 404 on A's invoice", cross.status === 404, `got ${cross.status}`);
check("T03 B sees none of A's invoices", (await json(await go("/invoices", { headers: H(b) }))).total === 0);
const owner = ownerPool();
const ev = await owner.query("select count(*)::int n from audit_events where entity = 'security' and entity_id = $1", [inv.id]);
check("T03 cross-tenant attempt logged as a security event", ev.rows[0].n >= 1);

// T04: CORS
{
  const okPre = await go("/me", { method: "OPTIONS", headers: { origin: "http://localhost:5173", "access-control-request-method": "GET" } });
  check("T04 allowed origin gets permission", okPre.headers.get("access-control-allow-origin") === "http://localhost:5173");
}
const badPre = await go("/me", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "GET" } });
check("T04 foreign origin gets no permission", !badPre.headers.get("access-control-allow-origin"));

// T06: per-client rate limit (local: our test header stands in for the edge's client-IP header)
if (!remote) {
  const hit = (ip: string) => go("/jobs/noop", { method: "POST", headers: { "x-test-client-ip": ip } });
  const codes: number[] = [];
  for (let i = 0; i < 6; i++) codes.push((await hit("203.0.113.7")).status);
  check("T06 one client hits the limit (6th call 429)", codes[5] === 429, codes.join(","));
  check("T06 another client is not blocked", (await hit("203.0.113.8")).status !== 429);
}

// Jobs route: secret required; a queued job runs
check("T07 /jobs/run without secret 401", (await go("/jobs/run", { method: "POST" })).status === 401);
if (SECRET) {
  const qr = await go("/jobs/noop", { method: "POST", headers: H(a), body: "{}" });
  const q = await json(qr);
  if (qr.status !== 200) console.log("  /jobs/noop answered", qr.status, JSON.stringify(q));
  let done = false;
  for (let i = 0; i < 10 && !done; i++) {
    await go("/jobs/run", { method: "POST", headers: { "x-nochase-job-secret": SECRET } });
    done = (await owner.query("select count(*)::int n from pgmq.a_nochase_jobs where msg_id = $1::bigint", [q.jobId])).rows[0].n === 1;
  }
  check("T07 queued noop job ran once through /jobs/run", done, `job ${q.jobId}`);
}
await owner.end();
console.log(failed ? `${failed} check(s) FAILED` : "all checks passed");
Deno.exit(failed ? 1 : 0);
