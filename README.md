# SignalBridge

SignalBridge is an AI-assisted incident intelligence platform built on a TypeScript MERN modular monolith. It helps engineering teams investigate software incidents by normalizing and correlating application events, logs, alerts, deployments, and metrics within tenant-isolated workspaces.

**Live website:** [signalbridge-web.vercel.app](https://signalbridge-web.vercel.app)

For local Google OAuth, keep the browser-visible host consistent: use `localhost` for `WEB_ORIGIN`, `CORS_ORIGIN`, `API_ORIGIN`, `VITE_API_BASE_URL`, and `GOOGLE_CALLBACK_URL`. The callback should remain on the API at `http://localhost:4000/api/v1/auth/google/callback`; register that exact callback URL in Google Cloud Console and restart both API and web processes after changing `.env`.

> **Core Product Invariant:** AI-generated conclusions are always presented as **evidence-backed hypotheses**, never as guaranteed facts.

## Current Phase

**MVP — Authentication, Event Intelligence, Integrations & Incident Correlation (Implemented)**

Phases 1–4 MVP are implemented and verified. The current MVP includes evidence-backed incident correlation, customer webhooks, API keys, and GitHub webhook translation. Jira, Linear, notifications, billing, and AI-provider-backed analysis remain future work.

See [docs/progress/implementation-status.md](docs/progress/implementation-status.md) for the full checklist and verification log.

## Main Features

- **Foundation & Governance (Phase 1):** pnpm workspace monorepo, strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESLint boundary enforcement, Prettier, Zod env validation, Docker Compose (MongoDB 7.0 & Redis 7.4), health/readiness probes, and GitHub Actions CI.
- **Authentication & Multi-Tenant RBAC (Phase 2):**
  - Argon2id password hashing (`@node-rs/argon2`) and short-lived HS256 JWT access tokens (`jose`).
  - Rotating `HttpOnly`, `SameSite`, `Secure` refresh-token cookies with SHA-256 hash storage and automatic token-family revocation on reuse detection.
  - Double-submit CSRF protection, `Origin` validation, rate limiting, session listing/revocation, password change/reset flows, and append-only sanitized audit logs.
  - Multi-organization tenancy with `OWNER`, `ADMIN`, `MEMBER`, and `VIEWER` roles enforced on the backend.
- **Event Ingestion & Normalization (Phase 3):**
  - Five canonical event types (`LOG`, `ALERT`, `DEPLOYMENT`, `METRIC`, `INCIDENT_SIGNAL`) and five severities (`DEBUG`, `INFO`, `WARNING`, `ERROR`, `CRITICAL`).
  - Two-stage pipeline: provider-specific parsers (`prometheus`, `github-actions`, canonical) followed by domain normalization (UTC timestamps, alias mapping, bounded metadata redaction, idempotency keys).
  - Tenant-scoped APIs (`POST /api/v1/events`, `POST /api/v1/events/batch`, `GET /api/v1/events`, `GET /api/v1/events/:eventId`, `GET /api/v1/events/stats`).
  - Publisher abstraction with `LocalInProcessEventPublisher` (exponential backoff retries + `EventDeadLetter` persistence) and `GcpPubSubEventPublisher` behind a `PubSubTransport` interface.
  - Synthetic demo event fixtures (`isSynthetic: true`) and React Event Explorer UI with filters, pagination, and a detail drawer.
- **Integrations & Incident Intelligence (MVP):**
  - Tenant-scoped customer webhooks with encrypted secrets, HMAC verification, replay-window protection, and normalized event ingestion.
  - Hashed, scoped API keys with one-time plaintext display, last-used tracking, and revocation.
  - GitHub webhook signature verification and translation of supported GitHub deliveries.
  - Deterministic incident correlation, evidence timelines, and explicitly labeled hypotheses with supporting event IDs.
  - Incidents and Integrations React pages backed by live APIs.

## Technology Stack

- **Backend:** Node.js 20+ LTS, Express 5, Mongoose 8 (MongoDB), Zod, `@node-rs/argon2`, `jose`, `express-rate-limit`, `helmet`
- **Frontend:** React 19, Vite 6, TypeScript, Tailwind CSS v4, shadcn/ui primitives, TanStack Query, React Router, Lucide Icons
- **Worker:** Node.js TypeScript boundary (`apps/worker`)
- **Shared Contracts:** `@signalbridge/shared` (Zod schemas, API envelopes, `AppError`, RBAC matrix, module DAG)
- **Testing & Quality:** Vitest, Supertest, Testing Library (jsdom), ESLint 9, Prettier 3, GitHub Actions

## Architecture Overview

```text
apps/
  api/        Express + Mongoose modular monolith (auth, organizations, events, integrations, incidents, audit)
  web/        React + Vite + Tailwind CSS v4 + shadcn/ui SPA (in-memory access tokens, HttpOnly refresh cookies)
  worker/     Background worker entry point (boundary established; queue consumers planned for Phase 4+)
packages/
  shared/     Shared Zod schemas, API response/error envelopes, RBAC helpers, env parser, module DAG
infra/        Local infrastructure notes
docs/         Architecture docs, API references, ADRs (0001–0007), roadmap, and status log
```

- [Architecture Overview](docs/architecture/overview.md)
- [Authentication & RBAC Architecture](docs/architecture/authentication.md)
- [Event Ingestion & Normalization Architecture](docs/architecture/events.md)
- [Phase 2 API Reference (Auth & Orgs)](docs/api/auth-and-orgs.md)
- [Phase 3 API Reference (Events)](docs/api/events.md)
- [Integrations & Incidents API Reference](docs/api/integrations-and-incidents.md)
- [Module Boundaries](docs/architecture/module-boundaries.md)
- [Architecture Decision Records](docs/adr/README.md)
- [Implementation Roadmap](docs/implementation-plan/roadmap.md)

## Prerequisites

- **Node.js** 20+ LTS (verified on Node.js `v22.13.1`)
- **pnpm** 9+ (configured with `pnpm@11.9.0`)
- **MongoDB** 7.0+ (via Docker Compose or local `127.0.0.1:27017`)
- **Docker** with Docker Compose v2 (optional if MongoDB is already running locally)

## Installation & Environment Setup

1. **Install dependencies**

   ```bash
   pnpm install
   ```

2. **Create `.env` from `.env.example`** (never commit `.env`):

   - PowerShell:
     ```powershell
     Copy-Item .env.example .env
     ```
   - bash / macOS / Linux:
     ```bash
     cp .env.example .env
     ```

3. **Set a strong `JWT_ACCESS_SECRET`** (at least 32 characters) in `.env`:

   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

4. **Configure MongoDB (Local or MongoDB Atlas)**

   - **Local Docker:** `pnpm infra:up` starts MongoDB 7.0 on `127.0.0.1:27017` (`MONGODB_URI=mongodb://127.0.0.1:27017/signalbridge`).
   - **MongoDB Atlas:** Replace `MONGODB_URI` in `.env` with your Atlas SRV connection string (`mongodb+srv://<username>:<password>@<cluster-host>/signalbridge?retryWrites=true&w=majority`). Never commit `.env` or real database credentials.

5. **Configure Google OAuth (Optional for Sign in with Google)**

   In Google Cloud Console (**APIs & Services → Credentials → Create Credentials → OAuth client ID → Web application**):
   - **Authorized JavaScript origins:** `http://localhost:5173`
   - **Authorized redirect URI:** `http://localhost:4000/api/v1/auth/google/callback`
   - Copy the generated values into `.env` (using placeholders — never commit real secrets):
     - `GOOGLE_CLIENT_ID=<your-google-client-id>`
     - `GOOGLE_CLIENT_SECRET=<your-google-client-secret>`
     - `GOOGLE_CALLBACK_URL=http://localhost:4000/api/v1/auth/google/callback`
     - `WEB_ORIGIN=http://localhost:5173`
     - `API_ORIGIN=http://localhost:4000`
     - `VITE_API_BASE_URL=http://localhost:4000/api/v1`

6. **Build shared contracts**

   ```bash
   pnpm --filter @signalbridge/shared build
   ```

## Running Frontend, Backend & Workers

```bash
pnpm dev          # Starts API (http://localhost:4000) and Web (http://localhost:5173)
pnpm dev:api      # API server only
pnpm dev:web      # React Vite dev server only (proxies /api and /health to 127.0.0.1:4000)
pnpm dev:worker   # Background worker entry point
```

## Reviewer Demo Walkthrough

No hardcoded demo credentials are committed to the repository. To run the full demo locally:

1. Start the API and web app with `pnpm dev` and open `http://localhost:5173/register`.
2. Register a local account and create an organization under **Organization** (`http://localhost:5173/settings/organization`).
3. Populate the synthetic demo fixtures (`isSynthetic: true`):

   ```bash
   pnpm --filter @signalbridge/api seed:events
   ```

4. Open **Events** (`http://localhost:5173/events`) to:
   - View the normalized synthetic events (`DEPLOYMENT`, `METRIC`, `LOG`, `ALERT`, `INCIDENT_SIGNAL`).
   - Filter by event type, severity, service, environment, time range, or search text.
   - Click any row to open the **Event Details** drawer (UTC timestamps, provider metadata, correlation IDs, idempotency key).
5. Submit a new event directly through the API (replace `<ACCESS_TOKEN>` and `<ORG_ID>` from your session):

   ```bash
   curl -X POST http://localhost:4000/api/v1/events \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer <ACCESS_TOKEN>" \
     -H "X-Organization-Id: <ORG_ID>" \
     -d '{"projectId":"demo","serviceId":"checkout-api","type":"ALERT","provider":"curl","severity":"warning","title":"Demo latency alert","timestamp":"2026-12-28T06:00:00Z"}'
   ```

6. Open **Incidents** (`/incidents`) to inspect correlated incidents, evidence, hypotheses, and status actions.
7. Open **Integrations** (`/integrations`) to create/revoke API keys, rotate the customer webhook secret, and inspect actual GitHub connection state.

## Integration Setup

### Customer webhook

Open **Integrations**, rotate the customer webhook secret, and send the exact JSON body to the displayed endpoint. Sign `${timestamp}.${rawBody}` with HMAC-SHA256 and send:

```text
X-SignalBridge-Signature: t=<unix-seconds>,v1=<hex-digest>
```

Signatures are accepted only within five minutes. Plaintext secrets are displayed only at creation or rotation time.

### API key

Create a key in **Integrations**, then use it with the permitted scope:

```bash
curl -X POST http://localhost:4000/api/v1/ingest/events \
  -H "Authorization: Bearer sb_live_<key>" \
  -H "Content-Type: application/json" \
  -d '{"projectId":"demo","type":"ALERT","provider":"my-monitor","title":"Latency threshold exceeded","timestamp":"2026-12-28T06:00:00Z"}'
```

Keys are SHA-256 hashed, scoped to `events:ingest` or `events:read`, and revocable from the UI. Plaintext keys cannot be recovered.

### GitHub

The MVP verifies GitHub `X-Hub-Signature-256` webhooks and translates supported deliveries. Live GitHub OAuth repository connection requires external GitHub credentials and is not fabricated when unavailable.

## Incident Correlation

Error/critical events, alerts, and incident signals are eligible for correlation. SignalBridge fingerprints tenant, project, service, environment, and a title with volatile IDs/numbers removed. Events are grouped with open or acknowledged incidents within a 15-minute window. Recent deployments within 30 minutes are linked as deployment context. Every incident stores evidence and a hypothesis with supporting event IDs and a disclaimer that it is not a confirmed root cause.

## Testing & Verification Instructions

```bash
pnpm format:check   # Verify Prettier formatting
pnpm lint           # Run ESLint (includes workspace and module boundary rules)
pnpm typecheck      # Build @signalbridge/shared and type-check all packages
pnpm test           # Build @signalbridge/shared and run all Vitest suites (requires MongoDB on 127.0.0.1:27017)
pnpm build          # Build all packages and apps
pnpm check          # Run format:check, lint, typecheck, test, and build
```

## Screenshots

No screenshot image binaries are committed to `docs/` in this release. The web client currently provides:

- **Auth Views:** Login (`/login`), Registration (`/register`), Forgot Password (`/forgot-password`), Reset Password (`/reset-password`).
- **Workspace Shell:** Overview (`/`), Event Explorer with filter bar, stats cards, and slide-over detail drawer (`/events`), Organization & RBAC Settings (`/settings/organization`), and Security & Active Sessions (`/settings/security`).
- **MVP Intelligence:** Incidents (`/incidents`) and Integrations (`/integrations`) with live correlation, evidence, webhook, API-key, and GitHub state.

## Known Limitations

- **Password reset email delivery:** `POST /api/v1/auth/forgot-password` persists a hashed single-use reset token and invokes an optional `onPasswordResetToken` hook; no SMTP/email provider is configured yet.
- **In-process event publishing:** `LocalInProcessEventPublisher` runs retries synchronously inside the API process. `GcpPubSubEventPublisher` is implemented behind `PubSubTransport` without live `@google-cloud/pubsub` SDK wiring or cloud credentials.
- **Rate-limit store:** `express-rate-limit` uses the default in-memory store rather than Redis.
- **Remaining scope:** Postmortems, Jira/Linear adapters, notifications, billing, and external AI analysis are not yet implemented. Incident hypotheses currently come from deterministic temporal/service correlation and are explicitly labeled as hypotheses.

## Code0-assisted Work

Before submission, replace these placeholders only with genuine, reviewable Code0 tasks:

- `[Code0 task 1: describe a real task and affected files]`
- `[Code0 task 2: describe a real task and the verification performed]`
- `[Code0 task 3: describe a real task and the human review or correction]`

## AI-Assisted Development & Independent Verification

This project was built iteratively with AI coding assistance (Antigravity) under strict human-authored architectural rules in [AGENTS.md](AGENTS.md) and [GEMINI.md](GEMINI.md).

**Representative AI-assisted activities and how each was independently verified:**

1. **Monorepo & Module Boundary Enforcement:** AI scaffolded the pnpm workspace, strict `tsconfig.base.json`, and ESLint boundary rules (`no-restricted-imports`). _Verification:_ Executed `pnpm lint`, `pnpm typecheck`, and `packages/shared/src/__tests__/boundaries.test.ts` (DAG cycle check) to confirm zero boundary violations.
2. **Cookie-Based Auth, Rotation & RBAC:** AI implemented Argon2id hashing, `jose` JWTs, rotating `HttpOnly` refresh cookies, reuse detection, CSRF checks, and organization-scoped RBAC. _Verification:_ Executed Supertest integration suites (`apps/api/tests/auth.test.ts` and `apps/api/tests/rbac-tenancy.test.ts`) against live MongoDB (`8.2.2`), verifying `401`/`403`/`409` responses, token family revocation, and hash redaction.
3. **Event Normalization, Idempotency & Retry/DLQ Pipeline:** AI implemented `parsers.ts`, `normalizer.ts`, `MongoEventRepository`, `LocalInProcessEventPublisher`, and `GcpPubSubEventPublisher`. _Verification:_ Executed `apps/api/tests/events-normalizer.test.ts` and `apps/api/tests/events-api.test.ts`, plus a live HTTP smoke test against MongoDB verifying registration, org creation, synthetic seeding, filtering, detail lookup, and `POST /api/v1/events`.
4. **React Event Explorer & Auth Shell:** AI built `ApiClient` (in-memory access tokens only), `AuthContext`, `ProtectedRoute`, `AppShell`, and `EventsPage`. _Verification:_ Executed Vitest + Testing Library suites (`apps/web/src/__tests__/app.test.tsx`, `apps/web/src/__tests__/events.test.tsx`) verifying route protection, `localStorage`/`sessionStorage` token absence, table rendering, error states, and the detail drawer, plus `pnpm build` (Vite production bundle).
