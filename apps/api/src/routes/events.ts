import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  ERROR_CODES,
  buildErrorResponse,
  buildSuccessResponse,
  eventStatsQuerySchema,
  ingestEventBatchRequestSchema,
  ingestEventRequestSchema,
  listEventsQuerySchema,
  type EventStatsQuery,
  type IngestEventBatchRequest,
  type IngestEventRequest,
  type ListEventsQuery,
} from '@signalbridge/shared';
import { requireScopedOrgPermission } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createRequireAuth, type AuthConfig, type AuthService } from '../modules/auth/index.js';
import { EventIngestionService } from '../modules/events/index.js';

export interface EventsRouterConfig {
  rateLimitMax: number;
  rateLimitWindowMs: number;
}

export interface EventsRouterOptions {
  authService: AuthService;
  authConfig: AuthConfig;
  eventsService?: EventIngestionService | undefined;
  rateLimitConfig?: EventsRouterConfig | undefined;
}

function getRequestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

export function createEventsRouter(options: EventsRouterOptions): Router {
  const router = Router();
  const requireAuth = createRequireAuth(options.authService, options.authConfig);
  const eventsService = options.eventsService ?? new EventIngestionService();
  const rateLimitConfig = options.rateLimitConfig ?? {
    rateLimitMax: 120,
    rateLimitWindowMs: 60_000,
  };

  const ingestLimiter = rateLimit({
    windowMs: rateLimitConfig.rateLimitWindowMs,
    limit: rateLimitConfig.rateLimitMax,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req: Request, res: Response) => {
      res
        .status(429)
        .json(
          buildErrorResponse(
            ERROR_CODES.RATE_LIMITED,
            'Too many event ingestion requests. Please slow down.',
            getRequestId(res),
          ),
        );
    },
  });

  router.use(requireAuth);

  router.post(
    '/',
    ingestLimiter,
    requireScopedOrgPermission('events:ingest'),
    validateRequest({ body: ingestEventRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const orgAccess = res.locals.orgAccess;
        if (orgAccess === undefined) {
          throw new Error('Missing organization access context');
        }
        const body = req.body as IngestEventRequest;
        const result = await eventsService.ingest(body, {
          organizationId: orgAccess.organizationId,
          requestId: getRequestId(res),
          ingestionChannel: 'http_api',
        });
        res
          .status(result.duplicate ? 200 : 201)
          .json(buildSuccessResponse(result, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.post(
    '/batch',
    ingestLimiter,
    requireScopedOrgPermission('events:ingest'),
    validateRequest({ body: ingestEventBatchRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const orgAccess = res.locals.orgAccess;
        if (orgAccess === undefined) {
          throw new Error('Missing organization access context');
        }
        const body = req.body as IngestEventBatchRequest;
        const result = await eventsService.ingestBatch(body.events, {
          organizationId: orgAccess.organizationId,
          requestId: getRequestId(res),
          ingestionChannel: 'http_api_batch',
        });
        const statusCode = result.rejected === body.events.length ? 400 : 202;
        res.status(statusCode).json(buildSuccessResponse(result, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.get(
    '/stats',
    requireScopedOrgPermission('events:read'),
    validateRequest({ query: eventStatsQuerySchema }),
    (req, res, next) => {
      void (async () => {
        const orgAccess = res.locals.orgAccess;
        if (orgAccess === undefined) {
          throw new Error('Missing organization access context');
        }
        const query: EventStatsQuery = eventStatsQuerySchema.parse(req.query);
        const stats = await eventsService.getStats(orgAccess.organizationId, query);
        res.status(200).json(buildSuccessResponse(stats, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.get(
    '/',
    requireScopedOrgPermission('events:read'),
    validateRequest({ query: listEventsQuerySchema }),
    (req, res, next) => {
      void (async () => {
        const orgAccess = res.locals.orgAccess;
        if (orgAccess === undefined) {
          throw new Error('Missing organization access context');
        }
        const query: ListEventsQuery = listEventsQuerySchema.parse(req.query);
        const { events, totalItems } = await eventsService.listEvents(
          orgAccess.organizationId,
          query,
        );
        res.status(200).json(
          buildSuccessResponse(
            { events },
            {
              requestId: getRequestId(res),
              pagination: {
                page: query.page,
                pageSize: query.pageSize,
                totalItems,
                totalPages: Math.ceil(totalItems / query.pageSize),
              },
            },
          ),
        );
      })().catch(next);
    },
  );

  router.get('/:eventId', requireScopedOrgPermission('events:read'), (req, res, next) => {
    void (async () => {
      const orgAccess = res.locals.orgAccess;
      const eventId = req.params.eventId;
      if (orgAccess === undefined || typeof eventId !== 'string') {
        throw new Error('Missing organization access context or eventId');
      }
      const event = await eventsService.getEvent(orgAccess.organizationId, eventId);
      res.status(200).json(buildSuccessResponse({ event }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  return router;
}
