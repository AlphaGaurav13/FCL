import { z } from 'zod';

export const dependencyStatusSchema = z.enum([
  'connected',
  'connecting',
  'disconnecting',
  'disconnected',
  'not_initialized',
]);

export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

export const healthPayloadSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  service: z.string().min(1),
  version: z.string().min(1),
  environment: z.enum(['development', 'test', 'production']),
  timestamp: z.string().datetime(),
  uptimeSeconds: z.number().min(0),
  dependencies: z
    .object({
      mongodb: dependencyStatusSchema,
      redis: dependencyStatusSchema,
    })
    .optional(),
  modules: z
    .array(
      z.object({
        name: z.string().min(1),
        status: z.enum(['planned', 'active']),
      }),
    )
    .optional(),
});

export type HealthPayload = z.infer<typeof healthPayloadSchema>;
