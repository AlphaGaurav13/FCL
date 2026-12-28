import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { connectMongo, disconnectMongo } from './config/database.js';
import { loadApiEnv } from './config/env.js';
import { GoogleOidcProvider, type GoogleOAuthProvider } from './modules/auth/index.js';
import {
  EventIngestionService,
  GcpPubSubEventPublisher,
  LocalInProcessEventPublisher,
  MongoEventRepository,
} from './modules/events/index.js';
import {
  CorrelationEventProcessor,
  IncidentCorrelationService,
} from './modules/incidents/index.js';

async function bootstrap(): Promise<void> {
  const env = loadApiEnv();

  await connectMongo(env.MONGODB_URI);

  const correlationProcessor = new CorrelationEventProcessor(
    new IncidentCorrelationService(new MongoEventRepository()),
  );
  const eventPublisher =
    env.EVENT_ADAPTER === 'gcp-pubsub' &&
    env.GCP_PROJECT_ID !== undefined &&
    env.GCP_PUBSUB_TOPIC !== undefined
      ? new GcpPubSubEventPublisher({
          projectId: env.GCP_PROJECT_ID,
          topicName: env.GCP_PUBSUB_TOPIC,
          deadLetterTopicName: env.GCP_PUBSUB_DLQ_TOPIC,
        })
      : new LocalInProcessEventPublisher({ processor: correlationProcessor });

  const eventsService = new EventIngestionService({ publisher: eventPublisher });

  const googleOAuthProvider: GoogleOAuthProvider | undefined =
    env.GOOGLE_CLIENT_ID !== undefined &&
    env.GOOGLE_CLIENT_SECRET !== undefined &&
    env.GOOGLE_CALLBACK_URL !== undefined
      ? new GoogleOidcProvider({
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          callbackUrl: env.GOOGLE_CALLBACK_URL,
        })
      : undefined;

  const app = createApp({
    nodeEnv: env.NODE_ENV,
    corsOrigins: env.CORS_ORIGIN,
    webOrigin: env.WEB_ORIGIN,
    googleOAuthProvider,
    trustProxy: env.TRUST_PROXY,
    eventsService,
    eventsRateLimitConfig: {
      rateLimitMax: env.EVENT_INGEST_RATE_LIMIT_MAX,
      rateLimitWindowMs: env.EVENT_RATE_LIMIT_WINDOW_MS,
    },
    integrationsConfig: {
      encryptionMasterKey: env.INTEGRATION_ENCRYPTION_KEY ?? randomBytes(32).toString('base64url'),
      ...(env.GITHUB_CLIENT_ID !== undefined &&
      env.GITHUB_CLIENT_SECRET !== undefined &&
      env.GITHUB_CALLBACK_URL !== undefined
        ? {
            githubOAuth: {
              clientId: env.GITHUB_CLIENT_ID,
              clientSecret: env.GITHUB_CLIENT_SECRET,
              callbackUrl: env.GITHUB_CALLBACK_URL,
            },
          }
        : {}),
    },
    authConfig: {
      jwtAccessSecret: env.JWT_ACCESS_SECRET,
      jwtAccessTtlSeconds: env.JWT_ACCESS_TTL_SECONDS,
      jwtIssuer: env.JWT_ISSUER,
      jwtAudience: env.JWT_AUDIENCE,
      refreshTokenTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
      passwordResetTtlSeconds: env.PASSWORD_RESET_TTL_SECONDS,
      cookieSecure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
      cookieSameSite: env.COOKIE_SAME_SITE,
      rateLimitMax: env.AUTH_RATE_LIMIT_MAX,
      strictRateLimitMax: env.AUTH_STRICT_RATE_LIMIT_MAX,
      rateLimitWindowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
    },
  });

  const server = createServer(app);
  const listenPort = env.PORT ?? env.API_PORT;

  server.listen(listenPort, env.API_HOST, () => {
    console.info(
      `[api] SignalBridge API listening on http://${env.API_HOST}:${listenPort} (env=${env.NODE_ENV}, eventAdapter=${eventPublisher.name})`,
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[api] Received ${signal}, starting graceful shutdown...`);

    server.close((serverError) => {
      if (serverError !== undefined) {
        console.error('[api] Error closing HTTP server', serverError);
      }

      disconnectMongo()
        .then(() => {
          console.info('[api] Graceful shutdown complete.');
          process.exit(serverError !== undefined ? 1 : 0);
        })
        .catch((dbError: unknown) => {
          console.error('[api] Error disconnecting from MongoDB', dbError);
          process.exit(1);
        });
    });
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
}

bootstrap().catch((error: unknown) => {
  console.error('[api] Fatal startup error', error);
  process.exit(1);
});
