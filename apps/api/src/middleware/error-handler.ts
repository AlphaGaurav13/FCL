import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  buildErrorResponse,
  isAppError,
  type NodeEnv,
} from '@signalbridge/shared';

interface ErrorHandlerOptions {
  nodeEnv: NodeEnv;
}

function isJsonSyntaxError(error: unknown): error is SyntaxError & { status?: number } {
  return (
    error instanceof SyntaxError &&
    typeof error === 'object' &&
    'body' in error &&
    'status' in error &&
    error.status === 400
  );
}

/**
 * Centralized Express error handler that guarantees consistent ApiErrorResponse envelopes
 * and prevents internal stack traces or secrets from leaking to clients.
 */
export function createErrorHandler({ nodeEnv }: ErrorHandlerOptions): ErrorRequestHandler {
  return (err: unknown, _req, res, _next) => {
    const requestId = typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';

    if (isAppError(err)) {
      res
        .status(err.statusCode)
        .json(buildErrorResponse(err.code, err.message, requestId, err.details));
      return;
    }

    if (err instanceof ZodError) {
      res.status(ERROR_HTTP_STATUS[ERROR_CODES.VALIDATION_ERROR]).json(
        buildErrorResponse(
          ERROR_CODES.VALIDATION_ERROR,
          'Request validation failed.',
          requestId,
          err.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        ),
      );
      return;
    }

    if (isJsonSyntaxError(err)) {
      res
        .status(ERROR_HTTP_STATUS[ERROR_CODES.VALIDATION_ERROR])
        .json(
          buildErrorResponse(
            ERROR_CODES.VALIDATION_ERROR,
            'Malformed JSON request body.',
            requestId,
          ),
        );
      return;
    }

    if (nodeEnv !== 'test') {
      console.error(`[api] unhandled error requestId=${requestId}`, err);
    }

    const message =
      nodeEnv === 'production'
        ? 'An unexpected internal error occurred.'
        : err instanceof Error
          ? err.message
          : 'An unexpected internal error occurred.';

    res
      .status(ERROR_HTTP_STATUS[ERROR_CODES.INTERNAL_ERROR])
      .json(buildErrorResponse(ERROR_CODES.INTERNAL_ERROR, message, requestId));
  };
}
