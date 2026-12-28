import { describe, expect, it } from 'vitest';
import {
  canAssignRole,
  canManageMember,
  hasOrgPermission,
  passwordSchema,
  registerRequestSchema,
} from '../index.js';

describe('RBAC permission matrix', () => {
  it('grants OWNER full organization permissions', () => {
    expect(hasOrgPermission('OWNER', 'org:delete')).toBe(true);
    expect(hasOrgPermission('OWNER', 'org:update')).toBe(true);
    expect(hasOrgPermission('OWNER', 'members:invite')).toBe(true);
    expect(hasOrgPermission('OWNER', 'audit:read')).toBe(true);
    expect(hasOrgPermission('OWNER', 'events:read')).toBe(true);
    expect(hasOrgPermission('OWNER', 'events:ingest')).toBe(true);
  });

  it('prevents ADMIN from deleting organizations or managing OWNER roles', () => {
    expect(hasOrgPermission('ADMIN', 'org:delete')).toBe(false);
    expect(hasOrgPermission('ADMIN', 'org:update')).toBe(true);
    expect(hasOrgPermission('ADMIN', 'audit:read')).toBe(true);
    expect(hasOrgPermission('ADMIN', 'events:read')).toBe(true);
    expect(hasOrgPermission('ADMIN', 'events:ingest')).toBe(true);
    expect(canAssignRole('ADMIN', 'OWNER')).toBe(false);
    expect(canAssignRole('ADMIN', 'MEMBER')).toBe(true);
    expect(canManageMember('ADMIN', 'OWNER')).toBe(false);
    expect(canManageMember('ADMIN', 'VIEWER')).toBe(true);
  });

  it('allows MEMBER to ingest events while restricting VIEWER to read-only access', () => {
    expect(hasOrgPermission('MEMBER', 'events:read')).toBe(true);
    expect(hasOrgPermission('MEMBER', 'events:ingest')).toBe(true);
    expect(hasOrgPermission('VIEWER', 'events:read')).toBe(true);
    expect(hasOrgPermission('VIEWER', 'events:ingest')).toBe(false);

    for (const role of ['MEMBER', 'VIEWER'] as const) {
      expect(hasOrgPermission(role, 'org:read')).toBe(true);
      expect(hasOrgPermission(role, 'members:read')).toBe(true);
      expect(hasOrgPermission(role, 'org:update')).toBe(false);
      expect(hasOrgPermission(role, 'org:delete')).toBe(false);
      expect(hasOrgPermission(role, 'members:invite')).toBe(false);
      expect(hasOrgPermission(role, 'audit:read')).toBe(false);
      expect(canAssignRole(role, 'VIEWER')).toBe(false);
    }
  });
});

describe('auth schemas', () => {
  it('normalizes email addresses and enforces password length', () => {
    const parsed = registerRequestSchema.safeParse({
      name: 'Ada Lovelace',
      email: '  ADA@Example.COM ',
      password: 'correct-horse-battery',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe('ada@example.com');
    }

    expect(passwordSchema.safeParse('short').success).toBe(false);
  });
});
