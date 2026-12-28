# ADR 0003: MongoDB with Mongoose and Redis for Async Work

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

SignalBridge is constrained to the MERN stack (MongoDB, Express, React, Node.js) and needs flexible document storage for normalized heterogeneous events, logs, alerts, deployments, and incident timelines, plus a fast broker for future background jobs (correlation, notifications, postmortem generation).

## Decision

- Use **MongoDB 7.0** via **Mongoose** (`strictQuery: true`, bounded pool size, explicit connection lifecycle) as the primary operational datastore.
- Provision **Redis 7.4** with AOF persistence in local Docker Compose to support future queueing, rate limiting, and caching.
- Bind both local containers to `127.0.0.1` with healthchecks and named persistent volumes.
- Keep Redis honestly reported as `not_initialized` on API health endpoints during Phase 1 until queue clients are introduced in Phase 2+.

## Consequences

- **Positive:** Natural schema fit for heterogeneous telemetry events and timelines; zero paid cloud dependency for local development.
- **Negative:** Multi-document consistency and tenant isolation must be carefully designed in Phase 2+ schemas and indexes; Redis integration remains pending until worker jobs are introduced.
