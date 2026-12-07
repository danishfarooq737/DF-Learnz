import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { requireRole } from '../../middleware/requireRole';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import {
  disconnectSocialAccount,
  getConnectUrl,
  handleOAuthCallback,
  listSocialAccounts,
  migrateEnvTokens,
  refreshSocialAccounts,
  selectSocialAccount,
  setAccountPage,
  useAccountAsProfilePicture,
} from './socialAccount.controller';
import {
  socialAccountCallbackQuerySchema,
  socialAccountConnectQuerySchema,
  socialAccountIdParamSchema,
  socialAccountPageBodySchema,
  socialAccountPlatformParamSchema,
} from './socialAccount.validators';

/**
 * Connected social accounts routes, mounted under /api/v1/social/accounts.
 * Everything is admin-only — except the OAuth callback: the platform
 * redirects the browser there with no Bearer token, so the signed
 * state token (not a session) authenticates that request. The callback
 * always redirects back to the Social Publisher page.
 *
 * Registration order matters: /callback/:platform is registered before
 * the /:accountId routes so a callback is never mistaken for an id.
 */
export const socialAccountRoutes = Router();

socialAccountRoutes.get(
  '/callback/:platform',
  validateParams(socialAccountPlatformParamSchema),
  validateQuery(socialAccountCallbackQuerySchema),
  asyncHandler(handleOAuthCallback),
);

socialAccountRoutes.use(asyncHandler(authenticate), requireRole('admin'));

socialAccountRoutes.get('/', asyncHandler(listSocialAccounts));

socialAccountRoutes.get(
  '/connect/:platform',
  validateParams(socialAccountPlatformParamSchema),
  validateQuery(socialAccountConnectQuerySchema),
  asyncHandler(getConnectUrl),
);

socialAccountRoutes.post('/refresh', asyncHandler(refreshSocialAccounts));

socialAccountRoutes.post('/migrate-env', asyncHandler(migrateEnvTokens));

socialAccountRoutes.patch(
  '/:accountId/select',
  validateParams(socialAccountIdParamSchema),
  asyncHandler(selectSocialAccount),
);

socialAccountRoutes.patch(
  '/:accountId/page',
  validateParams(socialAccountIdParamSchema),
  validateBody(socialAccountPageBodySchema),
  asyncHandler(setAccountPage),
);

socialAccountRoutes.post(
  '/:accountId/use-as-profile-picture',
  validateParams(socialAccountIdParamSchema),
  asyncHandler(useAccountAsProfilePicture),
);

socialAccountRoutes.delete(
  '/:accountId',
  validateParams(socialAccountIdParamSchema),
  asyncHandler(disconnectSocialAccount),
);
