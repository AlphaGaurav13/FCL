import { AppError, ERROR_CODES, type EventRecord } from '@signalbridge/shared';
import type { EventPublisher, PublishContext, PublishReceipt } from './publisher.js';

export interface GcpPubSubConfig {
  readonly projectId: string;
  readonly topicName: string;
  readonly deadLetterTopicName?: string | undefined;
}

/**
 * Minimal transport interface so GCP Pub/Sub can be integrated cleanly without
 * coupling core event ingestion to @google-cloud/pubsub or live cloud credentials.
 */
export interface PubSubTransport {
  publishMessage(input: {
    topicName: string;
    data: Buffer;
    attributes: Record<string, string>;
  }): Promise<string>;
}

export class GcpPubSubEventPublisher implements EventPublisher {
  public readonly name = 'gcp-pubsub';
  private readonly config: GcpPubSubConfig;
  private readonly transport: PubSubTransport | undefined;

  constructor(config: GcpPubSubConfig, transport?: PubSubTransport) {
    this.config = config;
    this.transport = transport;
  }

  public async publish(event: EventRecord, context: PublishContext): Promise<PublishReceipt> {
    if (this.transport === undefined) {
      throw new AppError({
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message:
          'GCP Pub/Sub transport is not configured in this environment. Use the local event adapter or inject a PubSubTransport.',
      });
    }

    const attributes: Record<string, string> = {
      eventId: event.eventId,
      organizationId: event.organizationId,
      projectId: event.projectId,
      type: event.type,
      severity: event.severity,
      environment: event.environment,
      requestId: context.requestId,
      ...(event.serviceId !== null ? { serviceId: event.serviceId } : {}),
    };

    const messageId = await this.transport.publishMessage({
      topicName: `projects/${this.config.projectId}/topics/${this.config.topicName}`,
      data: Buffer.from(JSON.stringify(event), 'utf8'),
      attributes,
    });

    return {
      messageId,
      adapter: this.name,
      attempts: 1,
      deadLettered: false,
    };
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
