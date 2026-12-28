import type { IngestEventRequest } from '@signalbridge/shared';

/**
 * SYNTHETIC DEMO FIXTURES ONLY.
 * Contains no real customer data, credentials, or production logs.
 * Every record sets `isSynthetic: true` and uses idempotent `sourceEventId` keys.
 */
export function buildSyntheticDemoEvents(referenceTime: Date = new Date()): IngestEventRequest[] {
  const minutesAgo = (minutes: number) =>
    new Date(referenceTime.getTime() - minutes * 60_000).toISOString();

  return [
    {
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'DEPLOYMENT',
      provider: 'synthetic-ci-deploy',
      sourceEventId: 'demo-deploy-2026-001',
      severity: 'INFO',
      title: '[Synthetic] Deployed checkout-api v2.14.0 to production',
      description: 'Rolling deployment completed across 4 replicas with updated retry policy.',
      timestamp: minutesAgo(42),
      environment: 'production',
      tags: ['release', 'checkout', 'synthetic'],
      metadata: {
        deploymentId: 'dep-demo-2140',
        version: '2.14.0',
        replicas: 4,
        syntheticNote: 'Demo fixture generated locally',
      },
      correlationIds: { deploymentId: 'dep-demo-2140' },
      isSynthetic: true,
    },
    {
      projectId: 'payments-platform',
      serviceId: 'payments-worker',
      type: 'METRIC',
      provider: 'synthetic-prometheus',
      sourceEventId: 'demo-metric-2026-001',
      severity: 'WARNING',
      title: '[Synthetic] Queue depth exceeded threshold on payments-worker',
      description: 'Synthetic gauge crossed warning threshold of 500 pending jobs.',
      timestamp: minutesAgo(28),
      environment: 'production',
      tags: ['queue', 'threshold', 'synthetic'],
      metadata: {
        metricName: 'payments_queue_depth',
        value: 642,
        threshold: 500,
        labels: { env: 'prod', service: 'payments-worker', severity: 'warn' },
      },
      isSynthetic: true,
    },
    {
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'LOG',
      provider: 'synthetic-app-logger',
      sourceEventId: 'demo-log-2026-001',
      severity: 'ERROR',
      title: '[Synthetic] Upstream timeout calling payment processor',
      description: 'Synthetic HTTP client timeout after 3000ms on /v1/charges.',
      timestamp: minutesAgo(21),
      environment: 'production',
      tags: ['timeout', 'http-client', 'synthetic'],
      metadata: {
        httpStatus: 504,
        latencyMs: 3012,
        route: '/api/checkout/confirm',
      },
      correlationIds: {
        traceId: 'trace-demo-9f81',
        spanId: 'span-demo-0042',
        deploymentId: 'dep-demo-2140',
      },
      isSynthetic: true,
    },
    {
      projectId: 'payments-platform',
      serviceId: 'checkout-api',
      type: 'ALERT',
      provider: 'synthetic-prometheus',
      sourceEventId: 'demo-alert-2026-001',
      severity: 'CRITICAL',
      title: '[Synthetic] Checkout 5xx error rate > 5% (5m window)',
      description: 'Synthetic SLO burn alert triggered in production.',
      timestamp: minutesAgo(16),
      environment: 'production',
      tags: ['slo', '5xx', 'synthetic'],
      metadata: {
        errorRate: 0.082,
        window: '5m',
        labels: { env: 'production', service: 'checkout-api', severity: 'critical' },
      },
      correlationIds: {
        traceId: 'trace-demo-9f81',
        deploymentId: 'dep-demo-2140',
      },
      isSynthetic: true,
    },
    {
      projectId: 'identity-platform',
      serviceId: 'auth-gateway',
      type: 'INCIDENT_SIGNAL',
      provider: 'synthetic-anomaly-detector',
      sourceEventId: 'demo-signal-2026-001',
      severity: 'WARNING',
      title: '[Synthetic] Elevated p99 token verification latency',
      description: 'Synthetic signal comparing trailing 15m latency against 7d baseline.',
      timestamp: minutesAgo(12),
      environment: 'staging',
      tags: ['latency', 'signal', 'synthetic'],
      metadata: {
        p99LatencyMs: 280,
        baselineMs: 42,
      },
      isSynthetic: true,
    },
    {
      projectId: 'communications',
      serviceId: 'notifications-svc',
      type: 'LOG',
      provider: 'synthetic-app-logger',
      sourceEventId: 'demo-log-2026-002',
      severity: 'INFO',
      title: '[Synthetic] Batch digest worker heartbeat healthy',
      description: 'Routine synthetic info log emitted in development environment.',
      timestamp: minutesAgo(5),
      environment: 'development',
      tags: ['heartbeat', 'worker', 'synthetic'],
      metadata: {
        processedCount: 18,
        durationMs: 95,
      },
      isSynthetic: true,
    },
  ];
}
