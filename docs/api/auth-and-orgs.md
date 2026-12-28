# API Reference — Authentication & Organizations (Phase 2)

All responses follow the standard SignalBridge envelope from `@signalbridge/shared`:

- **Success:** `{ success: true, data: T, meta?: { requestId, pagination? } }`
- **Error:** `{ success: false, error: { code, message, details? }, meta: { requestId } }`

## Authentication (`/api/v1/auth`)

| Method   | Path                   | Auth                           | Description                                                                                                           |
| -------- | ---------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/providers`           | Public                         | Returns `{ googleEnabled: boolean }`                                                                                  |
| `GET`    | `/google`              | Public (strict limit)          | Starts Google OIDC flow with signed `state`/`nonce` cookie (`503` if unconfigured)                                    |
| `GET`    | `/google/callback`     | Public (strict limit)          | Validates OIDC callback, links/creates user, sets session cookies, redirects to `/auth/callback`                      |
| `GET`    | `/csrf`                | Public                         | Sets and returns the double-submit `sb_csrf_token`                                                                    |
| `POST`   | `/register`            | Public (strict limit)          | Creates `User` (Argon2id), starts session, sets cookies, returns `{ user, accessToken, accessTokenExpiresInSeconds }` |
| `POST`   | `/login`               | Public (strict limit)          | Verifies credentials, starts session, sets cookies, returns `{ user, accessToken, accessTokenExpiresInSeconds }`      |
| `POST`   | `/refresh`             | Refresh cookie + CSRF + Origin | Atomically rotates refresh token, detects reuse, returns new access token                                             |
| `POST`   | `/logout`              | Refresh cookie + CSRF + Origin | Revokes current session and clears cookies                                                                            |
| `POST`   | `/forgot-password`     | Public (strict limit)          | Neutral `200` response; creates hashed single-use reset token if account exists                                       |
| `POST`   | `/reset-password`      | Public (strict limit)          | Validates reset token, updates password hash, revokes all active sessions                                             |
| `POST`   | `/change-password`     | Bearer JWT                     | Verifies current password, updates hash, revokes all other sessions                                                   |
| `GET`    | `/me`                  | Bearer JWT                     | Returns `{ user, sessionId, organizations }`                                                                          |
| `GET`    | `/sessions`            | Bearer JWT                     | Lists active sessions for the current user (no hashes)                                                                |
| `DELETE` | `/sessions/:sessionId` | Bearer JWT                     | Revokes a specific session owned by the current user                                                                  |

## Organizations, Members & Audit Logs (`/api/v1/organizations`)

All endpoints require Bearer JWT authentication (`Authorization: Bearer <accessToken>`). Organization-scoped endpoints additionally enforce membership and role permissions via `requireOrgPermission`.

| Method   | Path                      | Permission            | Description                                                 |
| -------- | ------------------------- | --------------------- | ----------------------------------------------------------- |
| `GET`    | `/`                       | Authenticated         | Lists organizations where the caller is a member            |
| `POST`   | `/`                       | Authenticated         | Creates an organization and assigns the caller as `OWNER`   |
| `GET`    | `/:orgId`                 | `org:read`            | Fetches organization details and caller role                |
| `PATCH`  | `/:orgId`                 | `org:update`          | Updates organization name and/or description                |
| `DELETE` | `/:orgId`                 | `org:delete`          | Soft-deactivates organization (`OWNER` only)                |
| `GET`    | `/:orgId/members`         | `members:read`        | Lists members with public user profile fields               |
| `POST`   | `/:orgId/members`         | `members:invite`      | Adds an existing active user by email with specified role   |
| `PATCH`  | `/:orgId/members/:userId` | `members:update_role` | Updates a member's role (protects `OWNER` and last `OWNER`) |
| `DELETE` | `/:orgId/members/:userId` | `members:remove`      | Removes a member (protects `OWNER` and last `OWNER`)        |
| `GET`    | `/:orgId/audit-logs`      | `audit:read`          | Paginated append-only audit log (`page`, `pageSize`)        |
