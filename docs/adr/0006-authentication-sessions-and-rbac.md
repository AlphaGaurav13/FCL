# ADR 0006: Authentication, Rotating Cookie Sessions, and RBAC

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Phase 2 introduces user accounts, multi-organization tenancy, and security-sensitive mutations across the API and React SPA. We need strong resistance against credential theft, token replay, CSRF, account enumeration, and cross-tenant data leakage without introducing external paid identity providers or violating the modular monolith DAG.

## Decision

1. **Password hashing:** Argon2id (`@node-rs/argon2`, OWASP-aligned parameters).
2. **Dual-token session architecture:**
   - Short-lived HS256 JWT access tokens (`jose`, 15 min default) stored strictly in memory on the web client.
   - Opaque CSPRNG refresh tokens stored as SHA-256 hashes in MongoDB `Session` documents and delivered via `HttpOnly`, `SameSite`, `Secure` (production) cookies scoped to `/api/v1/auth`.
   - Atomic refresh-token rotation with `tokenFamily`-wide revocation on reuse detection.
   - Active session check on every authenticated request for immediate revocation on logout, password change, or password reset.
3. **CSRF & origin defense:** Double-submit cookie (`sb_csrf_token` + `X-CSRF-Token` with constant-time comparison) plus `Origin` validation on cookie-authenticated endpoints.
4. **Module DAG preservation:** `auth` depends strictly on `users` and `audit`; `organizations` depends on `audit`; `memberships` depends on `users`, `organizations`, and `audit`. Route composition (`apps/api/src/routes/index.ts`) injects `listUserOrganizations` into `/auth/me`.
5. **No fake email delivery:** Password reset token generation is decoupled through `onPasswordResetToken` until a real email provider is configured in a later phase.

## Consequences

- **Positive:** Immediate session revocation, strong XSS/CSRF defense, clean separation of duties, and zero third-party lock-in.
- **Negative:** One indexed MongoDB lookup per authenticated request for session liveness (acceptable and easily cached in Redis later if throughput requires). Email reset delivery requires configuring an adapter before production launch.
