import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES } from '@signalbridge/shared';
import { createApp } from '../src/app.js';
import {
  GoogleOidcProvider,
  CSRF_TOKEN_COOKIE_NAME,
  OAUTH_TX_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
  SessionModel,
  type GoogleOAuthProvider,
} from '../src/modules/auth/index.js';
import { UserModel } from '../src/modules/users/index.js';
import {
  TEST_AUTH_CONFIG,
  clearTestCollections,
  connectTestDatabase,
  disconnectTestDatabase,
  extractCookieValue,
} from './helpers/test-db.js';

const ORIGIN = 'http://localhost:5173';

describe('Google OIDC authentication', () => {
  beforeAll(async () => {
    await connectTestDatabase('google_oauth');
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await clearTestCollections();
    vi.restoreAllMocks();
  });

  it('reports googleEnabled=false and returns 503 when Google OAuth is unconfigured', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      authConfig: TEST_AUTH_CONFIG,
    });

    const providers = await request(app).get('/api/v1/auth/providers');
    expect(providers.status).toBe(200);
    expect(providers.body.data.googleEnabled).toBe(false);

    const start = await request(app).get('/api/v1/auth/google');
    expect(start.status).toBe(503);
    expect(start.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('verifies ID token issuer, audience, and nonce inside GoogleOidcProvider', async () => {
    const provider = new GoogleOidcProvider({
      clientId: 'test-client-id.apps.googleusercontent.com',
      clientSecret: 'test-client-secret',
      callbackUrl: 'http://127.0.0.1:4000/api/v1/auth/google/callback',
    });

    const internalClient = (
      provider as unknown as {
        client: {
          getToken: (code: string) => Promise<{ tokens: { id_token?: string } }>;
          verifyIdToken: (opts: {
            idToken: string;
            audience: string;
          }) => Promise<{ getPayload: () => Record<string, unknown> | undefined }>;
        };
      }
    ).client;

    vi.spyOn(internalClient, 'getToken').mockResolvedValue({
      tokens: { id_token: 'mock-id-token' },
    });

    // Rejects wrong nonce
    vi.spyOn(internalClient, 'verifyIdToken').mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: 'test-client-id.apps.googleusercontent.com',
        sub: 'google-sub-123',
        email: 'ada@example.com',
        email_verified: true,
        nonce: 'wrong-nonce',
        name: 'Ada Lovelace',
      }),
    });

    await expect(
      provider.exchangeAndVerifyCode({ code: 'auth-code', expectedNonce: 'expected-nonce' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // Rejects invalid issuer
    vi.spyOn(internalClient, 'verifyIdToken').mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://evil.example.com',
        sub: 'google-sub-123',
        email: 'ada@example.com',
        email_verified: true,
        nonce: 'expected-nonce',
      }),
    });

    await expect(
      provider.exchangeAndVerifyCode({ code: 'auth-code', expectedNonce: 'expected-nonce' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    // Accepts valid verified Google ID token
    vi.spyOn(internalClient, 'verifyIdToken').mockResolvedValueOnce({
      getPayload: () => ({
        iss: 'https://accounts.google.com',
        aud: 'test-client-id.apps.googleusercontent.com',
        sub: 'google-sub-123',
        email: 'Ada@Example.com',
        email_verified: true,
        nonce: 'expected-nonce',
        name: 'Ada Lovelace',
      }),
    });

    const profile = await provider.exchangeAndVerifyCode({
      code: 'auth-code',
      expectedNonce: 'expected-nonce',
    });
    expect(profile).toEqual({
      sub: 'google-sub-123',
      email: 'ada@example.com',
      emailVerified: true,
      name: 'Ada Lovelace',
    });
  });

  it('validates state/nonce, handles cancellation, creates session cookies, and safely links existing users', async () => {
    let mockProfile = {
      sub: 'google-sub-999',
      email: 'oauth-user@example.com',
      emailVerified: true,
      name: 'OAuth User',
    };

    const mockProvider: GoogleOAuthProvider = {
      generateAuthUrl: ({ state, nonce }) =>
        `https://accounts.google.com/o/oauth2/v2/auth?state=${state}&nonce=${nonce}`,
      exchangeAndVerifyCode: ({ code }) => {
        if (code === 'invalid-token-code') {
          return Promise.reject(
            new AppError({ code: ERROR_CODES.UNAUTHORIZED, message: 'Invalid Google ID token.' }),
          );
        }
        return Promise.resolve(mockProfile);
      },
    };

    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      webOrigin: ORIGIN,
      authConfig: TEST_AUTH_CONFIG,
      googleOAuthProvider: mockProvider,
    });

    // 1. Start OAuth flow -> sets signed tx cookie and redirects to Google
    const startRes = await request(app).get('/api/v1/auth/google');
    expect(startRes.status).toBe(302);
    const redirectLocation = startRes.headers.location ?? '';
    const state = new URL(redirectLocation).searchParams.get('state') ?? '';
    const txCookie = extractCookieValue(startRes.headers['set-cookie'], OAUTH_TX_COOKIE_NAME);
    expect(state.length).toBeGreaterThan(10);
    expect(txCookie).toBeDefined();

    // 2. Cancellation redirects safely to /login?oauthError=...
    const cancelRes = await request(app)
      .get('/api/v1/auth/google/callback?error=access_denied')
      .set('Cookie', `${OAUTH_TX_COOKIE_NAME}=${txCookie}`);
    expect(cancelRes.status).toBe(302);
    expect(cancelRes.headers.location).toContain(`${ORIGIN}/login?oauthError=`);

    // 3. Mismatched state is rejected cleanly
    const badStateRes = await request(app)
      .get('/api/v1/auth/google/callback?code=ok-code&state=tampered-state')
      .set('Cookie', `${OAUTH_TX_COOKIE_NAME}=${txCookie}`);
    expect(badStateRes.status).toBe(302);
    expect(badStateRes.headers.location).toContain(`${ORIGIN}/login?oauthError=`);

    // 4. Successful callback creates User + Session + HttpOnly refresh cookie
    const okRes = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok-code&state=${encodeURIComponent(state)}`)
      .set('Cookie', `${OAUTH_TX_COOKIE_NAME}=${txCookie}`);
    expect(okRes.status).toBe(302);
    expect(okRes.headers.location).toBe(`${ORIGIN}/auth/callback`);

    const refreshCookie = extractCookieValue(
      okRes.headers['set-cookie'],
      REFRESH_TOKEN_COOKIE_NAME,
    );
    const setCookies: string[] = Array.isArray(okRes.headers['set-cookie'])
      ? okRes.headers['set-cookie']
      : [];
    expect(refreshCookie).toBeDefined();
    const csrfCookie = extractCookieValue(okRes.headers['set-cookie'], CSRF_TOKEN_COOKIE_NAME);
    expect(csrfCookie).toBeDefined();
    expect(setCookies).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`${REFRESH_TOKEN_COOKIE_NAME}=`),
        expect.stringContaining('HttpOnly'),
        expect.stringContaining('SameSite=Lax'),
        expect.stringContaining('Path=/api/v1/auth'),
      ]),
    );
    expect(setCookies).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`${CSRF_TOKEN_COOKIE_NAME}=`),
        expect.stringContaining('Path=/'),
      ]),
    );

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', setCookies)
      .set('X-CSRF-Token', csrfCookie ?? '');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toEqual(expect.any(String));

    const createdUser = await UserModel.findOne({ email: 'oauth-user@example.com' })
      .select('+googleSub')
      .lean();
    expect(createdUser).not.toBeNull();
    expect(createdUser?.googleSub).toBe('google-sub-999');

    const sessionCount = await SessionModel.countDocuments({ userId: createdUser?._id });
    // Refresh rotates the token into a new session row while retaining the
    // authenticated session family.
    expect(sessionCount).toBe(2);

    // 5. Safe account linking: existing email/password user links Google without creating a duplicate
    const existingReg = await request(app).post('/api/v1/auth/register').send({
      name: 'Existing User',
      email: 'existing@example.com',
      password: 'LocalPassword123!',
    });
    expect(existingReg.status).toBe(201);

    mockProfile = {
      sub: 'google-sub-linked-1',
      email: 'existing@example.com',
      emailVerified: true,
      name: 'Existing User',
    };

    const linkStart = await request(app).get('/api/v1/auth/google');
    const linkState = new URL(linkStart.headers.location ?? '').searchParams.get('state') ?? '';
    const linkTx = extractCookieValue(linkStart.headers['set-cookie'], OAUTH_TX_COOKIE_NAME);

    const linkCallback = await request(app)
      .get(`/api/v1/auth/google/callback?code=ok-code&state=${encodeURIComponent(linkState)}`)
      .set('Cookie', `${OAUTH_TX_COOKIE_NAME}=${linkTx}`);
    expect(linkCallback.status).toBe(302);
    expect(linkCallback.headers.location).toBe(`${ORIGIN}/auth/callback`);

    const matchingUsers = await UserModel.find({ email: 'existing@example.com' })
      .select('+googleSub')
      .lean();
    expect(matchingUsers).toHaveLength(1);
    expect(matchingUsers[0]?.googleSub).toBe('google-sub-linked-1');

    // Existing email/password login still works after linking!
    const passwordLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'existing@example.com',
      password: 'LocalPassword123!',
    });
    expect(passwordLogin.status).toBe(200);
  });
});
