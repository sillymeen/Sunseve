import 'dotenv/config';
import { z } from 'zod';

const boolFromEnv = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0', 'yes', 'no'])])
  .transform((value) => value === true || value === 'true' || value === '1' || value === 'yes');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().url().default('postgres://postgres:postgres@localhost:5432/sunseve'),
  LOG_LEVEL: z.string().default('info'),
  JWT_ISSUER: z.string().optional(),
  JWT_AUDIENCE: z.string().optional(),
  JWKS_URL: z.string().url().optional(),
  AUTH_DEV_USER_ID: z.string().uuid().default('00000000-0000-0000-0000-000000000000'),
  MAX_SUBTREE_DEPTH: z.coerce.number().int().positive().default(100),
  MAX_SUBTREE_NODES: z.coerce.number().int().positive().default(10_000),
  // Local (magic-link / password) auth. Optional in development; required in
  // production unless the external JWKS trio below is complete.
  AUTH_SECRET: z.string().min(32).optional(),
  // Invite-only by default: magic-link requests for unknown emails are
  // silently dropped (generic 202, no user/token created). Set true only to
  // accept new local accounts via magic link.
  ALLOW_REGISTRATION: boolFromEnv.default(false),
  APP_BASE_URL: z.string().url().default('http://localhost:5173'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default('Sunseve <no-reply@localhost>'),
  SMTP_SECURE: boolFromEnv.default(false),
});

export type AppConfig = z.infer<typeof envSchema>;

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
