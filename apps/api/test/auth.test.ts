/** V1-14: token verification rules, tested with a local key set (no network). */
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import type { FastifyRequest } from "fastify";
import { createVerifier } from "../src/auth.js";
import { ApiError } from "../src/errors.js";

const URL_ = "https://example-test.supabase.co";
const ISS = `${URL_}/auth/v1`;
let keys: JWTVerifyGetKey;
let priv: CryptoKey;
const req = (token: string) => ({ headers: { authorization: `Bearer ${token}` } }) as unknown as FastifyRequest;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256", { extractable: true });
  priv = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "ES256" };
  keys = createLocalJWKSet({ keys: [jwk] });
});

async function token(claims: Record<string, unknown>, exp: string | number = "1h") {
  return new SignJWT({ role: "authenticated", ...claims }).setProtectedHeader({ alg: "ES256", kid: "k1" })
    .setIssuer(ISS).setAudience("authenticated").setSubject("11111111-1111-1111-1111-111111111111")
    .setIssuedAt().setExpirationTime(exp).sign(priv);
}

async function status(verify: ReturnType<typeof createVerifier>, t: string) {
  try {
    await verify(req(t));
    return 200;
  } catch (e) {
    return e instanceof ApiError ? e.statusCode : 500;
  }
}

describe("JWT verification (V1-14)", () => {
  it("accepts a valid token", async () => {
    expect(await status(createVerifier(URL_, keys), await token({}))).toBe(200);
  });
  it("rejects an expired token (beyond 30 s tolerance)", async () => {
    const past = Math.floor(Date.now() / 1000) - 120;
    expect(await status(createVerifier(URL_, keys), await token({}, past))).toBe(401);
  });
  it("tolerates small clock skew (expired 10 s ago)", async () => {
    const recent = Math.floor(Date.now() / 1000) - 10;
    expect(await status(createVerifier(URL_, keys), await token({}, recent))).toBe(200);
  });
  it("rejects anonymous sign-ins", async () => {
    expect(await status(createVerifier(URL_, keys), await token({ is_anonymous: true }))).toBe(401);
  });
  it("rejects a token for another role", async () => {
    expect(await status(createVerifier(URL_, keys), await token({ role: "service_role" }))).toBe(401);
  });
  it("rejects an HS256 token even with the right claims", async () => {
    const hs = await new SignJWT({ role: "authenticated" }).setProtectedHeader({ alg: "HS256" }).setIssuer(ISS)
      .setAudience("authenticated").setSubject("u").setExpirationTime("1h").sign(new TextEncoder().encode("x".repeat(32)));
    expect(await status(createVerifier(URL_, keys), hs)).toBe(401);
  });
  it("reports 503 (not 'sign in again') when the key server is unreachable", async () => {
    const down: JWTVerifyGetKey = async () => { throw new TypeError("fetch failed"); };
    expect(await status(createVerifier(URL_, down), await token({}))).toBe(503);
  });
});

describe("JWT verification: key problems vs token problems (V1R-03)", () => {
  it("a key server answering with an HTTP error is 503, not 401", async () => {
    const { errors } = await import("jose");
    const httpError: JWTVerifyGetKey = async () => { throw new errors.JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response"); };
    expect(await status(createVerifier(URL_, httpError), await token({}))).toBe(503);
  });
  it("a token signed with an unknown key id is 401", async () => {
    const other = await generateKeyPair("ES256");
    const t = await new SignJWT({ role: "authenticated" }).setProtectedHeader({ alg: "ES256", kid: "unknown" })
      .setIssuer(ISS).setAudience("authenticated").setSubject("u").setExpirationTime("1h").sign(other.privateKey);
    expect(await status(createVerifier(URL_, keys), t)).toBe(401);
  });
});
