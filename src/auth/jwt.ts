import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { config } from '../config.js';
import { UnauthorizedError } from '../domain/errors.js';

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;
if (config.JWKS_URL) jwks = createRemoteJWKSet(new URL(config.JWKS_URL));

export async function verifyBearer(token: string): Promise<{ provider: string; subject: string; claims: JWTPayload }> {
  if (!jwks || !config.JWT_ISSUER || !config.JWT_AUDIENCE) throw new UnauthorizedError('JWT authentication is not configured');
  try {
    const result = await jwtVerify(token, jwks, { issuer: config.JWT_ISSUER, audience: config.JWT_AUDIENCE });
    if (!result.payload.sub) throw new UnauthorizedError('token has no subject');
    return { provider: new URL(config.JWKS_URL!).hostname, subject: result.payload.sub, claims: result.payload };
  } catch (error) {
    if (error instanceof UnauthorizedError) throw error;
    throw new UnauthorizedError('invalid bearer token');
  }
}
