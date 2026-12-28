# SignalBridge Architecture Overview

## Architectural Style

SignalBridge starts as a **modular monolith** inside a **pnpm TypeScript monorepo** with strict separation between:

- **API (`apps/api`)** — Express + Mongoose HTTP server hosting domain module boundaries behind versioned routes (`/api/v1`).
- **Web (`apps/web`)** — React + Vite + Tailwind CSS v4 + shadcn/ui single-page application communicating only via typed HTTP contracts.
- **Worker (`apps/worker`)** — Dedicated background process entry point for future asynchronous event normalization, correlation, and notification delivery.
- **Shared (`packages/shared`)** — Zero-runtime-framework shared contracts: Zod schemas, API envelopes, error codes, environment validation helpers, and the canonical module boundary catalog.
- **Infrastructure (`docker-compose.yml`, `infra/`)** — Local MongoDB 7.0 and Redis 7.4 containers with healthchecks and persistent volumes.

```mermaid
flowchart LR
  Web["apps/web (React + Vite)"] -->|HTTP JSON /api/v1| API["apps/api (Express + Mongoose)"]
  API --> Mongo["MongoDB 7.0"]
  Worker["apps/worker (Background Process)"] --> Mongo
  Worker --> Redis["Redis 7.4"]
  API -.->|Phase 2+ Queues| Redis
  Web -.->|types & schemas| Shared["packages/shared"]
  API -.->|types & schemas| Shared
  Worker -.->|types & schemas| Shared
```

## Cross-Cutting Conventions

### 1. Standardized API Envelopes

- **Success:** `{ success: true, data: T, meta?: { requestId?, pagination? } }`
- **Error:** `{ success: false, error: { code, message, details? }, meta: { requestId } }`
- **Correlation:** Every HTTP request receives an `x-request-id` header (echoing a bounded client-supplied value or generating a UUIDv4).

### 2. Fail-Fast Environment Validation

All three runtime applications (`api`, `worker`, `web`) validate environment variables at startup using Zod via `parseEnv()` in `@signalbridge/shared`. Validation errors list offending keys and rule failures without echoing invalid secret values.

### 3. Input Validation & Safe Errors

- External request payloads (`body`, `query`, `params`) are validated via `validateRequest()` middleware using Zod schemas.
- Centralized error handling (`createErrorHandler`) converts `AppError`, `ZodError`, and malformed JSON `SyntaxError` instances into standard `ApiErrorResponse` envelopes and redacts unexpected error messages in `production`.

### 4. Evidence-Backed AI Invariant

All future AI-assisted incident analysis must explicitly separate observed evidence (events, logs, deploys, dependency edges) from generated hypotheses. Outputs must never be presented as guaranteed facts.

## Dependency Rules

Enforced automatically by ESLint (`eslint.config.mjs`) and unit tests (`packages/shared/src/__tests__/boundaries.test.ts`):

1. `packages/shared` cannot import from any app.
2. `apps/web` cannot import from `apps/api` or `apps/worker`.
3. `apps/api` and `apps/worker` cannot import from `apps/web`.
4. Cross-module imports inside `apps/api/src/modules/*` must target the sibling module's public `index.ts` entry point and conform to the DAG in `packages/shared/src/modules/boundaries.ts`.
