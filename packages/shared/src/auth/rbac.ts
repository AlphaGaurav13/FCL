import { z } from 'zod';

/**
 * Organization roles ordered from highest privilege to lowest privilege.
 */
export const ORG_ROLES = ['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export const orgRoleSchema = z.enum(ORG_ROLES);

/**
 * Canonical permissions scoped to an organization.
 */
export const ORG_PERMISSIONS = [
  'org:read',
  'org:update',
  'org:delete',
  'members:read',
  'members:invite',
  'members:update_role',
  'members:remove',
  'audit:read',
  'events:read',
  'events:ingest',
  'integrations:read',
  'integrations:manage',
  'incidents:read',
  'incidents:update',
] as const;

export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<OrgRole, readonly OrgPermission[]>> = {
  OWNER: [
    'org:read',
    'org:update',
    'org:delete',
    'members:read',
    'members:invite',
    'members:update_role',
    'members:remove',
    'audit:read',
    'events:read',
    'events:ingest',
    'integrations:read',
    'integrations:manage',
    'incidents:read',
    'incidents:update',
  ],
  ADMIN: [
    'org:read',
    'org:update',
    'members:read',
    'members:invite',
    'members:update_role',
    'members:remove',
    'audit:read',
    'events:read',
    'events:ingest',
    'integrations:read',
    'integrations:manage',
    'incidents:read',
    'incidents:update',
  ],
  MEMBER: [
    'org:read',
    'members:read',
    'events:read',
    'events:ingest',
    'integrations:read',
    'incidents:read',
    'incidents:update',
  ],
  VIEWER: ['org:read', 'members:read', 'events:read', 'integrations:read', 'incidents:read'],
};

export function hasOrgPermission(role: OrgRole, permission: OrgPermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function canAssignRole(actorRole: OrgRole, targetRole: OrgRole): boolean {
  if (actorRole === 'OWNER') {
    return true;
  }
  if (actorRole === 'ADMIN') {
    return targetRole !== 'OWNER';
  }
  return false;
}

export function canManageMember(actorRole: OrgRole, targetCurrentRole: OrgRole): boolean {
  if (actorRole === 'OWNER') {
    return true;
  }
  if (actorRole === 'ADMIN') {
    return targetCurrentRole !== 'OWNER';
  }
  return false;
}
