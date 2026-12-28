import { describe, expect, it } from 'vitest';
import {
  EVENT_BATCH_MAX_SIZE,
  ingestEventBatchRequestSchema,
  ingestEventRequestSchema,
  listEventsQuerySchema,
} from '../index.js';

describe('shared event schemas', () => {
  it('accepts valid event ingestion payload', () => {
    const parsed = ingestEventRequestSchema.safeParse({
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'ALERT',
      provider: 'prometheus',
      severity: 'critical',
      title: 'High 5xx rate',
      timestamp: '2026-12-27T12:00:00Z',
      tags: ['checkout', 'slo'],
      metadata: { errorRate: 0.14 },
    });

    expect(parsed.success).toBe(true);
  });

  it('rejects oversized batches and invalid query dates', () => {
    const single = {
      projectId: 'p1',
      type: 'LOG',
      provider: 'app',
      title: 'ok',
      timestamp: '2026-12-27T12:00:00Z',
    };
    const oversized = Array.from({ length: EVENT_BATCH_MAX_SIZE + 1 }, () => single);
    expect(ingestEventBatchRequestSchema.safeParse({ events: oversized }).success).toBe(false);
    expect(listEventsQuerySchema.safeParse({ from: 'not-a-date' }).success).toBe(false);
  });
});
