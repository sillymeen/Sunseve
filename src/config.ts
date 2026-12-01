import 'dotenv/config';
import { z } from 'zod';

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
});

export const config = envSchema.parse(process.env);

if (config.NODE_ENV === 'production' && (!config.JWKS_URL || !config.JWT_ISSUER || !config.JWT_AUDIENCE)) {
  throw new Error('production requires JWKS_URL, JWT_ISSUER, and JWT_AUDIENCE');
}
