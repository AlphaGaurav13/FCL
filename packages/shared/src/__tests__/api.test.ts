import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  apiErrorResponseSchema,
  buildErrorResponse,
  buildSuccessResponse,
  createApiSuccessSchema,
  isAppError,
} from '../index.js';

describe('shared API contracts', () => {
  it('builds valid success envelopes with and without metadata', () => {
    const simple = buildSuccessResponse({ ok: true });
    expect(simple).toEqual({ success: true, data: { ok: true } });

    const withMeta = buildSuccessResponse([{ id: '1' }], {
      requestId: 'req-123',
      pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
    });

    const schema = createApiSuccessSchema(z.array(z.object({ id: z.string() })));
    expect(schema.safeParse(withMeta).success).toBe(true);
  });

  it('builds valid error envelopes matching apiErrorResponseSchema', () => {
    const payload = buildErrorResponse(
      ERROR_CODES.VALIDATION_ERROR,
      'Invalid request body',
      'req-456',
      [{ path: 'name', message: 'Required' }],
    );

    const parsed = apiErrorResponseSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(payload.error.code).toBe('VALIDATION_ERROR');
    expect(payload.meta.requestId).toBe('req-456');
  });

  it('maps AppError codes to standard HTTP statuses', () => {
    const error = new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: 'Incident not found',
    });

    expect(isAppError(error)).toBe(true);
    expect(error.statusCode).toBe(ERROR_HTTP_STATUS.NOT_FOUND);
    expect(error.isOperational).toBe(true);
    expect(isAppError(new Error('plain'))).toBe(false);
  });
});
