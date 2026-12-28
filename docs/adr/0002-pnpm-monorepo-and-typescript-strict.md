# ADR 0002: pnpm Monorepo and Strict TypeScript

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The frontend (`apps/web`), API (`apps/api`), background worker (`apps/worker`), and shared contracts (`packages/shared`) must evolve in lockstep with minimal contract drift and deterministic dependency installation.

## Decision

Use a **pnpm workspace monorepo** (`apps/*`, `packages/*`) with **TypeScript strict mode** inherited from `tsconfig.base.json`, including:

- `strict: true`
- `noUncheckedIndexedAccess: true`
- `exactOptionalPropertyTypes: true`
- `verbatimModuleSyntax: true`
- `noImplicitOverride: true`
- `noUnusedLocals: true` and `noUnusedParameters: true`

Shared code in `packages/shared` compiles to ESM JavaScript + `.d.ts` declarations for seamless consumption by Node.js, Vitest, and Vite.

## Consequences

- **Positive:** Atomic cross-stack changes, strict phantom-dependency isolation via pnpm, fast installs, and high compile-time safety against null/undefined and contract mismatches.
- **Negative:** Stricter compiler flags require explicit typing of optional properties and indexed lookups; `packages/shared` must be built before dependent packages type-check or run.
