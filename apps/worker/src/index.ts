import { loadWorkerEnv } from './config/env.js';

/**
 * SignalBridge background worker entry point (Phase 1 boundary).
 * Queue consumers (event normalization, incident correlation, notifications)
 * will be registered here in subsequent phases.
 */
function bootstrap(): void {
  const env = loadWorkerEnv();

  console.info(
    `[worker] SignalBridge worker initialized (env=${env.NODE_ENV}, concurrency=${env.WORKER_CONCURRENCY}). No queue processors registered in Phase 1.`,
  );

  const keepAlive = setInterval(() => {
    // Keeps the worker process alive until SIGINT/SIGTERM is received.
  }, 60_000);

  const shutdown = (signal: string): void => {
    console.info(`[worker] Received ${signal}, shutting down gracefully...`);
    clearInterval(keepAlive);
    process.exit(0);
  };

  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
}

bootstrap();
