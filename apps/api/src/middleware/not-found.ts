import type { RequestHandler } from 'express';
import { AppError, ERROR_CODES } from '@signalbridge/shared';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(
    new AppError({
      code: ERROR_CODES.NOT_FOUND,
      message: `Route not found: ${req.method} ${req.originalUrl}`,
    }),
  );
};
