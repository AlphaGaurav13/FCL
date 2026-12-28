/**
 * Canonical domain module names for the SignalBridge modular monolith.
 * Cross-module dependencies must strictly follow the `dependsOn` allow-list
 * and form a directed acyclic graph (DAG).
 */
export const MODULE_NAMES = [
  'auth',
  'users',
  'organizations',
  'memberships',
  'projects',
  'services',
  'events',
  'incidents',
  'integrations',
  'notifications',
  'audit',
  'billing',
] as const;

export type ModuleName = (typeof MODULE_NAMES)[number];

export type ModuleStatus = 'planned' | 'active';

export interface ModuleDefinition {
  readonly name: ModuleName;
  readonly description: string;
  readonly status: ModuleStatus;
  readonly dependsOn: readonly ModuleName[];
}

export const MODULE_DEFINITIONS: readonly ModuleDefinition[] = [
  {
    name: 'users',
    description: 'User identities and profile metadata.',
    status: 'active',
    dependsOn: [],
  },
  {
    name: 'auth',
    description: 'Authentication, sessions, tokens, and credential verification.',
    status: 'active',
    dependsOn: ['users', 'audit'],
  },
  {
    name: 'organizations',
    description: 'Tenant workspaces and organization-level settings.',
    status: 'active',
    dependsOn: ['audit'],
  },
  {
    name: 'memberships',
    description: 'User-to-organization membership records and RBAC roles.',
    status: 'active',
    dependsOn: ['users', 'organizations', 'audit'],
  },
  {
    name: 'projects',
    description: 'Project groupings owned by an organization.',
    status: 'planned',
    dependsOn: ['organizations', 'memberships', 'audit'],
  },
  {
    name: 'services',
    description: 'Software services and dependency topology within projects.',
    status: 'planned',
    dependsOn: ['projects', 'audit'],
  },
  {
    name: 'events',
    description: 'Ingestion and normalization of logs, alerts, metrics, and deployments.',
    status: 'active',
    dependsOn: ['projects', 'services'],
  },
  {
    name: 'incidents',
    description:
      'Incident detection, correlation, timelines, and evidence-backed root-cause hypotheses.',
    status: 'active',
    dependsOn: ['projects', 'services', 'events', 'notifications', 'audit'],
  },
  {
    name: 'integrations',
    description: 'External repository and issue-tracker adapters (GitHub, Jira, Linear).',
    status: 'active',
    dependsOn: ['organizations', 'projects', 'incidents', 'audit'],
  },
  {
    name: 'notifications',
    description: 'Outbound alert and incident update delivery channels.',
    status: 'planned',
    dependsOn: ['organizations', 'users'],
  },
  {
    name: 'audit',
    description: 'Immutable append-only audit log of security and operational actions.',
    status: 'active',
    dependsOn: [],
  },
  {
    name: 'billing',
    description: 'Optional subscription plans, quotas, and billing lifecycle.',
    status: 'planned',
    dependsOn: ['organizations', 'audit'],
  },
] as const;

export const MODULE_MAP: ReadonlyMap<ModuleName, ModuleDefinition> = new Map(
  MODULE_DEFINITIONS.map((definition) => [definition.name, definition]),
);
