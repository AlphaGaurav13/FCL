import { describe, expect, it } from 'vitest';
import { EnvValidationError } from '@signalbridge/shared';
import { loadWorkerEnv } from '../config/env.js';

describe('loadWorkerEnv', () => {
  it('parses valid worker configuration', () => {
    const env = loadWorkerEnv({
      NODE_ENV: 'test',
      MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge',
      REDIS_URL: 'redis://127.0.0.1:6379',
      WORKER_CONCURRENCY: '8',
    });

    expect(env.WORKER_CONCURRENCY).toBe(8);
  });

  it('rejects out-of-range concurrency values', () => {
    expect(() =>
      loadWorkerEnv({
        MONGODB_URI: 'mongodb://127.0.0.1:27017/signalbridge',
        REDIS_URL: 'redis://127.0.0.1:6379',
        WORKER_CONCURRENCY: '999',
      }),
    ).toThrow(EnvValidationError);
  });
});
