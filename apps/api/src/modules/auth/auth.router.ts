import { Router, type Request, type Response } from 'express';
import {
  AppError,
  ERROR_CODES,
  buildErrorResponse,
  buildSuccessResponse,
  changePasswordRequestSchema,
  forgotPasswordRequestSchema,
  loginRequestSchema,
  registerRequestSchema,
  resetPasswordRequestSchema,
  type OrganizationSummary,
} from '@signalbridge/shared';
import { validateRequest } from '../../middleware/validate.js';
import {
  REFRESH_TOKEN_COOKIE_NAME,
  clearAuthCookies,
  setAuthCookies,
  setCsrfCookie,
  type AuthCookieConfig,
} from './cookies.js';
import { timingSafeEqualStrings } from './crypto.js';
import {
  OAUTH_TX_COOKIE_NAME,
  createSignedOAuthTransaction,
  verifySignedOAuthTransaction,
  type GoogleOAuthProvider,
} from './google-oauth.js';
import {
  createAuthRateLimiters,
  createRequireAuth,
  createRequireTrustedOrigin,
  requireCsrfToken,
} from './auth.middleware.js';
import type { AuthConfig, AuthService, RequestMetadata } from './auth.service.js';

function getRequestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

function getRequestMetadata(req: Request, res: Response): RequestMetadata {
  return {
    ipAddress: req.ip,
    userAgent: req.header('user-agent'),
    requestId: getRequestId(res),
  };
}

function getCookieConfig(config: AuthConfig): AuthCookieConfig {
  return {
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    maxAgeMs: config.refreshTokenTtlSeconds * 1000,
  };
}

export interface AuthRouterOptions {
  authService: AuthService;
  config: AuthConfig;
  allowedOrigins: readonly string[];
  webOrigin: string;
  googleOAuthProvider?: GoogleOAuthProvider | undefined;
  getUserOrganizations: (userId: string) => Promise<OrganizationSummary[]>;
}

export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const {
    authService,
    config,
    allowedOrigins,
    webOrigin,
    googleOAuthProvider,
    getUserOrganizations,
  } = options;
  const cookieConfig = getCookieConfig(config);
  const requireAuth = createRequireAuth(authService, config);
  const requireTrustedOrigin = createRequireTrustedOrigin(allowedOrigins);
  const { generalAuthLimiter, strictAuthLimiter } = createAuthRateLimiters(config);
  const normalizedWebOrigin = webOrigin.endsWith('/') ? webOrigin.slice(0, -1) : webOrigin;

  router.use(generalAuthLimiter);

  router.get('/providers', (_req, res) => {
    res
      .status(200)
      .json(
        buildSuccessResponse(
          { googleEnabled: googleOAuthProvider !== undefined },
          { requestId: getRequestId(res) },
        ),
      );
  });

  router.get('/google', strictAuthLimiter, (_req, res, next) => {
    if (googleOAuthProvider === undefined) {
      next(
        new AppError({
          code: ERROR_CODES.SERVICE_UNAVAILABLE,
          message:
            'Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_CALLBACK_URL.',
        }),
      );
      return;
    }

    const { transaction, cookieValue } = createSignedOAuthTransaction(config.jwtAccessSecret);
    res.cookie(OAUTH_TX_COOKIE_NAME, cookieValue, {
      httpOnly: true,
      secure: cookieConfig.secure,
      sameSite: 'lax',
      path: '/api/v1/auth/google',
      maxAge: 10 * 60 * 1000,
    });

    // The signed transaction is carried in OAuth state as well as the cookie.
    // This keeps the flow working when the frontend dev proxy and API callback
    // use different loopback hostnames (localhost vs 127.0.0.1).
    const authUrl = googleOAuthProvider.generateAuthUrl({
      state: cookieValue,
      nonce: transaction.nonce,
    });
    res.redirect(302, authUrl);
  });

  router.get('/google/callback', strictAuthLimiter, (req, res) => {
    const clearOAuthTx = () => {
      res.clearCookie(OAUTH_TX_COOKIE_NAME, {
        httpOnly: true,
        secure: cookieConfig.secure,
        sameSite: 'lax',
        path: '/api/v1/auth/google',
      });
    };

    const redirectWithError = (reason: string) => {
      clearOAuthTx();
      res.redirect(302, `${normalizedWebOrigin}/login?oauthError=${encodeURIComponent(reason)}`);
    };

    if (googleOAuthProvider === undefined) {
      redirectWithError('Google sign-in is not configured.');
      return;
    }

    const oauthError = req.query.error;
    if (typeof oauthError === 'string' && oauthError.length > 0) {
      const message =
        oauthError === 'access_denied'
          ? 'Google sign-in was cancelled.'
          : 'Google sign-in failed. Please try again.';
      redirectWithError(message);
      return;
    }

    const code = req.query.code;
    const state = req.query.state;
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const txCookieValue = cookies?.[OAUTH_TX_COOKIE_NAME];
    const txFromCookie = verifySignedOAuthTransaction(
      typeof txCookieValue === 'string' ? txCookieValue : undefined,
      config.jwtAccessSecret,
    );
    const txFromState =
      typeof state === 'string'
        ? verifySignedOAuthTransaction(state, config.jwtAccessSecret)
        : null;
    const tx = txFromCookie ?? txFromState;

    if (
      tx === null ||
      typeof code !== 'string' ||
      code.length === 0 ||
      txFromState === null ||
      (typeof txCookieValue === 'string' &&
        (txFromCookie === null ||
          typeof state !== 'string' ||
          !timingSafeEqualStrings(state, txCookieValue)))
    ) {
      redirectWithError('Invalid or expired Google OAuth state. Please try again.');
      return;
    }

    void (async () => {
      try {
        const profile = await googleOAuthProvider.exchangeAndVerifyCode({
          code,
          expectedNonce: tx.nonce,
        });
        const result = await authService.authenticateWithGoogle(
          profile,
          getRequestMetadata(req, res),
        );
        clearOAuthTx();
        setAuthCookies(res, result.rawRefreshToken, cookieConfig);
        res.redirect(302, `${normalizedWebOrigin}/auth/callback`);
      } catch (error: unknown) {
        const message =
          error instanceof AppError
            ? error.message
            : 'Unable to complete Google sign-in. Please try again.';
        redirectWithError(message);
      }
    })();
  });

  router.get('/csrf', (_req, res) => {
    const csrfToken = setCsrfCookie(res, cookieConfig);
    res.status(200).json(buildSuccessResponse({ csrfToken }, { requestId: getRequestId(res) }));
  });

  router.post(
    '/register',
    strictAuthLimiter,
    requireTrustedOrigin,
    validateRequest({ body: registerRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const body = req.body as { name: string; email: string; password: string };
        const result = await authService.register(body, getRequestMetadata(req, res));
        setAuthCookies(res, result.rawRefreshToken, cookieConfig);
        res
          .status(201)
          .json(buildSuccessResponse(result.payload, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.post(
    '/login',
    strictAuthLimiter,
    requireTrustedOrigin,
    validateRequest({ body: loginRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const body = req.body as { email: string; password: string };
        const result = await authService.login(body, getRequestMetadata(req, res));
        setAuthCookies(res, result.rawRefreshToken, cookieConfig);
        res
          .status(200)
          .json(buildSuccessResponse(result.payload, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.post('/refresh', requireTrustedOrigin, requireCsrfToken, (req, res, next) => {
    void (async () => {
      const cookies = req.cookies as Record<string, unknown> | undefined;
      const rawToken = cookies?.[REFRESH_TOKEN_COOKIE_NAME];
      if (typeof rawToken !== 'string' || rawToken.length === 0) {
        clearAuthCookies(res, cookieConfig);
        res
          .status(401)
          .json(
            buildErrorResponse(
              ERROR_CODES.UNAUTHORIZED,
              'Missing refresh token cookie.',
              getRequestId(res),
            ),
          );
        return;
      }

      try {
        const result = await authService.refreshSession(rawToken, getRequestMetadata(req, res));
        setAuthCookies(res, result.rawRefreshToken, cookieConfig);
        res
          .status(200)
          .json(buildSuccessResponse(result.payload, { requestId: getRequestId(res) }));
      } catch (error: unknown) {
        clearAuthCookies(res, cookieConfig);
        throw error;
      }
    })().catch(next);
  });

  router.post('/logout', requireTrustedOrigin, requireCsrfToken, (req, res, next) => {
    void (async () => {
      const cookies = req.cookies as Record<string, unknown> | undefined;
      const rawToken = cookies?.[REFRESH_TOKEN_COOKIE_NAME];
      await authService.logoutByRefreshToken(
        typeof rawToken === 'string' ? rawToken : undefined,
        getRequestMetadata(req, res),
      );
      clearAuthCookies(res, cookieConfig);
      res
        .status(200)
        .json(buildSuccessResponse({ loggedOut: true }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.post(
    '/forgot-password',
    strictAuthLimiter,
    validateRequest({ body: forgotPasswordRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const body = req.body as { email: string };
        await authService.requestPasswordReset(body.email, getRequestMetadata(req, res));
        res.status(200).json(
          buildSuccessResponse(
            {
              message:
                'If an active account exists for that email, a password reset request has been processed.',
            },
            { requestId: getRequestId(res) },
          ),
        );
      })().catch(next);
    },
  );

  router.post(
    '/reset-password',
    strictAuthLimiter,
    validateRequest({ body: resetPasswordRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const body = req.body as { token: string; newPassword: string };
        await authService.resetPassword(body, getRequestMetadata(req, res));
        clearAuthCookies(res, cookieConfig);
        res
          .status(200)
          .json(buildSuccessResponse({ reset: true }, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.post(
    '/change-password',
    requireAuth,
    validateRequest({ body: changePasswordRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const auth = res.locals.auth;
        if (auth === undefined) {
          throw new Error('Missing auth context');
        }
        const body = req.body as { currentPassword: string; newPassword: string };
        await authService.changePassword(
          auth.userId,
          auth.sessionId,
          body,
          getRequestMetadata(req, res),
        );
        res
          .status(200)
          .json(buildSuccessResponse({ changed: true }, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.get('/me', requireAuth, (_req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        throw new Error('Missing auth context');
      }
      const [user, organizations] = await Promise.all([
        authService.getAuthenticatedUser(auth.userId),
        getUserOrganizations(auth.userId),
      ]);
      res
        .status(200)
        .json(
          buildSuccessResponse(
            { user, sessionId: auth.sessionId, organizations },
            { requestId: getRequestId(res) },
          ),
        );
    })().catch(next);
  });

  router.get('/sessions', requireAuth, (_req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        throw new Error('Missing auth context');
      }
      const sessions = await authService.listActiveSessions(auth.userId, auth.sessionId);
      res.status(200).json(buildSuccessResponse({ sessions }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.delete('/sessions/:sessionId', requireAuth, (req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      const sessionId = req.params.sessionId;
      if (auth === undefined || typeof sessionId !== 'string') {
        throw new Error('Missing auth context or sessionId');
      }
      await authService.revokeSessionForUser(auth.userId, sessionId, getRequestMetadata(req, res));
      res
        .status(200)
        .json(buildSuccessResponse({ revoked: true }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  return router;
}
