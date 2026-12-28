import { describe, expect, it } from 'vitest';
import { EnvValidationError } from '@signalbridge/shared';
import { loadWebEnv } from '../lib/env';

describe('loadWebEnv', () => {
  it('uses safe defaults when optional variables are omitted', () => {
    const env = loadWebEnv({});
    expect(env.VITE_APP_NAME).toBe('SignalBridge');
    expect(env.VITE_API_BASE_URL).toBe('/api/v1');
  });

  it('rejects invalid API base URLs', () => {
    expect(() =>
      loadWebEnv({
        VITE_API_BASE_URL: 'ftp://invalid.example.com',
      }),
    ).toThrow(EnvValidationError);
  });
});
