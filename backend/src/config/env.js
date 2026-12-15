import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const PLACEHOLDER_SECRETS = new Set([
  'replace_with_local_secret',
  'replace_with_control_secret',
  'change_me',
]);

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  HOST: z.string().min(1).optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  FRONTEND_URL: z.string().min(1).default('http://localhost:5173'),

  TCP_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? true : v !== 'false')),
  TCP_HOST: z.string().min(1).default('0.0.0.0'),
  TCP_PORT: z.coerce.number().int().min(0).max(65535).default(7000),
  QNX_TARGET_TOKEN: z.string().min(1).default('replace_with_local_secret'),

  DATABASE_PATH: z.string().min(1).default('./data/timevault.db'),

  DEFAULT_MODE: z.enum(['demo', 'live']).default('demo'),
  MAX_EVENT_BUFFER: z.coerce.number().int().min(64).max(65536).default(4096),
  MAX_INCIDENT_EVENTS: z.coerce.number().int().min(64).max(131072).default(8192),
  MAX_MESSAGE_BYTES: z.coerce.number().int().min(4096).max(16777216).default(2097152),

  HEARTBEAT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
  TELEMETRY_INTERVAL_MS: z.coerce.number().int().min(50).max(10000).default(250),

  ENABLE_LIVE_FAULT_INJECTION: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  CONTROL_API_TOKEN: z.string().min(1).default('replace_with_control_secret'),

  AI_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().optional().default('gemini-2.0-flash'),
});

export function loadEnv(overrides = {}) {
  const merged = { ...process.env, ...overrides };
  const parsed = EnvSchema.safeParse(merged);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const resolvedHost =
    data.HOST || (data.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');

  if (data.NODE_ENV === 'production') {
    if (PLACEHOLDER_SECRETS.has(data.QNX_TARGET_TOKEN)) {
      throw new Error(
        'Invalid environment configuration: QNX_TARGET_TOKEN must be set to a strong non-placeholder secret in production.'
      );
    }
    if (PLACEHOLDER_SECRETS.has(data.CONTROL_API_TOKEN)) {
      throw new Error(
        'Invalid environment configuration: CONTROL_API_TOKEN must be set to a strong non-placeholder secret in production.'
      );
    }
  }

  const resolvedDbPath =
    data.DATABASE_PATH === ':memory:'
      ? ':memory:'
      : path.isAbsolute(data.DATABASE_PATH)
        ? data.DATABASE_PATH
        : path.resolve(backendRoot, data.DATABASE_PATH);

  const allowedOrigins = data.FRONTEND_URL.split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => Boolean(s) && s !== '*');

  return {
    ...data,
    HOST: resolvedHost,
    BACKEND_ROOT: backendRoot,
    RESOLVED_DATABASE_PATH: resolvedDbPath,
    ALLOWED_ORIGINS: allowedOrigins,
  };
}

export const env = loadEnv();
export default env;
