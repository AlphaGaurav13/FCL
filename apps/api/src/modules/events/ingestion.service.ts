import {
  AppError,
  ERROR_CODES,
  type BatchIngestResult,
  type EventRecord,
  type EventStats,
  type EventStatsQuery,
  type IngestEventRequest,
  type IngestEventResult,
  type ListEventsQuery,
} from '@signalbridge/shared';
import { LocalInProcessEventPublisher } from './local-adapter.js';
import { normalizeEvent } from './normalizer.js';
import type { EventPublisher } from './publisher.js';
import { MongoEventRepository, type EventRepository, type ListEventsResult } from './repository.js';

export interface IngestContext {
  readonly organizationId: string;
  readonly requestId: string;
  readonly ingestionChannel?: string | undefined;
}

export interface EventIngestionServiceOptions {
  repository?: EventRepository;
  publisher?: EventPublisher;
}

export class EventIngestionService {
  private readonly repository: EventRepository;
  private readonly publisher: EventPublisher;

  constructor(options: EventIngestionServiceOptions = {}) {
    this.repository = options.repository ?? new MongoEventRepository();
    this.publisher = options.publisher ?? new LocalInProcessEventPublisher();
  }

  public async ingest(
    rawInput: IngestEventRequest,
    context: IngestContext,
  ): Promise<IngestEventResult> {
    const normalized = normalizeEvent(rawInput, {
      organizationId: context.organizationId,
      ingestionChannel: context.ingestionChannel ?? 'http_api',
      requestId: context.requestId,
    });

    const saved = await this.repository.saveIdempotent(normalized);

    if (!saved.duplicate) {
      await this.publishSafely(saved.event, context.requestId);
    }

    return saved;
  }

  public async ingestBatch(
    rawEvents: readonly IngestEventRequest[],
    context: IngestContext,
  ): Promise<BatchIngestResult> {
    const results: BatchIngestResult['results'] = [];
    const acceptedEvents: EventRecord[] = [];
    let accepted = 0;
    let duplicates = 0;
    let rejected = 0;

    for (let index = 0; index < rawEvents.length; index += 1) {
      const rawEvent = rawEvents[index];
      if (rawEvent === undefined) {
        continue;
      }

      try {
        const normalized = normalizeEvent(rawEvent, {
          organizationId: context.organizationId,
          ingestionChannel: context.ingestionChannel ?? 'http_api_batch',
          requestId: context.requestId,
        });
        const saved = await this.repository.saveIdempotent(normalized);

        if (saved.duplicate) {
          duplicates += 1;
          results.push({ index, status: 'duplicate', eventId: saved.event.eventId });
        } else {
          accepted += 1;
          acceptedEvents.push(saved.event);
          results.push({ index, status: 'accepted', eventId: saved.event.eventId });
        }
      } catch (error: unknown) {
        rejected += 1;
        results.push({
          index,
          status: 'rejected',
          error: error instanceof Error ? error.message : 'Invalid event payload.',
        });
      }
    }

    if (acceptedEvents.length > 0) {
      try {
        await this.publisher.publishBatch(acceptedEvents, { requestId: context.requestId });
      } catch (error: unknown) {
        console.error(
          JSON.stringify({
            level: 'error',
            component: 'event-ingestion-service',
            msg: 'event.batch_publish_failed',
            organizationId: context.organizationId,
            requestId: context.requestId,
            count: acceptedEvents.length,
            error: error instanceof Error ? error.message : 'Unknown publish error',
          }),
        );
      }
    }

    return { accepted, duplicates, rejected, results };
  }

  public async getEvent(organizationId: string, eventId: string): Promise<EventRecord> {
    const event = await this.repository.findByEventId(organizationId, eventId);
    if (event === null) {
      throw new AppError({
        code: ERROR_CODES.NOT_FOUND,
        message: 'Event not found.',
      });
    }
    return event;
  }

  public async listEvents(
    organizationId: string,
    query: ListEventsQuery,
  ): Promise<ListEventsResult> {
    return this.repository.list(organizationId, query);
  }

  public async getStats(organizationId: string, query: EventStatsQuery): Promise<EventStats> {
    return this.repository.getStats(organizationId, query);
  }

  private async publishSafely(event: EventRecord, requestId: string): Promise<void> {
    try {
      await this.publisher.publish(event, { requestId });
    } catch (error: unknown) {
      // Durable persistence already succeeded; log structured failure without losing the event.
      console.error(
        JSON.stringify({
          level: 'error',
          component: 'event-ingestion-service',
          msg: 'event.publish_failed',
          eventId: event.eventId,
          organizationId: event.organizationId,
          requestId,
          error: error instanceof Error ? error.message : 'Unknown publish error',
        }),
      );
    }
  }
}
