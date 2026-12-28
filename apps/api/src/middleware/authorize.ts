import mongoose from 'mongoose';
import type { RequestHandler } from 'express';
import {
  AppError,
  ERROR_CODES,
  hasOrgPermission,
  type OrgPermission,
  type OrgRole,
} from '@signalbridge/shared';
import { findMembership } from '../modules/memberships/index.js';
import { findOrganizationById } from '../modules/organizations/index.js';

export interface OrganizationAccessContext {
  organizationId: string;
  role: OrgRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Standard Express Locals augmentation
  namespace Express {
    interface Locals {
      orgAccess?: OrganizationAccessContext;
    }
  }
}

/**
 * Verifies that the authenticated user is a member of `:orgId` and holds
 * the required organization-scoped permission. Prevents cross-tenant access.
 */
export function requireOrgPermission(permission: OrgPermission): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        next(
          new AppError({
            code: ERROR_CODES.UNAUTHORIZED,
            message: 'Authentication required.',
          }),
        );
        return;
      }

      const orgId = req.params.orgId;
      if (typeof orgId !== 'string' || !mongoose.isValidObjectId(orgId)) {
        next(
          new AppError({
            code: ERROR_CODES.NOT_FOUND,
            message: 'Organization not found.',
          }),
        );
        return;
      }

      const [org, membership] = await Promise.all([
        findOrganizationById(orgId),
        findMembership(orgId, auth.userId),
      ]);

      if (org === null || membership === null) {
        // Return 403/404 consistently without disclosing whether another tenant's org exists.
        next(
          new AppError({
            code: ERROR_CODES.FORBIDDEN,
            message: 'You do not have access to this organization.',
          }),
        );
        return;
      }

      if (!hasOrgPermission(membership.role, permission)) {
        next(
          new AppError({
            code: ERROR_CODES.FORBIDDEN,
            message: 'Insufficient role permissions for this action.',
          }),
        );
        return;
      }

      res.locals.orgAccess = {
        organizationId: orgId,
        role: membership.role,
      };
      next();
    })().catch(next);
  };
}

/**
 * Resolves organizationId from X-Organization-Id header, query param, or body field
 * for routes that do not place `:orgId` in the URL path (e.g. /api/v1/events).
 * Rejects conflicting values across sources to prevent tenant confusion.
 */
export function requireScopedOrgPermission(permission: OrgPermission): RequestHandler {
  return (req, res, next) => {
    void (async () => {
      const auth = res.locals.auth;
      if (auth === undefined) {
        next(
          new AppError({
            code: ERROR_CODES.UNAUTHORIZED,
            message: 'Authentication required.',
          }),
        );
        return;
      }

      const headerOrg = req.header('x-organization-id')?.trim();
      const queryOrg =
        typeof req.query.organizationId === 'string' ? req.query.organizationId.trim() : undefined;
      const bodyRecord =
        typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : undefined;
      const bodyOrg =
        typeof bodyRecord?.organizationId === 'string'
          ? bodyRecord.organizationId.trim()
          : undefined;

      const candidates = [headerOrg, queryOrg, bodyOrg].filter(
        (value): value is string => value !== undefined && value.length > 0,
      );
      const uniqueCandidates = new Set(candidates);

      if (uniqueCandidates.size === 0) {
        next(
          new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            message:
              'Organization context is required. Provide X-Organization-Id header or organizationId field.',
          }),
        );
        return;
      }

      if (uniqueCandidates.size > 1) {
        next(
          new AppError({
            code: ERROR_CODES.VALIDATION_ERROR,
            message: 'Conflicting organizationId values provided across header, query, and body.',
          }),
        );
        return;
      }

      const [orgId] = [...uniqueCandidates];
      if (orgId === undefined || !mongoose.isValidObjectId(orgId)) {
        next(
          new AppError({
            code: ERROR_CODES.FORBIDDEN,
            message: 'You do not have access to this organization.',
          }),
        );
        return;
      }

      const [org, membership] = await Promise.all([
        findOrganizationById(orgId),
        findMembership(orgId, auth.userId),
      ]);

      if (org === null || membership === null) {
        next(
          new AppError({
            code: ERROR_CODES.FORBIDDEN,
            message: 'You do not have access to this organization.',
          }),
        );
        return;
      }

      if (!hasOrgPermission(membership.role, permission)) {
        next(
          new AppError({
            code: ERROR_CODES.FORBIDDEN,
            message: 'Insufficient role permissions for this action.',
          }),
        );
        return;
      }

      res.locals.orgAccess = {
        organizationId: orgId,
        role: membership.role,
      };
      next();
    })().catch(next);
  };
}
