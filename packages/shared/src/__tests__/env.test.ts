import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  EnvValidationError,
  booleanStringSchema,
  mongoUriSchema,
  parseEnv,
  portSchema,
  redisUrlSchema,
} from '../config/env.js';

describe('shared env helpers', () => {
  it('parses valid environment configuration', () => {
    const schema = z.object({
      PORT: portSchema,
      TRUST_PROXY: booleanStringSchema,
      MONGODB_URI: mongoUriSchema,
      REDIS_URL: redisUrlSchema,
    });

    const parsed = parseEnv('test', schema, {
      PORT: '4000',
      TRUST_PROXY: 'true',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge',
      REDIS_URL: 'redis://127.0.0.1:6379',
    });

    expect(parsed).toEqual({
      PORT: 4000,
      TRUST_PROXY: true,
      MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge',
      REDIS_URL: 'redis://127.0.0.1:6379',
    });
  });

  it('throws EnvValidationError without leaking invalid secret values', () => {
    const secretValue = 'super-secret-invalid-value';
    const schema = z.object({
      API_KEY: z.string().min(40),
    });

    let caught: unknown;
    try {
      parseEnv('test', schema, { API_KEY: secretValue });
    } catch (error: unknown) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    expect((caught as Error).message).toContain('API_KEY');
    expect((caught as Error).message).not.toContain(secretValue);
  });

  it('rejects non-mongo and non-redis URIs', () => {
    expect(mongoUriSchema.safeParse('postgres://localhost/db').success).toBe(false);
    expect(redisUrlSchema.safeParse('http://localhost:6379').success).toBe(false);
  });
});
