# Integrations and Incidents API

All authenticated endpoints use the standard success/error envelope and require an organization context through `X-Organization-Id` unless the organization is in the path. RBAC permissions are enforced per organization.

## Integrations

| Method   | Endpoint                                    | Permission            | Purpose                                         |
| -------- | ------------------------------------------- | --------------------- | ----------------------------------------------- |
| `GET`    | `/api/v1/integrations`                      | `integrations:read`   | Live webhook, API-key, and GitHub state         |
| `POST`   | `/api/v1/integrations/api-keys`             | `integrations:manage` | Create a scoped key; plaintext is returned once |
| `DELETE` | `/api/v1/integrations/api-keys/:keyId`      | `integrations:manage` | Revoke a key                                    |
| `POST`   | `/api/v1/integrations/webhook/rotate`       | `integrations:manage` | Rotate customer webhook secret                  |
| `PATCH`  | `/api/v1/integrations/github`               | `integrations:manage` | Update GitHub repositories/enabled state        |
| `POST`   | `/api/v1/integrations/github/secret/rotate` | `integrations:manage` | Rotate GitHub webhook secret                    |

Public ingestion endpoints are signed and do not use user sessions:

- `POST /api/v1/ingest/events` accepts a bearer API key with the `events:ingest` scope. The organization is derived from the key; revoked or wrongly scoped keys are rejected.
- `POST /api/v1/ingest/webhooks/:endpointToken` accepts `X-SignalBridge-Signature: t=<unix-seconds>,v1=<hex>` and enforces a five-minute replay window.
- `POST /api/v1/ingest/github/:organizationId` accepts GitHub `X-Hub-Signature-256: sha256=<hex>`.

## Incidents

| Method  | Endpoint                               | Permission         | Purpose                            |
| ------- | -------------------------------------- | ------------------ | ---------------------------------- |
| `GET`   | `/api/v1/incidents`                    | `incidents:read`   | Filtered, paginated incident list  |
| `GET`   | `/api/v1/incidents/:incidentId`        | `incidents:read`   | Incident, hypotheses, and evidence |
| `PATCH` | `/api/v1/incidents/:incidentId/status` | `incidents:update` | Acknowledge or resolve an incident |

Correlation runs after durable event persistence through the local event publisher. Trigger events are `ERROR`, `CRITICAL`, `ALERT`, or `INCIDENT_SIGNAL` events. Matching is tenant-scoped and uses, in order: an explicit active `incidentHintId`, a recent matching `traceId`, a normalized fingerprint containing project/service/environment/title, and finally a same-service/environment window fallback. The correlation window is 15 minutes; deployments on the same project/service/environment from the prior 30 minutes are attached as supporting evidence. Severity is escalated to the highest observed value, while `RESOLVED` incidents are never reopened automatically. Event idempotency, a unique active tenant/fingerprint index, and the tenant/incident/event evidence unique index prevent duplicate incidents and evidence during concurrent ingestion.
