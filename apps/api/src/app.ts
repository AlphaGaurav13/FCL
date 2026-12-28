import { randomBytes } from 'node:crypto';
import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import type { DependencyStatus, NodeEnv } from '@signalbridge/shared';
import { getMongoStatus } from './config/database.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { requestIdMiddleware } from './middleware/request-id.js';
import type { AuthConfig, AuthServiceOptions, GoogleOAuthProvider } from './modules/auth/index.js';
import type { EventIngestionService } from './modules/events/index.js';
import type { IntegrationsServiceConfig } from './modules/integrations/index.js';
import type { EventsRouterConfig } from './routes/events.js';
import { createHealthRouter, createLivenessHandler } from './routes/health.js';
import { createApiV1Router } from './routes/index.js';

export const API_SERVICE_NAME = 'signalbridge-api';
export const API_VERSION = '0.3.0';

export interface CreateAppOptions {
  nodeEnv: NodeEnv;
  corsOrigins: readonly string[];
  webOrigin?: string | undefined;
  authConfig?: AuthConfig | undefined;
  googleOAuthProvider?: GoogleOAuthProvider | undefined;
  onPasswordResetToken?: AuthServiceOptions['onPasswordResetToken'];
  eventsService?: EventIngestionService | undefined;
  eventsRateLimitConfig?: EventsRouterConfig | undefined;
  integrationsConfig?: IntegrationsServiceConfig | undefined;
  trustProxy?: boolean;
  getMongoStatus?: () => DependencyStatus;
  getRedisStatus?: () => DependencyStatus;
}

function getDefaultNonProductionAuthConfig(nodeEnv: NodeEnv): AuthConfig {
  if (nodeEnv === 'production') {
    throw new Error('authConfig is required in production mode.');
  }
  return {
    jwtAccessSecret: randomBytes(32).toString('base64url'),
    jwtAccessTtlSeconds: 900,
    jwtIssuer: 'signalbridge-api',
    jwtAudience: 'signalbridge-web',
    refreshTokenTtlSeconds: 604_800,
    passwordResetTtlSeconds: 1800,
    cookieSecure: false,
    cookieSameSite: 'lax',
    rateLimitMax: 60,
    strictRateLimitMax: 15,
    rateLimitWindowMs: 900_000,
  };
}

/**
 * Constructs the configured Express application without starting the HTTP listener
 * or connecting to external databases, enabling isolated HTTP integration tests.
 */
export function createApp(options: CreateAppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  if (options.trustProxy === true) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: options.corsOrigins.length > 0 ? [...options.corsOrigins] : false,
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-CSRF-Token',
        'X-Request-Id',
        'X-Organization-Id',
      ],
    }),
  );
  app.use(requestIdMiddleware);
  app.use(cookieParser());
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buffer) => {
        (req as RequestWithRawBody).rawBody = buffer.toString('utf8');
      },
    }),
  );

  const healthOptions = {
    serviceName: API_SERVICE_NAME,
    version: API_VERSION,
    nodeEnv: options.nodeEnv,
    getMongoStatus: options.getMongoStatus ?? getMongoStatus,
    // Redis queue client is introduced alongside background workers in Phase 3+.
    getRedisStatus: options.getRedisStatus ?? ((): DependencyStatus => 'not_initialized'),
  };

  const authConfig = options.authConfig ?? getDefaultNonProductionAuthConfig(options.nodeEnv);

  app.get('/', createLivenessHandler(healthOptions));
  app.use('/health', createHealthRouter(healthOptions));
  app.use(
    '/api/v1',
    createApiV1Router({
      healthOptions,
      authConfig,
      allowedOrigins: options.corsOrigins,
      webOrigin: options.webOrigin ?? options.corsOrigins[0] ?? 'http://localhost:5173',
      googleOAuthProvider: options.googleOAuthProvider,
      eventsService: options.eventsService,
      eventsRateLimitConfig: options.eventsRateLimitConfig,
      integrationsConfig: options.integrationsConfig ?? {
        encryptionMasterKey: randomBytes(32).toString('base64url'),
      },
      ...(options.onPasswordResetToken !== undefined
        ? { onPasswordResetToken: options.onPasswordResetToken }
        : {}),
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler({ nodeEnv: options.nodeEnv }));

  return app;
}

interface RequestWithRawBody {
  rawBody?: string;
}
