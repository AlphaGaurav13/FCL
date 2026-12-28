import mongoose from 'mongoose';
import {
  AppError,
  ERROR_CODES,
  type OrgRole,
  type OrganizationSummary,
} from '@signalbridge/shared';
import { recordAuditEvent } from '../audit/index.js';
import { OrganizationModel, type OrganizationDocument } from './organization.model.js';

export function slugifyOrganizationName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug.length >= 2 ? slug : `org-${Date.now()}`;
}

export function toOrganizationSummary(
  doc: OrganizationDocument,
  role: OrgRole,
): OrganizationSummary {
  return {
    id: doc._id.toString(),
    name: doc.name,
    slug: doc.slug,
    description: doc.description ?? null,
    isActive: doc.isActive,
    role,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export async function createOrganizationRecord(input: {
  name: string;
  slug?: string | undefined;
  description?: string | undefined;
  actorUserId: string;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<OrganizationDocument> {
  const slug =
    input.slug !== undefined
      ? input.slug.trim().toLowerCase()
      : slugifyOrganizationName(input.name);

  try {
    const created = await OrganizationModel.create({
      name: input.name.trim(),
      slug,
      description: input.description?.trim() ?? null,
      isActive: true,
    });

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: created._id.toString(),
      action: 'organization.created',
      targetType: 'organization',
      targetId: created._id.toString(),
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { name: created.name, slug: created.slug },
    });

    return created.toObject();
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      throw new AppError({
        code: ERROR_CODES.CONFLICT,
        message: 'An organization with that slug already exists.',
      });
    }
    throw error;
  }
}

export async function findOrganizationById(
  organizationId: string,
): Promise<OrganizationDocument | null> {
  if (!mongoose.isValidObjectId(organizationId)) {
    return null;
  }
  return OrganizationModel.findOne({ _id: organizationId, isActive: true }).lean();
}

export async function findOrganizationsByIds(
  organizationIds: readonly string[],
): Promise<OrganizationDocument[]> {
  const validIds = organizationIds
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));
  if (validIds.length === 0) {
    return [];
  }
  return OrganizationModel.find({ _id: { $in: validIds }, isActive: true }).lean();
}

export async function updateOrganizationRecord(input: {
  organizationId: string;
  name?: string | undefined;
  description?: string | null | undefined;
  actorUserId: string;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<OrganizationDocument> {
  const updates: Partial<Pick<OrganizationDocument, 'name' | 'description'>> = {};
  if (input.name !== undefined) {
    updates.name = input.name.trim();
  }
  if (input.description !== undefined) {
    updates.description = input.description !== null ? input.description.trim() : null;
  }

  const updated = await OrganizationModel.findOneAndUpdate(
    { _id: new mongoose.Types.ObjectId(input.organizationId), isActive: true },
    { $set: updates },
    { new: true, runValidators: true },
  ).lean();

  if (updated === null) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Organization not found.',
    });
  }

  await recordAuditEvent({
    actorUserId: input.actorUserId,
    organizationId: input.organizationId,
    action: 'organization.updated',
    targetType: 'organization',
    targetId: input.organizationId,
    ipAddress: input.ipAddress,
    requestId: input.requestId,
    metadata: updates,
  });

  return updated;
}

export async function deactivateOrganizationRecord(input: {
  organizationId: string;
  actorUserId: string;
  requestId?: string | undefined;
  ipAddress?: string | undefined;
}): Promise<void> {
  const updated = await OrganizationModel.findOneAndUpdate(
    { _id: new mongoose.Types.ObjectId(input.organizationId), isActive: true },
    { $set: { isActive: false } },
    { new: true },
  ).lean();

  if (updated === null) {
    throw new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Organization not found.',
    });
  }

  await recordAuditEvent({
    actorUserId: input.actorUserId,
    organizationId: input.organizationId,
    action: 'organization.deactivated',
    targetType: 'organization',
    targetId: input.organizationId,
    ipAddress: input.ipAddress,
    requestId: input.requestId,
  });
}
