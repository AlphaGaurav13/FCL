import { z } from 'zod';
import { eventSeveritySchema } from '../events/schemas.js';

export const INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const incidentStatusSchema = z.enum(INCIDENT_STATUSES);

export const CORRELATION_MATCH_REASONS = [
  'fingerprint',
  'service_window',
  'deployment_context',
  'trace_id',
  'incident_hint',
] as const;
export type CorrelationMatchReason = (typeof CORRELATION_MATCH_REASONS)[number];

export const incidentHypothesisSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  supportingEventIds: z.array(z.string()),
  disclaimer: z.string().min(1),
});

export type IncidentHypothesis = z.infer<typeof incidentHypothesisSchema>;

export const incidentRecordSchema = z.object({
  incidentId: z.string().min(1),
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  serviceId: z.string().nullable(),
  environment: z.string().min(1),
  status: incidentStatusSchema,
  severity: eventSeveritySchema,
  fingerprint: z.string().min(1),
  title: z.string().min(1),
  windowStartAt: z.string().datetime(),
  windowEndAt: z.string().datetime(),
  evidenceCount: z.number().int().min(0),
  primaryDeploymentId: z.string().nullable(),
  hypotheses: z.array(incidentHypothesisSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type IncidentRecord = z.infer<typeof incidentRecordSchema>;

export const incidentEvidenceSchema = z.object({
  id: z.string().min(1),
  organizationId: z.string().min(1),
  incidentId: z.string().min(1),
  eventId: z.string().min(1),
  matchReason: z.enum(CORRELATION_MATCH_REASONS),
  eventTitle: z.string().min(1),
  eventType: z.string().min(1),
  eventSeverity: eventSeveritySchema,
  occurredAt: z.string().datetime(),
  linkedAt: z.string().datetime(),
});

export type IncidentEvidenceRecord = z.infer<typeof incidentEvidenceSchema>;

export const listIncidentsQuerySchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  status: incidentStatusSchema.optional(),
  severity: eventSeveritySchema.optional(),
  serviceId: z.string().trim().min(1).max(100).optional(),
  environment: z.string().trim().min(1).max(64).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListIncidentsQuery = z.infer<typeof listIncidentsQuerySchema>;

export const updateIncidentStatusRequestSchema = z.object({
  status: incidentStatusSchema,
});

export type UpdateIncidentStatusRequest = z.infer<typeof updateIncidentStatusRequestSchema>;
