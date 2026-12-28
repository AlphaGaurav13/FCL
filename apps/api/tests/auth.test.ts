import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLogModel } from '../src/modules/audit/index.js';
import {
  CSRF_HEADER_NAME,
  CSRF_TOKEN_COOKIE_NAME,
  PasswordResetTokenModel,
  REFRESH_TOKEN_COOKIE_NAME,
  SessionModel,
  hashPassword,
  verifyPassword,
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

describe('Authentication integration flows', () => {
  let latestResetToken: string | undefined;

  const app = createApp({
    nodeEnv: 'test',
    corsOrigins: [ORIGIN],
    authConfig: TEST_AUTH_CONFIG,
    onPasswordResetToken: ({ rawToken }) => {
      latestResetToken = rawToken;
    },
  });

  beforeAll(async () => {
    await connectTestDatabase('auth');
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    latestResetToken = undefined;
    await clearTestCollections();
  });

  it('hashes passwords with Argon2id and never exposes hashes on User documents or API', async () => {
    const hash = await hashPassword('StrongPass123!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'StrongPass123!')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword!')).toBe(false);

    const res = await request(app).post('/api/v1/auth/register').set('Origin', ORIGIN).send({
      name: 'Grace Hopper',
      email: 'grace@example.com',
      password: 'StrongPassword123!',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.accessToken).toBeTypeOf('string');

    const storedUser = await UserModel.findOne({ email: 'grace@example.com' })
      .select('+passwordHash')
      .lean();
    expect(storedUser?.passwordHash?.startsWith('$argon2id$')).toBe(true);
    expect(storedUser?.passwordHash).not.toBe('StrongPassword123!');

    const refreshCookie = extractCookieValue(res.headers['set-cookie'], REFRESH_TOKEN_COOKIE_NAME);
    expect(refreshCookie).toBeDefined();
    expect(String(res.headers['set-cookie'])).toContain('HttpOnly');

    const storedSession = await SessionModel.findOne({ userId: storedUser?._id })
      .select('+refreshTokenHash')
      .lean();
    expect(storedSession?.refreshTokenHash).toBeDefined();
    expect(storedSession?.refreshTokenHash).not.toBe(refreshCookie);
  });

  it('rejects duplicate email registration with 409 CONFLICT', async () => {
    const payload = {
      name: 'Linus Torvalds',
      email: 'linus@example.com',
      password: 'KernelPassword123!',
    };
    const first = await request(app).post('/api/v1/auth/register').send(payload);
    expect(first.status).toBe(201);

    const second = await request(app).post('/api/v1/auth/register').send(payload);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
  });

  it('logs in with valid credentials and rejects invalid credentials with 401', async () => {
    await request(app).post('/api/v1/auth/register').send({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'AnalyticalEngine1!',
    });

    const bad = await request(app).post('/api/v1/auth/login').send({
      email: 'ada@example.com',
      password: 'WrongPassword123!',
    });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('UNAUTHORIZED');

    const missing = await request(app).post('/api/v1/auth/login').send({
      email: 'nobody@example.com',
      password: 'WrongPassword123!',
    });
    expect(missing.status).toBe(401);

    const ok = await request(app).post('/api/v1/auth/login').send({
      email: 'ADA@example.com',
      password: 'AnalyticalEngine1!',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.data.accessToken).toBeTypeOf('string');
  });

  it('rotates refresh tokens, requires CSRF token, and detects reuse to revoke the family', async () => {
    const reg = await request(app).post('/api/v1/auth/register').set('Origin', ORIGIN).send({
      name: 'Margaret Hamilton',
      email: 'margaret@example.com',
      password: 'ApolloGuidance123!',
    });
    const refresh1 = extractCookieValue(reg.headers['set-cookie'], REFRESH_TOKEN_COOKIE_NAME);
    const csrf1 = extractCookieValue(reg.headers['set-cookie'], CSRF_TOKEN_COOKIE_NAME);
    expect(refresh1).toBeDefined();
    expect(csrf1).toBeDefined();

    // Missing CSRF header must be blocked.
    const noCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set(
        'Cookie',
        `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf1}`,
      );
    expect(noCsrf.status).toBe(403);

    // Untrusted origin must be blocked.
    const badOrigin = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf1}`)
      .set(CSRF_HEADER_NAME, csrf1 ?? '');
    expect(badOrigin.status).toBe(403);

    // Valid refresh rotates the token.
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf1}`)
      .set(CSRF_HEADER_NAME, csrf1 ?? '');
    expect(refreshed.status).toBe(200);
    const refresh2 = extractCookieValue(refreshed.headers['set-cookie'], REFRESH_TOKEN_COOKIE_NAME);
    const csrf2 = extractCookieValue(refreshed.headers['set-cookie'], CSRF_TOKEN_COOKIE_NAME);
    expect(refresh2).toBeDefined();
    expect(refresh2).not.toBe(refresh1);

    // Reusing the OLD rotated token must trigger reuse detection and revoke the new session too!
    const reused = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf1}`)
      .set(CSRF_HEADER_NAME, csrf1 ?? '');
    expect(reused.status).toBe(401);
    expect(reused.body.error.message).toMatch(/reuse/i);

    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', ORIGIN)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh2}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf2}`)
      .set(CSRF_HEADER_NAME, csrf2 ?? '');
    expect(afterReuse.status).toBe(401);

    const reuseAudit = await AuditLogModel.findOne({ action: 'auth.token_reuse_detected' }).lean();
    expect(reuseAudit).not.toBeNull();
  });

  it('supports session listing, manual revocation, and logout immediately invalidating access tokens', async () => {
    const firstLogin = await request(app).post('/api/v1/auth/register').send({
      name: 'Ken Thompson',
      email: 'ken@example.com',
      password: 'UnixPassword123!',
    });
    const token1 = firstLogin.body.data.accessToken as string;
    const refresh1 = extractCookieValue(
      firstLogin.headers['set-cookie'],
      REFRESH_TOKEN_COOKIE_NAME,
    );
    const csrf1 = extractCookieValue(firstLogin.headers['set-cookie'], CSRF_TOKEN_COOKIE_NAME);

    const secondLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'ken@example.com',
      password: 'UnixPassword123!',
    });
    const token2 = secondLogin.body.data.accessToken as string;

    const listRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${token1}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.sessions).toHaveLength(2);

    const otherSession = (listRes.body.data.sessions as { id: string; isCurrent: boolean }[]).find(
      (s) => !s.isCurrent,
    );
    expect(otherSession).toBeDefined();

    // Revoke the second session.
    const revokeRes = await request(app)
      .delete(`/api/v1/auth/sessions/${otherSession?.id}`)
      .set('Authorization', `Bearer ${token1}`);
    expect(revokeRes.status).toBe(200);

    // Second access token must immediately fail.
    const meWithRevoked = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token2}`);
    expect(meWithRevoked.status).toBe(401);

    // Logout revokes current session.
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', ORIGIN)
      .set('Cookie', `${REFRESH_TOKEN_COOKIE_NAME}=${refresh1}; ${CSRF_TOKEN_COOKIE_NAME}=${csrf1}`)
      .set(CSRF_HEADER_NAME, csrf1 ?? '');
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it('supports password change and forgot/reset password with single-use hashed tokens', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Barbara Liskov',
      email: 'barbara@example.com',
      password: 'OldPassword123!',
    });
    const accessToken = reg.body.data.accessToken as string;

    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'OldPassword123!',
        newPassword: 'ChangedPassword456!',
      });
    expect(changeRes.status).toBe(200);

    // Forgot password returns 200 identically for unknown emails.
    const unknownForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'does-not-exist@example.com' });
    expect(unknownForgot.status).toBe(200);

    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'barbara@example.com' });
    expect(forgotRes.status).toBe(200);
    expect(latestResetToken).toBeDefined();

    // Ensure token is hashed in DB, not stored plaintext.
    const storedToken = await PasswordResetTokenModel.findOne().select('+tokenHash').lean();
    expect(storedToken?.tokenHash).toBeDefined();
    expect(storedToken?.tokenHash).not.toBe(latestResetToken);

    const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: latestResetToken,
      newPassword: 'ResetPassword789!',
    });
    expect(resetRes.status).toBe(200);

    // Token cannot be reused.
    const reuseReset = await request(app).post('/api/v1/auth/reset-password').send({
      token: latestResetToken,
      newPassword: 'AnotherPassword999!',
    });
    expect(reuseReset.status).toBe(400);

    // Previous session was revoked by password reset.
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(oldMe.status).toBe(401);

    // New password works.
    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'barbara@example.com',
      password: 'ResetPassword789!',
    });
    expect(newLogin.status).toBe(200);
  });

  it('enforces rate limiting on strict authentication endpoints', async () => {
    const strictApp = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      authConfig: {
        ...TEST_AUTH_CONFIG,
        rateLimitMax: 20,
        strictRateLimitMax: 2,
        rateLimitWindowMs: 60_000,
      },
    });

    const r1 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'wrong' });
    const r2 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'wrong' });
    const r3 = await request(strictApp)
      .post('/api/v1/auth/login')
      .send({ email: 'a@example.com', password: 'wrong' });

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(429);
    expect(r3.body.error.code).toBe('RATE_LIMITED');
  });
});
