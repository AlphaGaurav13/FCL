import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  addMemberRequestSchema,
  buildSuccessResponse,
  createOrganizationRequestSchema,
  updateMemberRoleRequestSchema,
  updateOrganizationRequestSchema,
  type OrgRole,
} from '@signalbridge/shared';
import { requireOrgPermission } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { listOrganizationAuditLogs } from '../modules/audit/index.js';
import { createRequireAuth, type AuthConfig, type AuthService } from '../modules/auth/index.js';
import {
  addMemberByEmail,
  createOrganizationWithOwner,
  listOrganizationMembers,
  listUserOrganizations,
  removeMember,
  updateMemberRole,
} from '../modules/memberships/index.js';
import {
  deactivateOrganizationRecord,
  findOrganizationById,
  toOrganizationSummary,
  updateOrganizationRecord,
} from '../modules/organizations/index.js';

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

function getRequestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

function getAuditMeta(req: Request, res: Response) {
  return {
    ipAddress: req.ip,
    requestId: getRequestId(res),
  };
}

export function createOrganizationsRouter(
  authService: AuthService,
  authConfig: AuthConfig,
): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authService, authConfig);

  router.use(requireAuth);

  router.get('/', (_req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        throw new Error('Missing auth context');
      }
      const organizations = await listUserOrganizations(auth.userId);
      res
        .status(200)
        .json(buildSuccessResponse({ organizations }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.post('/', validateRequest({ body: createOrganizationRequestSchema }), (req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        throw new Error('Missing auth context');
      }
      const body = req.body as {
        name: string;
        slug?: string | undefined;
        description?: string | undefined;
      };
      const organization = await createOrganizationWithOwner({
        name: body.name,
        slug: body.slug,
        description: body.description,
        ownerUserId: auth.userId,
        ...getAuditMeta(req, res),
      });
      res
        .status(201)
        .json(buildSuccessResponse({ organization }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.get('/:orgId', requireOrgPermission('org:read'), (_req, res, next) => {
    void (async () => {
      const orgAccess = res.locals.orgAccess;
      if (orgAccess === undefined) {
        throw new Error('Missing organization access context');
      }
      const organization = await findOrganizationById(orgAccess.organizationId);
      if (organization === null) {
        throw new Error('Organization unexpectedly missing after access check');
      }
      res
        .status(200)
        .json(
          buildSuccessResponse(
            { organization: toOrganizationSummary(organization, orgAccess.role) },
            { requestId: getRequestId(res) },
          ),
        );
    })().catch(next);
  });

  router.patch(
    '/:orgId',
    requireOrgPermission('org:update'),
    validateRequest({ body: updateOrganizationRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const auth = res.locals.auth;
        const orgAccess = res.locals.orgAccess;
        if (auth === undefined || orgAccess === undefined) {
          throw new Error('Missing access context');
        }
        const body = req.body as {
          name?: string | undefined;
          description?: string | null | undefined;
        };
        const updated = await updateOrganizationRecord({
          organizationId: orgAccess.organizationId,
          name: body.name,
          description: body.description,
          actorUserId: auth.userId,
          ...getAuditMeta(req, res),
        });
        res
          .status(200)
          .json(
            buildSuccessResponse(
              { organization: toOrganizationSummary(updated, orgAccess.role) },
              { requestId: getRequestId(res) },
            ),
          );
      })().catch(next);
    },
  );

  router.delete('/:orgId', requireOrgPermission('org:delete'), (req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      const orgAccess = res.locals.orgAccess;
      if (auth === undefined || orgAccess === undefined) {
        throw new Error('Missing access context');
      }
      await deactivateOrganizationRecord({
        organizationId: orgAccess.organizationId,
        actorUserId: auth.userId,
        ...getAuditMeta(req, res),
      });
      res
        .status(200)
        .json(buildSuccessResponse({ deleted: true }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.get('/:orgId/members', requireOrgPermission('members:read'), (_req, res, next) => {
    void (async () => {
      const orgAccess = res.locals.orgAccess;
      if (orgAccess === undefined) {
        throw new Error('Missing organization access context');
      }
      const members = await listOrganizationMembers(orgAccess.organizationId);
      res.status(200).json(buildSuccessResponse({ members }, { requestId: getRequestId(res) }));
    })().catch(next);
  });

  router.post(
    '/:orgId/members',
    requireOrgPermission('members:invite'),
    validateRequest({ body: addMemberRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const auth = res.locals.auth;
        const orgAccess = res.locals.orgAccess;
        if (auth === undefined || orgAccess === undefined) {
          throw new Error('Missing access context');
        }
        const body = req.body as { email: string; role: OrgRole };
        const member = await addMemberByEmail({
          organizationId: orgAccess.organizationId,
          actorUserId: auth.userId,
          actorRole: orgAccess.role,
          email: body.email,
          role: body.role,
          ...getAuditMeta(req, res),
        });
        res.status(201).json(buildSuccessResponse({ member }, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.patch(
    '/:orgId/members/:userId',
    requireOrgPermission('members:update_role'),
    validateRequest({ body: updateMemberRoleRequestSchema }),
    (req, res, next) => {
      void (async () => {
        const auth = res.locals.auth;
        const orgAccess = res.locals.orgAccess;
        const targetUserId = req.params.userId;
        if (auth === undefined || orgAccess === undefined || typeof targetUserId !== 'string') {
          throw new Error('Missing access context or target userId');
        }
        const body = req.body as { role: OrgRole };
        const member = await updateMemberRole({
          organizationId: orgAccess.organizationId,
          actorUserId: auth.userId,
          actorRole: orgAccess.role,
          targetUserId,
          newRole: body.role,
          ...getAuditMeta(req, res),
        });
        res.status(200).json(buildSuccessResponse({ member }, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.delete(
    '/:orgId/members/:userId',
    requireOrgPermission('members:remove'),
    (req, res, next) => {
      void (async () => {
        const auth = res.locals.auth;
        const orgAccess = res.locals.orgAccess;
        const targetUserId = req.params.userId;
        if (auth === undefined || orgAccess === undefined || typeof targetUserId !== 'string') {
          throw new Error('Missing access context or target userId');
        }
        await removeMember({
          organizationId: orgAccess.organizationId,
          actorUserId: auth.userId,
          actorRole: orgAccess.role,
          targetUserId,
          ...getAuditMeta(req, res),
        });
        res
          .status(200)
          .json(buildSuccessResponse({ removed: true }, { requestId: getRequestId(res) }));
      })().catch(next);
    },
  );

  router.get(
    '/:orgId/audit-logs',
    requireOrgPermission('audit:read'),
    validateRequest({ query: auditQuerySchema }),
    (req, res, next) => {
      void (async () => {
        const orgAccess = res.locals.orgAccess;
        if (orgAccess === undefined) {
          throw new Error('Missing organization access context');
        }
        const parsed = auditQuerySchema.parse(req.query);
        const { entries, totalItems } = await listOrganizationAuditLogs(
          orgAccess.organizationId,
          parsed.page,
          parsed.pageSize,
        );
        res.status(200).json(
          buildSuccessResponse(
            { entries },
            {
              requestId: getRequestId(res),
              pagination: {
                page: parsed.page,
                pageSize: parsed.pageSize,
                totalItems,
                totalPages: Math.ceil(totalItems / parsed.pageSize),
              },
            },
          ),
        );
      })().catch(next);
    },
  );

  return router;
}
