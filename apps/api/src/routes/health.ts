import { Router, type RequestHandler, type Response } from 'express';
import {
  buildSuccessResponse,
  type DependencyStatus,
  type HealthPayload,
  type NodeEnv,
} from '@signalbridge/shared';
import { REGISTERED_MODULES } from '../modules/index.js';

export interface HealthRouterOptions {
  serviceName: string;
  version: string;
  nodeEnv: NodeEnv;
  getMongoStatus: () => DependencyStatus;
  getRedisStatus: () => DependencyStatus;
}

function getRequestId(res: Response): string {
  return typeof res.locals.requestId === 'string' ? res.locals.requestId : 'unknown';
}

function buildBasePayload(options: HealthRouterOptions): HealthPayload {
  return {
    status: 'ok',
    service: options.serviceName,
    version: options.version,
    environment: options.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}

export function createLivenessHandler(options: HealthRouterOptions): RequestHandler {
  return (_req, res) => {
    const payload = buildBasePayload(options);
    res.status(200).json(buildSuccessResponse(payload, { requestId: getRequestId(res) }));
  };
}

export function createHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();
  router.get('/live', createLivenessHandler(options));

  router.get('/ready', (_req, res) => {
    const mongodb = options.getMongoStatus();
    const redis = options.getRedisStatus();
    const isReady = mongodb === 'connected';

    const payload: HealthPayload = {
      ...buildBasePayload(options),
      status: isReady ? 'ok' : 'degraded',
      dependencies: {
        mongodb,
        redis,
      },
    };

    res
      .status(isReady ? 200 : 503)
      .json(buildSuccessResponse(payload, { requestId: getRequestId(res) }));
  });

  return router;
}

export function createApiHealthRouter(options: HealthRouterOptions): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const mongodb = options.getMongoStatus();
    const redis = options.getRedisStatus();
    const payload: HealthPayload = {
      ...buildBasePayload(options),
      status: mongodb === 'connected' ? 'ok' : 'degraded',
      dependencies: {
        mongodb,
        redis,
      },
      modules: REGISTERED_MODULES.map((mod) => ({
        name: mod.definition.name,
        status: mod.definition.status,
      })),
    };

    res.status(200).json(buildSuccessResponse(payload, { requestId: getRequestId(res) }));
  });

  return router;
}
