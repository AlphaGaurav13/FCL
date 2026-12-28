import { z } from 'zod';
import { ERROR_CODES, type ErrorCode } from './errors.js';

export const paginationMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});

export type PaginationMeta = z.infer<typeof paginationMetaSchema>;

export const apiMetaSchema = z.object({
  requestId: z.string().min(1).optional(),
  pagination: paginationMetaSchema.optional(),
});

export type ApiMeta = z.infer<typeof apiMetaSchema>;

export const apiErrorDetailSchema = z.object({
  code: z.enum([
    ERROR_CODES.VALIDATION_ERROR,
    ERROR_CODES.UNAUTHORIZED,
    ERROR_CODES.FORBIDDEN,
    ERROR_CODES.NOT_FOUND,
    ERROR_CODES.CONFLICT,
    ERROR_CODES.RATE_LIMITED,
    ERROR_CODES.SERVICE_UNAVAILABLE,
    ERROR_CODES.INTERNAL_ERROR,
  ]),
  message: z.string().min(1),
  details: z.unknown().optional(),
});

export type ApiErrorDetail = z.infer<typeof apiErrorDetailSchema>;

export const apiErrorResponseSchema = z.object({
  success: z.literal(false),
  error: apiErrorDetailSchema,
  meta: z.object({
    requestId: z.string().min(1),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    requestId?: string | undefined;
    pagination?: PaginationMeta | undefined;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export function createApiSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    success: z.literal(true),
    data: dataSchema,
    meta: apiMetaSchema.optional(),
  });
}

export function buildSuccessResponse<T>(
  data: T,
  meta?: { requestId?: string | undefined; pagination?: PaginationMeta | undefined },
): ApiSuccessResponse<T> {
  if (meta === undefined) {
    return { success: true, data };
  }
  return { success: true, data, meta };
}

export function buildErrorResponse(
  code: ErrorCode,
  message: string,
  requestId: string,
  details?: unknown,
): ApiErrorResponse {
  const error: ApiErrorDetail =
    details !== undefined ? { code, message, details } : { code, message };

  return {
    success: false,
    error,
    meta: { requestId },
  };
}
