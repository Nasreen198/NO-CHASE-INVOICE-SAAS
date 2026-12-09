/**
 * M12 plan, write-back lock (2026-12-09). D69 #1 (read only) stays in force while D79 is open. M11-T07 checks
 * `accounting.ts` only; this test checks the whole API and web source, so a write path can't be added in another file
 * without failing a test. No database: plain file reads.
 *   - every accounting tool slug anywhere in apps/api/src is one of READ_TOOLS;
 *   - nothing calls Composio's raw-request route ("proxy") or Xero's API directly;
 *   - no push route, push job or push switch exists in the API, and the web app calls no push endpoint.
 * When D79 is approved, this test is changed in the same commit as the push code, on purpose and visibly.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { READ_TOOLS } from "../src/accounting.js";

const here = fileURLToPath(new URL(".", import.meta.url));
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "node_modules" ? [] : files(p);
    return /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : [];
  });
}
const api = files(join(here, "../src")).map((p) => ({ p, s: readFileSync(p, "utf8") }));
const web = files(join(here, "../../web/src")).map((p) => ({ p, s: readFileSync(p, "utf8") }));

describe("M12 write-back lock (D69 #1 while D79 is open)", () => {
  it("every accounting tool used anywhere in the API is a read tool", () => {
    const used = api.flatMap(({ p, s }) => [...s.matchAll(/["'`]((?:QUICKBOOKS|XERO|ZOHO_BOOKS)_[A-Z_]+)["'`]/g)].map((m) => ({ p, tool: m[1]! })));
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) expect(READ_TOOLS as readonly string[], `${u.tool} in ${u.p}`).toContain(u.tool);
  });

  it("nothing calls Composio's raw-request route or Xero's API directly", () => {
    for (const { p, s } of api) {
      expect(s, p).not.toMatch(/tools\/execute\/proxy|proxy_execute|tool_router/i);
      expect(s, p).not.toMatch(/api\.xero\.com|identity\.xero\.com/i);
    }
  });

  it("no push route, job or switch in the API; no push call in the web app", () => {
    for (const { p, s } of api) {
      expect(s, p).not.toMatch(/["'`]\/accounting\/(push|xero\/accounts)/);
      expect(s, p).not.toMatch(/accounting_push|ACCOUNTING_PUSH_ENABLED|push_enabled/);
    }
    for (const { p, s } of web) expect(s, p).not.toMatch(/\/accounting\/push/);
  });
});
