import 'dotenv/config';
import { z } from 'zod';

const boolFromEnv = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'yes', 'no'])])
  .transform((value) => value === true || value === 'true' || value === '1' || value === 'yes');

// A key present in the environment with an empty value (e.g. `SMTP_HOST=`) means
// "not set", so empty strings fall through to the schema default or undefined.
function optionalEnv<T extends z.ZodTypeAny>(schema: T) {
  return z.preprocess((value) => (typeof value === 'string' && value.trim() === '' ? undefined : value), schema);
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().url().default('postgres://postgres:postgres@localhost:5432/sunseve'),
  LOG_LEVEL: z.string().default('info'),
  JWT_ISSUER: optionalEnv(z.string().optional()),
  JWT_AUDIENCE: optionalEnv(z.string().optional()),
  JWKS_URL: optionalEnv(z.string().url().optional()),
  AUTH_DEV_USER_ID: optionalEnv(z.string().uuid().default('00000000-0000-0000-0000-000000000000')),
  MAX_SUBTREE_DEPTH: z.coerce.number().int().positive().default(100),
  MAX_SUBTREE_NODES: z.coerce.number().int().positive().default(10_000),
  // Local (magic-link / password) auth. Optional in development; required in
  // production unless the external JWKS trio below is complete.
  AUTH_SECRET: optionalEnv(z.string().min(32).optional()),
  // Invite-only by default: magic-link requests for unknown emails are
  // silently dropped (generic 202, no user/token created). Set true only to
  // accept new local accounts via magic link.
  ALLOW_REGISTRATION: optionalEnv(boolFromEnv.default(false)),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  // Refresh-cookie Secure flag. Unset = secure outside development/test.
  // Set false only when the same origin must work over plain HTTP on a trusted
  // LAN; Secure cookies are silently dropped over http://<LAN-IP>.
  COOKIE_SECURE: optionalEnv(boolFromEnv.optional()),
  // Trust X-Forwarded-Proto from the optional TLS proxy (Caddy). Off by
  // default: a direct client must not be able to spoof its scheme.
  TRUST_PROXY: optionalEnv(boolFromEnv.default(false)),
  SMTP_HOST: optionalEnv(z.string().optional()),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optionalEnv(z.string().optional()),
  SMTP_PASS: optionalEnv(z.string().optional()),
  SMTP_FROM: z.string().default('Sunseve <no-reply@localhost>'),
  SMTP_SECURE: optionalEnv(boolFromEnv.default(false)),
  // Binary assets (file/image fields). The bytes live under this directory;
  // in Docker it is the `sunseve-assets` volume.
  ASSET_STORAGE_PATH: z.string().min(1).default('./data/assets'),
  ASSET_MAX_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),
});

export type AppConfig = z.infer<typeof envSchema>;

// Refresh cookie Secure flag: explicit COOKIE_SECURE wins; unset defaults to
// secure in every environment except development/test (localhost dev is
// exempt, so plain-http local dev keeps working without setting anything).
export function refreshCookieSecure(config: AppConfig): boolean {
  return config.COOKIE_SECURE ?? !(config.NODE_ENV === 'development' || config.NODE_ENV === 'test');
}

export function validateTransportConfig(config: AppConfig): void {
  // An https APP_BASE_URL points emailed links at a TLS origin. If cookies
  // are not Secure, the refresh cookie set on that origin is dropped and
  // every refresh fails. Refuse the combination instead of failing silently.
  if (config.APP_BASE_URL.startsWith('https://') && !refreshCookieSecure(config)) {
    throw new Error('COOKIE_SECURE=false conflicts with an https APP_BASE_URL: refresh cookies would be dropped. Set COOKIE_SECURE=true or use an http APP_BASE_URL.');
  }
}

export function requestIsSecure(request: { protocol?: string; headers?: Record<string, string | string[] | undefined> }): boolean {
  if (request.protocol === 'https') return true;
  const forwarded = request.headers?.['x-forwarded-proto'];
  const value = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return typeof value === 'string' && value.split(',')[0]?.trim().toLowerCase() === 'https';
}

export function validateAuthConfig(config: AppConfig): void {
  const jwksProvided = [config.JWKS_URL, config.JWT_ISSUER, config.JWT_AUDIENCE].filter(Boolean).length;
  if (jwksProvided > 0 && jwksProvided < 3) {
    throw new Error('JWT_ISSUER, JWT_AUDIENCE and JWKS_URL must be set together (partial external OIDC config)');
  }
  if (config.NODE_ENV === 'production' && jwksProvided !== 3 && !config.AUTH_SECRET) {
    throw new Error('production requires either complete JWKS_URL/JWT_ISSUER/JWT_AUDIENCE or AUTH_SECRET');
  }
}

export const config: AppConfig = envSchema.parse(process.env);

validateAuthConfig(config);
validateTransportConfig(config);
