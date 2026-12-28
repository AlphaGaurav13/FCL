# Authentication, Authorization & Tenancy Architecture

SignalBridge Phase 2 implements production-minded authentication, session security, role-based access control (RBAC), and multi-tenant organization isolation across the modular monolith.

## Data Models

| Model                | Module          | Key Constraints & Security Properties                                                                                                                  |
| -------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `User`               | `users`         | Unique lowercase `email`; `passwordHash` (`select: false`, stripped in `toJSON`); `passwordChangedAt`, `isActive`                                      |
| `Organization`       | `organizations` | Unique lowercase `slug` matching `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`; soft deactivation (`isActive`)                                                        |
| `Membership`         | `memberships`   | Unique compound index `{ organizationId, userId }`; `role` ∈ `{ OWNER, ADMIN, MEMBER, VIEWER }`; no embedded arrays                                    |
| `Session`            | `auth`          | Unique `refreshTokenHash` (`select: false`, SHA-256); `tokenFamily` UUID; `replacedBySessionId`; TTL index on `expiresAt`; `revokedAt`/`revokedReason` |
| `PasswordResetToken` | `auth`          | Unique `tokenHash` (`select: false`, SHA-256); single-use `usedAt`; TTL index on `expiresAt`                                                           |
| `AuditLog`           | `audit`         | Append-only (`createdAt` only); metadata sanitized to strip sensitive keys (`password`, `token`, `secret`, `hash`, `cookie`, `authorization`)          |

## Credential & Token Lifecycle

1. **Password Hashing:** Argon2id via `@node-rs/argon2` (`memoryCost=19456` KiB, `timeCost=2`, `parallelism=1`). Login runs a dummy Argon2id verification when an email is not found to reduce timing enumeration.
2. **Access Tokens:** Short-lived HS256 JWTs (`jose`, default `900s`) carrying only `{ sub: userId, sid: sessionId, typ: 'access' }`, validated with strict algorithm, issuer, and audience checks. Every `requireAuth` call also verifies the `Session` is active and unrevoked in MongoDB so logout and revocation take effect immediately.
3. **Refresh Tokens:** 32-byte CSPRNG opaque tokens stored exclusively as SHA-256 hashes in MongoDB and delivered via an `HttpOnly`, `SameSite`, `Secure` (production default) cookie scoped to `path: '/api/v1/auth'`.
4. **Rotation & Reuse Detection:** Every `POST /api/v1/auth/refresh` atomically marks the previous session `revokedReason='rotated'` and issues a replacement in the same `tokenFamily`. Presenting an already-rotated token triggers family-wide revocation (`reuse_detected`) and writes an `auth.token_reuse_detected` audit log.
5. **CSRF & Origin Protection:** Double-submit cookie (`sb_csrf_token` + `X-CSRF-Token` compared with `crypto.timingSafeEqual`) plus `Origin` validation against `CORS_ORIGIN` on cookie-authenticated endpoints (`/refresh`, `/logout`).
6. **Rate Limiting:** `express-rate-limit` applies both a general auth limiter and a stricter limiter on `/register`, `/login`, `/forgot-password`, and `/reset-password`.
7. **Password Reset:** `POST /auth/forgot-password` always returns `200` with a neutral message. Raw reset tokens are never exposed in HTTP responses or production logs; delivery is decoupled via the `onPasswordResetToken` hook (no fake SMTP integration). Completing a reset revokes all active sessions for the user.

## Google OpenID Connect (Sign in with Google)

SignalBridge supports **Sign in with Google** via `google-auth-library` (`OAuth2Client`) using OpenID Connect (`openid`, `email`, `profile` scopes only; `access_type: 'online'` so Google access/refresh tokens are never persisted):

1. `GET /api/v1/auth/google` generates CSPRNG `state` and `nonce`, signs them into an `HttpOnly`, `SameSite=Lax` transaction cookie (`sb_oauth_tx`, 10-minute TTL), and redirects to Google.
2. `GET /api/v1/auth/google/callback` verifies the signed `sb_oauth_tx` cookie and `state` using constant-time comparison, handles `error=access_denied` cancellation safely, exchanges the authorization code, and validates the Google ID token's signature, `aud`, `iss` (`accounts.google.com` / `https://accounts.google.com`), `exp`, and `nonce`.
3. Account resolution requires `email_verified === true`, looks up `googleSub` (partial unique index on `User`), safely links an existing unlinked email account without creating duplicates, or creates a new `User` without a local password.
4. On success, SignalBridge creates a standard `Session`, sets `sb_refresh_token` (`HttpOnly`) and `sb_csrf_token` cookies, and redirects to `${WEB_ORIGIN}/auth/callback` (no tokens in the URL).

## RBAC & Tenant Isolation

Permission matrix defined in `packages/shared/src/auth/rbac.ts`:

| Permission            | `OWNER` | `ADMIN` | `MEMBER` | `VIEWER` |
| --------------------- | :-----: | :-----: | :------: | :------: |
| `org:read`            |   Yes   |   Yes   |   Yes    |   Yes    |
| `org:update`          |   Yes   |   Yes   |    No    |    No    |
| `org:delete`          |   Yes   |   No    |    No    |    No    |
| `members:read`        |   Yes   |   Yes   |   Yes    |   Yes    |
| `members:invite`      |   Yes   |  Yes*   |    No    |    No    |
| `members:update_role` |   Yes   |  Yes*   |    No    |    No    |
| `members:remove`      |   Yes   |  Yes*   |    No    |    No    |
| `audit:read`          |   Yes   |   Yes   |    No    |    No    |

\* `ADMIN` cannot assign, modify, or remove `OWNER` memberships. The last `OWNER` of an organization cannot be demoted or removed.

All organization-scoped routes enforce `requireOrgPermission(...)` on the backend. Users belonging to no or other organizations receive `403 FORBIDDEN`.

## Frontend Token Storage

- **Access token:** Stored strictly in JavaScript memory inside `ApiClient`.
- **Refresh token:** Managed strictly by the browser as an `HttpOnly` cookie — never written to `localStorage` or `sessionStorage`.
- **Server state:** Managed with TanStack Query (`@tanstack/react-query`).
