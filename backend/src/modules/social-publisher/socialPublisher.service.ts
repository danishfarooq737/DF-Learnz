import mongoose from 'mongoose';
import { aiNotConfiguredError, badRequestError, notFoundError, serviceUnavailableError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import {
  buildPaginationMeta,
  buildPaginationParams,
  type PaginationMeta,
} from '../../utils/pagination';
import { getAiProvider } from '../../services/ai/aiProviderFactory';
import type { AiProvider } from '../../services/ai/aiProvider';
import type { SocialPublisher } from '../../services/social/socialPublishers';
import {
  buildPublisher,
  socialPublisherConfig,
  type FetchImplementation,
  type SocialPlatform,
  type SocialPublisherConfig,
  type SocialPublishResult,
} from '../../services/social/socialPublishers';
import {
  getPublisherConfigViewForAdmin,
  resolvePublisherConfigForAdmin,
} from './socialAccount.service';
import {
  MAX_SOCIAL_IMAGE_BYTES,
  saveSocialImage,
  type SocialImageMimeType,
  type StoredSocialImage,
} from '../../services/social/socialImageStorage';
import {
  toSocialPostView,
  type SocialPostView,
} from './socialPost.model';
import {
  countSocialPosts,
  createSocialPost,
  findSocialPostById,
  listSocialPosts as listSocialPostRecords,
} from './socialPost.repository';
import type {
  GenerateCaptionInput,
  PublishPostInput,
  SocialPostListQuery,
} from './socialPublisher.validators';

/**
 * Social Publisher service (admin only). Three flows:
 * 1. Caption generation — the AI provider writes a caption + hashtags
 *    for the admin's image/topic. No provider configured means 503
 *    AI_NOT_CONFIGURED; captions are never invented locally.
 * 2. Publishing — one click posts to the requested platforms through
 *    the publisher abstraction. Every attempt is recorded in post
 *    history with its per-platform outcome.
 * 3. History — the admin's list of everything published so far.
 *
 * Image input: either a public `imageUrl` (e.g. from Supabase
 * storage) or a small base64 upload. Base64 uploads are stored via
 * the shared storage abstraction; Instagram and TikTok only accept a
 * public URL, so when no public URL can be built for a stored upload
 * the publish is refused with a clear 503 instead of failing silently
 * at the provider.
 */

export interface GeneratedCaptionView {
  caption: string;
  hashtags: string[];
  provider: string;
}

export interface SocialPostListView {
  posts: SocialPostView[];
  pagination: PaginationMeta;
}

export interface SocialPublisherConfigView {
  platforms: Record<SocialPlatform, boolean>;
}

/** Test overrides: inject a provider / fetch / image saver without globals. */
export interface SocialPublisherOverrides {
  aiProvider?: AiProvider | null;
  fetchImpl?: FetchImplementation;
  publisherConfig?: SocialPublisherConfig;
  imageSaver?: (
    imageBytes: Buffer,
    mimeType: SocialImageMimeType,
  ) => Promise<StoredSocialImage>;
}

/** Strips a `data:image/...;base64,` prefix when present. */
function stripDataUrlPrefix(value: string): string {
  const commaIndex = value.indexOf(',');
  if (value.startsWith('data:image/') && commaIndex !== -1) {
    return value.slice(commaIndex + 1);
  }
  return value;
}

/** Decodes base64 image input, enforcing the size cap. */
function decodeBase64Image(imageBase64: string): Buffer {
  const rawBase64 = stripDataUrlPrefix(imageBase64);
  const imageBytes = Buffer.from(rawBase64, 'base64');
  if (imageBytes.length === 0) {
    throw badRequestError('The uploaded image could not be read');
  }
  if (imageBytes.length > MAX_SOCIAL_IMAGE_BYTES) {
    throw badRequestError(
      'The uploaded image is too large — supply a public image URL for larger images',
    );
  }
  return imageBytes;
}

/** Image source as it arrives from a validated request (exactOptionalPropertyTypes-safe). */
interface ImageSourceInput {
  imageUrl?: string | undefined;
  imageBase64?: string | undefined;
  imageMimeType?: SocialImageMimeType | undefined;
}

/**
 * Resolves the public image URL for a request: a supplied URL is used
 * as-is; a base64 upload is stored and its public URL returned. When
 * a stored upload has no public URL, publishing is refused (Instagram
 * cannot fetch a private file).
 */
async function resolvePublicImageUrl(
  input: ImageSourceInput,
  overrides: SocialPublisherOverrides,
): Promise<string> {
  if (input.imageUrl !== undefined && input.imageUrl !== '') {
    return input.imageUrl;
  }
  if (input.imageBase64 === undefined || input.imageMimeType === undefined) {
    throw badRequestError('Provide an image URL or upload an image');
  }
  const imageBytes = decodeBase64Image(input.imageBase64);
  const saver = overrides.imageSaver ?? saveSocialImage;
  const stored = await saver(imageBytes, input.imageMimeType);
  if (stored.publicUrl === null) {
    throw serviceUnavailableError(
      'The uploaded image has no public URL — configure S3 storage or SOCIAL_IMAGE_BASE_URL, or supply a public image URL instead',
    );
  }
  return stored.publicUrl;
}

/** The AI provider, or a 503 when AI is not configured (no key). */
function requireAiProvider(overrides: SocialPublisherOverrides): AiProvider {
  const provider = overrides.aiProvider !== undefined ? overrides.aiProvider : getAiProvider();
  if (provider === null) {
    throw aiNotConfiguredError();
  }
  return provider;
}

/**
 * POST /caption — AI caption + hashtags for the admin's image/topic.
 * An uploaded image is shown to the provider (multimodal); a bare
 * URL cannot be fetched by the provider, so the caption comes from
 * the context text alone in that case.
 */
export async function generateCaption(
  input: GenerateCaptionInput,
  overrides: SocialPublisherOverrides = {},
): Promise<GeneratedCaptionView> {
  const provider = requireAiProvider(overrides);
  const imageBase64 =
    input.imageBase64 !== undefined ? stripDataUrlPrefix(input.imageBase64) : undefined;
  const captionRequest: {
    context?: string;
    imageBase64?: string;
    imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  } = {};
  if (input.context !== undefined) {
    captionRequest.context = input.context;
  }
  if (imageBase64 !== undefined) {
    captionRequest.imageBase64 = imageBase64;
  }
  if (input.imageMimeType !== undefined) {
    captionRequest.imageMimeType = input.imageMimeType;
  }
  const result = await provider.generateSocialCaption(captionRequest);
  return { caption: result.caption, hashtags: result.hashtags, provider: provider.name };
}

/** Removes duplicate platforms while keeping the requested order. */
function dedupePlatforms(platforms: SocialPlatform[]): SocialPlatform[] {
  const seen = new Set<SocialPlatform>();
  const deduped: SocialPlatform[] = [];
  for (const platform of platforms) {
    if (!seen.has(platform)) {
      seen.add(platform);
      deduped.push(platform);
    }
  }
  return deduped;
}

/**
 * Resolves the publisher credentials for one platform: an injected test
 * config wins, then the admin's ACTIVE connected account (token
 * decrypted at call time), then the legacy .env token. A platform with
 * neither is left unconfigured and reports itself as such.
 */
async function resolvePlatformPublisherConfig(
  adminId: string,
  platform: SocialPlatform,
  overrides: SocialPublisherOverrides,
): Promise<SocialPublisherConfig | undefined> {
  if (overrides.publisherConfig !== undefined) {
    return overrides.publisherConfig;
  }
  const resolved = await resolvePublisherConfigForAdmin(adminId, platform);
  return resolved.config;
}

/**
 * POST /publish — publishes to every requested platform and records
 * the attempt. Platforms are attempted even when an earlier one
 * fails, so one provider outage never hides the other results. When
 * NO requested platform is configured, nothing is attempted and the
 * call fails with a 503 listing the missing setup.
 */
export async function publishPost(
  adminId: string,
  input: PublishPostInput,
  overrides: SocialPublisherOverrides = {},
): Promise<SocialPostView> {
  const imageUrl = await resolvePublicImageUrl(input, overrides);
  const platforms = dedupePlatforms(input.platforms);
  const publishers: SocialPublisher[] = [];
  for (const platform of platforms) {
    const platformConfig = await resolvePlatformPublisherConfig(adminId, platform, overrides);
    publishers.push(buildPublisher(platform, overrides.fetchImpl, platformConfig));
  }
  if (publishers.every((publisher) => !publisher.isConfigured())) {
    throw serviceUnavailableError(
      'No social platform is configured — connect a social account in the Social Publisher, or set the Meta and TikTok credentials (see the Social Publisher setup notes) before publishing',
    );
  }
  const results: SocialPublishResult[] = [];
  for (const publisher of publishers) {
    const result = await publisher.publish({
      imageUrl,
      caption: input.caption,
      hashtags: input.hashtags,
    });
    results.push(result);
  }
  const publishedAt = new Date();
  const post = await createSocialPost({
    createdBy: new mongoose.Types.ObjectId(adminId),
    imageUrl,
    caption: input.caption,
    hashtags: input.hashtags,
    platforms: results.map((result) => {
      const entry: {
        platform: SocialPlatform;
        status: SocialPublishResult['status'];
        externalPostId?: string;
        error?: string;
        publishedAt?: Date;
      } = { platform: result.platform, status: result.status };
      if (result.externalPostId !== undefined) {
        entry.externalPostId = result.externalPostId;
        entry.publishedAt = publishedAt;
      }
      if (result.error !== undefined) {
        entry.error = result.error;
      }
      return entry;
    }),
    aiGenerated: input.aiGenerated,
  });
  logger.info(
    { postId: post.id, platforms: results.map((result) => `${result.platform}:${result.status}`) },
    'Social post published',
  );
  return toSocialPostView(post);
}

/** GET /posts — admin post history, newest first. */
export async function listSocialPosts(
  query: SocialPostListQuery,
): Promise<SocialPostListView> {
  const pagination = buildPaginationParams(query.page, query.limit);
  const [posts, totalItems] = await Promise.all([
    listSocialPostRecords(pagination.skip, pagination.limit),
    countSocialPosts(),
  ]);
  return {
    posts: posts.map((post) => toSocialPostView(post)),
    pagination: buildPaginationMeta(totalItems, pagination),
  };
}

/** GET /posts/:postId — one history entry, or 404. */
export async function getSocialPost(postId: string): Promise<SocialPostView> {
  const post = await findSocialPostById(postId);
  if (post === null) {
    throw notFoundError('Social post');
  }
  return toSocialPostView(post);
}

/**
 * GET /config — which platforms are configured for this admin
 * (connected account or legacy .env token). Booleans only, never tokens.
 * An injected test config keeps the old synchronous behaviour.
 */
export async function getSocialPublisherConfig(
  adminId: string,
  overrides: SocialPublisherOverrides = {},
): Promise<SocialPublisherConfigView> {
  if (overrides.publisherConfig !== undefined) {
    return { platforms: socialPublisherConfig(overrides.publisherConfig) };
  }
  return getPublisherConfigViewForAdmin(adminId);
}
