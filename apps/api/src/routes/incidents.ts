import { Router, type Response } from 'express';
import {
  buildSuccessResponse,
  listIncidentsQuerySchema,
  updateIncidentStatusRequestSchema,
  type UpdateIncidentStatusRequest,
} from '@signalbridge/shared';
import { requireScopedOrgPermission } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createRequireAuth, type AuthConfig, type AuthService } from '../modules/auth/index.js';
import { IncidentCorrelationService } from '../modules/incidents/index.js';
import { MongoEventRepository } from '../modules/events/index.js';

function requestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

export interface IncidentsRouterOptions {
  authService: AuthService;
  authConfig: AuthConfig;
  incidentsService?: IncidentCorrelationService;
}

export function createIncidentsRouter(options: IncidentsRouterOptions): Router {
  const router = Router();
  const requireAuth = createRequireAuth(options.authService, options.authConfig);
  const service =
    options.incidentsService ?? new IncidentCorrelationService(new MongoEventRepository());

  router.use(requireAuth);
  router.get(
    '/',
    requireScopedOrgPermission('incidents:read'),
    validateRequest({ query: listIncidentsQuerySchema }),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        if (access === undefined) throw new Error('Missing organization access context');
        const query = listIncidentsQuerySchema.parse(req.query);
        const result = await service.listIncidents(access.organizationId, query);
        res.status(200).json(
          buildSuccessResponse(
            { incidents: result.incidents },
            {
              requestId: requestId(res),
              pagination: {
                page: query.page,
                pageSize: query.pageSize,
                totalItems: result.totalItems,
                totalPages: Math.ceil(result.totalItems / query.pageSize),
              },
            },
          ),
        );
      })().catch(next);
    },
  );

  router.get('/:incidentId', requireScopedOrgPermission('incidents:read'), (req, res, next) => {
    void (async () => {
      const access = res.locals.orgAccess;
      const incidentId = req.params.incidentId;
      if (access === undefined || typeof incidentId !== 'string' || incidentId.length === 0) {
        throw new Error('Missing incident access context');
      }
      const result = await service.getIncidentWithEvidence(access.organizationId, incidentId);
      res.status(200).json(buildSuccessResponse(result, { requestId: requestId(res) }));
    })().catch(next);
  });

  router.patch(
    '/:incidentId/status',
    requireScopedOrgPermission('incidents:update'),
    validateRequest({ body: updateIncidentStatusRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const access = res.locals.orgAccess;
        const auth = res.locals.auth;
        const incidentId = req.params.incidentId;
        if (access === undefined || auth === undefined || typeof incidentId !== 'string') {
          throw new Error('Missing incident access context');
        }
        const body = req.body as UpdateIncidentStatusRequest;
        const incident = await service.updateStatus({
          organizationId: access.organizationId,
          incidentId,
          status: body.status,
          actorUserId: auth.userId,
          requestId: requestId(res),
          ipAddress: req.ip,
        });
        res.status(200).json(buildSuccessResponse({ incident }, { requestId: requestId(res) }));
      })().catch(next);
    },
  );

  return router;
}
