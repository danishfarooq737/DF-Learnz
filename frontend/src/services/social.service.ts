import { apiRequest } from '@/lib/api-client';
import type {
  GeneratedCaption,
  SocialAccount,
  SocialPlatform,
  SocialPost,
  SocialPostListResponse,
  SocialPublisherConfig,
} from '@/types/api';

export interface GenerateCaptionInput {
  imageUrl?: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  context?: string;
}

export interface PublishPostInput {
  imageUrl?: string;
  imageBase64?: string;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  caption: string;
  hashtags: string[];
  platforms: SocialPlatform[];
  aiGenerated: boolean;
}

const SOCIAL_PUBLISHER_BASE = '/admin/social-publisher';

/** POST /api/v1/admin/social-publisher/caption — AI caption + hashtags. */
export async function generateSocialCaption(
  input: GenerateCaptionInput,
): Promise<{ caption: GeneratedCaption }> {
  return apiRequest<{ caption: GeneratedCaption }>(`${SOCIAL_PUBLISHER_BASE}/caption`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** POST /api/v1/admin/social-publisher/publish — one-click publish. */
export async function publishSocialPost(
  input: PublishPostInput,
): Promise<{ post: SocialPost }> {
  return apiRequest<{ post: SocialPost }>(`${SOCIAL_PUBLISHER_BASE}/publish`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** GET /api/v1/admin/social-publisher/posts — admin post history. */
export async function listSocialPosts(
  page = 1,
  limit = 12,
): Promise<SocialPostListResponse> {
  return apiRequest<SocialPostListResponse>(
    `${SOCIAL_PUBLISHER_BASE}/posts?page=${page}&limit=${limit}`,
  );
}

/** GET /api/v1/admin/social-publisher/posts/:postId — one history entry. */
export async function getSocialPost(postId: string): Promise<{ post: SocialPost }> {
  return apiRequest<{ post: SocialPost }>(`${SOCIAL_PUBLISHER_BASE}/posts/${postId}`);
}

/** GET /api/v1/admin/social-publisher/config — configured platforms (booleans only). */
export async function getSocialPublisherConfig(): Promise<{
  config: SocialPublisherConfig;
}> {
  return apiRequest<{ config: SocialPublisherConfig }>(`${SOCIAL_PUBLISHER_BASE}/config`);
}

const SOCIAL_ACCOUNTS_BASE = '/social/accounts';

/** GET /api/v1/social/accounts — the admin's connected accounts (no tokens). */
export async function listSocialAccounts(): Promise<{ accounts: SocialAccount[] }> {
  return apiRequest<{ accounts: SocialAccount[] }>(SOCIAL_ACCOUNTS_BASE);
}

/** GET /api/v1/social/accounts/connect/:platform — the platform authorisation URL.
 * `pageId` is an optional per-admin Page hint (Facebook/Instagram): when the
 * admin's Page is not listed by Meta, the connect flow fetches that Page
 * directly instead of failing. */
export async function getSocialConnectUrl(
  platform: SocialPlatform,
  pageId?: string,
): Promise<{ authUrl: string }> {
  const query = pageId !== undefined && pageId !== '' ? `?page_id=${encodeURIComponent(pageId)}` : '';
  return apiRequest<{ authUrl: string }>(`${SOCIAL_ACCOUNTS_BASE}/connect/${platform}${query}`);
}

/** PATCH /api/v1/social/accounts/:accountId/select — make it the publishing account. */
export async function selectSocialAccount(
  accountId: string,
): Promise<{ account: SocialAccount }> {
  return apiRequest<{ account: SocialAccount }>(
    `${SOCIAL_ACCOUNTS_BASE}/${accountId}/select`,
    { method: 'PATCH' },
  );
}

/** DELETE /api/v1/social/accounts/:accountId — revoke at the platform, then delete. */
export async function disconnectSocialAccount(accountId: string): Promise<Record<string, never>> {
  return apiRequest<Record<string, never>>(`${SOCIAL_ACCOUNTS_BASE}/${accountId}`, {
    method: 'DELETE',
  });
}

/** POST /api/v1/social/accounts/:accountId/use-as-profile-picture. */
export async function useAccountAsProfilePicture(
  accountId: string,
): Promise<{ avatarUrl: string }> {
  return apiRequest<{ avatarUrl: string }>(
    `${SOCIAL_ACCOUNTS_BASE}/${accountId}/use-as-profile-picture`,
    { method: 'POST' },
  );
}

/** POST /api/v1/social/accounts/refresh — refresh tokens close to expiry. */
export async function refreshSocialAccounts(): Promise<{
  summary: { refreshed: number; expired: number; skipped: number };
}> {
  return apiRequest<{
    summary: { refreshed: number; expired: number; skipped: number };
  }>(`${SOCIAL_ACCOUNTS_BASE}/refresh`, { method: 'POST' });
}

/** POST /api/v1/social/accounts/migrate-env — import the legacy .env tokens. */
export async function migrateEnvSocialTokens(): Promise<{
  migration: { imported: SocialPlatform[]; skipped: SocialPlatform[] };
}> {
  return apiRequest<{
    migration: { imported: SocialPlatform[]; skipped: SocialPlatform[] };
  }>(`${SOCIAL_ACCOUNTS_BASE}/migrate-env`, { method: 'POST' });
}
