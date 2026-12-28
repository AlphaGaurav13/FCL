import mongoose from 'mongoose';
import type {
  EventRecord,
  EventStats,
  EventStatsQuery,
  ListEventsQuery,
} from '@signalbridge/shared';
import { EventModel, type EventDocument } from './event.model.js';
import type { NormalizedEventInput } from './normalizer.js';

export interface SaveEventResult {
  readonly event: EventRecord;
  readonly duplicate: boolean;
}

export interface ListEventsResult {
  readonly events: EventRecord[];
  readonly totalItems: number;
}

export interface EventRepository {
  saveIdempotent(input: NormalizedEventInput): Promise<SaveEventResult>;
  findByEventId(organizationId: string, eventId: string): Promise<EventRecord | null>;
  findByTraceId(
    organizationId: string,
    traceId: string,
    from: string,
    to: string,
  ): Promise<EventRecord[]>;
  list(organizationId: string, query: ListEventsQuery): Promise<ListEventsResult>;
  getStats(organizationId: string, query: EventStatsQuery): Promise<EventStats>;
}

export function toEventRecord(doc: EventDocument): EventRecord {
  return {
    eventId: doc.eventId,
    organizationId: doc.organizationId.toString(),
    projectId: doc.projectId,
    serviceId: doc.serviceId,
    type: doc.type,
    source: {
      provider: doc.source.provider,
      sourceEventId: doc.source.sourceEventId,
      originalType: doc.source.originalType,
      originalSeverity: doc.source.originalSeverity,
      ingestionChannel: doc.source.ingestionChannel,
    },
    severity: doc.severity,
    title: doc.title,
    description: doc.description,
    occurredAt: doc.occurredAt.toISOString(),
    receivedAt: doc.receivedAt.toISOString(),
    environment: doc.environment,
    tags: doc.tags,
    metadata: doc.metadata,
    correlationIds: {
      traceId: doc.correlationIds.traceId,
      spanId: doc.correlationIds.spanId,
      requestId: doc.correlationIds.requestId,
      deploymentId: doc.correlationIds.deploymentId,
      incidentHintId: doc.correlationIds.incidentHintId,
    },
    idempotencyKey: doc.idempotencyKey,
    isSynthetic: doc.isSynthetic,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

export class MongoEventRepository implements EventRepository {
  public async saveIdempotent(input: NormalizedEventInput): Promise<SaveEventResult> {
    const orgObjectId = new mongoose.Types.ObjectId(input.organizationId);

    if (input.idempotencyKey !== null) {
      const existing = await EventModel.findOne({
        organizationId: orgObjectId,
        idempotencyKey: input.idempotencyKey,
      }).lean();
      if (existing !== null) {
        return { event: toEventRecord(existing), duplicate: true };
      }
    }

    try {
      const created = await EventModel.create({
        eventId: input.eventId,
        organizationId: orgObjectId,
        projectId: input.projectId,
        serviceId: input.serviceId,
        type: input.type,
        source: input.source,
        severity: input.severity,
        title: input.title,
        description: input.description,
        occurredAt: input.occurredAt,
        receivedAt: input.receivedAt,
        environment: input.environment,
        tags: input.tags,
        metadata: input.metadata,
        correlationIds: input.correlationIds,
        idempotencyKey: input.idempotencyKey,
        isSynthetic: input.isSynthetic,
      });

      return { event: toEventRecord(created.toObject()), duplicate: false };
    } catch (error: unknown) {
      if (isDuplicateKeyError(error) && input.idempotencyKey !== null) {
        const existing = await EventModel.findOne({
          organizationId: orgObjectId,
          idempotencyKey: input.idempotencyKey,
        }).lean();
        if (existing !== null) {
          return { event: toEventRecord(existing), duplicate: true };
        }
      }
      throw error;
    }
  }

  public async findByEventId(organizationId: string, eventId: string): Promise<EventRecord | null> {
    const orgObjectId = new mongoose.Types.ObjectId(organizationId);
    const doc = await EventModel.findOne({
      organizationId: orgObjectId,
      eventId,
    }).lean();
    return doc !== null ? toEventRecord(doc) : null;
  }

  public async findByTraceId(
    organizationId: string,
    traceId: string,
    from: string,
    to: string,
  ): Promise<EventRecord[]> {
    const docs = await EventModel.find({
      organizationId: new mongoose.Types.ObjectId(organizationId),
      'correlationIds.traceId': traceId,
      occurredAt: { $gte: new Date(from), $lte: new Date(to) },
    })
      .sort({ occurredAt: -1 })
      .limit(20)
      .lean();
    return docs.map((doc) => toEventRecord(doc));
  }

  public async list(organizationId: string, query: ListEventsQuery): Promise<ListEventsResult> {
    const filter = this.buildBaseFilter(organizationId, query);

    if (query.type !== undefined) {
      filter.type = query.type;
    }
    if (query.severity !== undefined) {
      filter.severity = query.severity;
    }
    if (query.search !== undefined) {
      const regex = new RegExp(escapeRegExp(query.search), 'i');
      filter.$or = [{ title: regex }, { description: regex }, { serviceId: regex }];
    }

    const skip = (query.page - 1) * query.pageSize;

    const [docs, totalItems] = await Promise.all([
      EventModel.find(filter)
        .sort({ occurredAt: -1, createdAt: -1 })
        .skip(skip)
        .limit(query.pageSize)
        .lean(),
      EventModel.countDocuments(filter),
    ]);

    return {
      events: docs.map((doc) => toEventRecord(doc)),
      totalItems,
    };
  }

  public async getStats(organizationId: string, query: EventStatsQuery): Promise<EventStats> {
    const matchFilter = this.buildBaseFilter(organizationId, query);

    interface FacetResult {
      total: { count: number }[];
      synthetic: { count: number }[];
      byType: { _id: string; count: number }[];
      bySeverity: { _id: string; count: number }[];
      byEnvironment: { _id: string; count: number }[];
      byService: { _id: string | null; count: number }[];
    }

    const [agg] = await EventModel.aggregate<FacetResult>([
      { $match: matchFilter },
      {
        $facet: {
          total: [{ $count: 'count' }],
          synthetic: [{ $match: { isSynthetic: true } }, { $count: 'count' }],
          byType: [{ $group: { _id: '$type', count: { $sum: 1 } } }],
          bySeverity: [{ $group: { _id: '$severity', count: { $sum: 1 } } }],
          byEnvironment: [{ $group: { _id: '$environment', count: { $sum: 1 } } }],
          byService: [{ $group: { _id: '$serviceId', count: { $sum: 1 } } }],
        },
      },
    ]);

    const toRecord = (items: { _id: string | null; count: number }[]): Record<string, number> => {
      const record: Record<string, number> = {};
      for (const item of items) {
        const key = item._id ?? 'unspecified';
        record[key] = item.count;
      }
      return record;
    };

    return {
      total: agg?.total[0]?.count ?? 0,
      syntheticCount: agg?.synthetic[0]?.count ?? 0,
      byType: toRecord(agg?.byType ?? []),
      bySeverity: toRecord(agg?.bySeverity ?? []),
      byEnvironment: toRecord(agg?.byEnvironment ?? []),
      byService: toRecord(agg?.byService ?? []),
      timeRange: {
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
  }

  private buildBaseFilter(
    organizationId: string,
    query: Pick<EventStatsQuery, 'projectId' | 'serviceId' | 'environment' | 'from' | 'to'>,
  ): Record<string, unknown> {
    const filter: Record<string, unknown> = {
      organizationId: new mongoose.Types.ObjectId(organizationId),
    };

    if (query.projectId !== undefined) {
      filter.projectId = query.projectId;
    }
    if (query.serviceId !== undefined) {
      filter.serviceId = query.serviceId;
    }
    if (query.environment !== undefined) {
      filter.environment = query.environment.toLowerCase();
    }
    if (query.from !== undefined || query.to !== undefined) {
      const range: Record<string, Date> = {};
      if (query.from !== undefined) {
        range.$gte = new Date(query.from);
      }
      if (query.to !== undefined) {
        range.$lte = new Date(query.to);
      }
      filter.occurredAt = range;
    }

    return filter;
  }
}
