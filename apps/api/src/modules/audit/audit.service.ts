import mongoose from 'mongoose';
import type { AuditLogEntry } from '@signalbridge/shared';
import { AuditLogModel, type AuditLogDocument } from './audit-log.model.js';

const SENSITIVE_KEY_PATTERN = /(password|secret|token|hash|authorization|cookie|credential)/i;

export interface RecordAuditEventInput {
  actorUserId?: string | null | undefined;
  organizationId?: string | null | undefined;
  action: string;
  targetType: string;
  targetId?: string | null | undefined;
  ipAddress?: string | null | undefined;
  userAgent?: string | null | undefined;
  requestId?: string | null | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (metadata === undefined) {
    return {};
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}

export function toAuditLogEntry(doc: AuditLogDocument): AuditLogEntry {
  return {
    id: doc._id.toString(),
    actorUserId: doc.actorUserId != null ? doc.actorUserId.toString() : null,
    organizationId: doc.organizationId != null ? doc.organizationId.toString() : null,
    action: doc.action,
    targetType: doc.targetType,
    targetId: doc.targetId ?? null,
    ipAddress: doc.ipAddress ?? null,
    requestId: doc.requestId ?? null,
    metadata: doc.metadata,
    createdAt: doc.createdAt.toISOString(),
  };
}

export async function recordAuditEvent(input: RecordAuditEventInput): Promise<void> {
  await AuditLogModel.create({
    actorUserId:
      input.actorUserId !== undefined &&
      input.actorUserId !== null &&
      mongoose.isValidObjectId(input.actorUserId)
        ? new mongoose.Types.ObjectId(input.actorUserId)
        : null,
    organizationId:
      input.organizationId !== undefined &&
      input.organizationId !== null &&
      mongoose.isValidObjectId(input.organizationId)
        ? new mongoose.Types.ObjectId(input.organizationId)
        : null,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
    requestId: input.requestId ?? null,
    metadata: sanitizeAuditMetadata(input.metadata),
  });
}

export async function listOrganizationAuditLogs(
  organizationId: string,
  page: number,
  pageSize: number,
): Promise<{ entries: AuditLogEntry[]; totalItems: number }> {
  const filter = { organizationId: new mongoose.Types.ObjectId(organizationId) };
  const skip = (page - 1) * pageSize;

  const [docs, totalItems] = await Promise.all([
    AuditLogModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(pageSize).lean(),
    AuditLogModel.countDocuments(filter),
  ]);

  return {
    entries: docs.map((doc) => toAuditLogEntry(doc)),
    totalItems,
  };
}
