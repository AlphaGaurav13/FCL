import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { MODULE_NAMES, createApiSuccessSchema, healthPayloadSchema } from '@signalbridge/shared';
import { createApp } from '../src/app.js';

const healthEnvelopeSchema = createApiSuccessSchema(healthPayloadSchema);

describe('API health endpoints', () => {
  it.each(['/', '/health/live'])('returns 200 and echoes x-request-id for %s', async (path) => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'disconnected',
    });

    const response = await request(app).get(path).set('x-request-id', 'trace-abc');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBe('trace-abc');
    const parsed = healthEnvelopeSchema.safeParse(response.body);
    expect(parsed.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
  });

  it('returns 503 for /health/ready when MongoDB is disconnected', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'disconnected',
    });

    const response = await request(app).get('/health/ready');

    expect(response.status).toBe(503);
    expect(response.body.data.status).toBe('degraded');
    expect(response.body.data.dependencies.mongodb).toBe('disconnected');
    expect(response.body.data.dependencies.redis).toBe('not_initialized');
  });

  it('returns 200 for /health/ready when MongoDB is connected', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'connected',
    });

    const response = await request(app).get('/health/ready');

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('ok');
    expect(response.body.data.dependencies.mongodb).toBe('connected');
  });

  it('exposes registered module boundaries on /api/v1/health', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'connected',
    });

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    const parsed = healthEnvelopeSchema.safeParse(response.body);
    expect(parsed.success).toBe(true);
    expect(response.body.data.modules).toHaveLength(MODULE_NAMES.length);
  });
});
