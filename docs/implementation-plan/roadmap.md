# SignalBridge Implementation Roadmap

## Phase 1 — Foundation _(Current)_

- pnpm workspace monorepo (`apps/api`, `apps/web`, `apps/worker`, `packages/shared`)
- Strict TypeScript configuration (`tsconfig.base.json`)
- ESLint (with workspace and module boundary rules) and Prettier
- Zod environment variable validation across all apps and `.env.example`
- Docker Compose for local MongoDB 7.0 and Redis 7.4
- API, worker, and web application entry points with health/readiness endpoints
- 12 domain module boundaries and acyclic dependency catalog
- Shared API response envelope and error contract
- Vitest test infrastructure across all packages and apps
- GitHub Actions CI workflow (format, lint, typecheck, test, build on Node 20 & 22)
- Architecture docs, ADRs, agent instructions, and README

## Phase 2 — Core Identity & Multi-Tenancy _(Planned)_

- `users`, `auth`, `organizations`, `memberships`, `projects`, and `audit` implementations
- RBAC authorization middleware and tenant-scoped Mongoose repositories
- Authentication flows (secure session/JWT handling, password hashing, CSRF protection)

## Phase 3 — Service Topology & Event Ingestion _(Planned)_

- `services` dependency graph model and API
- `events` ingestion pipelines (logs, alerts, deployments, metrics) with normalization schemas
- Redis-backed background worker queues for asynchronous ingestion processing

## Phase 4 — Incident Detection, Correlation & Workspace UI _(Planned)_

- `incidents` detection rules, correlation engine, and timeline aggregation
- Investigation workspace UI built with React, Tailwind CSS, and shadcn/ui

## Phase 5 — Evidence-Backed AI Intelligence _(Planned)_

- Root-cause hypothesis generation linked strictly to cited evidence
- Confidence/uncertainty tracking and human confirmation workflows
- AI-assisted postmortem draft generation

## Phase 6 — Integrations, Notifications & Optional Billing _(Planned)_

- GitHub repository/deployment context integration
- Jira and Linear issue creation adapters
- Outbound notification channels (`notifications`)
- Optional subscription billing (`billing`)
