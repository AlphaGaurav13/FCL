import mongoose, { Schema, type Types } from 'mongoose';
import {
  EVENT_SEVERITIES,
  EVENT_TYPES,
  type CorrelationIds,
  type EventSeverity,
  type EventType,
} from '@signalbridge/shared';

export interface EventSourceSubdoc {
  provider: string;
  sourceEventId: string | null;
  originalType: string | null;
  originalSeverity: string | null;
  ingestionChannel: string;
}

export interface EventDocument {
  _id: Types.ObjectId;
  eventId: string;
  organizationId: Types.ObjectId;
  projectId: string;
  serviceId: string | null;
  type: EventType;
  source: EventSourceSubdoc;
  severity: EventSeverity;
  title: string;
  description: string | null;
  occurredAt: Date;
  receivedAt: Date;
  environment: string;
  tags: string[];
  metadata: Record<string, unknown>;
  correlationIds: CorrelationIds;
  idempotencyKey: string | null;
  isSynthetic: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const eventSourceSchema = new Schema<EventSourceSubdoc>(
  {
    provider: { type: String, required: true, trim: true, maxlength: 64 },
    sourceEventId: { type: String, default: null, maxlength: 160 },
    originalType: { type: String, default: null, maxlength: 64 },
    originalSeverity: { type: String, default: null, maxlength: 32 },
    ingestionChannel: { type: String, required: true, trim: true, maxlength: 64 },
  },
  { _id: false },
);

const correlationIdsSubSchema = new Schema<CorrelationIds>(
  {
    traceId: { type: String, default: null, maxlength: 128 },
    spanId: { type: String, default: null, maxlength: 128 },
    requestId: { type: String, default: null, maxlength: 128 },
    deploymentId: { type: String, default: null, maxlength: 128 },
    incidentHintId: { type: String, default: null, maxlength: 128 },
  },
  { _id: false },
);

const eventSchema = new Schema<EventDocument>(
  {
    eventId: { type: String, required: true, unique: true, maxlength: 128 },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    projectId: { type: String, required: true, trim: true, maxlength: 100 },
    serviceId: { type: String, default: null, trim: true, maxlength: 100 },
    type: { type: String, enum: EVENT_TYPES, required: true },
    source: { type: eventSourceSchema, required: true },
    severity: { type: String, enum: EVENT_SEVERITIES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 240 },
    description: { type: String, default: null, maxlength: 4000 },
    occurredAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true },
    environment: { type: String, required: true, trim: true, lowercase: true, maxlength: 64 },
    tags: { type: [String], default: [] },
    metadata: { type: Schema.Types.Mixed, default: {} },
    correlationIds: { type: correlationIdsSubSchema, required: true },
    idempotencyKey: { type: String, default: null, maxlength: 240 },
    isSynthetic: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// Query & tenant-isolation indexes (never unbounded embedded arrays).
eventSchema.index({ organizationId: 1, occurredAt: -1 });
eventSchema.index({ organizationId: 1, type: 1, occurredAt: -1 });
eventSchema.index({ organizationId: 1, severity: 1, occurredAt: -1 });
eventSchema.index({ organizationId: 1, serviceId: 1, occurredAt: -1 });
eventSchema.index({ organizationId: 1, environment: 1, occurredAt: -1 });
eventSchema.index({ organizationId: 1, 'correlationIds.traceId': 1, occurredAt: 1 });
eventSchema.index(
  { organizationId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);

export const EventModel =
  (mongoose.models.Event as mongoose.Model<EventDocument> | undefined) ??
  mongoose.model<EventDocument>('Event', eventSchema);

export interface EventDeadLetterDocument {
  _id: Types.ObjectId;
  eventId: string;
  organizationId: Types.ObjectId;
  adapter: string;
  attempts: number;
  lastError: string;
  payload: Record<string, unknown>;
  requestId: string | null;
  failedAt: Date;
}

const eventDeadLetterSchema = new Schema<EventDeadLetterDocument>(
  {
    eventId: { type: String, required: true, index: true, maxlength: 128 },
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      index: true,
    },
    adapter: { type: String, required: true, maxlength: 64 },
    attempts: { type: Number, required: true, min: 1 },
    lastError: { type: String, required: true, maxlength: 1000 },
    payload: { type: Schema.Types.Mixed, required: true },
    requestId: { type: String, default: null, maxlength: 128 },
    failedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
  },
);

eventDeadLetterSchema.index({ organizationId: 1, failedAt: -1 });

export const EventDeadLetterModel =
  (mongoose.models.EventDeadLetter as mongoose.Model<EventDeadLetterDocument> | undefined) ??
  mongoose.model<EventDeadLetterDocument>('EventDeadLetter', eventDeadLetterSchema);
