import { z } from 'zod';
import { SOCIAL_PLATFORMS } from '../../services/social/socialPublishers';

/** GET /api/v1/social/accounts/connect/:platform and /callback/:platform. */
export const socialAccountPlatformParamSchema = z
  .object({
    platform: z.enum(SOCIAL_PLATFORMS),
  })
  .strict();

export type SocialAccountPlatformParams = z.infer<typeof socialAccountPlatformParamSchema>;

/** GET /api/v1/social/accounts/callback/:platform — code + state from the platform. */
export const socialAccountCallbackQuerySchema = z.object({
  code: z.string().min(1, 'Missing authorisation code').optional(),
  state: z.string().min(1, 'Missing state').optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export type SocialAccountCallbackQuery = z.infer<typeof socialAccountCallbackQuerySchema>;

/** GET /api/v1/social/accounts/connect/:platform — optional Page hint for Meta. */
export const socialAccountConnectQuerySchema = z
  .object({
    page_id: z.string().min(1).optional(),
  })
  .strict();

export type SocialAccountConnectQuery = z.infer<typeof socialAccountConnectQuerySchema>;

/** DELETE /:accountId, PATCH /:accountId/select, POST /:accountId/use-as-profile-picture. */
export const socialAccountIdParamSchema = z
  .object({
    accountId: z.string().min(1),
  })
  .strict();

export type SocialAccountIdParams = z.infer<typeof socialAccountIdParamSchema>;

/** PATCH /:accountId/page — switch the Facebook Page of a Meta account. */
export const socialAccountPageBodySchema = z
  .object({
    pageId: z.string().trim().min(1, 'Page id is required').max(100),
  })
  .strict();

export type SocialAccountPageBody = z.infer<typeof socialAccountPageBodySchema>;
