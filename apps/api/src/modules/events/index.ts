import { defineModuleBoundary } from '../types.js';

export const eventsModule = defineModuleBoundary('events');

export {
  EventModel,
  EventDeadLetterModel,
  type EventDocument,
  type EventDeadLetterDocument,
} from './event.model.js';
export { parseEventForProvider, type ParsedProviderEvent, type ProviderParser } from './parsers.js';
export {
  normalizeEvent,
  normalizeEventType,
  normalizeSeverity,
  normalizeEnvironment,
  normalizeTimestampToUtc,
  normalizeTags,
  sanitizeMetadata,
  type NormalizedEventInput,
  type NormalizeContext,
} from './normalizer.js';
export {
  MongoEventRepository,
  toEventRecord,
  type EventRepository,
  type SaveEventResult,
  type ListEventsResult,
} from './repository.js';
export {
  TransientProcessingError,
  isTransientError,
  executeWithRetry,
  type EventPublisher,
  type EventProcessor,
  type PublishContext,
  type PublishReceipt,
  type DeadLetterEntry,
  type DeadLetterStore,
  type RetryOptions,
} from './publisher.js';
export {
  MongoDeadLetterStore,
  LoggingEventProcessor,
  LocalInProcessEventPublisher,
  type LocalPublisherOptions,
} from './local-adapter.js';
export {
  GcpPubSubEventPublisher,
  type GcpPubSubConfig,
  type PubSubTransport,
} from './gcp-pubsub-adapter.js';
export {
  EventIngestionService,
  type IngestContext,
  type EventIngestionServiceOptions,
} from './ingestion.service.js';
