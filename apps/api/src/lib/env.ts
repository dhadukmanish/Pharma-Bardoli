/**
 * Every environment variable the API reads, validated once at startup.
 *
 * It throws rather than defaulting, because the alternative is a panel that boots, looks
 * fine, and signs people out at random because JWT_ACCESS_SECRET was empty. In production
 * this file is /etc/pharma/api.env, symlinked to apps/api/.env by deploy/release.sh.
 */

import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4400),
  API_PREFIX: z.string().default('/api/v1'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),
  JWT_REFRESH_TTL_LONG: z.string().default('30d'),
  JWT_ISSUER: z.string().default('bpa'),

  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().positive().default(15),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

  /**
   * How many proxies sit in front of this app. On the production box it is 2 - visitor ->
   * Cloudflare -> nginx -> app - and getting it wrong fails silently: req.ip becomes the
   * proxy's for every visitor, so the login lockout counts the whole internet as one user
   * and every audit row carries the same address. 0 locally, where nothing is in front.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  /** Public base URL. The WhatsApp gateway fetches media from it, so it cannot be localhost in production. */
  APP_BASE_URL: z.string().default('http://localhost:4400'),

  UPLOADS_DIR: z.string().default(path.resolve(__dirname, '../../uploads')),

  /**
   * Seals the WhatsApp token in the database. NEVER change it once a token has been
   * saved - the saved one becomes unreadable and has to be typed in again.
   */
  SECRET_KEY: z.string().min(32, 'SECRET_KEY must be at least 32 characters'),

  WHATSAPP_API_URL: z.string().default('https://surat.mitalinfosys.info/api/v1'),
  WHATSAPP_DEVICE: z.string().optional(),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  console.error(
    `\nThe API cannot start: apps/api/.env is incomplete.\n${lines.join('\n')}\n\n` +
      `Copy apps/api/.env.example to apps/api/.env and fill it in.\n`,
  );
  process.exit(1);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === 'production';
