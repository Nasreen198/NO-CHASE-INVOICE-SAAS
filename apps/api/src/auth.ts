import { createRemoteJWKSet, jwtVerify, errors as joseErrors, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { FastifyRequest } from "fastify";
import { ApiError, unauthorized } from "./errors.js";

const TOKEN_ERRORS = [
  joseErrors.JWTExpired, joseErrors.JWTClaimValidationFailed, joseErrors.JWTInvalid,
  joseErrors.JWSInvalid, joseErrors.JWSSignatureVerificationFailed, joseErrors.JOSEAlgNotAllowed,
  joseErrors.JWKSNoMatchingKey, joseErrors.JWKSMultipleMatchingKeys, joseErrors.JOSENotSupported,
];

export interface AuthUser {
  id: string;
  email?: string;
  claims: JWTPayload & Record<string, unknown>;
}

/**
 * Verifies Supabase access tokens against the project's public keys (JWKS, asymmetric keys).
 * The legacy shared secret is never used. `keys` can be replaced in tests.
 */
export function createVerifier(supabaseUrl: string, keys?: JWTVerifyGetKey) {
  const jwks = keys ?? createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`), { timeoutDuration: 5000 });
  const issuer = `${supabaseUrl}/auth/v1`;

  return async function verify(req: FastifyRequest): Promise<AuthUser> {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized();
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(header.slice(7), jwks, {
        issuer,
        audience: "authenticated",
        algorithms: ["ES256", "RS256"], // asymmetric only; never "none" or HS*
        clockTolerance: 30,
        requiredClaims: ["sub", "exp"],
      }));
    } catch (err) {
      // Problems with the TOKEN mean "sign in again" (401). Anything else (key server down, HTTP error,
      // timeout, network) is our problem, not the user's session: 503, so the web app does not sign them out.
      if (TOKEN_ERRORS.some((E) => err instanceof E)) throw unauthorized();
      throw new ApiError(503, "auth_unavailable", "Sign-in check is temporarily unavailable. Try again shortly.");
    }
    // Anonymous sign-ins (if ever enabled in Supabase) also carry aud=authenticated: refuse them.
    if (payload.is_anonymous === true || payload.role !== "authenticated" || !payload.sub) throw unauthorized();
    return {
      id: payload.sub,
      email: typeof payload.email === "string" ? payload.email : undefined,
      claims: payload as AuthUser["claims"],
    };
  };
}
