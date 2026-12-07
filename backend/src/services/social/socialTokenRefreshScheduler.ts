import { env } from '../../config/env';
import { logger } from '../../utils/logger';
import { refreshDueSocialAccounts } from '../../modules/social-publisher/socialAccount.service';

/**
 * Connected-account token refresh scheduler. TikTok access tokens live
 * ~24 hours and Meta long-lived tokens 60 days; this interval refreshes
 * any token close to expiry so publishing never fails on a stale token.
 * A failed refresh marks the account 'expired' (visible in the admin
 * panel) instead of crashing the server — refresh failures are logged,
 * never thrown. The timer is unref'd so it never keeps the process
 * alive on its own, and it never runs in the test environment.
 */

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

let refreshTimer: NodeJS.Timeout | null = null;

/** One refresh pass, with failures contained to a log line. */
async function runRefreshPass(): Promise<void> {
  try {
    const summary = await refreshDueSocialAccounts();
    if (summary.refreshed > 0 || summary.expired > 0) {
      logger.info(summary, 'Social account token refresh pass finished');
    }
  } catch (error) {
    logger.warn({ error }, 'Social account token refresh pass failed');
  }
}

/** Starts the 6-hour refresh interval (no-op in tests and when already started). */
export function startSocialTokenRefreshScheduler(): void {
  if (env.NODE_ENV === 'test' || refreshTimer !== null) {
    return;
  }
  refreshTimer = setInterval(() => {
    void runRefreshPass();
  }, REFRESH_INTERVAL_MS);
  refreshTimer.unref();
  logger.info('Social account token refresh scheduler started');
}

/** Stops the refresh interval (graceful shutdown). */
export function stopSocialTokenRefreshScheduler(): void {
  if (refreshTimer !== null) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
}
