# Infrastructure

## Local Development

Local backing services are defined in the repository root [`docker-compose.yml`](../docker-compose.yml):

- **MongoDB 7.0** — Bound to `127.0.0.1:${MONGO_PORT:-27017}` with persistent volume `signalbridge_mongo_data` and `mongosh` ping healthcheck.
- **Redis 7.4 (Alpine)** — Bound to `127.0.0.1:${REDIS_PORT:-6379}` with AOF persistence (`--appendonly yes`), persistent volume `signalbridge_redis_data`, and `redis-cli ping` healthcheck.

Common commands:

```bash
pnpm infra:up       # Start MongoDB and Redis in detached mode
pnpm infra:status   # Show container status and health
pnpm infra:down     # Stop and remove containers (preserves volumes)
```

## Future Environments

Production containerfiles, reverse proxy configuration, and deployment manifests will be added under `infra/` in later phases once runtime requirements (queues, ingestion volume, telemetry, and secret management) are finalized. No paid cloud dependencies are required for local development or CI.
