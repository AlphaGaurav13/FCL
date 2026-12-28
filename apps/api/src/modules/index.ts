import { auditModule } from './audit/index.js';
import { authModule } from './auth/index.js';
import { billingModule } from './billing/index.js';
import { eventsModule } from './events/index.js';
import { incidentsModule } from './incidents/index.js';
import { integrationsModule } from './integrations/index.js';
import { membershipsModule } from './memberships/index.js';
import { notificationsModule } from './notifications/index.js';
import { organizationsModule } from './organizations/index.js';
import { projectsModule } from './projects/index.js';
import { servicesModule } from './services/index.js';
import { usersModule } from './users/index.js';
import type { ApiModuleBoundary } from './types.js';

/**
 * Central registry of domain module boundaries in the SignalBridge modular monolith.
 * Modules are registered here when their Phase 2+ routes and services are implemented.
 */
export const REGISTERED_MODULES: readonly ApiModuleBoundary[] = [
  authModule,
  usersModule,
  organizationsModule,
  membershipsModule,
  projectsModule,
  servicesModule,
  eventsModule,
  incidentsModule,
  integrationsModule,
  notificationsModule,
  auditModule,
  billingModule,
];

export type { ApiModuleBoundary } from './types.js';
