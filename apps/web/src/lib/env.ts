import { z } from 'zod';
import { parseEnv } from '@signalbridge/shared';

export const webEnvSchema = z.object({
  VITE_APP_NAME: z.string().min(1).default('SignalBridge'),
  VITE_API_BASE_URL: z
    .string()
    .min(1)
    .refine(
      (value) =>
        value.startsWith('/') || value.startsWith('http://') || value.startsWith('https://'),
      'Must be a relative path starting with / or an http(s):// URL',
    )
    .default('/api/v1'),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

export function loadWebEnv(rawEnv: Record<string, unknown> = import.meta.env): WebEnv {
  return parseEnv('@signalbridge/web', webEnvSchema, rawEnv);
}
