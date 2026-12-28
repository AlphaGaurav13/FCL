import { Router } from 'express';
import {
  AuthService,
  createAuthRouter,
  type AuthConfig,
  type AuthServiceOptions,
  type GoogleOAuthProvider,
} from '../modules/auth/index.js';
import type { EventIngestionService } from '../modules/events/index.js';
import { listUserOrganizations } from '../modules/memberships/index.js';
import { createEventsRouter, type EventsRouterConfig } from './events.js';
import { createApiHealthRouter, type HealthRouterOptions } from './health.js';
import { createOrganizationsRouter } from './organizations.js';
import { createIncidentsRouter } from './incidents.js';
import { createIntegrationsRouter, createPublicIngestionRouter } from './integrations.js';
import type { IntegrationsServiceConfig } from '../modules/integrations/index.js';

export interface ApiV1RouterOptions {
  healthOptions: HealthRouterOptions;
  authConfig: AuthConfig;
  allowedOrigins: readonly string[];
  webOrigin: string;
  googleOAuthProvider?: GoogleOAuthProvider | undefined;
  onPasswordResetToken?: AuthServiceOptions['onPasswordResetToken'];
  eventsService?: EventIngestionService | undefined;
  eventsRateLimitConfig?: EventsRouterConfig | undefined;
  integrationsConfig: IntegrationsServiceConfig;
}

export function createApiV1Router(options: ApiV1RouterOptions): Router {
  const router = Router();

  router.use(createApiHealthRouter(options.healthOptions));

  const authService = new AuthService({
    config: options.authConfig,
    ...(options.onPasswordResetToken !== undefined
      ? { onPasswordResetToken: options.onPasswordResetToken }
      : {}),
  });

  router.use(
    '/auth',
    createAuthRouter({
      authService,
      config: options.authConfig,
      allowedOrigins: options.allowedOrigins,
      webOrigin: options.webOrigin,
      googleOAuthProvider: options.googleOAuthProvider,
      getUserOrganizations: listUserOrganizations,
    }),
  );

  router.use('/organizations', createOrganizationsRouter(authService, options.authConfig));

  router.use(
    '/events',
    createEventsRouter({
      authService,
      authConfig: options.authConfig,
      eventsService: options.eventsService,
      rateLimitConfig: options.eventsRateLimitConfig,
    }),
  );

  router.use(
    '/integrations',
    createIntegrationsRouter({
      authService,
      authConfig: options.authConfig,
      integrationsConfig: options.integrationsConfig,
    }),
  );
  router.use('/incidents', createIncidentsRouter({ authService, authConfig: options.authConfig }));
  router.use(
    '/ingest',
    createPublicIngestionRouter({
      integrationsConfig: options.integrationsConfig,
      eventsService: options.eventsService,
    }),
  );

  return router;
}
