import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace -- Standard Express Locals augmentation
  namespace Express {
    interface Locals {
      requestId: string;
    }
  }
}

/**
 * Assigns a correlation request ID to every incoming request and echoes it back.
 */
export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const incomingHeader = req.header(REQUEST_ID_HEADER);
  const requestId =
    incomingHeader !== undefined && incomingHeader.trim().length > 0
      ? incomingHeader.trim().slice(0, 128)
      : randomUUID();

  res.locals.requestId = requestId;
  res.setHeader(REQUEST_ID_HEADER, requestId);
  next();
};
