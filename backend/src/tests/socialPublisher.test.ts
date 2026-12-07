import express, { type Express } from 'express';
import { type MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { errorHandler } from '../middleware/errorHandler';
import { notFound } from '../middleware/notFound';
import { RefreshTokenModel } from '../modules/auth/refreshToken.model';
import { SocialPostModel } from '../modules/social-publisher/socialPost.model';
import { socialPublisherRoutes } from '../modules/social-publisher/socialPublisher.routes';
import {
  generateCaption,
  getSocialPost,
  listSocialPosts,
  publishPost,
} from '../modules/social-publisher/socialPublisher.service';
import { UserModel } from '../modules/users/user.model';
import {
  InstagramPublisher,
  TikTokPublisher,
  type FetchImplementation,
  type SocialPublisherConfig,
} from '../services/social/socialPublishers';
import { startStandaloneTestMongo, stopTestMongo } from './testMongo';
import { bearer, loginAs } from './helpers';

/**
 * Social Publisher tests. The routes are NOT mounted in app.ts yet
 * (the coordinator adds the mount line), so route tests run against a
 * small test-only Express app that mounts the module's router with the
 * real auth + error middleware — tokens come from the real app's login,
 * so auth behaviour is genuine. Publish calls never touch the real
 * Meta/TikTok APIs: every test injects a mock fetch.
 *
 * NOTE: these tests run with NODE_ENV=test and AI_PROVIDER=stub, so
 * caption generation uses the deterministic stub provider.
 */

const app = createApp();

/** Test-only app mounting just the social-publisher router. */
const socialApp: Express = express();
socialApp.use(express.json({ limit: '1mb' }));
socialApp.use('/api/v1/admin/social-publisher', socialPublisherRoutes);
socialApp.use(notFound);
socialApp.use(errorHandler);

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await startStandaloneTestMongo();
  await UserModel.ensureIndexes();
  await RefreshTokenModel.ensureIndexes();
  await SocialPostModel.ensureIndexes();
}, 300_000);

afterAll(async () => {
  await stopTestMongo(mongoServer);
});

beforeEach(async () => {
  await UserModel.deleteMany({});
  await RefreshTokenModel.deleteMany({});
  await SocialPostModel.deleteMany({});
});

const TEST_IMAGE_URL = 'https://images.example.com/course-launch.jpg';

const TEST_PUBLISHER_CONFIG: SocialPublisherConfig = {
  metaPageAccessToken: 'test-meta-token',
  metaPageId: 'test-page-id',
  metaInstagramBusinessAccountId: 'test-ig-account-id',
  tiktokAccessToken: 'test-tiktok-token',
};

/** Minimal Response-like mock fetch that routes by URL. */
function buildMockFetch(
  handlers: Array<{
    match: (url: string, method: string) => boolean;
    status: number;
    body: unknown;
  }>,
): FetchImplementation {
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = handlers.find((candidate) => candidate.match(input, method));
    if (handler === undefined) {
      return new Response(JSON.stringify({ error: { message: 'Unexpected call' } }), {
        status: 500,
      });
    }
    return new Response(JSON.stringify(handler.body), { status: handler.status });
  };
}

/** Mock fetch where every platform publish succeeds. */
function buildSuccessFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('/photos') && method === 'POST',
      status: 200,
      body: { id: 'fb-post-1' },
    },
    {
      match: (url, method) => url.includes('/media_publish') && method === 'POST',
      status: 200,
      body: { id: 'ig-post-1' },
    },
    {
      match: (url, method) => url.includes('/media') && method === 'POST',
      status: 200,
      body: { id: 'ig-container-1' },
    },
    {
      match: (url, method) => url.includes('fields=status_code') && method === 'GET',
      status: 200,
      body: { status_code: 'FINISHED' },
    },
    {
      match: (url, method) => url === TEST_IMAGE_URL && method === 'GET',
      status: 200,
      body: {},
    },
    {
      match: (url, method) => url.includes('content/init') && method === 'POST',
      status: 200,
      body: {
        data: { publish_id: 'tiktok-post-1' },
        error: { code: 'ok', message: '' },
      },
    },
    {
      match: (url, method) => url.includes('status/fetch') && method === 'POST',
      status: 200,
      body: {
        data: { status: 'PUBLISH_COMPLETE' },
        error: { code: 'ok', message: '' },
      },
    },
  ]);
}

/** Mock fetch where Facebook rejects the post (bad token). */
function buildFacebookFailureFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('/photos') && method === 'POST',
      status: 400,
      body: { error: { message: 'Invalid OAuth access token' } },
    },
  ]);
}

/** Mock fetch where TikTok rejects the init call (bad token). */
function buildTikTokInitFailureFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('content/init') && method === 'POST',
      status: 400,
      body: { error: { code: 'access_token_invalid', message: 'Invalid TikTok access token' } },
    },
  ]);
}

/** Mock fetch where TikTok accepts the init call but the publish fails. */
function buildTikTokStatusFailedFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('content/init') && method === 'POST',
      status: 200,
      body: {
        data: { publish_id: 'tiktok-post-2' },
        error: { code: 'ok', message: '' },
      },
    },
    {
      match: (url, method) => url.includes('status/fetch') && method === 'POST',
      status: 200,
      body: {
        data: { status: 'FAILED' },
        error: { code: 'ok', message: '' },
      },
    },
  ]);
}

/** Mock fetch where TikTok delivers the photo as an inbox draft (MEDIA_UPLOAD). */
function buildTikTokInboxFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('content/init') && method === 'POST',
      status: 200,
      body: {
        data: { publish_id: 'tiktok-post-4' },
        error: { code: 'ok', message: '' },
      },
    },
    {
      match: (url, method) => url.includes('status/fetch') && method === 'POST',
      status: 200,
      body: {
        data: { status: 'SEND_TO_USER_INBOX' },
        error: { code: 'ok', message: '' },
      },
    },
  ]);
}

/** Mock fetch where TikTok never finishes processing (poll timeout). */
function buildTikTokNeverCompletesFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method) => url.includes('content/init') && method === 'POST',
      status: 200,
      body: {
        data: { publish_id: 'tiktok-post-3' },
        error: { code: 'ok', message: '' },
      },
    },
    {
      match: (url, method) => url.includes('status/fetch') && method === 'POST',
      status: 200,
      body: {
        data: { status: 'PROCESSING' },
        error: { code: 'ok', message: '' },
      },
    },
  ]);
}

describe('social caption generation (service)', () => {
  it('generates a caption + hashtags from the stub AI provider', async () => {
    const result = await generateCaption({
      imageUrl: TEST_IMAGE_URL,
      context: 'New TypeScript course launch',
    });
    expect(result.caption).toContain('New TypeScript course launch');
    expect(result.hashtags).toContain('#DFLearn');
    expect(result.provider).toBe('stub');
  });

  it('returns 503 AI_NOT_CONFIGURED when no AI provider is available', async () => {
    await expect(
      generateCaption(
        { imageUrl: TEST_IMAGE_URL, context: 'Launch' },
        { aiProvider: null },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_NOT_CONFIGURED' });
  });

  it('passes an uploaded image to the provider', async () => {
    const imageBase64 = Buffer.from('fake-image-bytes').toString('base64');
    const result = await generateCaption({
      imageBase64,
      imageMimeType: 'image/png',
      context: 'Certificate celebration',
    });
    expect(result.caption).toContain('Certificate celebration');
  });
});

describe('social publishing (service, mocked fetch)', () => {
  it('publishes to Facebook and records the post in history', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Our new course is live!',
        hashtags: ['DFLearn'],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      { fetchImpl: buildSuccessFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms).toHaveLength(1);
    expect(view.platforms[0]?.status).toBe('published');
    expect(view.platforms[0]?.externalPostId).toBe('fb-post-1');
    expect(view.imageUrl).toBe(TEST_IMAGE_URL);
    const stored = await SocialPostModel.findOne({}).exec();
    expect(stored).not.toBeNull();
    expect(stored?.platforms[0]?.status).toBe('published');
  });

  it('publishes to Instagram via the two-step container flow', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Learn with us',
        hashtags: [],
        platforms: ['instagram'],
        aiGenerated: true,
      },
      { fetchImpl: buildSuccessFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('published');
    expect(view.platforms[0]?.externalPostId).toBe('ig-post-1');
    expect(view.aiGenerated).toBe(true);
  });

  it('waits for the Instagram container to finish before publishing', async () => {
    const admin = await loginAs(app, 'admin');
    let statusChecks = 0;
    const pollingFetch: FetchImplementation = async (input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input.includes('/media_publish') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'ig-post-2' }), { status: 200 });
      }
      if (input.endsWith('/media') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'ig-container-2' }), { status: 200 });
      }
      if (input.includes('fields=status_code') && method === 'GET') {
        statusChecks += 1;
        const statusCode = statusChecks === 1 ? 'IN_PROGRESS' : 'FINISHED';
        return new Response(JSON.stringify({ status_code: statusCode }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Unexpected call' } }), {
        status: 500,
      });
    };
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Learn with us',
        hashtags: [],
        platforms: ['instagram'],
        aiGenerated: false,
      },
      { fetchImpl: pollingFetch, publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('published');
    expect(view.platforms[0]?.externalPostId).toBe('ig-post-2');
    expect(statusChecks).toBeGreaterThanOrEqual(2);
  });

  it('records an Instagram container processing error as failed', async () => {
    const admin = await loginAs(app, 'admin');
    const errorFetch: FetchImplementation = async (input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input.endsWith('/media') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'ig-container-3' }), { status: 200 });
      }
      if (input.includes('fields=status_code') && method === 'GET') {
        return new Response(JSON.stringify({ status_code: 'ERROR' }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: { message: 'Unexpected call' } }), {
        status: 500,
      });
    };
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Learn with us',
        hashtags: [],
        platforms: ['instagram'],
        aiGenerated: false,
      },
      { fetchImpl: errorFetch, publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('failed');
    expect(view.platforms[0]?.error).toContain('could not process');
  });

  it('records an Instagram container timeout as failed instead of publishing', async () => {
    const timeoutFetch: FetchImplementation = async (input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (input.endsWith('/media') && method === 'POST') {
        return new Response(JSON.stringify({ id: 'ig-container-4' }), { status: 200 });
      }
      if (input.includes('fields=status_code') && method === 'GET') {
        return new Response(JSON.stringify({ status_code: 'IN_PROGRESS' }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Unexpected call' } }), {
        status: 500,
      });
    };
    const publisher = new InstagramPublisher(timeoutFetch, TEST_PUBLISHER_CONFIG, 0);
    const result = await publisher.publish({
      imageUrl: TEST_IMAGE_URL,
      caption: 'Learn with us',
      hashtags: [],
    });
    expect(result.status).toBe('failed');
    expect(result.error).toContain('still processing');
  });

  it('publishes to TikTok via the init + status-poll flow', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'New course announcement',
        hashtags: ['OnlineLearning'],
        platforms: ['tiktok'],
        aiGenerated: false,
      },
      { fetchImpl: buildSuccessFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('published');
    expect(view.platforms[0]?.externalPostId).toBe('tiktok-post-1');
    const stored = await SocialPostModel.findOne({}).exec();
    expect(stored?.platforms[0]?.status).toBe('published');
  });

  it('sends media_type PHOTO + MEDIA_UPLOAD with a 90-rune title to TikTok', async () => {
    const admin = await loginAs(app, 'admin');
    const longCaption = 'New course announcement '.repeat(10).trim();
    const capturedBodies: Array<Record<string, unknown>> = [];
    const capturingFetch: FetchImplementation = async (input, init) => {
      if (input.includes('content/init') && (init?.method ?? 'GET').toUpperCase() === 'POST') {
        capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      }
      return buildSuccessFetch()(input, init);
    };
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: longCaption,
        hashtags: ['OnlineLearning'],
        platforms: ['tiktok'],
        aiGenerated: false,
      },
      { fetchImpl: capturingFetch, publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('published');
    expect(capturedBodies).toHaveLength(1);
    const initBody = capturedBodies[0] as {
      media_type: string;
      post_mode: string;
      post_info: { title: string; description: string; privacy_level?: string };
      source_info: { source: string; photo_images: string[]; photo_cover_index: number };
    };
    expect(initBody.media_type).toBe('PHOTO');
    expect(initBody.post_mode).toBe('MEDIA_UPLOAD');
    expect(initBody.post_info.title.length).toBeLessThanOrEqual(90);
    expect(initBody.post_info.description).toContain('New course announcement');
    expect(initBody.post_info.privacy_level).toBeUndefined();
    expect(initBody.source_info.source).toBe('PULL_FROM_URL');
    expect(initBody.source_info.photo_images).toEqual([TEST_IMAGE_URL]);
    expect(initBody.source_info.photo_cover_index).toBe(0);
  });

  it('records a TikTok init rejection as failed — never a fake success', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Test post',
        hashtags: [],
        platforms: ['tiktok'],
        aiGenerated: false,
      },
      { fetchImpl: buildTikTokInitFailureFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('failed');
    expect(view.platforms[0]?.externalPostId).toBeUndefined();
    expect(view.platforms[0]?.error).toContain('Invalid TikTok access token');
    const stored = await SocialPostModel.findOne({}).exec();
    expect(stored?.platforms[0]?.status).toBe('failed');
  });

  it('records a TikTok FAILED publish status as failed', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Test post',
        hashtags: [],
        platforms: ['tiktok'],
        aiGenerated: false,
      },
      { fetchImpl: buildTikTokStatusFailedFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('failed');
    expect(view.platforms[0]?.externalPostId).toBeUndefined();
    expect(view.platforms[0]?.error).toContain('TikTok failed to publish');
  });

  it('records a TikTok publish timeout as failed when the status never completes', async () => {
    const publisher = new TikTokPublisher(
      buildTikTokNeverCompletesFetch(),
      TEST_PUBLISHER_CONFIG,
      0,
    );
    const result = await publisher.publish({
      imageUrl: TEST_IMAGE_URL,
      caption: 'Test post',
      hashtags: [],
    });
    expect(result.status).toBe('failed');
    expect(result.error).toContain('timed out');
    expect(result.error).toContain('inbox');
  });

  it('records SEND_TO_USER_INBOX as a draft, not a timeout', async () => {
    const publisher = new TikTokPublisher(
      buildTikTokInboxFetch(),
      TEST_PUBLISHER_CONFIG,
      0,
    );
    const result = await publisher.publish({
      imageUrl: TEST_IMAGE_URL,
      caption: 'Test post',
      hashtags: [],
    });
    expect(result.status).toBe('draft');
    expect(result.externalPostId).toBe('tiktok-post-4');
    expect(result.error).toBeUndefined();
  });

  it('returns 503 when TikTok alone is requested and no token is configured', async () => {
    const admin = await loginAs(app, 'admin');
    await expect(
      publishPost(
        admin.userId,
        {
          imageUrl: TEST_IMAGE_URL,
          caption: 'Test post',
          hashtags: [],
          platforms: ['tiktok'],
          aiGenerated: false,
        },
        { fetchImpl: buildSuccessFetch(), publisherConfig: {} },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(await SocialPostModel.countDocuments({}).exec()).toBe(0);
  });

  it('refuses a TikTok publish for a base64 upload with no public URL', async () => {
    const admin = await loginAs(app, 'admin');
    await expect(
      publishPost(
        admin.userId,
        {
          imageBase64: Buffer.from('tiny-image').toString('base64'),
          imageMimeType: 'image/jpeg',
          caption: 'Uploaded image post',
          hashtags: [],
          platforms: ['tiktok'],
          aiGenerated: false,
        },
        {
          fetchImpl: buildSuccessFetch(),
          publisherConfig: TEST_PUBLISHER_CONFIG,
          imageSaver: async () => ({ storageKey: 'social-images/test.jpg', publicUrl: null }),
        },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(await SocialPostModel.countDocuments({}).exec()).toBe(0);
  });

  it('records a provider rejection as failed — never a fake success', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Test post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      { fetchImpl: buildFacebookFailureFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    expect(view.platforms[0]?.status).toBe('failed');
    expect(view.platforms[0]?.externalPostId).toBeUndefined();
    expect(view.platforms[0]?.error).toContain('Invalid OAuth access token');
    const stored = await SocialPostModel.findOne({}).exec();
    expect(stored?.platforms[0]?.status).toBe('failed');
  });

  it('returns 503 when no requested platform is configured', async () => {
    const admin = await loginAs(app, 'admin');
    await expect(
      publishPost(
        admin.userId,
        {
          imageUrl: TEST_IMAGE_URL,
          caption: 'Test post',
          hashtags: [],
          platforms: ['facebook', 'instagram'],
          aiGenerated: false,
        },
        { fetchImpl: buildSuccessFetch(), publisherConfig: {} },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(await SocialPostModel.countDocuments({}).exec()).toBe(0);
  });

  it('stores a base64 upload and publishes its public URL', async () => {
    const admin = await loginAs(app, 'admin');
    const seenUrls: string[] = [];
    const capturingFetch: FetchImplementation = async (input, init) => {
      const bodyText = typeof init?.body === 'string' ? init.body : '';
      if (bodyText.includes('images.example.com/uploaded.jpg')) {
        seenUrls.push('images.example.com/uploaded.jpg');
      }
      return buildSuccessFetch()(input, init);
    };
    const view = await publishPost(
      admin.userId,
      {
        imageBase64: Buffer.from('tiny-image').toString('base64'),
        imageMimeType: 'image/jpeg',
        caption: 'Uploaded image post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      {
        fetchImpl: capturingFetch,
        publisherConfig: TEST_PUBLISHER_CONFIG,
        imageSaver: async () => ({
          storageKey: 'social-images/test.jpg',
          publicUrl: 'https://images.example.com/uploaded.jpg',
        }),
      },
    );
    expect(view.imageUrl).toBe('https://images.example.com/uploaded.jpg');
    expect(view.platforms[0]?.status).toBe('published');
    expect(seenUrls).toContain('images.example.com/uploaded.jpg');
  });

  it('refuses a base64 upload with no public URL instead of failing at the provider', async () => {
    const admin = await loginAs(app, 'admin');
    await expect(
      publishPost(
        admin.userId,
        {
          imageBase64: Buffer.from('tiny-image').toString('base64'),
          imageMimeType: 'image/jpeg',
          caption: 'Uploaded image post',
          hashtags: [],
          platforms: ['instagram'],
          aiGenerated: false,
        },
        {
          fetchImpl: buildSuccessFetch(),
          publisherConfig: TEST_PUBLISHER_CONFIG,
          imageSaver: async () => ({ storageKey: 'social-images/test.jpg', publicUrl: null }),
        },
      ),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('lists history and loads one post; unknown id is 404', async () => {
    const admin = await loginAs(app, 'admin');
    const view = await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'History post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      { fetchImpl: buildSuccessFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );
    const listed = await listSocialPosts({ page: 1, limit: 12 });
    expect(listed.posts).toHaveLength(1);
    expect(listed.posts[0]?.id).toBe(view.id);
    expect(listed.pagination.totalItems).toBe(1);
    const loaded = await getSocialPost(view.id);
    expect(loaded.caption).toBe('History post');
    await expect(getSocialPost('000000000000000000000000')).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
  });
});

describe('social publisher routes', () => {
  it('rejects anonymous requests with 401', async () => {
    const response = await request(socialApp).get(
      '/api/v1/admin/social-publisher/config',
    );
    expect(response.status).toBe(401);
  });

  it('rejects non-admin users with 403', async () => {
    const student = await loginAs(app, 'student');
    const response = await request(socialApp)
      .post('/api/v1/admin/social-publisher/caption')
      .set(bearer(student.token))
      .send({ imageUrl: TEST_IMAGE_URL, context: 'Launch' });
    expect(response.status).toBe(403);
  });

  it('reports platform configuration as booleans only (no tokens)', async () => {
    const admin = await loginAs(app, 'admin');
    const response = await request(socialApp)
      .get('/api/v1/admin/social-publisher/config')
      .set(bearer(admin.token));
    expect(response.status).toBe(200);
    expect(response.body.data.config.platforms).toEqual({
      instagram: false,
      facebook: false,
      tiktok: false,
    });
    expect(JSON.stringify(response.body)).not.toContain('test-meta-token');
  });

  it('generates a caption for an admin via the stub provider', async () => {
    const admin = await loginAs(app, 'admin');
    const response = await request(socialApp)
      .post('/api/v1/admin/social-publisher/caption')
      .set(bearer(admin.token))
      .send({ imageUrl: TEST_IMAGE_URL, context: 'New course launch' });
    expect(response.status).toBe(200);
    expect(response.body.data.caption.caption).toContain('New course launch');
    expect(response.body.data.caption.provider).toBe('stub');
  });

  it('returns 503 on publish when no platform is configured', async () => {
    const admin = await loginAs(app, 'admin');
    const response = await request(socialApp)
      .post('/api/v1/admin/social-publisher/publish')
      .set(bearer(admin.token))
      .send({
        imageUrl: TEST_IMAGE_URL,
        caption: 'Test post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      });
    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('validates publish input: empty platforms and missing image are 400', async () => {
    const admin = await loginAs(app, 'admin');
    const noPlatforms = await request(socialApp)
      .post('/api/v1/admin/social-publisher/publish')
      .set(bearer(admin.token))
      .send({
        imageUrl: TEST_IMAGE_URL,
        caption: 'Test post',
        hashtags: [],
        platforms: [],
        aiGenerated: false,
      });
    expect(noPlatforms.status).toBe(400);
    const noImage = await request(socialApp)
      .post('/api/v1/admin/social-publisher/publish')
      .set(bearer(admin.token))
      .send({
        caption: 'Test post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      });
    expect(noImage.status).toBe(400);
  });

  it('lists empty history, then the published post after a service publish', async () => {
    const admin = await loginAs(app, 'admin');
    const empty = await request(socialApp)
      .get('/api/v1/admin/social-publisher/posts')
      .set(bearer(admin.token));
    expect(empty.status).toBe(200);
    expect(empty.body.data.posts).toHaveLength(0);

    await publishPost(
      admin.userId,
      {
        imageUrl: TEST_IMAGE_URL,
        caption: 'Route history post',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      { fetchImpl: buildSuccessFetch(), publisherConfig: TEST_PUBLISHER_CONFIG },
    );

    const listed = await request(socialApp)
      .get('/api/v1/admin/social-publisher/posts')
      .set(bearer(admin.token));
    expect(listed.status).toBe(200);
    expect(listed.body.data.posts).toHaveLength(1);
    expect(listed.body.data.posts[0].caption).toBe('Route history post');

    const unknown = await request(socialApp)
      .get('/api/v1/admin/social-publisher/posts/000000000000000000000000')
      .set(bearer(admin.token));
    expect(unknown.status).toBe(404);
  });
});
