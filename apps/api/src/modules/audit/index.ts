import { defineModuleBoundary } from '../types.js';

export const auditModule = defineModuleBoundary('audit');

export { AuditLogModel, type AuditLogDocument } from './audit-log.model.js';
export {
  recordAuditEvent,
  listOrganizationAuditLogs,
  sanitizeAuditMetadata,
  toAuditLogEntry,
  type RecordAuditEventInput,
} from './audit.service.js';
