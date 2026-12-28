import { z } from 'zod';

export const EVENT_TYPES = ['LOG', 'ALERT', 'DEPLOYMENT', 'METRIC', 'INCIDENT_SIGNAL'] as const;
export type EventType = (typeof EVENT_TYPES)[number];
export const eventTypeSchema = z.enum(EVENT_TYPES);

export const EVENT_SEVERITIES = ['DEBUG', 'INFO', 'WARNING', 'ERROR', 'CRITICAL'] as const;
export type EventSeverity = (typeof EVENT_SEVERITIES)[number];
export const eventSeveritySchema = z.enum(EVENT_SEVERITIES);

export const EVENT_BATCH_MAX_SIZE = 100;
export const EVENT_MAX_TAGS = 32;
export const EVENT_MAX_METADATA_DEPTH = 5;
export const EVENT_MAX_METADATA_KEYS = 50;

export const correlationIdsSchema = z.object({
  traceId: z.string().trim().max(128).nullable().optional(),
  spanId: z.string().trim().max(128).nullable().optional(),
  requestId: z.string().trim().max(128).nullable().optional(),
  deploymentId: z.string().trim().max(128).nullable().optional(),
  incidentHintId: z.string().trim().max(128).nullable().optional(),
});

export interface CorrelationIds {
  traceId: string | null;
  spanId: string | null;
  requestId: string | null;
  deploymentId: string | null;
  incidentHintId: string | null;
}

/**
 * Raw ingestion schema accepted by POST /api/v1/events.
 * Event type, severity, timestamp, environment, and metadata undergo provider-independent
 * normalization inside apps/api/src/modules/events/normalizer.ts.
 */
export const ingestEventRequestSchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  projectId: z.string().trim().min(1, 'projectId is required.').max(100),
  serviceId: z.string().trim().min(1).max(100).nullable().optional(),
  type: z.string().trim().min(1, 'type is required.').max(64),
  provider: z.string().trim().min(1, 'provider is required.').max(64),
  sourceEventId: z.string().trim().min(1).max(160).nullable().optional(),
  idempotencyKey: z.string().trim().min(1).max(200).nullable().optional(),
  severity: z.string().trim().min(1).max(32).optional(),
  title: z.string().trim().min(1, 'title is required.').max(240),
  description: z.string().trim().max(4000).nullable().optional(),
  timestamp: z.union([z.string().trim().min(1).max(64), z.number().finite()]),
  environment: z.string().trim().min(1).max(64).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(EVENT_MAX_TAGS).optional(),
  metadata: z.record(z.unknown()).optional(),
  correlationIds: correlationIdsSchema.optional(),
  isSynthetic: z.boolean().optional(),
});

export type IngestEventRequest = z.infer<typeof ingestEventRequestSchema>;

export const ingestEventBatchRequestSchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  events: z
    .array(ingestEventRequestSchema)
    .min(1, 'At least one event is required.')
    .max(EVENT_BATCH_MAX_SIZE, `Batch size cannot exceed ${EVENT_BATCH_MAX_SIZE} events.`),
});

export type IngestEventBatchRequest = z.infer<typeof ingestEventBatchRequestSchema>;

export const listEventsQuerySchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  projectId: z.string().trim().min(1).max(100).optional(),
  serviceId: z.string().trim().min(1).max(100).optional(),
  type: eventTypeSchema.optional(),
  severity: eventSeveritySchema.optional(),
  environment: z.string().trim().min(1).max(64).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  search: z.string().trim().min(1).max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;

export const eventStatsQuerySchema = z.object({
  organizationId: z.string().trim().min(1).max(64).optional(),
  projectId: z.string().trim().min(1).max(100).optional(),
  serviceId: z.string().trim().min(1).max(100).optional(),
  environment: z.string().trim().min(1).max(64).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});

export type EventStatsQuery = z.infer<typeof eventStatsQuerySchema>;

export const eventSourceSchema = z.object({
  provider: z.string().min(1),
  sourceEventId: z.string().nullable(),
  originalType: z.string().nullable(),
  originalSeverity: z.string().nullable(),
  ingestionChannel: z.string().min(1),
});

export const eventRecordSchema = z.object({
  eventId: z.string().min(1),
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  serviceId: z.string().nullable(),
  type: eventTypeSchema,
  source: eventSourceSchema,
  severity: eventSeveritySchema,
  title: z.string().min(1),
  description: z.string().nullable(),
  occurredAt: z.string().datetime(),
  receivedAt: z.string().datetime(),
  environment: z.string().min(1),
  tags: z.array(z.string()),
  metadata: z.record(z.unknown()),
  correlationIds: z.object({
    traceId: z.string().nullable(),
    spanId: z.string().nullable(),
    requestId: z.string().nullable(),
    deploymentId: z.string().nullable(),
    incidentHintId: z.string().nullable(),
  }),
  idempotencyKey: z.string().nullable(),
  isSynthetic: z.boolean(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type EventRecord = z.infer<typeof eventRecordSchema>;

export const ingestEventResultSchema = z.object({
  event: eventRecordSchema,
  duplicate: z.boolean(),
});

export type IngestEventResult = z.infer<typeof ingestEventResultSchema>;

export const batchIngestResultSchema = z.object({
  accepted: z.number().int().min(0),
  duplicates: z.number().int().min(0),
  rejected: z.number().int().min(0),
  results: z.array(
    z.object({
      index: z.number().int().min(0),
      status: z.enum(['accepted', 'duplicate', 'rejected']),
      eventId: z.string().optional(),
      error: z.string().optional(),
    }),
  ),
});

export type BatchIngestResult = z.infer<typeof batchIngestResultSchema>;

export const eventStatsSchema = z.object({
  total: z.number().int().min(0),
  byType: z.record(z.number().int().min(0)),
  bySeverity: z.record(z.number().int().min(0)),
  byEnvironment: z.record(z.number().int().min(0)),
  byService: z.record(z.number().int().min(0)),
  syntheticCount: z.number().int().min(0),
  timeRange: z.object({
    from: z.string().datetime().nullable(),
    to: z.string().datetime().nullable(),
  }),
});

export type EventStats = z.infer<typeof eventStatsSchema>;
