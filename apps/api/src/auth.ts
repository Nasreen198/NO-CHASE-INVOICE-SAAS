import { createRemoteJWKSet, jwtVerify, errors as joseErrors, type JWTPayload, type JWTVerifyGetKey } from "jose";
import type { FastifyRequest } from "fastify";
import { ApiError, unauthorized } from "./errors.js";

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
      // Key server unreachable is OUR problem, not the user's session (finding V1-14).
      if (err instanceof joseErrors.JWKSTimeout || (err instanceof Error && /fetch|network|ECONN|ENOTFOUND/i.test(err.message) && !(err instanceof joseErrors.JOSEError))) {
        throw new ApiError(503, "auth_unavailable", "Sign-in check is temporarily unavailable. Try again shortly.");
      }
      throw unauthorized();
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
