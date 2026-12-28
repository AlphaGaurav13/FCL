# SignalBridge Pre-Deployment QA Report

- **Date:** 2026-12-28
- **Scope:** Phase 1 (Foundation), Phase 2 (Authentication & RBAC + Google OIDC), Phase 3 (Event Ingestion & Normalization + Event Explorer)
- **Environment:** Windows 11, Node.js `v22.13.1`, pnpm `11.9.0`, local MongoDB `8.2.2` (`127.0.0.1:27017`), Docker Compose `v2.40.3-desktop.1`

---

## 1. Features Tested

| Area                           | Capabilities Verified                                                                                                                                                                                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Workspace & Startup**        | `pnpm` workspaces, `@signalbridge/shared` build, `apps/api` startup, `apps/web` Vite dev server & proxy, `apps/worker` process startup, `/health/live`, `/health/ready`, `/api/v1/health`                                                                                                                                                           |
| **Authentication & Sessions**  | Email/password registration, duplicate email `409`, login, invalid credentials `401`, Argon2id hashing, short-lived HS256 JWTs, rotating `HttpOnly` refresh cookies, reuse detection & family revocation, logout, session listing & revocation, password change, forgot/reset password, rate limiting (`429`), CSRF double-submit & `Origin` checks |
| **Google OIDC**                | `GET /api/v1/auth/providers`, `GET /api/v1/auth/google` (`503` when unconfigured), signed `sb_oauth_tx` `state`/`nonce` cookie, ID token issuer/audience/nonce verification, cancellation redirect, safe account linking, email/password login regression                                                                                           |
| **Authorization & Tenancy**    | `OWNER`, `ADMIN`, `MEMBER`, `VIEWER` RBAC matrix, cross-organization isolation (`403`/`404`), last-`OWNER` protection (`409`), audit log access control                                                                                                                                                                                             |
| **MongoDB Persistence**        | Live connection, credential redaction on connection failure, `User` / `Organization` / `Membership` / `Event` persistence across API process restart                                                                                                                                                                                                |
| **Event Ingestion & Explorer** | Single & batch ingestion, two-stage normalization (UTC timestamps, severity/type/env aliases, metadata redaction), partial unique idempotency, retry + `EventDeadLetter`, `GcpPubSubEventPublisher` interface, filtering, pagination, stats, React `EventsPage` & detail drawer                                                                     |

---

## 2. Test Cases & Results

### Automated Workspace Verification

| Command             | Exit Code | Result                                                                    |
| ------------------- | --------- | ------------------------------------------------------------------------- |
| `pnpm format:check` | `0`       | Passed (Prettier style verified across all files)                         |
| `pnpm lint`         | `0`       | Passed (0 errors, 0 warnings; includes workspace & module boundary rules) |
| `pnpm typecheck`    | `0`       | Passed (`packages/shared`, `apps/api`, `apps/worker`, `apps/web`)         |
| `pnpm test`         | `0`       | **65/65 tests passed** (`shared`: 15, `api`: 37, `worker`: 2, `web`: 11)  |
| `pnpm build`        | `0`       | Passed (`shared`, `api`, `worker` via `tsc`; `web` via `vite build`)      |

### Live Runtime & Persistence Verification

1. **Worker boundary (`node apps/worker/dist/index.js`):** Started cleanly and stayed alive (`WORKER_ALIVE=True`).
2. **Live E2E HTTP flow through Vite proxy (`http://localhost:5173/api/v1/*` → `http://127.0.0.1:4000`):**
   - `/health/ready` returned `status: "ok"`, `mongodb: "connected"`.
   - `/api/v1/health` returned 12 registered domain modules.
   - Registered `qa-e2e@example.com`, created organization `QA Tenant`, ingested synthetic event (`evt_...`, `duplicate: false`), re-ingested same payload (`duplicate: true`), filtered `/events?type=ALERT&severity=CRITICAL&environment=production` (`1` match).
3. **Restart Persistence Test:** Stopped API daemon, restarted API daemon against the same MongoDB database (`signalbridge_qa`), logged in as `qa-e2e@example.com`, and confirmed `QA Tenant` and event `evt_...` remained persisted. Dropped `signalbridge_qa` after verification.

---

## 3. Bugs Discovered & Fixed

| Severity | Issue                                                                                                                                                                                | Fix Applied                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| **P1**   | During Phase 2/3 integration, `apps/web/src/__tests__/app.test.tsx` failed to click the submit button after adding **Sign in with Google** because `/sign in/i` matched two buttons. | Updated selector to `/^sign in$/i` in `apps/web/src/__tests__/app.test.tsx`. |
| **P2**   | `apps/api/tests/auth.test.ts` had a strict TS nullability error on `storedUser?.passwordHash.startsWith(...)` after making `passwordHash` optional for Google OIDC users.            | Changed to optional chaining `storedUser?.passwordHash?.startsWith(...)`.    |
| **P2**   | `apps/api/tests/google-oauth.test.ts` triggered 2 `@typescript-eslint/non-nullable-type-assertion-style` errors.                                                                     | Replaced `as string` assertions with nullish coalescing (`?? ''`).           |

No open **P0** or **P1** defects remain in the codebase.

---

## 4. Failed, Skipped, or Blocked Checks

- **Live Chrome DevTools Browser Walkthrough (Blocked by Host Environment):** The `browser` subagent could not attach to Chrome (`ENOENT` on `C:\Users\shikh\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` because Chrome remote debugging was not enabled). Frontend UI, routing, auth flows, Event Explorer table, Incidents page, error states, and detail drawer were verified via Vitest + React Testing Library (`11/11` web tests) and live Vite proxy HTTP checks instead.
- **Docker Compose Daemon:** Docker Desktop engine pipe (`dockerDesktopLinuxEngine`) was not running during QA; `docker compose config --quiet` passed earlier, and live MongoDB `8.2.2` on `127.0.0.1:27017` was used for all database and integration tests.

---

## 5. Screenshots

No screenshot image binaries were captured because the Chrome DevTools browser connection was unavailable on the host.

---

## 6. Unverified External Integrations

- **Live Google Cloud OAuth Consent Screen:** `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are intentionally unset in `.env.example`. The OIDC flow, `state`/`nonce` validation, ID token verification, cancellation handling, and account linking were verified using mocked `OAuth2Client` / `GoogleOAuthProvider` in `apps/api/tests/google-oauth.test.ts`.
- **GCP Pub/Sub Live Publishing:** `GcpPubSubEventPublisher` is verified behind a mocked `PubSubTransport` interface without live GCP credentials.
- **Password Reset Email Delivery:** `POST /api/v1/auth/forgot-password` is decoupled via `onPasswordResetToken` with no live SMTP provider configured.

---

## 7. Known Limitations

- `express-rate-limit` uses the default in-memory store (use a Redis store for multi-replica production deployments).
- `LocalInProcessEventPublisher` executes retries in-process during the API lifecycle until dedicated worker queue consumers are wired in later phases.
- Redis (`127.0.0.1:6379`) was not running locally; `/health/ready` honestly reports `redis: "not_initialized"` because Redis queue clients are introduced in later phases.
- Local `main` branch has no commits yet (`origin/main` has initial commit `487a7ec`).

---

## 8. Local Startup Instructions

1. `pnpm install`
2. Copy `.env.example` to `.env` and set a 32+ character `JWT_ACCESS_SECRET`.
3. Ensure MongoDB is running on `127.0.0.1:27017` (via `pnpm infra:up` or local MongoDB).
4. `pnpm --filter @signalbridge/shared build && pnpm dev`
5. Register at `http://localhost:5173/register`, create an organization at `/settings/organization`, optionally run `pnpm --filter @signalbridge/api seed:events`, and open `/events`.

---

## 9. Overall MVP Readiness Assessment

**Ready for GitHub Submission (with documented external-integration notes).**

All 56 automated tests, formatting, ESLint, strict TypeScript checks, production builds, and live MongoDB persistence/restart checks pass with zero P0/P1 defects. Remaining items (enabling Chrome remote debugging for interactive browser screenshots, supplying real Google OAuth credentials in `.env` when testing live Google login, and committing/reconciling git `main`) are operational/configuration steps rather than code defects.
