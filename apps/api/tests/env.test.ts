import { describe, expect, it } from 'vitest';
import { EnvValidationError } from '@signalbridge/shared';
import { loadApiEnv } from '../src/config/env.js';

const VALID_JWT_SECRET = 'test-only-jwt-access-secret-at-least-32-chars';

describe('loadApiEnv', () => {
  it('loads and normalizes valid API environment variables', () => {
    const env = loadApiEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'warn',
      API_HOST: '0.0.0.0',
      API_PORT: '4100',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge_test',
      REDIS_URL: 'redis://127.0.0.1:6379',
      CORS_ORIGIN: 'http://localhost:5173, http://localhost:3000',
      TRUST_PROXY: '1',
      JWT_ACCESS_SECRET: VALID_JWT_SECRET,
      JWT_ACCESS_TTL_SECONDS: '600',
      COOKIE_SAME_SITE: 'strict',
    });

    expect(env.API_PORT).toBe(4100);
    expect(env.CORS_ORIGIN).toEqual(['http://localhost:5173', 'http://localhost:3000']);
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.JWT_ACCESS_TTL_SECONDS).toBe(600);
    expect(env.COOKIE_SAME_SITE).toBe('strict');
  });

  it('supports Cloud Run injected PORT without requiring REDIS_URL', () => {
    const env = loadApiEnv({
      NODE_ENV: 'production',
      API_HOST: '0.0.0.0',
      PORT: '8080',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/signalbridge',
      CORS_ORIGIN: 'https://web.example.run.app',
      JWT_ACCESS_SECRET: VALID_JWT_SECRET,
    });

    expect(env.PORT).toBe(8080);
    expect(env.API_HOST).toBe('0.0.0.0');
    expect(env.REDIS_URL).toBeUndefined();
  });

  it('fails fast when required database URLs or JWT secret are missing or weak', () => {
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'development',
        CORS_ORIGIN: 'http://localhost:5173',
      }),
    ).toThrow(EnvValidationError);

    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge',
        REDIS_URL: 'redis://127.0.0.1:6379',
        CORS_ORIGIN: 'https://app.example.com',
        JWT_ACCESS_SECRET: 'too-short',
      }),
    ).toThrow(EnvValidationError);
  });
});
