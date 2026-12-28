import { z } from 'zod';
import {
  logLevelSchema,
  mongoUriSchema,
  nodeEnvSchema,
  parseEnv,
  redisUrlSchema,
} from '@signalbridge/shared';

export const workerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema.default('development'),
  LOG_LEVEL: logLevelSchema.default('info'),
  MONGODB_URI: mongoUriSchema,
  REDIS_URL: redisUrlSchema,
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function loadWorkerEnv(rawEnv: Record<string, unknown> = process.env): WorkerEnv {
  return parseEnv('@signalbridge/worker', workerEnvSchema, rawEnv);
}
