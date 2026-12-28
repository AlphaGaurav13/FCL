# AGENTS.md — SignalBridge Engineering Guidelines

This file defines mandatory repository rules for AI coding agents and human contributors working on **SignalBridge**.

## Product & AI Invariant

SignalBridge is an AI-assisted incident intelligence platform built on the MERN stack (MongoDB, Express, React, Node.js) with TypeScript strict mode.

- **Non-negotiable rule:** AI-generated conclusions must always be presented as **hypotheses backed by cited evidence**, never as guaranteed facts.

## Architecture Rules

1. **Modular monolith first.** Do not split domain modules into separate microservices.
2. **Workspace boundaries:**
   - `packages/shared` must not import from `apps/*`.
   - `apps/web` may only import shared contracts from `@signalbridge/shared` (never from `apps/api` or `apps/worker`).
   - `apps/api` and `apps/worker` must not import from `apps/web`.
3. **API module boundaries:**
   - Domain modules live under `apps/api/src/modules/<module-name>/`.
   - Cross-module imports must go strictly through the target module's public `index.ts` entry point and obey the acyclic dependency allow-list in `packages/shared/src/modules/boundaries.ts`.
4. **Shared contracts:**
   - Use `buildSuccessResponse` / `buildErrorResponse` and `AppError` / `ERROR_CODES` from `@signalbridge/shared` for all API responses and errors.
   - Validate all external inputs (HTTP body/query/params and environment variables) with Zod.

## Security & Hygiene Rules

- Never hardcode secrets, tokens, or credentials.
- Never commit `.env` files; document required variables in `.env.example`.
- Do not leak stack traces or internal errors in production responses.
- Do not implement fake integrations or fabricate operational data.
- Preserve existing working code; inspect before editing.

## Verification

Before reporting completion, run and report actual results for:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Never claim a command passed unless it was actually executed in this environment.
