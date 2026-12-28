# GEMINI.md — SignalBridge Workspace Instructions

Follow [AGENTS.md](./AGENTS.md) as the single source of truth for architectural boundaries, security rules, and verification requirements.

## Quick Reference

- **Package manager:** `pnpm` (workspaces in `apps/*` and `packages/*`)
- **Node version:** Node.js 20+ LTS
- **TypeScript:** Strict mode (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`)
- **Key directories:**
  - `apps/api` — Express + Mongoose modular monolith API
  - `apps/web` — React + Vite + Tailwind CSS + shadcn/ui web client
  - `apps/worker` — Background worker entry point (boundary established in Phase 1)
  - `packages/shared` — Shared Zod schemas, API envelopes, error types, env helpers, module boundary catalog
  - `docs/` — Architecture docs, ADRs, implementation roadmap, and progress log
- **Local infrastructure:** `docker compose up -d` starts MongoDB 7.0 and Redis 7.4 bound to `127.0.0.1`.
- **Current status:** See `docs/progress/implementation-status.md`. Do not start a subsequent phase unless explicitly requested.
