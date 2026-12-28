# ADR 0001: Modular Monolith Architecture

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

SignalBridge spans multiple related domains (identity, multi-tenancy, service topology, event ingestion, incident investigation, integrations, notifications, audit logging, and optional billing). Early-stage microservices would introduce distributed transaction overhead, operational complexity, duplicated contracts, and slower iteration without proven scaling demand.

## Decision

Build SignalBridge initially as a **modular monolith** with explicit domain boundaries under `apps/api/src/modules/<module-name>/`, paired with a separate `apps/worker` process entry point for future asynchronous workloads that shares the same `@signalbridge/shared` contracts and domain design.

Cross-module dependencies must flow exclusively through each module's public `index.ts` entry point and obey the acyclic dependency allow-list in `packages/shared/src/modules/boundaries.ts`.

## Consequences

- **Positive:** Single deployable API, simple local development, strong compile-time refactoring, clear seam if a domain (e.g., `events`) later requires independent extraction.
- **Negative:** Requires discipline (enforced via ESLint and architecture tests) to prevent tight coupling between module internals.
