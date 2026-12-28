import mongoose, { Schema, type Types } from 'mongoose';
import {
  CORRELATION_MATCH_REASONS,
  EVENT_SEVERITIES,
  INCIDENT_STATUSES,
  type CorrelationMatchReason,
  type EventSeverity,
  type IncidentHypothesis,
  type IncidentStatus,
} from '@signalbridge/shared';

export interface IncidentDocument {
  _id: Types.ObjectId;
  incidentId: string;
  organizationId: Types.ObjectId;
  projectId: string;
  serviceId: string | null;
  environment: string;
  status: IncidentStatus;
  severity: EventSeverity;
  fingerprint: string;
  title: string;
  windowStartAt: Date;
  windowEndAt: Date;
  evidenceCount: number;
  primaryDeploymentId: string | null;
  hypotheses: IncidentHypothesis[];
  createdAt: Date;
  updatedAt: Date;
}

const hypothesisSchema = new Schema<IncidentHypothesis>(
  {
    id: { type: String, required: true },
    statement: { type: String, required: true, maxlength: 500 },
    confidence: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], required: true },
    supportingEventIds: { type: [String], default: [] },
    disclaimer: { type: String, required: true, maxlength: 300 },
  },
  { _id: false },
);

const incidentSchema = new Schema<IncidentDocument>(
  {
    incidentId: { type: String, required: true, unique: true, maxlength: 128 },
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    projectId: { type: String, required: true, trim: true, maxlength: 100 },
    serviceId: { type: String, default: null, trim: true, maxlength: 100 },
    environment: { type: String, required: true, trim: true, lowercase: true, maxlength: 64 },
    status: { type: String, enum: INCIDENT_STATUSES, required: true, default: 'OPEN' },
    severity: { type: String, enum: EVENT_SEVERITIES, required: true },
    fingerprint: { type: String, required: true, maxlength: 128 },
    title: { type: String, required: true, trim: true, maxlength: 240 },
    windowStartAt: { type: Date, required: true },
    windowEndAt: { type: Date, required: true },
    evidenceCount: { type: Number, required: true, default: 0, min: 0 },
    primaryDeploymentId: { type: String, default: null, maxlength: 128 },
    hypotheses: { type: [hypothesisSchema], default: [] },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

incidentSchema.index({ organizationId: 1, status: 1, windowEndAt: -1 });
incidentSchema.index({ organizationId: 1, fingerprint: 1, status: 1, windowEndAt: -1 });
incidentSchema.index({ organizationId: 1, serviceId: 1, environment: 1, windowEndAt: -1 });
incidentSchema.index({ organizationId: 1, fingerprint: 1, status: 1 }, { unique: true });

export const IncidentModel =
  (mongoose.models.Incident as mongoose.Model<IncidentDocument> | undefined) ??
  mongoose.model<IncidentDocument>('Incident', incidentSchema);

export interface IncidentEvidenceDocument {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  incidentId: string;
  eventId: string;
  matchReason: CorrelationMatchReason;
  eventTitle: string;
  eventType: string;
  eventSeverity: EventSeverity;
  occurredAt: Date;
  linkedAt: Date;
}

const incidentEvidenceSchema = new Schema<IncidentEvidenceDocument>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
    incidentId: { type: String, required: true, maxlength: 128 },
    eventId: { type: String, required: true, maxlength: 128 },
    matchReason: { type: String, enum: CORRELATION_MATCH_REASONS, required: true },
    eventTitle: { type: String, required: true, maxlength: 240 },
    eventType: { type: String, required: true, maxlength: 64 },
    eventSeverity: { type: String, enum: EVENT_SEVERITIES, required: true },
    occurredAt: { type: Date, required: true },
    linkedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    versionKey: false,
  },
);

incidentEvidenceSchema.index({ organizationId: 1, incidentId: 1, eventId: 1 }, { unique: true });
incidentEvidenceSchema.index({ organizationId: 1, incidentId: 1, occurredAt: 1 });

export const IncidentEvidenceModel =
  (mongoose.models.IncidentEvidence as mongoose.Model<IncidentEvidenceDocument> | undefined) ??
  mongoose.model<IncidentEvidenceDocument>('IncidentEvidence', incidentEvidenceSchema);
