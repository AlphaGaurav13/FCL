import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  AppError,
  ERROR_CODES,
  EVENT_SEVERITIES,
  type CorrelationMatchReason,
  type EventRecord,
  type IncidentEvidenceRecord,
  type IncidentHypothesis,
  type IncidentRecord,
  type IncidentStatus,
  type ListIncidentsQuery,
} from '@signalbridge/shared';
import { recordAuditEvent } from '../audit/index.js';
import type { EventProcessor, EventRepository, PublishContext } from '../events/index.js';
import {
  IncidentEvidenceModel,
  IncidentModel,
  type IncidentDocument,
  type IncidentEvidenceDocument,
} from './incident.model.js';

const CORRELATION_WINDOW_MS = 15 * 60 * 1000;
const DEPLOYMENT_LOOKBACK_MS = 30 * 60 * 1000;

function toIncidentRecord(doc: IncidentDocument): IncidentRecord {
  return {
    incidentId: doc.incidentId,
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId,
    serviceId: doc.serviceId,
    environment: doc.environment,
    status: doc.status,
    severity: doc.severity,
    fingerprint: doc.fingerprint,
    title: doc.title,
    windowStartAt: doc.windowStartAt.toISOString(),
    windowEndAt: doc.windowEndAt.toISOString(),
    evidenceCount: doc.evidenceCount,
    primaryDeploymentId: doc.primaryDeploymentId,
    hypotheses: doc.hypotheses,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function toEvidenceRecord(doc: IncidentEvidenceDocument): IncidentEvidenceRecord {
  return {
    id: doc._id.toString(),
    organizationId: doc.organizationId.toString(),
    incidentId: doc.incidentId,
    eventId: doc.eventId,
    matchReason: doc.matchReason,
    eventTitle: doc.eventTitle,
    eventType: doc.eventType,
    eventSeverity: doc.eventSeverity,
    occurredAt: doc.occurredAt.toISOString(),
    linkedAt: doc.linkedAt.toISOString(),
  };
}

export function computeEventFingerprint(event: EventRecord): string {
  // Normalize volatile numbers/IDs in titles so repeated occurrences group deterministically.
  const normalizedTitle = event.title
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, '<hex>')
    .replace(/\b\d+\b/g, '<n>')
    .replace(/\s+/g, ' ')
    .trim();

  const raw = [
    event.organizationId,
    event.projectId,
    event.serviceId ?? 'unspecified',
    event.environment,
    normalizedTitle,
  ].join('|');

  return createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 32);
}

function isIncidentTriggerEvent(event: EventRecord): boolean {
  return (
    event.severity === 'ERROR' ||
    event.severity === 'CRITICAL' ||
    event.type === 'ALERT' ||
    event.type === 'INCIDENT_SIGNAL'
  );
}

function buildInitialHypotheses(params: {
  triggerEvent: EventRecord;
  deploymentEvent?: EventRecord | undefined;
}): IncidentHypothesis[] {
  const hypotheses: IncidentHypothesis[] = [];

  if (params.deploymentEvent !== undefined) {
    hypotheses.push({
      id: `hyp_${randomUUID().slice(0, 8)}`,
      statement: `Recent deployment (${params.deploymentEvent.title}) preceded this ${params.triggerEvent.severity} signal on ${params.triggerEvent.serviceId ?? params.triggerEvent.projectId}.`,
      confidence: 'MEDIUM',
      supportingEventIds: [params.deploymentEvent.eventId, params.triggerEvent.eventId],
      disclaimer:
        'Hypothesis backed by temporal/service correlation only; not a confirmed root cause.',
    });
  } else {
    hypotheses.push({
      id: `hyp_${randomUUID().slice(0, 8)}`,
      statement: `Elevated ${params.triggerEvent.severity} ${params.triggerEvent.type} activity observed on ${params.triggerEvent.serviceId ?? params.triggerEvent.projectId} (${params.triggerEvent.environment}).`,
      confidence: 'LOW',
      supportingEventIds: [params.triggerEvent.eventId],
      disclaimer:
        'Hypothesis backed by observed telemetry; further investigation required to confirm root cause.',
    });
  }

  return hypotheses;
}

export class IncidentCorrelationService {
  private readonly eventRepository: EventRepository;

  constructor(eventRepository: EventRepository) {
    this.eventRepository = eventRepository;
  }

  public async correlateEvent(event: EventRecord): Promise<IncidentRecord | null> {
    return this.correlate(event, true);
  }

  private async correlate(
    event: EventRecord,
    retryDuplicate: boolean,
  ): Promise<IncidentRecord | null> {
    if (!isIncidentTriggerEvent(event)) {
      return null;
    }

    const orgObjectId = new mongoose.Types.ObjectId(event.organizationId);
    const occurredAt = new Date(event.occurredAt);
    const windowCutoff = new Date(occurredAt.getTime() - CORRELATION_WINDOW_MS);
    const fingerprint = computeEventFingerprint(event);

    // 1. Try fingerprint match within active time window in the same tenant.
    let existing = await IncidentModel.findOne({
      organizationId: orgObjectId,
      fingerprint,
      status: { $in: ['OPEN', 'ACKNOWLEDGED'] },
      windowEndAt: { $gte: windowCutoff },
    })
      .sort({ windowEndAt: -1 })
      .lean();

    let matchReason: CorrelationMatchReason = 'fingerprint';

    // Explicit hints take precedence over inferred grouping, while remaining
    // tenant-, context-, and time-scoped.
    if (existing === null && event.correlationIds.incidentHintId !== null) {
      existing = await IncidentModel.findOne({
        organizationId: orgObjectId,
        incidentId: event.correlationIds.incidentHintId,
        projectId: event.projectId,
        serviceId: event.serviceId,
        environment: event.environment,
        status: { $in: ['OPEN', 'ACKNOWLEDGED'] },
        windowEndAt: { $gte: windowCutoff },
      }).lean();
      if (existing !== null) matchReason = 'incident_hint';
    }

    // Trace IDs can correlate different titles/types. Resolve the incident
    // through stored evidence, then enforce the same tenant/context rules.
    if (existing === null && event.correlationIds.traceId !== null) {
      const traceEvents = await this.eventRepository.findByTraceId(
        event.organizationId,
        event.correlationIds.traceId,
        windowCutoff.toISOString(),
        occurredAt.toISOString(),
      );
      for (const traceEvent of traceEvents) {
        const traceEvidence = await IncidentEvidenceModel.findOne({
          organizationId: orgObjectId,
          eventId: traceEvent.eventId,
        }).lean();
        if (traceEvidence === null) continue;
        const traceIncident = await IncidentModel.findOne({
          organizationId: orgObjectId,
          incidentId: traceEvidence.incidentId,
          projectId: event.projectId,
          serviceId: event.serviceId,
          environment: event.environment,
          status: { $in: ['OPEN', 'ACKNOWLEDGED'] },
          windowEndAt: { $gte: windowCutoff },
        }).lean();
        if (traceIncident !== null) {
          existing = traceIncident;
          matchReason = 'trace_id';
          break;
        }
      }
    }

    // 2. Fallback: match by service + environment within window if same service is experiencing signals.
    if (existing === null && event.serviceId !== null) {
      existing = await IncidentModel.findOne({
        organizationId: orgObjectId,
        projectId: event.projectId,
        serviceId: event.serviceId,
        environment: event.environment,
        status: { $in: ['OPEN', 'ACKNOWLEDGED'] },
        windowEndAt: { $gte: windowCutoff },
      })
        .sort({ windowEndAt: -1 })
        .lean();
      if (existing !== null) {
        matchReason = 'service_window';
      }
    }

    if (existing !== null) {
      const linked = await this.linkEvidence(existing.incidentId, event, matchReason);
      // Compare against the current document, since another event may have advanced it.
      const updated = await IncidentModel.findOneAndUpdate(
        { incidentId: existing.incidentId, organizationId: orgObjectId },
        [
          {
            $set: {
              severity: {
                $cond: [
                  {
                    $gt: [
                      EVENT_SEVERITIES.indexOf(event.severity),
                      { $indexOfArray: [EVENT_SEVERITIES, '$severity'] },
                    ],
                  },
                  event.severity,
                  '$severity',
                ],
              },
              windowStartAt: { $min: ['$windowStartAt', occurredAt] },
              windowEndAt: { $max: ['$windowEndAt', occurredAt] },
              evidenceCount: { $add: ['$evidenceCount', linked ? 1 : 0] },
            },
          },
        ],
        { new: true },
      ).lean();

      return updated !== null ? toIncidentRecord(updated) : toIncidentRecord(existing);
    }

    // 3. Look back for recent deployment context on the same service/environment.
    const deploymentEvent = await this.findRecentDeployment(event, occurredAt);
    const incidentId = `inc_${randomUUID()}`;
    const hypotheses = buildInitialHypotheses({
      triggerEvent: event,
      deploymentEvent,
    });

    let created: IncidentDocument;
    try {
      created = await IncidentModel.create({
        incidentId,
        organizationId: orgObjectId,
        projectId: event.projectId,
        serviceId: event.serviceId,
        environment: event.environment,
        status: 'OPEN',
        severity: event.severity,
        fingerprint,
        title: event.title,
        windowStartAt: occurredAt,
        windowEndAt: occurredAt,
        evidenceCount: 0,
        primaryDeploymentId:
          deploymentEvent?.correlationIds.deploymentId ?? event.correlationIds.deploymentId,
        hypotheses,
      });
    } catch (error: unknown) {
      if (
        retryDuplicate &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 11000
      ) {
        // The unique tenant/fingerprint/status index closes the find/create race.
        return this.correlate(event, false);
      }
      throw error;
    }

    let evidenceCount = 0;
    if (await this.linkEvidence(incidentId, event, 'fingerprint')) {
      evidenceCount += 1;
    }
    if (
      deploymentEvent !== undefined &&
      (await this.linkEvidence(incidentId, deploymentEvent, 'deployment_context'))
    ) {
      evidenceCount += 1;
    }

    const finalized = await IncidentModel.findOneAndUpdate(
      { _id: created._id },
      { $inc: { evidenceCount } },
      { new: true },
    ).lean();

    return toIncidentRecord(finalized ?? created);
  }

  public async listIncidents(
    organizationId: string,
    query: ListIncidentsQuery,
  ): Promise<{ incidents: IncidentRecord[]; totalItems: number }> {
    const filter: Record<string, unknown> = {
      organizationId: new mongoose.Types.ObjectId(organizationId),
    };
    if (query.status !== undefined) filter.status = query.status;
    if (query.severity !== undefined) filter.severity = query.severity;
    if (query.serviceId !== undefined) filter.serviceId = query.serviceId;
    if (query.environment !== undefined) filter.environment = query.environment.toLowerCase();

    const skip = (query.page - 1) * query.pageSize;
    const [docs, totalItems] = await Promise.all([
      IncidentModel.find(filter)
        .sort({ windowEndAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.pageSize)
        .lean(),
      IncidentModel.countDocuments(filter),
    ]);

    return {
      incidents: docs.map((doc) => toIncidentRecord(doc)),
      totalItems,
    };
  }

  public async getIncidentWithEvidence(
    organizationId: string,
    incidentId: string,
  ): Promise<{ incident: IncidentRecord; evidence: IncidentEvidenceRecord[] }> {
    const orgObjectId = new mongoose.Types.ObjectId(organizationId);
    const incident = await IncidentModel.findOne({
      organizationId: orgObjectId,
      incidentId,
    }).lean();

    if (incident === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'Incident not found.' });
    }

    const evidenceDocs = await IncidentEvidenceModel.find({
      organizationId: orgObjectId,
      incidentId,
    })
      .sort({ occurredAt: 1 })
      .lean();

    return {
      incident: toIncidentRecord(incident),
      evidence: evidenceDocs.map((doc) => toEvidenceRecord(doc)),
    };
  }

  public async updateStatus(input: {
    organizationId: string;
    incidentId: string;
    status: IncidentStatus;
    actorUserId: string;
    requestId?: string | undefined;
    ipAddress?: string | undefined;
  }): Promise<IncidentRecord> {
    const updated = await IncidentModel.findOneAndUpdate(
      {
        organizationId: new mongoose.Types.ObjectId(input.organizationId),
        incidentId: input.incidentId,
      },
      { $set: { status: input.status } },
      { new: true },
    ).lean();

    if (updated === null) {
      throw new AppError({ code: ERROR_CODES.NOT_FOUND, message: 'Incident not found.' });
    }

    await recordAuditEvent({
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      action: 'incident.status_updated',
      targetType: 'incident',
      targetId: input.incidentId,
      ipAddress: input.ipAddress,
      requestId: input.requestId,
      metadata: { status: input.status },
    });

    return toIncidentRecord(updated);
  }

  private async linkEvidence(
    incidentId: string,
    event: EventRecord,
    matchReason: CorrelationMatchReason,
  ): Promise<boolean> {
    const res = await IncidentEvidenceModel.updateOne(
      {
        organizationId: new mongoose.Types.ObjectId(event.organizationId),
        incidentId,
        eventId: event.eventId,
      },
      {
        $setOnInsert: {
          organizationId: new mongoose.Types.ObjectId(event.organizationId),
          incidentId,
          eventId: event.eventId,
          matchReason,
          eventTitle: event.title,
          eventType: event.type,
          eventSeverity: event.severity,
          occurredAt: new Date(event.occurredAt),
          linkedAt: new Date(),
        },
      },
      { upsert: true },
    );
    return res.upsertedCount > 0;
  }

  private async findRecentDeployment(
    event: EventRecord,
    occurredAt: Date,
  ): Promise<EventRecord | undefined> {
    const lookbackStart = new Date(occurredAt.getTime() - DEPLOYMENT_LOOKBACK_MS).toISOString();
    const { events } = await this.eventRepository.list(event.organizationId, {
      projectId: event.projectId,
      ...(event.serviceId !== null ? { serviceId: event.serviceId } : {}),
      environment: event.environment,
      type: 'DEPLOYMENT',
      from: lookbackStart,
      to: occurredAt.toISOString(),
      page: 1,
      pageSize: 1,
    });
    return events[0];
  }
}

export class CorrelationEventProcessor implements EventProcessor {
  public readonly name = 'incident-correlation-processor';
  private readonly correlationService: IncidentCorrelationService;

  constructor(correlationService: IncidentCorrelationService) {
    this.correlationService = correlationService;
  }

  public async process(event: EventRecord, context: PublishContext): Promise<void> {
    const incident = await this.correlationService.correlateEvent(event);
    if (incident !== null && process.env.NODE_ENV !== 'test') {
      console.info(
        JSON.stringify({
          level: 'info',
          component: this.name,
          msg: 'incident.correlated',
          incidentId: incident.incidentId,
          eventId: event.eventId,
          organizationId: event.organizationId,
          requestId: context.requestId,
        }),
      );
    }
  }
}
