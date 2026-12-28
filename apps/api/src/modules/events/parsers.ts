import type { IngestEventRequest } from '@signalbridge/shared';

export interface ParsedProviderEvent {
  readonly projectId: string;
  readonly serviceId: string | null;
  readonly rawType: string;
  readonly rawSeverity: string | null;
  readonly provider: string;
  readonly sourceEventId: string | null;
  readonly explicitIdempotencyKey: string | null;
  readonly title: string;
  readonly description: string | null;
  readonly rawTimestamp: string | number;
  readonly rawEnvironment: string;
  readonly tags: readonly string[];
  readonly metadata: Record<string, unknown>;
  readonly correlationIds: {
    traceId: string | null;
    spanId: string | null;
    requestId: string | null;
    deploymentId: string | null;
    incidentHintId: string | null;
  };
  readonly isSynthetic: boolean;
}

export type ProviderParser = (input: IngestEventRequest) => ParsedProviderEvent;

function parseCanonicalPayload(input: IngestEventRequest): ParsedProviderEvent {
  return {
    projectId: input.projectId,
    serviceId: input.serviceId ?? null,
    rawType: input.type,
    rawSeverity: input.severity ?? null,
    provider: input.provider.trim().toLowerCase(),
    sourceEventId: input.sourceEventId ?? null,
    explicitIdempotencyKey: input.idempotencyKey ?? null,
    title: input.title,
    description: input.description ?? null,
    rawTimestamp: input.timestamp,
    rawEnvironment: input.environment ?? 'production',
    tags: input.tags ?? [],
    metadata: input.metadata ?? {},
    correlationIds: {
      traceId: input.correlationIds?.traceId ?? null,
      spanId: input.correlationIds?.spanId ?? null,
      requestId: input.correlationIds?.requestId ?? null,
      deploymentId: input.correlationIds?.deploymentId ?? null,
      incidentHintId: input.correlationIds?.incidentHintId ?? null,
    },
    isSynthetic: input.isSynthetic ?? false,
  };
}

/**
 * Provider parser example: extracts Prometheus-style severity/instance labels cleanly
 * without coupling domain normalization to Prometheus payload conventions.
 */
function parsePrometheusPayload(input: IngestEventRequest): ParsedProviderEvent {
  const base = parseCanonicalPayload(input);
  const labels =
    typeof base.metadata.labels === 'object' &&
    base.metadata.labels !== null &&
    !Array.isArray(base.metadata.labels)
      ? (base.metadata.labels as Record<string, unknown>)
      : undefined;

  const inferredSeverity =
    base.rawSeverity ?? (typeof labels?.severity === 'string' ? labels.severity : null);
  const inferredService =
    base.serviceId ?? (typeof labels?.service === 'string' ? labels.service : null);
  const inferredEnv =
    input.environment ?? (typeof labels?.env === 'string' ? labels.env : base.rawEnvironment);

  return {
    ...base,
    rawSeverity: inferredSeverity,
    serviceId: inferredService,
    rawEnvironment: inferredEnv,
  };
}

/**
 * Provider parser example: extracts GitHub Actions deployment context fields cleanly
 * (structural mapping only — no external GitHub API calls).
 */
function parseDeploymentPayload(input: IngestEventRequest): ParsedProviderEvent {
  const base = parseCanonicalPayload(input);
  const deploymentId =
    base.correlationIds.deploymentId ??
    (typeof base.metadata.deploymentId === 'string' ? base.metadata.deploymentId : null);

  return {
    ...base,
    correlationIds: {
      ...base.correlationIds,
      deploymentId,
    },
  };
}

const PROVIDER_PARSERS: ReadonlyMap<string, ProviderParser> = new Map([
  ['prometheus', parsePrometheusPayload],
  ['synthetic-prometheus', parsePrometheusPayload],
  ['github-actions', parseDeploymentPayload],
  ['synthetic-ci-deploy', parseDeploymentPayload],
]);

export function parseEventForProvider(input: IngestEventRequest): ParsedProviderEvent {
  const providerKey = input.provider.trim().toLowerCase();
  const parser = PROVIDER_PARSERS.get(providerKey) ?? parseCanonicalPayload;
  return parser(input);
}
