/** Security review S-15: the production build refuses any key that bypasses row-level security. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { secretKey } from "../../vite.config";

const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.sig`;

describe("secretKey", () => {
  it("refuses new-style secret keys and legacy service_role JWTs", () => {
    expect(secretKey("sb_secret_abc123")).toBe(true);
    expect(secretKey(jwt({ iss: "supabase", role: "service_role" }))).toBe(true);
  });
  it("accepts publishable keys and legacy anon JWTs", () => {
    expect(secretKey("sb_publishable_abc123")).toBe(false);
    expect(secretKey(jwt({ iss: "supabase", role: "anon" }))).toBe(false);
    expect(secretKey("not.a-jwt.at-all")).toBe(false);
  });
});

describe("Cloudflare Pages routing", () => {
  it("returns 404 for missing /assets/* before the SPA fallback", () => {
    const pub = path.resolve(process.cwd(), "public");
    expect(fs.existsSync(path.join(pub, "404.html"))).toBe(true);
    const redirects = fs.readFileSync(path.join(pub, "_redirects"), "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    const assetRuleIdx = redirects.findIndex((l) => /^\/assets\/\*\s+\/404\.html\s+404$/.test(l));
    const spaRuleIdx = redirects.findIndex((l) => /^\/\*\s+\/index\.html\s+200$/.test(l));
    expect(assetRuleIdx).toBeGreaterThanOrEqual(0);
    expect(spaRuleIdx).toBeGreaterThan(assetRuleIdx);
  });
});
