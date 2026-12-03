/** Security review S-15: the production build refuses any key that bypasses row-level security. */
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
