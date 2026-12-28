import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  CorrelationEventProcessor,
  IncidentCorrelationService,
} from '../src/modules/incidents/index.js';
import {
  EventIngestionService,
  LocalInProcessEventPublisher,
  MongoEventRepository,
} from '../src/modules/events/index.js';
import {
  TEST_AUTH_CONFIG,
  clearTestCollections,
  connectTestDatabase,
  disconnectTestDatabase,
} from './helpers/test-db.js';

const ORIGIN = 'http://localhost:5173';

function createEventsService(): EventIngestionService {
  return new EventIngestionService({
    publisher: new LocalInProcessEventPublisher({
      processor: new CorrelationEventProcessor(
        new IncidentCorrelationService(new MongoEventRepository()),
      ),
    }),
  });
}

async function createOwner(app: ReturnType<typeof createApp>, suffix: string) {
  const registration = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: `Correlation Owner ${suffix}`,
      email: `correlation-${suffix}-${Date.now()}@example.com`,
      password: 'StrongCorrelationPass123!',
    });
  const token = registration.body.data.accessToken as string;
  const organization = await request(app)
    .post('/api/v1/organizations')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: `Correlation Org ${suffix}` });
  return { token, orgId: organization.body.data.organization.id as string };
}

function eventPayload(input: {
  sourceEventId: string;
  title: string;
  type?: string;
  severity?: string;
  timestamp?: string;
  idempotencyKey?: string;
  traceId?: string;
  deploymentId?: string;
  incidentHintId?: string;
}) {
  return {
    projectId: 'payments',
    serviceId: 'checkout',
    type: input.type ?? 'alert',
    provider: 'test-monitor',
    sourceEventId: input.sourceEventId,
    severity: input.severity ?? 'error',
    title: input.title,
    timestamp: input.timestamp ?? new Date().toISOString(),
    environment: 'production',
    ...(input.idempotencyKey !== undefined ? { idempotencyKey: input.idempotencyKey } : {}),
    ...(input.traceId !== undefined ||
    input.deploymentId !== undefined ||
    input.incidentHintId !== undefined
      ? {
          correlationIds: {
            ...(input.traceId !== undefined ? { traceId: input.traceId } : {}),
            ...(input.deploymentId !== undefined ? { deploymentId: input.deploymentId } : {}),
            ...(input.incidentHintId !== undefined ? { incidentHintId: input.incidentHintId } : {}),
          },
        }
      : {}),
  };
}

async function ingest(
  app: ReturnType<typeof createApp>,
  owner: { token: string; orgId: string },
  payload: ReturnType<typeof eventPayload>,
) {
  return request(app)
    .post('/api/v1/events')
    .set('Authorization', `Bearer ${owner.token}`)
    .set('X-Organization-Id', owner.orgId)
    .send(payload);
}

describe('incident correlation verification', () => {
  beforeAll(async () => {
    await connectTestDatabase('correlation_verification');
  });
  afterAll(async () => {
    await disconnectTestDatabase();
  });
  beforeEach(async () => {
    await clearTestCollections();
  });

  it('correlates deployments, trace IDs, hints, escalations, deduplicates evidence, and does not reopen resolved incidents', async () => {
    const eventsService = createEventsService();
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      authConfig: TEST_AUTH_CONFIG,
      eventsService,
    });
    const owner = await createOwner(app, 'lifecycle');
    const now = Date.now();

    const deployment = await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'deployment-1',
        title: 'Checkout deployment completed',
        type: 'deploy',
        severity: 'info',
        timestamp: new Date(now - 60_000).toISOString(),
        deploymentId: 'deploy-1',
      }),
    );
    expect(deployment.status).toBe(201);

    const first = await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'signal-1',
        title: 'Checkout timeout for order 100',
        traceId: 'trace-1',
        timestamp: new Date(now - 30_000).toISOString(),
      }),
    );
    expect(first.status).toBe(201);

    const second = await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'signal-2',
        title: 'Cache failure for request 200',
        severity: 'critical',
        traceId: 'trace-1',
        timestamp: new Date(now - 10_000).toISOString(),
      }),
    );
    expect(second.status).toBe(201);

    const list = await request(app)
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(list.status).toBe(200);
    expect(list.body.data.incidents).toHaveLength(1);
    expect(list.body.data.incidents[0].severity).toBe('CRITICAL');
    expect(list.body.data.incidents[0].evidenceCount).toBe(3);
    const incidentId = list.body.data.incidents[0].incidentId as string;

    const detail = await request(app)
      .get(`/api/v1/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(detail.status).toBe(200);
    const detailEvidence = detail.body.data.evidence as unknown as {
      eventId: string;
      matchReason: string;
    }[];
    expect(detailEvidence.map((item) => item.matchReason)).toEqual(
      expect.arrayContaining(['fingerprint', 'trace_id', 'deployment_context']),
    );
    for (const evidence of detailEvidence) {
      await request(app)
        .get(`/api/v1/events/${evidence.eventId}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .set('X-Organization-Id', owner.orgId)
        .expect(200);
    }

    const hinted = await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'signal-hint',
        title: 'Unrelated title but explicit incident hint',
        incidentHintId: incidentId,
      }),
    );
    expect(hinted.status).toBe(201);
    const duplicate = await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'signal-hint',
        title: 'Unrelated title but explicit incident hint',
        incidentHintId: incidentId,
      }),
    );
    expect(duplicate.status).toBe(200);

    const afterHint = await request(app)
      .get(`/api/v1/incidents/${incidentId}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(afterHint.body.data.incident.evidenceCount).toBe(4);
    const afterHintEvidence = afterHint.body.data.evidence as unknown as {
      matchReason: string;
    }[];
    expect(afterHintEvidence.some((item) => item.matchReason === 'incident_hint')).toBe(true);

    await request(app)
      .patch(`/api/v1/incidents/${incidentId}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .send({ status: 'RESOLVED' })
      .expect(200);
    await ingest(
      app,
      owner,
      eventPayload({
        sourceEventId: 'signal-after-resolve',
        title: 'Checkout timeout for order 999',
      }),
    );
    const afterResolve = await request(app)
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(afterResolve.body.data.incidents).toHaveLength(2);
    const afterResolveIncidents = afterResolve.body.data.incidents as unknown as {
      incidentId: string;
      status: string;
    }[];
    expect(
      afterResolveIncidents.some(
        (item) => item.incidentId === incidentId && item.status === 'RESOLVED',
      ),
    ).toBe(true);
  });

  it('keeps concurrent incidents tenant-isolated and exposes only authorized incident evidence', async () => {
    const eventsService = createEventsService();
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      authConfig: TEST_AUTH_CONFIG,
      eventsService,
    });
    const orgA = await createOwner(app, 'a');
    const orgB = await createOwner(app, 'b');
    const context = (organizationId: string, requestId: string) => ({ organizationId, requestId });

    await Promise.all([
      eventsService.ingest(
        eventPayload({ sourceEventId: 'parallel-1', title: 'Same outage' }),
        context(orgA.orgId, 'parallel-1'),
      ),
      eventsService.ingest(
        eventPayload({ sourceEventId: 'parallel-2', title: 'Same outage' }),
        context(orgA.orgId, 'parallel-2'),
      ),
    ]);
    await eventsService.ingest(
      eventPayload({ sourceEventId: 'org-b', title: 'Same outage' }),
      context(orgB.orgId, 'org-b'),
    );

    const now = Date.now();
    await Promise.all(
      [-10000, 0, 10000].map((offset) =>
        eventsService.ingest(
          eventPayload({
            sourceEventId: `extra-${offset}`,
            title: 'Same outage',
            severity: offset === 0 ? 'critical' : 'error',
            timestamp: new Date(now + offset).toISOString(),
          }),
          context(orgA.orgId, `extra-${offset}`),
        ),
      ),
    );
    const incidentsA = await request(app)
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${orgA.token}`)
      .set('X-Organization-Id', orgA.orgId);
    const incidentsB = await request(app)
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${orgB.token}`)
      .set('X-Organization-Id', orgB.orgId);
    expect(incidentsA.body.data.incidents).toHaveLength(1);
    expect(incidentsA.body.data.incidents[0]).toMatchObject({
      evidenceCount: 5,
      severity: 'CRITICAL',
      windowStartAt: new Date(now - 10000).toISOString(),
      windowEndAt: new Date(now + 10000).toISOString(),
    });
    expect(incidentsB.body.data.incidents).toHaveLength(1);

    await request(app)
      .get(`/api/v1/incidents/${incidentsA.body.data.incidents[0].incidentId as string}`)
      .set('Authorization', `Bearer ${orgB.token}`)
      .set('X-Organization-Id', orgB.orgId)
      .expect(404);
  });
});
