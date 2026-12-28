import { Router, type Request, type Response } from 'express';
import {
  AppError,
  ERROR_CODES,
  buildSuccessResponse,
  configureGitHubIntegrationRequestSchema,
  createApiKeyRequestSchema,
  ingestEventRequestSchema,
} from '@signalbridge/shared';
import { requireScopedOrgPermission } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createRequireAuth, type AuthConfig, type AuthService } from '../modules/auth/index.js';
import { EventIngestionService } from '../modules/events/index.js';
import {
  IntegrationsService,
  type IntegrationsServiceConfig,
} from '../modules/integrations/index.js';

function requestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

function rawBody(req: Request): string {
  const value = (req as Request & { rawBody?: string }).rawBody;
  return value ?? JSON.stringify(req.body);
}

export interface IntegrationsRouterOptions {
  authService: AuthService;
  authConfig: AuthConfig;
  integrationsConfig: IntegrationsServiceConfig;
}

export function createIntegrationsRouter(options: IntegrationsRouterOptions): Router {
  const router = Router();
  const requireAuth = createRequireAuth(options.authService, options.authConfig);
  const service = new IntegrationsService(options.integrationsConfig);
  router.use(requireAuth);

  router.get('/', requireScopedOrgPermission('integrations:read'), (_req, res, next) => {
    void (async () => {
      const access = res.locals.orgAccess;
      if (access === undefined) throw new Error('Missing organization access context');
      const overview = await service.getOverview(access.organizationId);
      res.status(200).json(buildSuccessResponse(overview, { requestId: requestId(res) }));
    })().catch(next);
  });

  router.post(
    '/api-keys',
    requireScopedOrgPermission('integrations:manage'),
    validateRequest({ body: createApiKeyRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        if (access === undefined || auth === undefined)
          throw new Error('Missing integration access context');
        const body = createApiKeyRequestSchema.parse(req.body as unknown);
        const result = await service.createApiKey({
          organizationId: access.organizationId,
          actorUserId: auth.userId,
          body,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res.status(201).json(buildSuccessResponse(result, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  router.delete(
    '/api-keys/:keyId',
    requireScopedOrgPermission('integrations:manage'),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        if (access === undefined || auth === undefined || typeof req.params.keyId !== 'string')
          throw new Error('Missing integration access context');
        await service.revokeApiKey({
          organizationId: access.organizationId,
          keyId: req.params.keyId,
          actorUserId: auth.userId,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res
          .status(200)
          .json(buildSuccessResponse({ revoked: true }, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  router.post(
    '/webhook/rotate',
    requireScopedOrgPermission('integrations:manage'),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        if (access === undefined || auth === undefined)
          throw new Error('Missing integration access context');
        const result = await service.rotateWebhookSecret({
          organizationId: access.organizationId,
          actorUserId: auth.userId,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res.status(200).json(buildSuccessResponse(result, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  router.patch(
    '/github',
    requireScopedOrgPermission('integrations:manage'),
    validateRequest({ body: configureGitHubIntegrationRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        if (access === undefined || auth === undefined)
          throw new Error('Missing integration access context');
        const body = configureGitHubIntegrationRequestSchema.parse(req.body as unknown);
        const github = await service.configureGitHub({
          organizationId: access.organizationId,
          actorUserId: auth.userId,
          body,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res.status(200).json(buildSuccessResponse({ github }, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  router.post(
    '/github/secret/rotate',
    requireScopedOrgPermission('integrations:manage'),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        if (access === undefined || auth === undefined)
          throw new Error('Missing integration access context');
        const result = await service.rotateGitHubWebhookSecret({
          organizationId: access.organizationId,
          actorUserId: auth.userId,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res.status(200).json(buildSuccessResponse(result, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  return router;
}

export function createPublicIngestionRouter(options: {
  integrationsConfig: IntegrationsServiceConfig;
  eventsService?: EventIngestionService | undefined;
}): Router {
  const router = Router();
  const service = new IntegrationsService(options.integrationsConfig);
  const events = options.eventsService ?? new EventIngestionService();

  router.post('/events', validateRequest({ body: ingestEventRequestSchema }), (req, res, next) => {
    void (async () => {
      const authorization = req.header('authorization');
      const [scheme, plaintextKey] = authorization?.split(' ') ?? [];
      if (scheme !== 'Bearer' || plaintextKey === undefined || plaintextKey.trim().length === 0) {
        throw new AppError({
          code: ERROR_CODES.UNAUTHORIZED,
          message: 'Missing or malformed API key authorization header.',
        });
      }
      const keyAccess = await service.verifyApiKey(plaintextKey, 'events:ingest');
      const body = ingestEventRequestSchema.parse(req.body as unknown);
      const result = await events.ingest(body, {
        organizationId: keyAccess.organizationId,
        requestId: requestId(res),
        ingestionChannel: 'api_key',
      });
      res
        .status(result.duplicate ? 200 : 202)
        .json(buildSuccessResponse(result, { requestId: requestId(res) }));
    })().catch(next);
  });

  router.post(
    '/webhooks/:endpointToken',
    validateRequest({ body: ingestEventRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const token = req.params.endpointToken;
        if (typeof token !== 'string' || token.length === 0)
          throw new Error('Missing webhook token');
        const verified = await service.verifyWebhookDelivery({
          endpointToken: token,
          rawBody: rawBody(req),
          signatureHeader: req.header('x-signalbridge-signature'),
          secretHeader: req.header('x-signalbridge-secret'),
        });
        const body = ingestEventRequestSchema.parse(req.body as unknown);
        const result = await events.ingest(body, {
          organizationId: verified.organizationId,
          requestId: requestId(res),
          ingestionChannel: 'customer_webhook',
        });
        await service.recordWebhookStatus(verified.webhookId, null);
        res
          .status(result.duplicate ? 200 : 202)
          .json(buildSuccessResponse(result, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  router.post('/github/:organizationId', (req, res, next) => {
    void (async () => {
      const organizationId = req.params.organizationId;
      if (typeof organizationId !== 'string') throw new Error('Missing organization id');
      const payload: unknown = req.body;
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
        throw new Error('GitHub webhook payload must be an object');
      const event = await service.verifyAndTranslateGitHubWebhook({
        organizationId,
        eventName: req.header('x-github-event') ?? 'unknown',
        deliveryId: req.header('x-github-delivery') ?? 'unknown',
        signature256: req.header('x-hub-signature-256') ?? '',
        rawBody: rawBody(req),
        payload: payload as Record<string, unknown>,
      });
      const result = await events.ingest(event, {
        organizationId,
        requestId: requestId(res),
        ingestionChannel: 'github_webhook',
      });
      res
        .status(result.duplicate ? 200 : 202)
        .json(buildSuccessResponse(result, { requestId: requestId(res) }));
    })().catch(next);
  });
  return router;
}
