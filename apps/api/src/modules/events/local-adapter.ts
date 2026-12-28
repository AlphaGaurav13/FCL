import mongoose from 'mongoose';
import type { EventRecord } from '@signalbridge/shared';
import { EventDeadLetterModel } from './event.model.js';
import {
  executeWithRetry,
  type DeadLetterEntry,
  type DeadLetterStore,
  type EventProcessor,
  type EventPublisher,
  type PublishContext,
  type PublishReceipt,
  type RetryOptions,
} from './publisher.js';

export class MongoDeadLetterStore implements DeadLetterStore {
  public async record(entry: DeadLetterEntry): Promise<void> {
    await EventDeadLetterModel.create({
      eventId: entry.eventId,
      organizationId: new mongoose.Types.ObjectId(entry.organizationId),
      adapter: entry.adapter,
      attempts: entry.attempts,
      lastError: entry.lastError.slice(0, 1000),
      payload: entry.payload,
      requestId: entry.requestId,
      failedAt: new Date(),
    });
  }
}

/**
 * Fallback local processor: records structured processing telemetry when a
 * domain processor is not supplied. Production bootstrap supplies correlation.
 */
export class LoggingEventProcessor implements EventProcessor {
  public readonly name = 'local-logging-processor';

  public process(event: EventRecord, context: PublishContext): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      console.info(
        JSON.stringify({
          level: 'info',
          component: this.name,
          msg: 'event.processed',
          eventId: event.eventId,
          organizationId: event.organizationId,
          type: event.type,
          severity: event.severity,
          requestId: context.requestId,
        }),
      );
    }
    return Promise.resolve();
  }
}

export interface LocalPublisherOptions {
  processor?: EventProcessor;
  deadLetterStore?: DeadLetterStore;
  retry?: Partial<RetryOptions>;
}

/**
 * Local in-process event publisher with exponential-backoff retries for transient failures
 * and persistent dead-letter recording on exhaustion.
 */
export class LocalInProcessEventPublisher implements EventPublisher {
  public readonly name = 'local-in-process';
  private readonly processor: EventProcessor;
  private readonly deadLetterStore: DeadLetterStore;
  private readonly retryOptions: RetryOptions;

  constructor(options: LocalPublisherOptions = {}) {
    this.processor = options.processor ?? new LoggingEventProcessor();
    this.deadLetterStore = options.deadLetterStore ?? new MongoDeadLetterStore();
    this.retryOptions = {
      maxAttempts: options.retry?.maxAttempts ?? 3,
      baseDelayMs: options.retry?.baseDelayMs ?? 50,
      maxDelayMs: options.retry?.maxDelayMs ?? 1000,
      ...(options.retry?.sleep !== undefined ? { sleep: options.retry.sleep } : {}),
    };
  }

  public async publish(event: EventRecord, context: PublishContext): Promise<PublishReceipt> {
    const processedSetKey = `${event.organizationId}:${event.eventId}`;

    try {
      const { attempts } = await executeWithRetry(async () => {
        await this.processor.process(event, context);
      }, this.retryOptions);

      return {
        messageId: `local:${processedSetKey}`,
        adapter: this.name,
        attempts,
        deadLettered: false,
      };
    } catch (error: unknown) {
      const attempts =
        typeof error === 'object' &&
        error !== null &&
        'attemptsMade' in error &&
        typeof error.attemptsMade === 'number'
          ? error.attemptsMade
          : 1;
      const lastError = error instanceof Error ? error.message : 'Unknown processing error';

      await this.deadLetterStore.record({
        eventId: event.eventId,
        organizationId: event.organizationId,
        adapter: this.name,
        attempts,
        lastError,
        payload: event,
        requestId: context.requestId,
      });

      return {
        messageId: `dlq:${processedSetKey}`,
        adapter: this.name,
        attempts,
        deadLettered: true,
      };
    }
  }

  public async publishBatch(
    events: readonly EventRecord[],
    context: PublishContext,
  ): Promise<PublishReceipt[]> {
    const receipts: PublishReceipt[] = [];
    for (const event of events) {
      receipts.push(await this.publish(event, context));
    }
    return receipts;
  }
}
