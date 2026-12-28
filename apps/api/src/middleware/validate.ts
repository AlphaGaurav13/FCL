import type { RequestHandler } from 'express';
import { type z } from 'zod';
import { AppError, ERROR_CODES } from '@signalbridge/shared';

export interface RequestValidationSchemas {
  body?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  params?: z.ZodTypeAny;
}

/**
 * Validates request body, query, and/or params with Zod schemas.
 * Rejects invalid payloads with a standardized VALIDATION_ERROR AppError.
 */
export function validateRequest(schemas: RequestValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    const errors: { location: string; path: string; message: string }[] = [];

    if (schemas.params !== undefined) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'params',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      }
    }

    if (schemas.query !== undefined) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'query',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      }
    }

    if (schemas.body !== undefined) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            location: 'body',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        req.body = result.data as unknown;
      }
    }

    if (errors.length > 0) {
      next(
        new AppError({
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Request validation failed.',
          details: errors,
        }),
      );
      return;
    }

    next();
  };
}
