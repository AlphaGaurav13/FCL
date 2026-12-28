import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AppError,
  ERROR_CODES,
  type AuthSessionPayload,
  type PublicUser,
  type SessionInfo,
} from '@signalbridge/shared';
import { recordAuditEvent } from '../audit/index.js';
import {
  createUserRecord,
  findUserByEmail,
  findUserByEmailWithPassword,
  findUserByGoogleSub,
  findUserById,
  findUserByIdWithPassword,
  linkGoogleSubToUser,
  toPublicUser,
  updateUserPasswordHash,
} from '../users/index.js';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  signAccessToken,
  verifyPassword,
} from './crypto.js';
import { PasswordResetTokenModel } from './password-reset-token.model.js';
import { SessionModel } from './session.model.js';

export interface AuthConfig {
  jwtAccessSecret: string;
  jwtAccessTtlSeconds: number;
  jwtIssuer: string;
  jwtAudience: string;
  refreshTokenTtlSeconds: number;
  passwordResetTtlSeconds: number;
  cookieSecure: boolean;
  cookieSameSite: 'strict' | 'lax' | 'none';
  rateLimitMax: number;
  strictRateLimitMax: number;
  rateLimitWindowMs: number;
}

export interface RequestMetadata {
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
  requestId?: string | undefined;
}

export interface AuthServiceOptions {
  config: AuthConfig;
  /**
   * Optional hook invoked when a password reset token is generated.
   * Email delivery is intentionally decoupled (no fake SMTP integration).
   */
  onPasswordResetToken?: (input: {
    userId: string;
    email: string;
    rawToken: string;
    expiresAt: Date;
  }) => Promise<void> | void;
}

export interface AuthResult {
  payload: AuthSessionPayload;
  rawRefreshToken: string;
}

let cachedDummyHash: Promise<string> | undefined;

function getDummyPasswordHash(): Promise<string> {
  cachedDummyHash ??= hashPassword('dummy-timing-equalization-password-value');
  return cachedDummyHash;
}

function getAccessTokenConfig(config: AuthConfig) {
  return {
    secret: config.jwtAccessSecret,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    ttlSeconds: config.jwtAccessTtlSeconds,
  };
}

export class AuthService {
  private readonly config: AuthConfig;
  private readonly onPasswordResetToken: AuthServiceOptions['onPasswordResetToken'];

  constructor(options: AuthServiceOptions) {
    this.config = options.config;
    this.onPasswordResetToken = options.onPasswordResetToken;
  }

  public async register(
    input: { name: string; email: string; password: string },
    meta: RequestMetadata,
  ): Promise<AuthResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const existing = await findUserByEmail(normalizedEmail);
    if (existing !== null) {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        message: 'An account with this email address already exists.',
      });
    }

    const passwordHash = await hashPassword(input.password);
    let user;
    try {
      user = await createUserRecord({
        name: input.name,
        email: normalizedEmail,
        passwordHash,
      });
    } catch (error: unknown) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new AppError({
          code: ERROR_CODES.CONFLICT,
          message: 'An account with this email address already exists.',
        });
      }
      throw error;
    }

    const userId = user._id.toString();
    const { sessionId, rawRefreshToken } = await this.createSession(userId, randomUUID(), meta);
    const accessToken = await signAccessToken(
      { userId, sessionId },
      getAccessTokenConfig(this.config),
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.registered',
      targetType: 'user',
      targetId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      payload: {
        user: toPublicUser(user),
        accessToken,
        accessTokenExpiresInSeconds: this.config.jwtAccessTtlSeconds,
      },
      rawRefreshToken,
    };
  }

  public async login(
    input: { email: string; password: string },
    meta: RequestMetadata,
  ): Promise<AuthResult> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const user = await findUserByEmailWithPassword(normalizedEmail);

    if (user?.isActive !== true || user.passwordHash == null) {
      // Equalize timing to avoid revealing whether an email exists.
      const dummyHash = await getDummyPasswordHash();
      await verifyPassword(dummyHash, input.password);
      await recordAuditEvent({
        action: 'auth.login_failed',
        targetType: 'user',
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid email or password.',
      });
    }

    const passwordMatches = await verifyPassword(user.passwordHash, input.password);
    if (!passwordMatches) {
      await recordAuditEvent({
        actorUserId: user._id.toString(),
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: user._id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'invalid_credentials' },
      });
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid email or password.',
      });
    }

    const userId = user._id.toString();
    const { sessionId, rawRefreshToken } = await this.createSession(userId, randomUUID(), meta);
    const accessToken = await signAccessToken(
      { userId, sessionId },
      getAccessTokenConfig(this.config),
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.login_succeeded',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return {
      payload: {
        user: toPublicUser(user),
        accessToken,
        accessTokenExpiresInSeconds: this.config.jwtAccessTtlSeconds,
      },
      rawRefreshToken,
    };
  }

  public async refreshSession(rawRefreshToken: string, meta: RequestMetadata): Promise<AuthResult> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const existing = await SessionModel.findOne({ refreshTokenHash: tokenHash })
      .select('+refreshTokenHash')
      .lean();

    if (existing === null) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid refresh token.',
      });
    }

    const userId = existing.userId.toString();
    const now = new Date();

    if (existing.revokedAt != null) {
      if (existing.revokedReason === 'rotated') {
        await this.revokeTokenFamily(existing.tokenFamily, 'reuse_detected');
        await recordAuditEvent({
          actorUserId: userId,
          action: 'auth.token_reuse_detected',
          targetType: 'session',
          targetId: existing._id.toString(),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { tokenFamily: existing.tokenFamily },
        });
        throw new AppError({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Refresh token reuse detected. Please sign in again.',
        });
      }

      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Session has been revoked. Please sign in again.',
      });
    }

    if (existing.expiresAt.getTime() <= now.getTime()) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Session has expired. Please sign in again.',
      });
    }

    const user = await findUserById(userId);
    if (user?.isActive !== true) {
      await this.revokeTokenFamily(existing.tokenFamily, 'user_inactive');
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Account is inactive.',
      });
    }

    // Atomically mark old session rotated so concurrent refreshes cannot both succeed.
    const rotatedOld = await SessionModel.findOneAndUpdate(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: 'rotated', lastUsedAt: now } },
      { new: true },
    ).lean();

    if (rotatedOld === null) {
      await this.revokeTokenFamily(existing.tokenFamily, 'reuse_detected');
      await recordAuditEvent({
        actorUserId: userId,
        action: 'auth.token_reuse_detected',
        targetType: 'session',
        targetId: existing._id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { tokenFamily: existing.tokenFamily, concurrent: true },
      });
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Refresh token reuse detected. Please sign in again.',
      });
    }

    const { sessionId: newSessionId, rawRefreshToken: newRawRefreshToken } =
      await this.createSession(userId, existing.tokenFamily, meta);

    await SessionModel.updateOne(
      { _id: existing._id },
      { $set: { replacedBySessionId: new mongoose.Types.ObjectId(newSessionId) } },
    );

    const accessToken = await signAccessToken(
      { userId, sessionId: newSessionId },
      getAccessTokenConfig(this.config),
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.token_refreshed',
      targetType: 'session',
      targetId: newSessionId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { previousSessionId: existing._id.toString() },
    });

    return {
      payload: {
        user: toPublicUser(user),
        accessToken,
        accessTokenExpiresInSeconds: this.config.jwtAccessTtlSeconds,
      },
      rawRefreshToken: newRawRefreshToken,
    };
  }

  public async logoutByRefreshToken(
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<void> {
    if (rawRefreshToken === undefined || rawRefreshToken.length === 0) {
      return;
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    const session = await SessionModel.findOneAndUpdate(
      { refreshTokenHash: tokenHash, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'logout' } },
      { new: true },
    ).lean();

    if (session !== null) {
      await recordAuditEvent({
        actorUserId: session.userId.toString(),
        action: 'auth.logout',
        targetType: 'session',
        targetId: session._id.toString(),
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    }
  }

  public async listActiveSessions(
    userId: string,
    currentSessionId: string,
  ): Promise<SessionInfo[]> {
    const now = new Date();
    const sessions = await SessionModel.find({
      userId: new mongoose.Types.ObjectId(userId),
      revokedAt: null,
      expiresAt: { $gt: now },
    })
      .sort({ lastUsedAt: -1 })
      .lean();

    return sessions.map((session) => ({
      id: session._id.toString(),
      userAgent: session.userAgent ?? null,
      ipAddress: session.ipAddress ?? null,
      lastUsedAt: session.lastUsedAt.toISOString(),
      expiresAt: session.expiresAt.toISOString(),
      createdAt: session.createdAt.toISOString(),
      isCurrent: session._id.toString() === currentSessionId,
    }));
  }

  public async revokeSessionForUser(
    userId: string,
    sessionId: string,
    meta: RequestMetadata,
  ): Promise<void> {
    if (!mongoose.isValidObjectId(sessionId)) {
      throw new AppError({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Session not found.',
      });
    }

    const revoked = await SessionModel.findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(sessionId),
        userId: new mongoose.Types.ObjectId(userId),
        revokedAt: null,
      },
      { $set: { revokedAt: new Date(), revokedReason: 'user_revoked' } },
      { new: true },
    ).lean();

    if (revoked === null) {
      throw new AppError({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Active session not found.',
      });
    }

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.session_revoked',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  public async changePassword(
    userId: string,
    currentSessionId: string,
    input: { currentPassword: string; newPassword: string },
    meta: RequestMetadata,
  ): Promise<void> {
    const user = await findUserByIdWithPassword(userId);
    if (user?.isActive !== true) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Account not found or inactive.',
      });
    }

    if (user.passwordHash == null) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'This account uses Google sign-in and does not have a local password yet.',
      });
    }

    const validCurrent = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!validCurrent) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Current password is incorrect.',
      });
    }

    const newHash = await hashPassword(input.newPassword);
    await updateUserPasswordHash(userId, newHash);

    // Revoke all other sessions for security hygiene.
    await SessionModel.updateMany(
      {
        userId: new mongoose.Types.ObjectId(userId),
        _id: { $ne: new mongoose.Types.ObjectId(currentSessionId) },
        revokedAt: null,
      },
      { $set: { revokedAt: new Date(), revokedReason: 'password_changed' } },
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.password_changed',
      targetType: 'user',
      targetId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  public async requestPasswordReset(email: string, meta: RequestMetadata): Promise<void> {
    const user = await findUserByEmail(email);
    if (user?.isActive !== true) {
      // Do not reveal account existence.
      return;
    }

    const userId = user._id.toString();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.passwordResetTtlSeconds * 1000);
    const rawToken = generateOpaqueToken(32);
    const tokenHash = hashOpaqueToken(rawToken);

    // Invalidate any previously unused reset tokens for this user.
    await PasswordResetTokenModel.updateMany(
      { userId: user._id, usedAt: null },
      { $set: { usedAt: now } },
    );

    await PasswordResetTokenModel.create({
      userId: user._id,
      tokenHash,
      expiresAt,
      usedAt: null,
    });

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.password_reset_requested',
      targetType: 'user',
      targetId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    if (this.onPasswordResetToken !== undefined) {
      await this.onPasswordResetToken({
        userId,
        email: user.email,
        rawToken,
        expiresAt,
      });
    } else if (process.env.NODE_ENV !== 'test') {
      console.warn(
        '[auth] Password reset token created, but no email delivery adapter is configured yet. Configure SMTP/email provider before production use.',
      );
    }
  }

  public async resetPassword(
    input: { token: string; newPassword: string },
    meta: RequestMetadata,
  ): Promise<void> {
    const tokenHash = hashOpaqueToken(input.token.trim());
    const now = new Date();

    const resetToken = await PasswordResetTokenModel.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { new: true },
    ).lean();

    if (resetToken === null) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Password reset token is invalid or has expired.',
      });
    }

    const userId = resetToken.userId.toString();
    const user = await findUserById(userId);
    if (user?.isActive !== true) {
      throw new AppError({
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Password reset token is invalid or has expired.',
      });
    }

    const newHash = await hashPassword(input.newPassword);
    await updateUserPasswordHash(userId, newHash);

    // Revoke all active sessions after a password reset.
    await SessionModel.updateMany(
      { userId: resetToken.userId, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: 'password_reset' } },
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.password_reset_completed',
      targetType: 'user',
      targetId: userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  }

  public async authenticateWithGoogle(
    profile: {
      sub: string;
      email: string;
      emailVerified: boolean;
      name: string;
    },
    meta: RequestMetadata,
  ): Promise<AuthResult> {
    if (!profile.emailVerified) {
      throw new AppError({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Google account email must be verified before signing in.',
      });
    }

    const normalizedEmail = profile.email.trim().toLowerCase();
    let user = await findUserByGoogleSub(profile.sub);

    if (user === null) {
      const existingByEmail = await findUserByEmail(normalizedEmail);

      if (existingByEmail !== null) {
        if (existingByEmail.googleSub != null && existingByEmail.googleSub !== profile.sub) {
          throw new AppError({
            code: ERROR_CODES.CONFLICT,
            message: 'This email is already linked to a different Google account.',
          });
        }

        const linked = await linkGoogleSubToUser(
          existingByEmail._id.toString(),
          profile.sub,
          existingByEmail.emailVerifiedAt == null,
        );
        if (linked === null) {
          throw new AppError({
            code: ERROR_CODES.INTERNAL_ERROR,
            message: 'Failed to link Google account.',
          });
        }
        user = linked;

        await recordAuditEvent({
          actorUserId: user._id.toString(),
          action: 'auth.google_linked',
          targetType: 'user',
          targetId: user._id.toString(),
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
      } else {
        try {
          user = await createUserRecord({
            name: profile.name,
            email: normalizedEmail,
            passwordHash: null,
            googleSub: profile.sub,
            emailVerifiedAt: new Date(),
          });

          await recordAuditEvent({
            actorUserId: user._id.toString(),
            action: 'auth.registered',
            targetType: 'user',
            targetId: user._id.toString(),
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { provider: 'google' },
          });
        } catch (error: unknown) {
          if (
            typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 11000
          ) {
            const racedUser = await findUserByGoogleSub(profile.sub);
            if (racedUser === null) {
              throw new AppError({
                code: ERROR_CODES.CONFLICT,
                message: 'Account creation conflict. Please try signing in again.',
              });
            }
            user = racedUser;
          } else {
            throw error;
          }
        }
      }
    }

    if (!user.isActive) {
      throw new AppError({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Account is inactive.',
      });
    }

    const userId = user._id.toString();
    const { sessionId, rawRefreshToken } = await this.createSession(userId, randomUUID(), meta);
    const accessToken = await signAccessToken(
      { userId, sessionId },
      getAccessTokenConfig(this.config),
    );

    await recordAuditEvent({
      actorUserId: userId,
      action: 'auth.login_succeeded',
      targetType: 'session',
      targetId: sessionId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
      metadata: { provider: 'google' },
    });

    return {
      payload: {
        user: toPublicUser(user),
        accessToken,
        accessTokenExpiresInSeconds: this.config.jwtAccessTtlSeconds,
      },
      rawRefreshToken,
    };
  }

  public async getAuthenticatedUser(userId: string): Promise<PublicUser> {
    const user = await findUserById(userId);
    if (user?.isActive !== true) {
      throw new AppError({
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Authentication required.',
      });
    }
    return toPublicUser(user);
  }

  public async isSessionActive(sessionId: string, userId: string): Promise<boolean> {
    if (!mongoose.isValidObjectId(sessionId) || !mongoose.isValidObjectId(userId)) {
      return false;
    }
    const session = await SessionModel.findOne({
      _id: new mongoose.Types.ObjectId(sessionId),
      userId: new mongoose.Types.ObjectId(userId),
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    })
      .select('_id')
      .lean();

    return session !== null;
  }

  private async createSession(
    userId: string,
    tokenFamily: string,
    meta: RequestMetadata,
  ): Promise<{ sessionId: string; rawRefreshToken: string }> {
    const rawRefreshToken = generateOpaqueToken(32);
    const refreshTokenHash = hashOpaqueToken(rawRefreshToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.refreshTokenTtlSeconds * 1000);

    const created = await SessionModel.create({
      userId: new mongoose.Types.ObjectId(userId),
      tokenFamily,
      refreshTokenHash,
      userAgent: meta.userAgent?.slice(0, 512) ?? null,
      ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
      lastUsedAt: now,
      expiresAt,
      revokedAt: null,
      revokedReason: null,
    });

    return {
      sessionId: created._id.toString(),
      rawRefreshToken,
    };
  }

  private async revokeTokenFamily(tokenFamily: string, reason: string): Promise<void> {
    await SessionModel.updateMany(
      { tokenFamily, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: reason } },
    );
  }
}
