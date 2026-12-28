# ADR 0004: Shared API Response Envelope and Error Contract

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Without a single contract for success payloads, errors, and request correlation IDs, every endpoint drifts into ad hoc JSON shapes, weakening frontend type safety and complicating incident debugging.

## Decision

Define canonical Zod schemas, TypeScript types, and helper functions in `@signalbridge/shared`:

- **Success:** `{ success: true, data: T, meta?: { requestId?, pagination? } }`
- **Error:** `{ success: false, error: { code, message, details? }, meta: { requestId } }`
- **Error class:** `AppError` carrying a canonical `ERROR_CODES` value, mapped HTTP status, and `isOperational` flag.
- **Correlation:** `requestIdMiddleware` attaches and echoes `x-request-id` on every response.
- **Safety:** `createErrorHandler` converts `AppError`, `ZodError`, and malformed JSON errors to the standard envelope and redacts unexpected error messages when `NODE_ENV=production`.

## Consequences

- **Positive:** Predictable API behavior, runtime-validated frontend client parsing, and easier log/request correlation.
- **Negative:** Slightly more boilerplate per response, offset by shared builder helpers.
