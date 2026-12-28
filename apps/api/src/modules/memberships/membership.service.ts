import mongoose from 'mongoose';
import {
  AppError,
  ERROR_CODES,
  canAssignRole,
  canManageMember,
  type MemberSummary,
  type OrgRole,
  type OrganizationSummary,
} from '@signalbridge/shared';
import { recordAuditEvent } from '../audit/index.js';
import {
  createOrganizationRecord,
  findOrganizationsByIds,
  toOrganizationSummary,
} from '../organizations/index.js';
import { findUserByEmail, findUsersByIds } from '../users/index.js';
import { MembershipModel, type MembershipDocument } from './membership.model.js';

export async function findMembership(
  organizationId: string,
  userId: string,
): Promise<MembershipDocument | null> {
  if (!mongoose.isValidObjectId(organizationId) || !mongoose.isValidObjectId(userId)) {
    return null;
  }
  return MembershipModel.findOne({
    organizationId: new mongoose.Types.ObjectId(organizationId),
    userId: new mongoose.Types.ObjectId(userId),
  }).lean();
}

export async function listUserOrganizations(userId: string): Promise<OrganizationSummary[]> {
  if (!mongoose.isValidObjectId(userId)) {
    return [];
  }
  const memberships = await MembershipModel.find({
    userId: new mongoose.Types.ObjectId(userId),
  })
    .sort({ createdAt: 1 })
    .lean();

  if (memberships.length === 0) {
    return [];
  }

  const orgIds = memberships.map((membership) => membership.organizationId.toString());
  const roleByOrgId = new Map(
    memberships.map((membership) => [membership.organizationId.toString(), membership.role]),
  );

  const organizations = await findOrganizationsByIds(orgIds);

  return organizations
    .map((org) => {
      const role = roleByOrgId.get(org._id.toString());
      if (role === undefined) {
        return null;
      }
      return toOrganizationSummary(org, role);
    })
    .filter((entry): entry is OrganizationSummary => entry !== null);
}

export async function createOrganizationWithOwner(input: {
  name: string;
  slug?: string | undefined;
  description?: string | undefined;
  ownerUserId: string;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<OrganizationSummary> {
  const organization = await createOrganizationRecord({
    name: input.name,
    slug: input.slug,
    description: input.description,
    actorUserId: input.ownerUserId,
    requestId: input.requestId,
    ipAddress: input.ipAddress,
  });

  await MembershipModel.create({
    organizationId: organization._id,
    userId: new mongoose.Types.ObjectId(input.ownerUserId),
    role: 'OWNER',
  });

  await recordAuditEvent({
    actorUserId: input.ownerUserId,
    organizationId: organization._id.toString(),
    action: 'membership.created',
    targetType: 'membership',
    targetId: input.ownerUserId,
    ipAddress: input.ipAddress,
    requestId: input.requestId,
    metadata: { role: 'OWNER', source: 'organization_creation' },
  });

  return toOrganizationSummary(organization, 'OWNER');
}

export async function listOrganizationMembers(organizationId: string): Promise<MemberSummary[]> {
  const memberships = await MembershipModel.find({
    organizationId: new mongoose.Types.ObjectId(organizationId),
  })
    .sort({ createdAt: 1 })
    .lean();

  const userIds = memberships.map((membership) => membership.userId.toString());
  const users = await findUsersByIds(userIds);
  const userMap = new Map(users.map((user) => [user._id.toString(), user]));

  return memberships
    .map((membership): MemberSummary | null => {
      const user = userMap.get(membership.userId.toString());
      if (user === undefined) {
        return null;
      }
      return {
        id: membership._id.toString(),
        userId: membership.userId.toString(),
        organizationId: membership.organizationId.toString(),
        role: membership.role,
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
        },
        createdAt: membership.createdAt.toISOString(),
        updatedAt: membership.updatedAt.toISOString(),
      };
    })
    .filter((entry): entry is MemberSummary => entry !== null);
}

export async function addMemberByEmail(input: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrgRole;
  email: string;
  role: OrgRole;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<MemberSummary> {
  if (!canAssignRole(input.actorRole, input.role)) {
    throw new AppError({
      code: ERROR_CODES.FORBIDDEN,
      message: 'You do not have permission to assign this role.',
    });
  }

  const targetUser = await findUserByEmail(input.email);
  if (targetUser?.isActive !== true) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'No active user account found for that email address.',
    });
  }

  try {
    const created = await MembershipModel.create({
      organizationId: new mongoose.Types.ObjectId(input.organizationId),
      userId: targetUser._id,
      role: input.role,
    });

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'membership.created',
      targetType: 'membership',
      targetId: targetUser._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { role: input.role, email: targetUser.email },
    });

    return {
      id: created._id.toString(),
      userId: targetUser._id.toString(),
      organizationId: input.organizationId,
      role: created.role,
      user: {
        id: targetUser._id.toString(),
        name: targetUser.name,
        email: targetUser.email,
      },
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        message: 'User is already a member of this organization.',
      });
    }
    throw error;
  }
}

export async function updateMemberRole(input: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrgRole;
  targetUserId: string;
  newRole: OrgRole;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<MemberSummary> {
  const existing = await findMembership(input.organizationId, input.targetUserId);
  if (existing === null) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Organization member not found.',
    });
  }

  if (
    !canManageMember(input.actorRole, existing.role) ||
    !canAssignRole(input.actorRole, input.newRole)
  ) {
    throw new AppError({
      code: ERROR_CODES.FORBIDDEN,
      message: 'You do not have permission to change this member role.',
    });
  }

  if (existing.role === 'OWNER' && input.newRole !== 'OWNER') {
    const ownerCount = await MembershipModel.countDocuments({
      organizationId: new mongoose.Types.ObjectId(input.organizationId),
      role: 'OWNER',
    });
    if (ownerCount <= 1) {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        message: 'Cannot demote the last OWNER of an organization.',
      });
    }
  }

  const updated = await MembershipModel.findOneAndUpdate(
    { _id: existing._id },
    { $set: { role: input.newRole } },
    { new: true },
  ).lean();

  if (updated === null) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Organization member not found.',
    });
  }

  await recordAuditEvent({
    actorUserId: input.actorUserId,
    organizationId: input.organizationId,
    action: 'membership.role_updated',
    targetType: 'membership',
    targetId: input.targetUserId,
    ipAddress: input.ipAddress,
    requestId: input.requestId,
    metadata: { previousRole: existing.role, newRole: input.newRole },
  });

  const [user] = await findUsersByIds([input.targetUserId]);
  if (user === undefined) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Member user account not found.',
    });
  }

  return {
    id: updated._id.toString(),
    userId: updated.userId.toString(),
    organizationId: updated.organizationId.toString(),
    role: updated.role,
    user: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
    },
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function removeMember(input: {
  organizationId: string;
  actorUserId: string;
  actorRole: OrgRole;
  targetUserId: string;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<void> {
  const existing = await findMembership(input.organizationId, input.targetUserId);
  if (existing === null) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Organization member not found.',
    });
  }

  if (!canManageMember(input.actorRole, existing.role)) {
    throw new AppError({
      code: ERROR_CODES.FORBIDDEN,
      message: 'You do not have permission to remove this member.',
    });
  }

  if (existing.role === 'OWNER') {
    const ownerCount = await MembershipModel.countDocuments({
      organizationId: new mongoose.Types.ObjectId(input.organizationId),
      role: 'OWNER',
    });
    if (ownerCount <= 1) {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        message: 'Cannot remove the last OWNER of an organization.',
      });
    }
  }

  await MembershipModel.deleteOne({ _id: existing._id });

  await recordAuditEvent({
    actorUserId: input.actorUserId,
    organizationId: input.organizationId,
    action: 'membership.removed',
    targetType: 'membership',
    targetId: input.targetUserId,
    ipAddress: input.ipAddress,
    requestId: input.requestId,
    metadata: { removedRole: existing.role },
  });
}
