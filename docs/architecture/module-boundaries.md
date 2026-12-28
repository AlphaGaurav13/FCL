# Domain Module Boundaries

SignalBridge organizes backend capabilities into **12 domain modules** under `apps/api/src/modules/<module-name>/`. Each module exports a boundary manifest (`defineModuleBoundary`); active status indicates that its MVP routes/services are implemented.

## Canonical Module Catalog

| Module          | Responsibility                                                                        | Allowed Dependencies                                       | Status    |
| --------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- | --------- |
| `users`         | User identities and profile metadata                                                  | _(none)_                                                   | `active`  |
| `audit`         | Immutable append-only audit log of security and operational actions                   | _(none)_                                                   | `active`  |
| `auth`          | Authentication, sessions, tokens, and credential verification                         | `users`, `audit`                                           | `active`  |
| `organizations` | Tenant workspaces and organization-level settings                                     | `audit`                                                    | `active`  |
| `memberships`   | User-to-organization membership records and RBAC roles                                | `users`, `organizations`, `audit`                          | `active`  |
| `projects`      | Project groupings owned by an organization                                            | `organizations`, `memberships`, `audit`                    | `planned` |
| `services`      | Software services and dependency topology within projects                             | `projects`, `audit`                                        | `planned` |
| `events`        | Ingestion and normalization of logs, alerts, metrics, and deployments                 | `projects`, `services`                                     | `active`  |
| `notifications` | Outbound alert and incident update delivery channels                                  | `organizations`, `users`                                   | `planned` |
| `incidents`     | Incident detection, correlation, timelines, and evidence-backed root-cause hypotheses | `projects`, `services`, `events`, `notifications`, `audit` | `active`  |
| `integrations`  | External repository and issue-tracker adapters (GitHub, Jira, Linear)                 | `organizations`, `projects`, `incidents`, `audit`          | `active`  |
| `billing`       | Optional subscription plans, quotas, and billing lifecycle                            | `organizations`, `audit`                                   | `planned` |

## Dependency Graph

```mermaid
flowchart TD
  users["users"]
  audit["audit"]
  auth["auth"] --> users
  auth --> audit
  organizations["organizations"] --> audit
  memberships["memberships"] --> users
  memberships["memberships"] --> organizations
  memberships["memberships"] --> audit
  projects["projects"] --> organizations
  projects --> memberships
  projects --> audit
  services["services"] --> projects
  services --> audit
  events["events"] --> projects
  events --> services
  notifications["notifications"] --> organizations
  notifications --> users
  incidents["incidents"] --> projects
  incidents --> services
  incidents --> events
  incidents --> notifications
  incidents --> audit
  integrations["integrations"] --> organizations
  integrations --> projects
  integrations --> incidents
  integrations --> audit
  billing["billing"] --> organizations
  billing --> audit
```

## Enforcement Rules

1. **Single source of truth:** `MODULE_NAMES` and `MODULE_DEFINITIONS` live in `packages/shared/src/modules/boundaries.ts`.
2. **Acyclic graph (DAG):** Verified automatically by `packages/shared/src/__tests__/boundaries.test.ts`.
3. **Public entry points only:** ESLint forbids deep imports such as `../incidents/internal-service` across module boundaries; callers must import from `../incidents/index.js`.
4. **No direct cross-module database writes:** When Phase 2+ implements Mongoose schemas, each module owns its own collections and exposes narrow service methods or domain events for other modules.
