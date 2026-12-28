import { describe, expect, it } from 'vitest';
import { computeEventFingerprint } from '../src/modules/incidents/index.js';
import type { EventRecord } from '@signalbridge/shared';

const event = (title: string): EventRecord => {
  const now = new Date().toISOString();
  return {
    eventId: 'evt-1',
    organizationId: '507f1f77bcf86cd799439011',
    projectId: 'payments',
    serviceId: 'checkout',
    type: 'ALERT',
    source: {
      provider: 'test',
      sourceEventId: 'source-1',
      originalType: 'ALERT',
      originalSeverity: 'ERROR',
      ingestionChannel: 'test',
    },
    severity: 'ERROR',
    title,
    description: null,
    occurredAt: now,
    receivedAt: now,
    environment: 'production',
    tags: [],
    metadata: {},
    correlationIds: {
      traceId: null,
      spanId: null,
      requestId: null,
      deploymentId: null,
      incidentHintId: null,
    },
    idempotencyKey: null,
    isSynthetic: false,
    createdAt: now,
    updatedAt: now,
  };
};

describe('incident correlation fingerprint', () => {
  it('groups volatile IDs and numbers while separating tenants and services', () => {
    expect(computeEventFingerprint(event('Checkout failed for order 123'))).toBe(
      computeEventFingerprint(event('Checkout failed for order 456')),
    );
    expect(
      computeEventFingerprint({ ...event('Checkout failed for order 123'), serviceId: 'catalog' }),
    ).not.toBe(computeEventFingerprint(event('Checkout failed for order 123')));
    expect(
      computeEventFingerprint({
        ...event('Checkout failed for order 123'),
        environment: 'staging',
      }),
    ).not.toBe(computeEventFingerprint(event('Checkout failed for order 123')));
    expect(
      computeEventFingerprint({
        ...event('Checkout failed for order 123'),
        organizationId: '507f1f77bcf86cd799439012',
      }),
    ).not.toBe(computeEventFingerprint(event('Checkout failed for order 123')));
  });
});
