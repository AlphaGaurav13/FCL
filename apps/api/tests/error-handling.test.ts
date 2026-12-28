import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiErrorResponseSchema } from '@signalbridge/shared';
import { createApp } from '../src/app.js';
import { createErrorHandler } from '../src/middleware/error-handler.js';
import { requestIdMiddleware } from '../src/middleware/request-id.js';
import { validateRequest } from '../src/middleware/validate.js';

describe('API error handling and validation', () => {
  it('returns standardized 404 envelope for unknown routes', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'connected',
    });

    const response = await request(app).get('/api/v1/does-not-exist');

    expect(response.status).toBe(404);
    expect(apiErrorResponseSchema.safeParse(response.body).success).toBe(true);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(typeof response.headers['x-request-id']).toBe('string');
  });

  it('returns 400 VALIDATION_ERROR for malformed JSON bodies', async () => {
    const app = createApp({
      nodeEnv: 'test',
      corsOrigins: ['http://localhost:5173'],
      getMongoStatus: () => 'connected',
    });

    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{ invalid json');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects invalid input via validateRequest middleware', async () => {
    const app = express();
    app.use(requestIdMiddleware);
    app.use(express.json());
    app.post(
      '/echo',
      validateRequest({ body: z.object({ name: z.string().min(2) }) }),
      (req, res) => {
        res.status(200).json({ success: true, data: req.body });
      },
    );
    app.use(createErrorHandler({ nodeEnv: 'test' }));

    const response = await request(app).post('/echo').send({ name: 'a' });

    expect(response.status).toBe(400);
    expect(apiErrorResponseSchema.safeParse(response.body).success).toBe(true);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('redacts unexpected error messages in production mode', async () => {
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/boom', () => {
      throw new Error('sensitive database password leaked');
    });
    app.use(createErrorHandler({ nodeEnv: 'production' }));

    const response = await request(app).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(response.body.error.message).toBe('An unexpected internal error occurred.');
    expect(response.body.error.message).not.toContain('password');
  });
});
