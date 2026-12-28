import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError, ERROR_CODES, buildErrorResponse } from '@signalbridge/shared';
import { CSRF_HEADER_NAME, CSRF_TOKEN_COOKIE_NAME } from './cookies.js';
import { timingSafeEqualStrings, verifyAccessToken } from './crypto.js';
import type { AuthConfig, AuthService } from './auth.service.js';

export interface AuthenticatedContext {
  userId: string;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Standard Express Locals augmentation
  namespace Express {
    interface Locals {
      auth?: AuthenticatedContext;
    }
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (authHeader === undefined) {
    return null;
  }
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || token === undefined || token.trim().length === 0) {
    return null;
  }
  return token.trim();
}

export function createRequireAuth(authService: AuthService, config: AuthConfig): RequestHandler {
  return (req, res, next) => {
    const token = extractBearerToken(req);
    if (token === null) {
      next(
        new AppError({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Missing or malformed authorization header.',
        }),
      );
      return;
    }

    void (async () => {
      const verified = await verifyAccessToken(token, {
        secret: config.jwtAccessSecret,
        issuer: config.jwtIssuer,
        audience: config.jwtAudience,
      });

      if (verified === null) {
        next(
          new AppError({
            code: ERROR_CODES.UNAUTHORIZED,
            message: 'Invalid or expired access token.',
          }),
        );
        return;
      }

      const active = await authService.isSessionActive(verified.sessionId, verified.userId);
      if (!active) {
        next(
          new AppError({
            code: ERROR_CODES.UNAUTHORIZED,
            message: 'Session has been revoked or expired.',
          }),
        );
        return;
      }

      res.locals.auth = verified;
      next();
    })().catch(next);
  };
}

/**
 * Verifies the Origin header (when present) matches the allowed CORS origins
 * to defend cookie-authenticated endpoints against cross-site requests.
 */
export function createRequireTrustedOrigin(allowedOrigins: readonly string[]): RequestHandler {
  const allowedSet = new Set(allowedOrigins.map((origin) => origin.toLowerCase()));

  return (req, _res, next) => {
    const originHeader = req.header('origin');
    if (originHeader === undefined) {
      next();
      return;
    }

    if (!allowedSet.has(originHeader.toLowerCase())) {
      next(
        new AppError({
          code: ERROR_CODES.FORBIDDEN,
          message: 'Untrusted request origin.',
        }),
      );
      return;
    }

    next();
  };
}

/**
 * Double-submit cookie CSRF check for state-changing cookie-authenticated endpoints.
 */
export const requireCsrfToken: RequestHandler = (req, _res, next) => {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const cookieToken = cookies?.[CSRF_TOKEN_COOKIE_NAME];
  const headerToken = req.header(CSRF_HEADER_NAME);

  if (
    typeof cookieToken !== 'string' ||
    cookieToken.length === 0 ||
    headerToken === undefined ||
    headerToken.length === 0 ||
    !timingSafeEqualStrings(cookieToken, headerToken)
  ) {
    next(
      new AppError({
        code: ERROR_CODES.FORBIDDEN,
        message: 'Invalid or missing CSRF token.',
      }),
    );
    return;
  }

  next();
};

export function createAuthRateLimiters(config: AuthConfig) {
  const buildHandler = (message: string) => (_req: Request, res: Parameters<RequestHandler>[1]) => {
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
    res.status(429).json(buildErrorResponse(ERROR_CODES.RATE_LIMITED, message, requestId));
  };

  const generalAuthLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: buildHandler('Too many authentication requests. Please try again later.'),
  });

  const strictAuthLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.strictRateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: buildHandler('Too many attempts. Please wait before trying again.'),
  });

  return { generalAuthLimiter, strictAuthLimiter };
}
