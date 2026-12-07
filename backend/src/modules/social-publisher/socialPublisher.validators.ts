import { z } from 'zod';
import {
  SOCIAL_PLATFORMS,
  type SocialPlatform,
} from '../../services/social/socialPublishers';

/**
 * Zod schemas for every Social Publisher endpoint. Validation runs in
 * middleware before any business logic, so services only receive valid
 * input. Image input is either a public `imageUrl` or a small base64
 * upload (`imageBase64` + `imageMimeType`); at least one image source
 * is required for caption generation and publishing.
 */

const imageSourceFields = {
  imageUrl: z.string().trim().url('Image URL must be a valid URL').max(2000).optional(),
  imageBase64: z.string().trim().min(1).max(1_000_000).optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
};

/**
 * At least one image source is required, and a base64 upload needs its
 * MIME type. Applied after `.extend(...)` on each schema — ZodEffects
 * cannot be extended, so the refinements live on the final schemas.
 */
function imageSourceRefinements<T extends z.ZodTypeAny>(schema: T): T {
  return schema
    .refine(
      (value: { imageUrl?: string; imageBase64?: string }) =>
        (value.imageUrl !== undefined && value.imageUrl !== '') ||
        (value.imageBase64 !== undefined && value.imageBase64 !== ''),
      { message: 'Provide an image URL or upload an image' },
    )
    .refine(
      (value: { imageBase64?: string; imageMimeType?: string }) =>
        value.imageBase64 === undefined || value.imageMimeType !== undefined,
      { message: 'imageMimeType is required when uploading an image' },
    ) as unknown as T;
}

const hashtagsSchema = z
  .array(z.string().trim().min(1).max(50))
  .max(30)
  .default([]);

/** POST /api/v1/admin/social-publisher/caption — AI caption + hashtags. */
export const generateCaptionSchema = imageSourceRefinements(
  z
    .object({
      ...imageSourceFields,
      context: z.string().trim().min(1).max(500).optional(),
    })
    .strict(),
);

export type GenerateCaptionInput = z.infer<typeof generateCaptionSchema>;

/** POST /api/v1/admin/social-publisher/publish — one-click publish. */
export const publishPostSchema = imageSourceRefinements(
  z
    .object({
      ...imageSourceFields,
      caption: z.string().trim().min(1).max(2200),
      hashtags: hashtagsSchema,
      platforms: z
        .array(z.enum(SOCIAL_PLATFORMS))
        .min(1, 'Choose at least one platform')
        .max(SOCIAL_PLATFORMS.length),
      aiGenerated: z.boolean().default(false),
    })
    .strict(),
);

export type PublishPostInput = z.infer<typeof publishPostSchema>;

/** GET /api/v1/admin/social-publisher/posts — paginated history. */
export const socialPostListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();

export type SocialPostListQuery = z.infer<typeof socialPostListQuerySchema>;

/** GET /api/v1/admin/social-publisher/posts/:postId. */
export const socialPostIdParamSchema = z
  .object({
    postId: z.string().min(1),
  })
  .strict();

export type SocialPostIdParams = z.infer<typeof socialPostIdParamSchema>;

/** The platform names, for error messages and the frontend. */
export const SOCIAL_PLATFORM_NAMES: Record<SocialPlatform, string> = {
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
};
