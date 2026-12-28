# API Reference — Event Ingestion & Explorer (Phase 3)

All `/api/v1/events` endpoints require:

1. Bearer JWT authentication (`Authorization: Bearer <accessToken>`).
2. Organization context via `X-Organization-Id` header (or matching `organizationId` query/body field; conflicting values return `400 VALIDATION_ERROR`).
3. Organization membership and RBAC permission (`events:ingest` for `OWNER`/`ADMIN`/`MEMBER`; `events:read` for all roles including `VIEWER`).

## Endpoints (`/api/v1/events`)

| Method | Path        | Permission      | Rate Limit      | Description                                                                                                                                               |
| ------ | ----------- | --------------- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/`         | `events:ingest` | `ingestLimiter` | Validates, normalizes, and persists a single event idempotently (`201` created, `200` duplicate)                                                          |
| `POST` | `/batch`    | `events:ingest` | `ingestLimiter` | Ingests up to `100` events with per-item `accepted` / `duplicate` / `rejected` status (`202` partial/full success, `400` all rejected)                    |
| `GET`  | `/`         | `events:read`   | —               | Paginated tenant-scoped event list with filters (`type`, `severity`, `serviceId`, `environment`, `projectId`, `from`, `to`, `search`, `page`, `pageSize`) |
| `GET`  | `/stats`    | `events:read`   | —               | Aggregated counts (`total`, `syntheticCount`, `byType`, `bySeverity`, `byEnvironment`, `byService`)                                                       |
| `GET`  | `/:eventId` | `events:read`   | —               | Fetches a single normalized event scoped to the caller's organization (`404` if not found or in another tenant)                                           |

## Example Single Event Payload

```json
{
  "projectId": "payments-platform",
  "serviceId": "checkout-api",
  "type": "ALERT",
  "provider": "prometheus",
  "sourceEventId": "prom-alert-001",
  "severity": "critical",
  "title": "Checkout 5xx error rate exceeded 5%",
  "timestamp": "2026-12-27T12:00:00Z",
  "environment": "production",
  "tags": ["slo", "checkout"],
  "metadata": { "errorRate": 0.082 }
}
```
