# Event Domain, Normalization & Processing Architecture (Phase 3)

SignalBridge Phase 3 establishes the **Event Ingestion & Normalization** pipeline inside the modular monolith (`apps/api/src/modules/events/`).

## 1. Event Domain Model & Indexes

Events are stored in the `Event` MongoDB collection (`apps/api/src/modules/events/event.model.ts`) — never inside unbounded embedded arrays.

- **Canonical Event Types:** `LOG`, `ALERT`, `DEPLOYMENT`, `METRIC`, `INCIDENT_SIGNAL`
- **Canonical Severities:** `DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`
- **Core Fields:** `eventId` (`evt_<uuid>`), `organizationId`, `projectId`, `serviceId`, `type`, `source` (`provider`, `sourceEventId`, `originalType`, `originalSeverity`, `ingestionChannel`), `severity`, `title`, `description`, `occurredAt` (UTC), `receivedAt` (UTC), `environment`, `tags`, `metadata`, `correlationIds` (`traceId`, `spanId`, `requestId`, `deploymentId`, `incidentHintId`), `idempotencyKey`, `isSynthetic`, `createdAt`, `updatedAt`.
- **Indexes:**
  - Unique `eventId`
  - Tenant-scoped query indexes: `{ organizationId: 1, occurredAt: -1 }`, `{ organizationId: 1, type: 1, occurredAt: -1 }`, `{ organizationId: 1, severity: 1, occurredAt: -1 }`, `{ organizationId: 1, serviceId: 1, occurredAt: -1 }`, `{ organizationId: 1, environment: 1, occurredAt: -1 }`
  - Partial unique idempotency index: `{ organizationId: 1, idempotencyKey: 1 }` where `idempotencyKey` is a string

## 2. Normalization Pipeline

```mermaid
flowchart LR
  Raw["Raw Event Payload (Zod validated)"] --> Parser["Provider Parser (parsers.ts)"]
  Parser --> Normalizer["Domain Normalizer (normalizer.ts)"]
  Normalizer --> Repo["MongoEventRepository (saveIdempotent)"]
  Repo --> Pub["EventPublisher"]
  Pub -->|Local Dev| Local["LocalInProcessEventPublisher (Retry + DLQ)"]
  Pub -->|Optional Cloud| PubSub["GcpPubSubEventPublisher (Transport Interface)"]
```

1. **Provider Parsers (`parsers.ts`):** Extract provider-specific conventions (e.g., Prometheus `labels`, GitHub Actions `deploymentId`) without polluting core domain logic.
2. **Domain Normalizer (`normalizer.ts`):**
   - Converts ISO-8601 strings and Unix timestamps (seconds or milliseconds) to **UTC `Date`**, rejecting invalid or out-of-range timestamps (`1970-01-01` to `+24h`).
   - Maps provider aliases for `type`, `severity`, and `environment` to canonical values while preserving `source.originalType` and `source.originalSeverity`.
   - Recursively sanitizes `metadata` (bounded depth `5`, max `50` keys per object, redacts sensitive keys like `apiKey`, `token`, `secret`, `password`, `authorization`, `cookie`).
   - Deduplicates tags and appends `synthetic-demo` when `isSynthetic: true`.
   - Derives `idempotencyKey` from explicit `idempotencyKey` or `${provider}:${sourceEventId}`.

## 3. Processing Abstraction, Retries & Dead-Letter Handling

- **`EventIngestionService` (`ingestion.service.ts`):** Orchestrates normalization, idempotent MongoDB persistence, and post-persistence publishing. Publishing failures are logged with structured JSON (`eventId`, `organizationId`, `requestId`) without dropping persisted events.
- **`LocalInProcessEventPublisher` (`local-adapter.ts`):** Local development adapter using `executeWithRetry()` with exponential backoff for `TransientProcessingError`. When retries are exhausted or a non-transient error occurs, the event is persisted in `EventDeadLetter` (`MongoDeadLetterStore`).
- **`GcpPubSubEventPublisher` (`gcp-pubsub-adapter.ts`):** Implements `EventPublisher` behind a minimal `PubSubTransport` interface so Google Cloud Pub/Sub can be wired in later without requiring live GCP credentials or `@google-cloud/pubsub` in Phase 3.
