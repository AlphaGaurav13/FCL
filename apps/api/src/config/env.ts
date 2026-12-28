import { z } from 'zod';
import {
  booleanStringSchema,
  logLevelSchema,
  mongoUriSchema,
  nodeEnvSchema,
  parseEnv,
  portSchema,
  redisUrlSchema,
} from '@signalbridge/shared';

export const cookieSameSiteSchema = z.enum(['strict', 'lax', 'none']);

export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: portSchema.default(4000),
  PORT: portSchema.optional(),
  MONGODB_URI: mongoUriSchema,
  REDIS_URL: redisUrlSchema.optional(),
  CORS_ORIGIN: z
    .string()
    .min(1)
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  API_ORIGIN: z.string().url().default('http://localhost:4000'),
  TRUST_PROXY: booleanStringSchema.default('false'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long.'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  JWT_ISSUER: z.string().min(1).default('signalbridge-api'),
  JWT_AUDIENCE: z.string().min(1).default('signalbridge-web'),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(300).max(2_592_000).default(604_800),
  PASSWORD_RESET_TTL_SECONDS: z.coerce.number().int().min(300).max(86_400).default(1800),
  COOKIE_SECURE: booleanStringSchema.optional(),
  COOKIE_SAME_SITE: cookieSameSiteSchema.default('lax'),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(60),
  AUTH_STRICT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(15),
  AUTH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(900_000),
  GOOGLE_CLIENT_ID: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v !== undefined && v.length > 0 ? v : undefined)),
  GOOGLE_CLIENT_SECRET: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v !== undefined && v.length > 0 ? v : undefined)),
  GOOGLE_CALLBACK_URL: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v !== undefined && v.length > 0 ? v : undefined)),
  EVENT_INGEST_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
  EVENT_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  INTEGRATION_ENCRYPTION_KEY: z.string().min(32).optional(),
  GITHUB_CLIENT_ID: z.string().trim().min(1).optional(),
  GITHUB_CLIENT_SECRET: z.string().trim().min(1).optional(),
  GITHUB_CALLBACK_URL: z.string().url().optional(),
  EVENT_ADAPTER: z.enum(['local', 'gcp-pubsub']).default('local'),
  GCP_PROJECT_ID: z.string().min(1).optional(),
  GCP_PUBSUB_TOPIC: z.string().min(1).optional(),
  GCP_PUBSUB_DLQ_TOPIC: z.string().min(1).optional(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(rawEnv: Record<string, unknown> = process.env): ApiEnv {
  return parseEnv('@signalbridge/api', apiEnvSchema, rawEnv);
}
