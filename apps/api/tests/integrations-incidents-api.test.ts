import { createHmac } from 'node:crypto';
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
import { IntegrationsService } from '../src/modules/integrations/index.js';
import {
  TEST_AUTH_CONFIG,
  clearTestCollections,
  connectTestDatabase,
  disconnectTestDatabase,
} from './helpers/test-db.js';

const ORIGIN = 'http://localhost:5173';
const ENCRYPTION_KEY = 'test-only-integration-master-key-32chars';

async function registerAndCreateOrg(app: ReturnType<typeof createApp>) {
  const registration = await request(app)
    .post('/api/v1/auth/register')
    .send({
      name: 'Integration Owner',
      email: `integration-${Date.now()}@example.com`,
      password: 'StrongIntegrationPass123!',
    });
  const token = registration.body.data.accessToken as string;
  const organization = await request(app)
    .post('/api/v1/organizations')
    .set('Authorization', `Bearer ${token}`)
    .send({ name: 'Integration Test Org' });
  return { token, orgId: organization.body.data.organization.id as string };
}

describe('integration ingestion and incident API MVP', () => {
  beforeAll(async () => {
    await connectTestDatabase('integrations_incidents');
  });
  afterAll(async () => {
    await disconnectTestDatabase();
  });
  beforeEach(async () => {
    await clearTestCollections();
  });

  it('authenticates API keys, validates webhook signatures, and correlates webhook events', async () => {
    const eventsService = new EventIngestionService({
      publisher: new LocalInProcessEventPublisher({
        processor: new CorrelationEventProcessor(
          new IncidentCorrelationService(new MongoEventRepository()),
        ),
      }),
    });
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: [ORIGIN],
      authConfig: TEST_AUTH_CONFIG,
      eventsService,
      integrationsConfig: { encryptionMasterKey: ENCRYPTION_KEY },
    });
    const owner = await registerAndCreateOrg(app);

    const overview = await request(app)
      .get('/api/v1/integrations')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(overview.status).toBe(200);
    expect(overview.body.data.github.connected).toBe(false);

    const rotated = await request(app)
      .post('/api/v1/integrations/webhook/rotate')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(rotated.status).toBe(200);
    const webhookSecret = rotated.body.data.plaintextSecret as string;
    const endpointPath = rotated.body.data.webhook.endpointPath as string;

    const apiKey = await request(app)
      .post('/api/v1/integrations/api-keys')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .send({ name: 'Collector', scopes: ['events:ingest'] });
    expect(apiKey.status).toBe(201);
    const integrationService = new IntegrationsService({ encryptionMasterKey: ENCRYPTION_KEY });
    await expect(
      integrationService.verifyApiKey(apiKey.body.data.plaintextKey as string, 'events:ingest'),
    ).resolves.toMatchObject({ organizationId: owner.orgId });

    const event = {
      projectId: 'payments',
      serviceId: 'checkout',
      type: 'ALERT',
      provider: 'customer-monitor',
      sourceEventId: 'customer-alert-1',
      severity: 'ERROR',
      title: 'Checkout error rate is elevated',
      timestamp: new Date().toISOString(),
      environment: 'production',
    };
    const rawBody = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', webhookSecret)
      .update(`${timestamp}.${rawBody}`, 'utf8')
      .digest('hex');
    const accepted = await request(app)
      .post(endpointPath)
      .set('Content-Type', 'application/json')
      .set('X-SignalBridge-Signature', `t=${timestamp},v1=${signature}`)
      .send(rawBody);
    expect(accepted.status).toBe(202);

    const incidents = await request(app)
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId);
    expect(incidents.status).toBe(200);
    expect(incidents.body.data.incidents).toHaveLength(1);
    expect(incidents.body.data.incidents[0].evidenceCount).toBe(1);

    const rejected = await request(app)
      .post(endpointPath)
      .set('Content-Type', 'application/json')
      .set('X-SignalBridge-Signature', `t=${timestamp},v1=invalid`)
      .send(rawBody);
    expect(rejected.status).toBe(401);

    const apiKeyValue = apiKey.body.data.plaintextKey as string;
    const apiKeyEvent = await request(app)
      .post('/api/v1/ingest/events')
      .set('Authorization', `Bearer ${apiKeyValue}`)
      .send({ ...event, sourceEventId: 'customer-alert-api-key' });
    expect(apiKeyEvent.status).toBe(202);

    await request(app)
      .delete(`/api/v1/integrations/api-keys/${apiKey.body.data.key.id as string}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .set('X-Organization-Id', owner.orgId)
      .expect(200);
    const revokedKeyEvent = await request(app)
      .post('/api/v1/ingest/events')
      .set('Authorization', `Bearer ${apiKeyValue}`)
      .send({ ...event, sourceEventId: 'customer-alert-revoked' });
    expect(revokedKeyEvent.status).toBe(401);
  });
});
