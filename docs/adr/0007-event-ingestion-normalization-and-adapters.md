# ADR 0007: Event Ingestion, Normalization, and Publisher Adapters

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Phase 3 introduces multi-provider telemetry ingestion (`LOG`, `ALERT`, `DEPLOYMENT`, `METRIC`, `INCIDENT_SIGNAL`) into SignalBridge while keeping the modular monolith simple to run locally without cloud credentials, and preparing a clean seam for asynchronous cloud transport in later phases.

## Decision

1. **Two-stage normalization:** Separate provider-specific extraction (`parsers.ts`) from canonical domain normalization (`normalizer.ts`: UTC timestamps, severity/type/environment normalization, bounded metadata redaction).
2. **Idempotency at the database boundary:** Enforce `{ organizationId, idempotencyKey }` via a MongoDB partial unique index and `saveIdempotent()` lookup/catch handling so duplicate deliveries return `200` with the existing record instead of creating duplicates.
3. **Persist-first + `EventPublisher` abstraction:** Persist normalized events to MongoDB before publishing to `EventPublisher`. Default to `LocalInProcessEventPublisher` (with exponential backoff retries for transient errors and `EventDeadLetter` persistence), and provide `GcpPubSubEventPublisher` behind a `PubSubTransport` interface without requiring live GCP credentials.
4. **Tenant scoping via `requireScopedOrgPermission`:** Require explicit organization membership and role checks (`events:ingest`, `events:read`) on every `/api/v1/events` route, rejecting conflicting organization identifiers.

## Consequences

- **Positive:** Zero cloud dependencies for local development and CI, durable event storage before async dispatch, strong tenant isolation, and an explicit dead-letter trail for failed processing.
- **Negative:** In-process retries run within the API request lifecycle until dedicated worker queue consumers are wired in later phases.
