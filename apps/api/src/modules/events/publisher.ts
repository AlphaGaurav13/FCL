import type { EventRecord } from '@signalbridge/shared';

export interface PublishContext {
  readonly requestId: string;
  readonly correlationId?: string | undefined;
}

export interface PublishReceipt {
  readonly messageId: string;
  readonly adapter: string;
  readonly attempts: number;
  readonly deadLettered: boolean;
}

export interface EventPublisher {
  readonly name: string;
  publish(event: EventRecord, context: PublishContext): Promise<PublishReceipt>;
  publishBatch(events: readonly EventRecord[], context: PublishContext): Promise<PublishReceipt[]>;
}

export interface EventProcessor {
  readonly name: string;
  process(event: EventRecord, context: PublishContext): Promise<void>;
}

export interface DeadLetterEntry {
  readonly eventId: string;
  readonly organizationId: string;
  readonly adapter: string;
  readonly attempts: number;
  readonly lastError: string;
  readonly payload: EventRecord;
  readonly requestId: string | null;
}

export interface DeadLetterStore {
  record(entry: DeadLetterEntry): Promise<void>;
}

/**
 * Marker error indicating a transient processing failure that should be retried.
 */
export class TransientProcessingError extends Error {
  public readonly isTransient = true;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'TransientProcessingError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isTransientError(error: unknown): boolean {
  if (error instanceof TransientProcessingError) {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'isTransient' in error) {
    return error.isTransient === true;
  }
  return false;
}

export interface RetryOptions {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function executeWithRetry(
  operation: (attempt: number) => Promise<void>,
  options: RetryOptions,
): Promise<{ attempts: number }> {
  const sleep = options.sleep ?? defaultSleep;
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      await operation(attempt);
      return { attempts: attempt };
    } catch (error: unknown) {
      lastError = error;
      if (!isTransientError(error) || attempt >= options.maxAttempts) {
        const err = error instanceof Error ? error : new Error(String(error));
        Object.assign(err, { attemptsMade: attempt });
        throw err;
      }
      const backoff = Math.min(options.baseDelayMs * 2 ** (attempt - 1), options.maxDelayMs);
      await sleep(backoff);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Retry loop exhausted');
}
