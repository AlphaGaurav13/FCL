import { randomUUID } from 'node:crypto';
import {
  AppError,
  ERROR_CODES,
  EVENT_MAX_METADATA_DEPTH,
  EVENT_MAX_METADATA_KEYS,
  EVENT_MAX_TAGS,
  type CorrelationIds,
  type EventSeverity,
  type EventType,
  type IngestEventRequest,
} from '@signalbridge/shared';
import { parseEventForProvider } from './parsers.js';

const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|apikey|api_key|authorization|cookie|credential|private_key|ssn)/i;

const EVENT_TYPE_ALIASES: ReadonlyMap<string, EventType> = new Map([
  ['log', 'LOG'],
  ['logs', 'LOG'],
  ['application_log', 'LOG'],
  ['app_log', 'LOG'],
  ['alert', 'ALERT'],
  ['alarm', 'ALERT'],
  ['deployment', 'DEPLOYMENT'],
  ['deploy', 'DEPLOYMENT'],
  ['release', 'DEPLOYMENT'],
  ['metric', 'METRIC'],
  ['gauge', 'METRIC'],
  ['counter', 'METRIC'],
  ['histogram', 'METRIC'],
  ['incident_signal', 'INCIDENT_SIGNAL'],
  ['signal', 'INCIDENT_SIGNAL'],
  ['anomaly', 'INCIDENT_SIGNAL'],
]);

const SEVERITY_ALIASES: ReadonlyMap<string, EventSeverity> = new Map([
  ['debug', 'DEBUG'],
  ['trace', 'DEBUG'],
  ['verbose', 'DEBUG'],
  ['info', 'INFO'],
  ['information', 'INFO'],
  ['informational', 'INFO'],
  ['notice', 'INFO'],
  ['ok', 'INFO'],
  ['warn', 'WARNING'],
  ['warning', 'WARNING'],
  ['degraded', 'WARNING'],
  ['sev3', 'WARNING'],
  ['p3', 'WARNING'],
  ['error', 'ERROR'],
  ['err', 'ERROR'],
  ['high', 'ERROR'],
  ['sev2', 'ERROR'],
  ['p2', 'ERROR'],
  ['critical', 'CRITICAL'],
  ['crit', 'CRITICAL'],
  ['fatal', 'CRITICAL'],
  ['emergency', 'CRITICAL'],
  ['sev1', 'CRITICAL'],
  ['p1', 'CRITICAL'],
]);

const ENVIRONMENT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['prod', 'production'],
  ['production', 'production'],
  ['prd', 'production'],
  ['stg', 'staging'],
  ['stage', 'staging'],
  ['staging', 'staging'],
  ['dev', 'development'],
  ['development', 'development'],
  ['local', 'development'],
]);

const MIN_TIMESTAMP_MS = Date.UTC(1970, 0, 1);
const MAX_FUTURE_SKEW_MS = 24 * 60 * 60 * 1000;

export interface NormalizedEventInput {
  readonly eventId: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly serviceId: string | null;
  readonly type: EventType;
  readonly source: {
    readonly provider: string;
    readonly sourceEventId: string | null;
    readonly originalType: string | null;
    readonly originalSeverity: string | null;
    readonly ingestionChannel: string;
  };
  readonly severity: EventSeverity;
  readonly title: string;
  readonly description: string | null;
  readonly occurredAt: Date;
  readonly receivedAt: Date;
  readonly environment: string;
  readonly tags: string[];
  readonly metadata: Record<string, unknown>;
  readonly correlationIds: CorrelationIds;
  readonly idempotencyKey: string | null;
  readonly isSynthetic: boolean;
}

export function normalizeEventType(rawType: string): EventType {
  const key = rawType
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const mapped = EVENT_TYPE_ALIASES.get(key);
  if (mapped === undefined) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: `Unsupported event type "${rawType}". Expected one of: LOG, ALERT, DEPLOYMENT, METRIC, INCIDENT_SIGNAL.`,
    });
  }
  return mapped;
}

export function normalizeSeverity(rawSeverity: string | null): EventSeverity {
  if (rawSeverity === null || rawSeverity.trim().length === 0) {
    return 'INFO';
  }
  const key = rawSeverity.trim().toLowerCase();
  const mapped = SEVERITY_ALIASES.get(key);
  if (mapped === undefined) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: `Unsupported severity "${rawSeverity}". Expected one of: DEBUG, INFO, WARNING, ERROR, CRITICAL.`,
    });
  }
  return mapped;
}

export function normalizeEnvironment(rawEnv: string): string {
  const normalized = rawEnv
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (normalized.length === 0) {
    return 'production';
  }
  return ENVIRONMENT_ALIASES.get(normalized) ?? normalized;
}

export function normalizeTimestampToUtc(
  rawTimestamp: string | number,
  referenceNow: Date = new Date(),
): Date {
  let ms: number;
  if (typeof rawTimestamp === 'number') {
    // Interpret 10-digit epoch values as Unix seconds, larger values as milliseconds.
    ms = Math.abs(rawTimestamp) < 1e11 ? rawTimestamp * 1000 : rawTimestamp;
  } else {
    ms = Date.parse(rawTimestamp);
  }

  if (!Number.isFinite(ms)) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: `Invalid event timestamp "${rawTimestamp}". Provide an ISO-8601 date string or Unix timestamp.`,
    });
  }

  if (ms < MIN_TIMESTAMP_MS || ms > referenceNow.getTime() + MAX_FUTURE_SKEW_MS) {
    throw new AppError({
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Event timestamp is out of the accepted range (1970-01-01 to +24h from now).',
    });
  }

  return new Date(ms);
}

export function sanitizeMetadataValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  }
  if (typeof value === 'string') {
    return value.slice(0, 2000);
  }
  if (depth >= EVENT_MAX_METADATA_DEPTH) {
    return '[Truncated: max depth exceeded]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeMetadataValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    let count = 0;
    for (const [key, entryValue] of Object.entries(value)) {
      if (count >= EVENT_MAX_METADATA_KEYS) {
        break;
      }
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
        count += 1;
        continue;
      }
      out[key] = sanitizeMetadataValue(entryValue, depth + 1);
      count += 1;
    }
    return out;
  }
  return '[Unsupported value]';
}

export function sanitizeMetadata(raw: Record<string, unknown>): Record<string, unknown> {
  const sanitized = sanitizeMetadataValue(raw, 0);
  return typeof sanitized === 'object' && sanitized !== null && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

export function normalizeTags(tags: readonly string[], isSynthetic: boolean): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const clean = tag.trim().toLowerCase().slice(0, 64);
    if (clean.length === 0 || seen.has(clean)) {
      continue;
    }
    seen.add(clean);
    result.push(clean);
    if (result.length >= EVENT_MAX_TAGS) {
      break;
    }
  }
  if (isSynthetic && !seen.has('synthetic-demo') && result.length < EVENT_MAX_TAGS) {
    result.push('synthetic-demo');
  }
  return result;
}

export interface NormalizeContext {
  readonly organizationId: string;
  readonly ingestionChannel: string;
  readonly requestId?: string | undefined;
  readonly receivedAt?: Date | undefined;
}

export function normalizeEvent(
  rawInput: IngestEventRequest,
  context: NormalizeContext,
): NormalizedEventInput {
  const parsed = parseEventForProvider(rawInput);
  const receivedAt = context.receivedAt ?? new Date();
  const occurredAt = normalizeTimestampToUtc(parsed.rawTimestamp, receivedAt);
  const type = normalizeEventType(parsed.rawType);
  const severity = normalizeSeverity(parsed.rawSeverity);
  const environment = normalizeEnvironment(parsed.rawEnvironment);
  const tags = normalizeTags(parsed.tags, parsed.isSynthetic);
  const metadata = sanitizeMetadata(parsed.metadata);

  const idempotencyKey =
    parsed.explicitIdempotencyKey ??
    (parsed.sourceEventId !== null ? `${parsed.provider}:${parsed.sourceEventId}` : null);

  return {
    eventId: `evt_${randomUUID()}`,
    organizationId: context.organizationId,
    projectId: parsed.projectId.trim(),
    serviceId: parsed.serviceId !== null ? parsed.serviceId.trim() : null,
    type,
    source: {
      provider: parsed.provider,
      sourceEventId: parsed.sourceEventId,
      originalType: parsed.rawType,
      originalSeverity: parsed.rawSeverity,
      ingestionChannel: context.ingestionChannel,
    },
    severity,
    title: parsed.title.trim(),
    description: parsed.description !== null ? parsed.description.trim() : null,
    occurredAt,
    receivedAt,
    environment,
    tags,
    metadata,
    correlationIds: {
      traceId: parsed.correlationIds.traceId,
      spanId: parsed.correlationIds.spanId,
      requestId: parsed.correlationIds.requestId ?? context.requestId ?? null,
      deploymentId: parsed.correlationIds.deploymentId,
      incidentHintId: parsed.correlationIds.incidentHintId,
    },
    idempotencyKey,
    isSynthetic: parsed.isSynthetic,
  };
}
