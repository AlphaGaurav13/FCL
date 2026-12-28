import { z } from 'zod';

export const nodeEnvSchema = z.enum(['development', 'test', 'production']);
export type NodeEnv = z.infer<typeof nodeEnvSchema>;

export const logLevelSchema = z.enum([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);
export type LogLevel = z.infer<typeof logLevelSchema>;

export const portSchema = z.coerce.number().int().min(1).max(65535);

export const booleanStringSchema = z
  .enum(['true', 'false', '1', '0'])
  .transform((value) => value === 'true' || value === '1');

export const mongoUriSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
    'Must be a valid mongodb:// or mongodb+srv:// connection URI',
  );

export const redisUrlSchema = z
  .string()
  .min(1)
  .refine(
    (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
    'Must be a valid redis:// or rediss:// connection URL',
  );

export class EnvValidationError extends Error {
  public readonly issues: readonly string[];

  constructor(scope: string, issues: readonly string[]) {
    super(
      `Invalid environment configuration for ${scope}:\n${issues.map((issue) => `  - ${issue}`).join('\n')}`,
    );
    this.name = 'EnvValidationError';
    this.issues = issues;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Validates raw environment variables against a Zod schema without leaking secret values.
 */
export function parseEnv<TSchema extends z.ZodTypeAny>(
  scope: string,
  schema: TSchema,
  rawEnv: Record<string, unknown>,
): z.infer<TSchema> {
  const result = schema.safeParse(rawEnv);

  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
      return `${path}: ${issue.message}`;
    });
    throw new EnvValidationError(scope, issues);
  }

  return result.data as z.infer<TSchema>;
}
