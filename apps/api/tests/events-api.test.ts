import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { buildSyntheticDemoEvents } from '../src/modules/events/fixtures.js';
import {
  TEST_AUTH_CONFIG,
  clearTestCollections,
  connectTestDatabase,
  disconnectTestDatabase,
} from './helpers/test-db.js';

const ORIGIN = 'http://localhost:5173';

async function registerAndCreateOrg(
  app: ReturnType<typeof createApp>,
  name: string,
  email: string,
  orgName: string,
) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    password: 'StrongEventTestPass123!',
  });
  const token = reg.body.data.accessToken as string;

  const orgRes = await request(app)
    .post('/api/v1/organizations')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: orgName });

  return {
    token,
    email,
    orgId: orgRes.body.data.organization.id as string,
  };
}

describe('Event ingestion, querying, stats, RBAC & tenant isolation', () => {
  const app = createApp({
    nodeEnv: 'test',
    corsOrigins: [ORIGIN],
    authConfig: TEST_AUTH_CONFIG,
    eventsRateLimitConfig: { rateLimitMax: 200, rateLimitWindowMs: 60_000 },
  });

  beforeAll(async () => {
    await connectTestDatabase('events');
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await clearTestCollections();
  });

  it('ingests events idempotently, normalizes fields, and prevents duplicate storage', async () => {
    const owner = await registerAndCreateOrg(app, 'Owner One', 'ev-owner@example.com', 'Acme Ops');

    const payload = {
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'deploy',
      provider: 'github-actions',
      sourceEventId: 'gh-run-101',
      severity: 'warn',
      title: 'Deployed checkout-api v1.2.3',
      timestamp: '2026-12-27T10:00:00Z',
      environment: 'prod',
      metadata: { apiKey: 'must-redact', version: '1.2.3' },
    };

    const first = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.data.duplicate).toBe(false);
    expect(first.body.data.event.type).toBe('DEPLOYMENT');
    expect(first.body.data.event.severity).toBe('WARNING');
    expect(first.body.data.event.environment).toBe('production');
    expect(first.body.data.event.metadata.apiKey).toBe('[REDACTED]');

    const duplicate = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .send(payload);

    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.duplicate).toBe(true);
    expect(duplicate.body.data.event.eventId).toBe(first.body.data.event.eventId);
  });

  it('supports batch ingestion with partial rejection, filtering, pagination, and stats', async () => {
    const owner = await registerAndCreateOrg(app, 'Batch Owner', 'batch@example.com', 'Batch Org');
    const fixtures = buildSyntheticDemoEvents();

    const batchRes = await request(app)
      .post('/api/v1/events/batch')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .send({
        events: [
          ...fixtures,
          {
            projectId: 'bad-proj',
            type: 'NOT_A_REAL_TYPE',
            provider: 'synthetic-test',
            title: 'Invalid item',
            timestamp: '2026-12-27T10:00:00Z',
          },
        ],
      });

    expect(batchRes.status).toBe(202);
    expect(batchRes.body.data.accepted).toBe(fixtures.length);
    expect(batchRes.body.data.rejected).toBe(1);

    const listAlerts = await request(app)
      .get('/api/v1/events?type=ALERT&severity=CRITICAL&environment=production&page=1&pageSize=10')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);

    expect(listAlerts.status).toBe(200);
    expect(listAlerts.body.data.events).toHaveLength(1);
    expect(listAlerts.body.meta.pagination.totalItems).toBe(1);

    const statsRes = await request(app)
      .get('/api/v1/events/stats')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);

    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.total).toBe(fixtures.length);
    expect(statsRes.body.data.syntheticCount).toBe(fixtures.length);
    expect(statsRes.body.data.byType.ALERT).toBe(1);
    expect(statsRes.body.data.byType.DEPLOYMENT).toBe(1);
  });

  it('enforces tenant isolation, VIEWER read-only RBAC, and conflicting org rejection', async () => {
    const orgAOwner = await registerAndCreateOrg(app, 'Org A Owner', 'orga@example.com', 'Org A');
    const orgBOwner = await registerAndCreateOrg(app, 'Org B Owner', 'orgb@example.com', 'Org B');

    const viewerReg = await request(app).post('/api/v1/auth/register').send({
      name: 'Viewer User',
      email: 'ev-viewer@example.com',
      password: 'StrongEventTestPass123!',
    });
    const viewerToken = viewerReg.body.data.accessToken as string;

    await request(app)
      .post(`/api/v1/organizations/${orgAOwner.orgId}/members`)
      .set('Authorization', `Bearer ${orgAOwner.token}`)
      .send({ email: 'ev-viewer@example.com', role: 'VIEWER' });

    const created = await request(app)
      .post('/api/v1/events')
      .set('Authorization', `Bearer ${orgAOwner.token}`)
      .set('X-Organization-Id', orgAOwner.orgId)
      .send({
        projectId: 'core',
        type: 'LOG',
        provider: 'app',
        title: 'Private Org A log',
        timestamp: '2026-12-27T11:00:00Z',
      });
    const eventId = created.body.data.event.eventId as string;

    // Org B cannot read Org A's event by ID or list.
    expect(
      (
        await request(app)
          .get(`/api/v1/events/${eventId}`)
          .set('Authorization', `Bearer ${orgBOwner.token}`)
          .set('X-Organization-Id', orgBOwner.orgId)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get('/api/v1/events')
          .set('Authorization', `Bearer ${orgBOwner.token}`)
          .set('X-Organization-Id', orgAOwner.orgId)
      ).status,
    ).toBe(403);

    // Conflicting header and body organizationId must fail with 400.
    expect(
      (
        await request(app)
          .post('/api/v1/events')
          .set('Authorization', `Bearer ${orgAOwner.token}`)
          .set('X-Organization-Id', orgAOwner.orgId)
          .send({
            organizationId: orgBOwner.orgId,
            projectId: 'core',
            type: 'LOG',
            provider: 'app',
            title: 'Conflict test',
            timestamp: '2026-12-27T11:00:00Z',
          })
      ).status,
    ).toBe(400);

    // VIEWER can read events in Org A, but CANNOT ingest events.
    expect(
      (
        await request(app)
          .get('/api/v1/events')
          .set('Authorization', `Bearer ${viewerToken}`)
          .set('X-Organization-Id', orgAOwner.orgId)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/events')
          .set('Authorization', `Bearer ${viewerToken}`)
          .set('X-Organization-Id', orgAOwner.orgId)
          .send({
            projectId: 'core',
            type: 'LOG',
            provider: 'app',
            title: 'Should be blocked',
            timestamp: '2026-12-27T11:00:00Z',
          })
      ).status,
    ).toBe(403);
  });
});
