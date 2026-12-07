import { createApp } from './app';
import { env } from './config/env';
import { connectDatabaseWithRetry, disconnectDatabase } from './database/connection';
import { ensureDatabaseIndexes } from './database/indexes';
import {
  startSocialTokenRefreshScheduler,
  stopSocialTokenRefreshScheduler,
} from './services/social/socialTokenRefreshScheduler';
import { logger } from './utils/logger';

/**
 * Boots the API server. The database connection is attempted in the
 * background: a failed connection must not crash the process (health and
 * readiness endpoints still answer), but readiness reports not_ready until
 * MongoDB is actually reachable. The connection is retried until it
 * succeeds (Sprint 9) — a transient database outage at boot no longer
 * leaves the server permanently disconnected. Configuration errors, by
 * contrast, fail fast at import time inside config/env.
 */
async function startServer(): Promise<void> {
  const app = createApp();

  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, environment: env.NODE_ENV },
      'DF Learn API is listening',
    );
  });

  // Retried in the background until MongoDB is reachable (Sprint 9).
  // The returned promise only resolves on success, so there is nothing
  // to catch here — a failure is logged per attempt inside the retry loop.
  // Once connected, indexes are created explicitly: Mongoose's automatic
  // index creation fails silently (e.g. low disk), which left fresh
  // databases without the text index catalog search needs.
  void connectDatabaseWithRetry(env.MONGODB_URI).then(() => {
    void ensureDatabaseIndexes();
  });

  // Refreshes connected social account tokens before they expire
  // (TikTok ~24h, Meta long-lived ~60 days). No-op in tests.
  startSocialTokenRefreshScheduler();

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Graceful shutdown started');
    stopSocialTokenRefreshScheduler();
    server.close(() => {
      logger.info('HTTP server closed');
    });
    await disconnectDatabase();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

void startServer();
