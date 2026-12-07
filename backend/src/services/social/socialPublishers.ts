import { env } from '../../config/env';
import { logger } from '../../utils/logger';

/**
 * Social publishing abstraction. Each platform is one publisher that
 * talks to its real public API with `fetch` — there is no fake success:
 * a publisher whose credentials are missing reports itself as not
 * configured, and a failed API call returns a failed result with the
 * provider's error, never a fabricated post id.
 *
 * Platform requirements (documented, not hidden):
 * - Instagram: a Business/Creator account linked to a Facebook Page,
 *   plus a Meta developer app with posting permission (app review).
 *   Instagram needs a PUBLIC image URL — a localhost or private URL
 *   is rejected by the Graph API.
 * - Facebook: a Facebook Page + a Page access token from a Meta
 *   developer app with posting permission.
 * - TikTok: a TikTok for Developers app with Login Kit and the
 *   video.upload scope (app review for production use). Photo posts
 *   only — video posts are not supported by this publisher. The
 *   access token expires after ~24 hours; connected accounts refresh
 *   it automatically (see socialAccount.service), while the legacy
 *   .env token still needs a fresh paste when it lapses.
 *   TikTok needs a PUBLIC image URL, same as Instagram.
 *
 * `fetchImpl` is injectable so tests can pass a mock fetch — production
 * code uses the global fetch and tests never touch the real APIs.
 */

export const SOCIAL_PLATFORMS = ['instagram', 'facebook', 'tiktok'] as const;

export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

/**
 * Per-platform outcome stored in post history. 'draft' is TikTok-only:
 * with MEDIA_UPLOAD the photo lands as a draft in the creator's TikTok
 * app inbox (status SEND_TO_USER_INBOX) — it is not publicly posted yet,
 * so it must not be recorded as 'published'.
 */
export type SocialPublishStatus = 'published' | 'failed' | 'not_configured' | 'draft';

export interface SocialPublishInput {
  /** Public URL of the image to post (required by Instagram). */
  imageUrl: string;
  /** Final caption text (already edited by the admin when wanted). */
  caption: string;
  /** Hashtags without or with a leading `#` — normalised before sending. */
  hashtags: string[];
}

export interface SocialPublishResult {
  platform: SocialPlatform;
  status: SocialPublishStatus;
  /** Provider's post/media id on success; undefined otherwise. */
  externalPostId?: string;
  /** Human-readable failure reason; undefined on success. */
  error?: string;
}

export type FetchImplementation = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** The full caption sent to a platform: caption line + hashtags. */
export function buildPostText(caption: string, hashtags: string[]): string {
  const normalisedHashtags = hashtags.map((hashtag) =>
    hashtag.startsWith('#') ? hashtag : `#${hashtag}`,
  );
  if (normalisedHashtags.length === 0) {
    return caption;
  }
  return `${caption}\n\n${normalisedHashtags.join(' ')}`;
}

/** Minimal JSON helper: parses a fetch response body, tolerating empty bodies. */
async function readJsonBody(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (text === '') {
    return {};
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Extracts the provider's error message, when it gives one (empty messages do not count). */
function providerErrorMessage(body: Record<string, unknown>): string | undefined {
  const error = body.error as { message?: unknown } | undefined;
  if (typeof error?.message === 'string' && error.message !== '') {
    return error.message;
  }
  if (typeof body.message === 'string' && body.message !== '') {
    return body.message;
  }
  if (typeof body.error_description === 'string' && body.error_description !== '') {
    return body.error_description;
  }
  return undefined;
}

/** Credentials for the social publishers. Defaults read from env; tests inject values. */
export interface SocialPublisherConfig {
  metaPageAccessToken?: string | undefined;
  metaPageId?: string | undefined;
  metaInstagramBusinessAccountId?: string | undefined;
  /** TikTok Content Posting API access token (video.upload scope). */
  tiktokAccessToken?: string | undefined;
}

/** Resolves publisher config from the environment. */
export function readSocialPublisherConfig(): SocialPublisherConfig {
  return {
    metaPageAccessToken: env.META_PAGE_ACCESS_TOKEN,
    metaPageId: env.META_PAGE_ID,
    metaInstagramBusinessAccountId: env.META_INSTAGRAM_BUSINESS_ACCOUNT_ID,
    tiktokAccessToken: env.TIKTOK_ACCESS_TOKEN,
  };
}

/** True when the value is a non-empty configured string. */
function isConfiguredValue(value: string | undefined): boolean {
  return value !== undefined && value !== '';
}

/** Common contract every platform publisher implements. */
export interface SocialPublisher {
  readonly platform: SocialPlatform;
  /** True only when every credential this platform needs is configured. */
  isConfigured(): boolean;
  /** Publishes one post; never throws for a provider failure — see result status. */
  publish(input: SocialPublishInput): Promise<SocialPublishResult>;
}

const GRAPH_API_BASE_URL = 'https://graph.facebook.com/v19.0';

/** POSTs JSON to the Graph API and returns the parsed body + HTTP status. */
async function graphPost(
  fetchImpl: FetchImplementation,
  url: string,
  body: Record<string, unknown>,
): Promise<{ status: number; parsed: Record<string, unknown> }> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, parsed: await readJsonBody(response) };
}

/** GETs the Graph API and returns the parsed body + HTTP status. */
async function graphGet(
  fetchImpl: FetchImplementation,
  url: string,
): Promise<{ status: number; parsed: Record<string, unknown> }> {
  const response = await fetchImpl(url);
  return { status: response.status, parsed: await readJsonBody(response) };
}

/**
 * Facebook Page photo publisher. POST /{page-id}/photos with the image
 * URL + caption; the Graph API returns the photo (post) id.
 */
export class FacebookPublisher implements SocialPublisher {
  public readonly platform: SocialPlatform = 'facebook';

  private readonly fetchImpl: FetchImplementation;
  private readonly config: SocialPublisherConfig;

  constructor(
    fetchImpl: FetchImplementation = fetch,
    config: SocialPublisherConfig = readSocialPublisherConfig(),
  ) {
    this.fetchImpl = fetchImpl;
    this.config = config;
  }

  isConfigured(): boolean {
    return (
      isConfiguredValue(this.config.metaPageAccessToken) &&
      isConfiguredValue(this.config.metaPageId)
    );
  }

  async publish(input: SocialPublishInput): Promise<SocialPublishResult> {
    if (!this.isConfigured()) {
      return {
        platform: 'facebook',
        status: 'not_configured',
        error: 'Facebook is not configured — set META_PAGE_ACCESS_TOKEN and META_PAGE_ID',
      };
    }
    try {
      const { status, parsed } = await graphPost(
        this.fetchImpl,
        `${GRAPH_API_BASE_URL}/${encodeURIComponent(this.config.metaPageId as string)}/photos`,
        {
          url: input.imageUrl,
          caption: buildPostText(input.caption, input.hashtags),
          access_token: this.config.metaPageAccessToken,
        },
      );
      if (status < 200 || status >= 300 || typeof parsed.id !== 'string') {
        return {
          platform: 'facebook',
          status: 'failed',
          error:
            providerErrorMessage(parsed) ??
            `Facebook rejected the post (HTTP ${status})`,
        };
      }
      return { platform: 'facebook', status: 'published', externalPostId: parsed.id };
    } catch (error) {
      logger.warn({ error }, 'Facebook publish failed');
      return {
        platform: 'facebook',
        status: 'failed',
        error: 'Facebook could not be reached — try again later',
      };
    }
  }
}

/**
 * How many times an Instagram media container's status is polled before
 * giving up. 30 attempts x 2s = up to 60s: Instagram processes the image
 * asynchronously after the container is created, and calling media_publish
 * before the container reports FINISHED fails with "Media ID is not
 * available" (error 9007) — the first publish only worked because the
 * image happened to finish processing in time.
 */
const INSTAGRAM_CONTAINER_MAX_POLL_ATTEMPTS = 30;

/** Delay between Instagram container status polls (tests inject 0 to stay fast). */
const INSTAGRAM_CONTAINER_POLL_DELAY_MS = 2000;

/** Human-readable failure for a container that never became publishable. */
function instagramContainerNotReadyMessage(
  outcome: 'error' | 'expired' | 'timeout',
): string {
  if (outcome === 'error') {
    return 'Instagram could not process the image — check the image URL and try again';
  }
  if (outcome === 'expired') {
    return 'Instagram media container expired — try publishing again';
  }
  return 'Instagram is still processing the image — try again in a moment';
}

/**
 * Instagram publisher (Graph API, three steps): create a media container
 * with the public image URL + caption, wait for the container to finish
 * processing, then publish the container.
 * Requires a Business/Creator account linked to a Facebook Page.
 */
export class InstagramPublisher implements SocialPublisher {
  public readonly platform: SocialPlatform = 'instagram';

  private readonly fetchImpl: FetchImplementation;
  private readonly config: SocialPublisherConfig;
  private readonly pollDelayMs: number;

  constructor(
    fetchImpl: FetchImplementation = fetch,
    config: SocialPublisherConfig = readSocialPublisherConfig(),
    pollDelayMs: number = INSTAGRAM_CONTAINER_POLL_DELAY_MS,
  ) {
    this.fetchImpl = fetchImpl;
    this.config = config;
    this.pollDelayMs = pollDelayMs;
  }

  isConfigured(): boolean {
    return (
      isConfiguredValue(this.config.metaPageAccessToken) &&
      isConfiguredValue(this.config.metaInstagramBusinessAccountId)
    );
  }

  /**
   * Polls the media container's status until Instagram finishes processing
   * the image. Returns the terminal outcome: 'finished' (ready to publish),
   * 'error' (Instagram rejected the image), 'expired' (container went stale)
   * or 'timeout' (still processing when the attempts ran out). A status
   * response that cannot be read counts as still processing — the next
   * poll decides.
   */
  private async waitForContainerReady(
    containerId: string,
    accessToken: string,
  ): Promise<'finished' | 'error' | 'expired' | 'timeout'> {
    const statusUrl = `${GRAPH_API_BASE_URL}/${encodeURIComponent(containerId)}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`;
    for (
      let attempt = 0;
      attempt < INSTAGRAM_CONTAINER_MAX_POLL_ATTEMPTS;
      attempt += 1
    ) {
      const { parsed } = await graphGet(this.fetchImpl, statusUrl);
      const statusCode = parsed.status_code;
      if (statusCode === 'FINISHED') {
        return 'finished';
      }
      if (statusCode === 'ERROR') {
        return 'error';
      }
      if (statusCode === 'EXPIRED') {
        return 'expired';
      }
      await sleep(this.pollDelayMs);
    }
    return 'timeout';
  }

  async publish(input: SocialPublishInput): Promise<SocialPublishResult> {
    if (!this.isConfigured()) {
      return {
        platform: 'instagram',
        status: 'not_configured',
        error:
          'Instagram is not configured — set META_PAGE_ACCESS_TOKEN and META_INSTAGRAM_BUSINESS_ACCOUNT_ID (Business/Creator account linked to a Facebook Page)',
      };
    }
    try {
      const accountId = this.config.metaInstagramBusinessAccountId as string;
      const created = await graphPost(
        this.fetchImpl,
        `${GRAPH_API_BASE_URL}/${encodeURIComponent(accountId)}/media`,
        {
          image_url: input.imageUrl,
          caption: buildPostText(input.caption, input.hashtags),
          access_token: this.config.metaPageAccessToken,
        },
      );
      if (
        created.status < 200 ||
        created.status >= 300 ||
        typeof created.parsed.id !== 'string'
      ) {
        return {
          platform: 'instagram',
          status: 'failed',
          error:
            providerErrorMessage(created.parsed) ??
            `Instagram rejected the media container (HTTP ${created.status})`,
        };
      }
      const containerId: string = created.parsed.id;
      const containerReady = await this.waitForContainerReady(
        containerId,
        this.config.metaPageAccessToken as string,
      );
      if (containerReady !== 'finished') {
        return {
          platform: 'instagram',
          status: 'failed',
          error: instagramContainerNotReadyMessage(containerReady),
        };
      }
      const published = await graphPost(
        this.fetchImpl,
        `${GRAPH_API_BASE_URL}/${encodeURIComponent(accountId)}/media_publish`,
        {
          creation_id: containerId,
          access_token: this.config.metaPageAccessToken,
        },
      );
      if (
        published.status < 200 ||
        published.status >= 300 ||
        typeof published.parsed.id !== 'string'
      ) {
        return {
          platform: 'instagram',
          status: 'failed',
          error:
            providerErrorMessage(published.parsed) ??
            `Instagram rejected the publish step (HTTP ${published.status})`,
        };
      }
      return {
        platform: 'instagram',
        status: 'published',
        externalPostId: published.parsed.id,
      };
    } catch (error) {
      logger.warn({ error }, 'Instagram publish failed');
      return {
        platform: 'instagram',
        status: 'failed',
        error: 'Instagram could not be reached — try again later',
      };
    }
  }
}

const TIKTOK_API_BASE_URL = 'https://open.tiktokapis.com/v2/post/publish';

/** TikTok photo post titles are capped at 90 UTF-16 runes. */
const TIKTOK_PHOTO_TITLE_MAX_RUNES = 90;

/** TikTok photo post descriptions are capped at 4000 UTF-16 runes. */
const TIKTOK_PHOTO_DESCRIPTION_MAX_RUNES = 4000;

/**
 * How many times the publish status is polled before giving up.
 * 30 attempts x 2s = up to 60s: TikTok's PULL_FROM_URL download +
 * processing routinely takes longer than the old 20s window, and the
 * poll giving up does NOT cancel TikTok's work — the draft can still
 * land in the app inbox after we stop asking.
 */
const TIKTOK_MAX_POLL_ATTEMPTS = 30;

/** Delay between status polls (tests inject 0 to stay fast). */
const TIKTOK_POLL_DELAY_MS = 2000;

/** Waits the given number of milliseconds (status-poll pacing). */
function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

/** Reads the `data` object of a TikTok API response (empty when absent). */
function tiktokDataField(parsed: Record<string, unknown>): Record<string, unknown> {
  const data = parsed.data;
  if (typeof data === 'object' && data !== null) {
    return data as Record<string, unknown>;
  }
  return {};
}

/**
 * TikTok's machine-readable failure detail, when it gives one: the
 * `fail_reason` from a FAILED status fetch (for example
 * `photo_pull_failed`) and/or the API `error.code` (for example
 * `url_ownership_unverified`). Without this the history page only shows
 * TikTok's human message — or the generic fallback — and two different
 * failures look identical. Returns undefined when TikTok gave neither.
 */
function tiktokFailureDetail(parsed: Record<string, unknown>): string | undefined {
  const detailParts: string[] = [];
  const failReason = tiktokDataField(parsed).fail_reason;
  if (typeof failReason === 'string' && failReason !== '') {
    detailParts.push(`fail_reason: ${failReason}`);
  }
  const errorObject = parsed.error as { code?: unknown } | undefined;
  const errorCode = errorObject?.code;
  if (typeof errorCode === 'string' && errorCode !== '' && errorCode !== 'ok') {
    detailParts.push(`code: ${errorCode}`);
  }
  if (detailParts.length === 0) {
    return undefined;
  }
  return detailParts.join(', ');
}

/** Appends TikTok's failure detail to a human-readable error, when present. */
function tiktokErrorWithDetail(
  parsed: Record<string, unknown>,
  fallbackMessage: string,
): string {
  const baseMessage = providerErrorMessage(parsed) ?? fallbackMessage;
  const detail = tiktokFailureDetail(parsed);
  if (detail === undefined) {
    return baseMessage;
  }
  return `${baseMessage} (${detail})`;
}

/** Truncates text to a TikTok rune limit (JS string length counts UTF-16 units). */
function truncateTikTokText(postText: string, maxRunes: number): string {
  if (postText.length <= maxRunes) {
    return postText;
  }
  return postText.slice(0, maxRunes);
}

/**
 * TikTok publisher (Content Posting API, photo posts only): initialise
 * a photo post with the public image URL + title/description, then poll
 * the publish status until it completes or fails. Requires a TikTok for
 * Developers app with the video.upload scope and an access token
 * (expires after ~24 hours — no refresh flow is built here).
 *
 * The photo endpoint requires media_type PHOTO and a post_mode. This
 * publisher uses MEDIA_UPLOAD (the mode the video.upload scope allows):
 * TikTok puts the photo in the creator's app inbox as a draft and the
 * creator completes the post there — it is NOT published directly.
 * DIRECT_POST (one-click live publishing) needs the video.publish scope
 * and a fresh authorisation with that scope; see the project notes.
 */
export class TikTokPublisher implements SocialPublisher {
  public readonly platform: SocialPlatform = 'tiktok';

  private readonly fetchImpl: FetchImplementation;
  private readonly config: SocialPublisherConfig;
  private readonly pollDelayMs: number;

  constructor(
    fetchImpl: FetchImplementation = fetch,
    config: SocialPublisherConfig = readSocialPublisherConfig(),
    pollDelayMs: number = TIKTOK_POLL_DELAY_MS,
  ) {
    this.fetchImpl = fetchImpl;
    this.config = config;
    this.pollDelayMs = pollDelayMs;
  }

  isConfigured(): boolean {
    return isConfiguredValue(this.config.tiktokAccessToken);
  }

  async publish(input: SocialPublishInput): Promise<SocialPublishResult> {
    if (!this.isConfigured()) {
      return {
        platform: 'tiktok',
        status: 'not_configured',
        error:
          'TikTok is not configured — set TIKTOK_ACCESS_TOKEN (TikTok for Developers app with the video.upload scope)',
      };
    }
    try {
      const authHeaders = {
        Authorization: `Bearer ${this.config.tiktokAccessToken as string}`,
        'Content-Type': 'application/json',
      };
      const postText = buildPostText(input.caption, input.hashtags);
      const initiated = await this.fetchImpl(`${TIKTOK_API_BASE_URL}/content/init/`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          media_type: 'PHOTO',
          post_mode: 'MEDIA_UPLOAD',
          post_info: {
            title: truncateTikTokText(postText, TIKTOK_PHOTO_TITLE_MAX_RUNES),
            description: truncateTikTokText(postText, TIKTOK_PHOTO_DESCRIPTION_MAX_RUNES),
          },
          source_info: {
            source: 'PULL_FROM_URL',
            photo_images: [input.imageUrl],
            photo_cover_index: 0,
          },
        }),
      });
      const initiatedBody = await readJsonBody(initiated);
      const publishId = tiktokDataField(initiatedBody).publish_id;
      if (!initiated.ok || typeof publishId !== 'string') {
        return {
          platform: 'tiktok',
          status: 'failed',
          error: tiktokErrorWithDetail(
            initiatedBody,
            `TikTok rejected the post (HTTP ${initiated.status})`,
          ),
        };
      }
      return await this.pollPublishStatus(publishId, authHeaders);
    } catch (error) {
      logger.warn({ error }, 'TikTok publish failed');
      return {
        platform: 'tiktok',
        status: 'failed',
        error: 'TikTok could not be reached — try again later',
      };
    }
  }

  /**
   * Polls the publish status until TikTok reports a terminal state.
   * Terminal states for our MEDIA_UPLOAD photo flow:
   * - PUBLISH_COMPLETE: the post went live (only reachable for
   *   DIRECT_POST, or after the creator posts the draft from the app).
   * - SEND_TO_USER_INBOX: TikTok delivered the photo as a draft to the
   *   creator's TikTok app inbox — this is the success state for
   *   MEDIA_UPLOAD. It must NOT be treated as "still processing":
   *   PUBLISH_COMPLETE only follows if the creator opens the inbox
   *   notification and posts from the app, which may be much later or
   *   never, so waiting for it always ends in a false timeout.
   * - FAILED: TikTok rejected the post (fail_reason in the body).
   * Anything else (PROCESSING_DOWNLOAD, PROCESSING_UPLOAD) means the
   * post is still processing, so polling continues up to the limit.
   */
  private async pollPublishStatus(
    publishId: string,
    authHeaders: Record<string, string>,
  ): Promise<SocialPublishResult> {
    for (let attempt = 0; attempt < TIKTOK_MAX_POLL_ATTEMPTS; attempt += 1) {
      const statusResponse = await this.fetchImpl(`${TIKTOK_API_BASE_URL}/status/fetch/`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ publish_id: publishId }),
      });
      const statusBody = await readJsonBody(statusResponse);
      const publishStatus = tiktokDataField(statusBody).status;
      if (publishStatus === 'PUBLISH_COMPLETE') {
        return { platform: 'tiktok', status: 'published', externalPostId: publishId };
      }
      if (publishStatus === 'SEND_TO_USER_INBOX') {
        return { platform: 'tiktok', status: 'draft', externalPostId: publishId };
      }
      if (publishStatus === 'FAILED') {
        return {
          platform: 'tiktok',
          status: 'failed',
          error: tiktokErrorWithDetail(
            statusBody,
            'TikTok failed to publish the post — check the video and try again',
          ),
        };
      }
      if (!statusResponse.ok) {
        return {
          platform: 'tiktok',
          status: 'failed',
          error:
            providerErrorMessage(statusBody) ??
            `TikTok status check failed (HTTP ${statusResponse.status})`,
        };
      }
      if (attempt < TIKTOK_MAX_POLL_ATTEMPTS - 1) {
        await sleep(this.pollDelayMs);
      }
    }
    return {
      platform: 'tiktok',
      status: 'failed',
      error:
        'TikTok publish timed out — the post status never completed. ' +
        'Check the TikTok app inbox — the draft may still arrive there.',
    };
  }
}

/** Builds the publisher for one platform (fetch is injectable for tests). */
export function buildPublisher(
  platform: SocialPlatform,
  fetchImpl?: FetchImplementation,
  config?: SocialPublisherConfig,
): SocialPublisher {
  const resolvedConfig = config ?? readSocialPublisherConfig();
  if (platform === 'instagram') {
    return new InstagramPublisher(fetchImpl, resolvedConfig);
  }
  if (platform === 'facebook') {
    return new FacebookPublisher(fetchImpl, resolvedConfig);
  }
  return new TikTokPublisher(fetchImpl, resolvedConfig);
}

/** Which platforms are configured right now (booleans only — never tokens). */
export function socialPublisherConfig(
  config: SocialPublisherConfig = readSocialPublisherConfig(),
): Record<SocialPlatform, boolean> {
  return {
    instagram: new InstagramPublisher(fetch, config).isConfigured(),
    facebook: new FacebookPublisher(fetch, config).isConfigured(),
    tiktok: new TikTokPublisher(fetch, config).isConfigured(),
  };
}
