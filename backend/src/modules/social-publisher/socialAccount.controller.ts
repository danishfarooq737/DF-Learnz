import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { AppError } from '../../utils/appError';
import { sendSuccess } from '../../utils/apiResponse';
import { requireAuthenticatedUserId } from '../../utils/requestUser';
import {
  disconnectSocialAccount as disconnectSocialAccountService,
  getConnectUrl as getConnectUrlService,
  handleOAuthCallback as handleOAuthCallbackService,
  listSocialAccounts as listSocialAccountsService,
  migrateEnvTokens as migrateEnvTokensService,
  refreshDueSocialAccounts as refreshDueSocialAccountsService,
  selectSocialAccount as selectSocialAccountService,
  setAccountPage as setAccountPageService,
  useAccountAsProfilePicture as useAccountAsProfilePictureService,
} from './socialAccount.service';
import type {
  SocialAccountCallbackQuery,
  SocialAccountConnectQuery,
  SocialAccountIdParams,
  SocialAccountPageBody,
  SocialAccountPlatformParams,
} from './socialAccount.validators';

/** Builds the frontend redirect after a callback (success or failure). */
function frontendCallbackRedirect(
  platform: string,
  outcome: { connected?: boolean; error?: string },
): string {
  const params = new URLSearchParams();
  if (outcome.connected === true) {
    params.set('connected', platform);
  }
  if (outcome.error !== undefined) {
    params.set('connect_error', outcome.error);
  }
  return `${env.FRONTEND_URL}/admin/social-publisher?${params.toString()}`;
}

/** GET /api/v1/social/accounts — the admin's connected accounts (no tokens). */
export async function listSocialAccounts(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const accounts = await listSocialAccountsService(adminId);
  sendSuccess(response, 200, { accounts }, 'Social accounts retrieved');
}

/** GET /api/v1/social/accounts/connect/:platform — the platform authorisation URL. */
export async function getConnectUrl(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const { platform } = request.validatedParams as SocialAccountPlatformParams;
  const query = request.validatedQuery as SocialAccountConnectQuery;
  const result = getConnectUrlService(adminId, platform, query.page_id);
  sendSuccess(response, 200, { authUrl: result.authUrl }, 'Authorisation URL generated');
}

/**
 * GET /api/v1/social/accounts/callback/:platform — the platform
 * redirects the browser here after the admin authorises. No Bearer
 * token is present on this redirect, so the signed state token is the
 * authentication. Always redirects back to the Social Publisher page —
 * a JSON error would strand the admin on a blank API page.
 */
export async function handleOAuthCallback(request: Request, response: Response): Promise<void> {
  const { platform } = request.validatedParams as SocialAccountPlatformParams;
  const query = request.validatedQuery as SocialAccountCallbackQuery;
  if (query.error !== undefined) {
    response.redirect(
      frontendCallbackRedirect(platform, {
        error: query.error_description ?? `The platform refused the connection (${query.error})`,
      }),
    );
    return;
  }
  if (query.code === undefined || query.state === undefined) {
    response.redirect(
      frontendCallbackRedirect(platform, {
        error: 'The connection was interrupted — try connecting again',
      }),
    );
    return;
  }
  try {
    const result = await handleOAuthCallbackService(platform, query.code, query.state);
    response.redirect(frontendCallbackRedirect(result.platform, { connected: true }));
  } catch (error) {
    const message =
      error instanceof AppError
        ? error.message
        : 'The social account could not be connected — try again';
    response.redirect(frontendCallbackRedirect(platform, { error: message }));
  }
}

/** PATCH /api/v1/social/accounts/:accountId/select — make it the publishing account. */
export async function selectSocialAccount(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const { accountId } = request.validatedParams as SocialAccountIdParams;
  const account = await selectSocialAccountService(adminId, accountId);
  sendSuccess(response, 200, { account }, 'Social account selected');
}

/** DELETE /api/v1/social/accounts/:accountId — revoke at the platform, then delete. */
export async function disconnectSocialAccount(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const { accountId } = request.validatedParams as SocialAccountIdParams;
  await disconnectSocialAccountService(adminId, accountId);
  sendSuccess(response, 200, {}, 'Social account disconnected');
}

/** POST /api/v1/social/accounts/:accountId/use-as-profile-picture. */
export async function useAccountAsProfilePicture(
  request: Request,
  response: Response,
): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const { accountId } = request.validatedParams as SocialAccountIdParams;
  const result = await useAccountAsProfilePictureService(adminId, accountId);
  sendSuccess(response, 200, result, 'Profile picture updated');
}

/** PATCH /api/v1/social/accounts/:accountId/page — switch the Facebook Page. */
export async function setAccountPage(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const { accountId } = request.validatedParams as SocialAccountIdParams;
  const body = request.body as SocialAccountPageBody;
  const account = await setAccountPageService(adminId, accountId, body.pageId);
  sendSuccess(response, 200, { account }, 'Facebook Page switched');
}

/** POST /api/v1/social/accounts/refresh — refresh tokens close to expiry. */
export async function refreshSocialAccounts(request: Request, response: Response): Promise<void> {
  void request;
  const summary = await refreshDueSocialAccountsService();
  sendSuccess(response, 200, { summary }, 'Social account tokens refreshed');
}

/** POST /api/v1/social/accounts/migrate-env — import the legacy .env tokens. */
export async function migrateEnvTokens(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const result = await migrateEnvTokensService(adminId);
  sendSuccess(response, 200, { migration: result }, 'Legacy social tokens migrated');
}
