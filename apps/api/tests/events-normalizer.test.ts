import { describe, expect, it, vi } from 'vitest';
import { AppError } from '@signalbridge/shared';
import {
  GcpPubSubEventPublisher,
  LocalInProcessEventPublisher,
  TransientProcessingError,
  normalizeEnvironment,
  normalizeEvent,
  normalizeEventType,
  normalizeSeverity,
  normalizeTimestampToUtc,
  sanitizeMetadata,
  type DeadLetterEntry,
  type DeadLetterStore,
  type PubSubTransport,
} from '../src/modules/events/index.js';

describe('Event normalization pipeline', () => {
  it('normalizes event types, severities, environments, and UTC timestamps', () => {
    expect(normalizeEventType('deploy')).toBe('DEPLOYMENT');
    expect(normalizeEventType('app_log')).toBe('LOG');
    expect(normalizeEventType('anomaly')).toBe('INCIDENT_SIGNAL');
    expect(normalizeSeverity('warn')).toBe('WARNING');
    expect(normalizeSeverity('p1')).toBe('CRITICAL');
    expect(normalizeSeverity('err')).toBe('ERROR');
    expect(normalizeEnvironment('PROD')).toBe('production');
    expect(normalizeEnvironment('stg')).toBe('staging');

    const now = new Date('2026-12-27T12:00:00Z');
    const fromOffset = normalizeTimestampToUtc('2026-12-27T17:30:00+05:30', now);
    expect(fromOffset.toISOString()).toBe('2026-12-27T12:00:00.000Z');

    const fromEpochSeconds = normalizeTimestampToUtc(Math.floor(now.getTime() / 1000), now);
    expect(fromEpochSeconds.toISOString()).toBe('2026-12-27T12:00:00.000Z');
  });

  it('rejects unsupported types, severities, and invalid timestamps', () => {
    expect(() => normalizeEventType('unknown_kind')).toThrow(AppError);
    expect(() => normalizeSeverity('extreme')).toThrow(AppError);
    expect(() => normalizeTimestampToUtc('not-a-timestamp')).toThrow(AppError);
    expect(() =>
      normalizeTimestampToUtc('2099-01-01T00:00:00Z', new Date('2026-12-27T12:00:00Z')),
    ).toThrow(AppError);
  });

  it('sanitizes sensitive metadata keys and preserves original source attributes', () => {
    const clean = sanitizeMetadata({
      httpStatus: 500,
      apiKey: 'secret-123',
      nested: { authorization: 'Bearer abc', region: 'us-central1' },
    });
    expect(clean.apiKey).toBe('[REDACTED]');
    expect((clean.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((clean.nested as Record<string, unknown>).region).toBe('us-central1');

    const event = normalizeEvent(
      {
        projectId: 'payments',
        type: 'alarm',
        provider: 'prometheus',
        sourceEventId: 'prom-42',
        title: 'High latency',
        timestamp: '2026-12-27T10:00:00Z',
        metadata: { labels: { env: 'prod', service: 'billing-api', severity: 'sev1' } },
        isSynthetic: true,
      },
      { organizationId: 'org-1', ingestionChannel: 'http_api', requestId: 'req-99' },
    );

    expect(event.type).toBe('ALERT');
    expect(event.severity).toBe('CRITICAL');
    expect(event.serviceId).toBe('billing-api');
    expect(event.environment).toBe('production');
    expect(event.source.originalType).toBe('alarm');
    expect(event.idempotencyKey).toBe('prometheus:prom-42');
    expect(event.tags).toContain('synthetic-demo');
    expect(event.correlationIds.requestId).toBe('req-99');
  });
});

describe('Event publishers, retries, and dead-letter handling', () => {
  const sampleEvent = {
    eventId: 'evt_test_1',
    organizationId: '507f1f77bcf86cd799439011',
    projectId: 'payments',
    serviceId: 'checkout-api',
    type: 'ALERT' as const,
    source: {
      provider: 'synthetic-test',
      sourceEventId: 's1',
      originalType: 'ALERT',
      originalSeverity: 'CRITICAL',
      ingestionChannel: 'test',
    },
    severity: 'CRITICAL' as const,
    title: 'Sample event',
    description: null,
    occurredAt: '2026-12-27T12:00:00.000Z',
    receivedAt: '2026-12-27T12:00:01.000Z',
    environment: 'production',
    tags: [],
    metadata: {},
    correlationIds: {
      traceId: null,
      spanId: null,
      requestId: 'req-1',
      deploymentId: null,
      incidentHintId: null,
    },
    idempotencyKey: 'synthetic-test:s1',
    isSynthetic: true,
    createdAt: '2026-12-27T12:00:01.000Z',
    updatedAt: '2026-12-27T12:00:01.000Z',
  };

  it('retries transient errors with backoff and succeeds before dead-lettering', async () => {
    const processSpy = vi
      .fn()
      .mockRejectedValueOnce(new TransientProcessingError('temporary glitch'))
      .mockResolvedValueOnce(undefined);
    const dlqEntries: DeadLetterEntry[] = [];
    const dlqStore: DeadLetterStore = {
      record: (entry) => {
        dlqEntries.push(entry);
        return Promise.resolve();
      },
    };

    const publisher = new LocalInProcessEventPublisher({
      processor: { name: 'flaky-test', process: processSpy },
      deadLetterStore: dlqStore,
      retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, sleep: () => Promise.resolve() },
    });

    const receipt = await publisher.publish(sampleEvent, { requestId: 'req-retry' });
    expect(receipt.attempts).toBe(2);
    expect(receipt.deadLettered).toBe(false);
    expect(dlqEntries).toHaveLength(0);
  });

  it('sends events to dead-letter store after exhausting transient retries', async () => {
    const dlqEntries: DeadLetterEntry[] = [];
    const publisher = new LocalInProcessEventPublisher({
      processor: {
        name: 'always-fail',
        process: () => Promise.reject(new TransientProcessingError('downstream unavailable')),
      },
      deadLetterStore: {
        record: (entry) => {
          dlqEntries.push(entry);
          return Promise.resolve();
        },
      },
      retry: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 5, sleep: () => Promise.resolve() },
    });

    const receipt = await publisher.publish(sampleEvent, { requestId: 'req-dlq' });
    expect(receipt.deadLettered).toBe(true);
    expect(receipt.attempts).toBe(3);
    expect(dlqEntries).toHaveLength(1);
    expect(dlqEntries[0]?.eventId).toBe('evt_test_1');
  });

  it('supports GCP Pub/Sub adapter behind an interface without live credentials', async () => {
    const unconfigured = new GcpPubSubEventPublisher({
      projectId: 'demo-proj',
      topicName: 'events-topic',
    });
    await expect(unconfigured.publish(sampleEvent, { requestId: 'req-gcp' })).rejects.toMatchObject(
      { code: 'SERVICE_UNAVAILABLE' },
    );

    const publishMessage = vi.fn().mockResolvedValue('pubsub-msg-123');
    const transport: PubSubTransport = { publishMessage };
    const configured = new GcpPubSubEventPublisher(
      { projectId: 'demo-proj', topicName: 'events-topic' },
      transport,
    );

    const receipt = await configured.publish(sampleEvent, { requestId: 'req-gcp' });
    expect(receipt.messageId).toBe('pubsub-msg-123');
    expect(publishMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        topicName: 'projects/demo-proj/topics/events-topic',
      }),
    );
  });
});
