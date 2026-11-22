import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { FastifyRequest } from "fastify";
import { unauthorized } from "./errors.js";

export interface AuthUser {
  id: string;
  email?: string;
  claims: JWTPayload & Record<string, unknown>;
}

/**
 * Verifies Supabase access tokens against the project's public keys (JWKS, asymmetric keys).
 * The legacy shared secret is never used.
 */
export function createVerifier(supabaseUrl: string) {
  const jwks = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`));
  const issuer = `${supabaseUrl}/auth/v1`;

  return async function verify(req: FastifyRequest): Promise<AuthUser> {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw unauthorized();
    try {
      const { payload } = await jwtVerify(header.slice(7), jwks, { issuer, audience: "authenticated" });
      if (!payload.sub) throw unauthorized();
      return {
        id: payload.sub,
        email: typeof payload.email === "string" ? payload.email : undefined,
        claims: payload as AuthUser["claims"],
      };
    } catch {
      throw unauthorized();
    }
  };
}
