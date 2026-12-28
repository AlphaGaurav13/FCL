import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import type { AuthConfig } from '../../src/modules/auth/index.js';

export const TEST_AUTH_CONFIG: AuthConfig = {
  jwtAccessSecret: 'test-only-jwt-secret-key-with-more-than-32-bytes',
  jwtAccessTtlSeconds: 900,
  jwtIssuer: 'signalbridge-api-test',
  jwtAudience: 'signalbridge-web-test',
  refreshTokenTtlSeconds: 604_800,
  passwordResetTtlSeconds: 1800,
  cookieSecure: false,
  cookieSameSite: 'lax',
  rateLimitMax: 200,
  strictRateLimitMax: 200,
  rateLimitWindowMs: 60_000,
};

export async function connectTestDatabase(suiteName: string): Promise<void> {
  const baseUri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
  const dbName = `signalbridge_test_${suiteName}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  const separator = baseUri.includes('?') ? '&' : '?';
  const uri = `${baseUri.replace(/\/$/, '')}/${dbName}${separator.startsWith('?') ? '' : ''}`;
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });
}

export async function disconnectTestDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.disconnected) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}

export async function clearTestCollections(): Promise<void> {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    const collection = collections[key];
    if (collection !== undefined) {
      await collection.deleteMany({});
    }
  }
}

export function extractCookieValue(setCookieHeader: string[] | string | undefined, name: string) {
  const headers = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader !== undefined
      ? [setCookieHeader]
      : [];

  for (const header of headers) {
    const [pair] = header.split(';');
    if (pair === undefined) {
      continue;
    }
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) {
      continue;
    }
    const cookieName = pair.slice(0, eqIndex).trim();
    if (cookieName === name) {
      return pair.slice(eqIndex + 1).trim();
    }
  }

  return undefined;
}
