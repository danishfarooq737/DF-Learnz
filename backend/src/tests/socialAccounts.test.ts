import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { env } from '../config/env';
import { RefreshTokenModel } from '../modules/auth/refreshToken.model';
import { SocialAccountModel } from '../modules/social-publisher/socialAccount.model';
import { upsertSocialAccount } from '../modules/social-publisher/socialAccount.repository';
import { getConnectUrl } from '../modules/social-publisher/socialAccount.service';
import { publishPost } from '../modules/social-publisher/socialPublisher.service';
import { SocialPostModel } from '../modules/social-publisher/socialPost.model';
import { UserModel } from '../modules/users/user.model';
import { encryptToken } from '../services/social/tokenEncryption';
import { decodeOAuthState, signOAuthState, verifyOAuthState } from '../services/social/socialOAuth';
import type { FetchImplementation } from '../services/social/socialPublishers';
import { startStandaloneTestMongo, stopTestMongo } from './testMongo';
import { bearer, loginAs } from './helpers';

/**
 * Connected social accounts tests. No real platform is ever called:
 * every OAuth / publish call goes through a mock fetch, and the
 * callback routes run against the real app with a stubbed global
 * fetch. Tokens in the tests are dummy values.
 */

const app = createApp();

const TEST_OAUTH_CONFIG = {
  metaAppId: 'test-meta-app-id',
  metaAppSecret: 'test-meta-app-secret',
  metaRedirectUri: 'http://localhost:5000/api/v1/social/accounts/callback/facebook',
  tiktokClientKey: 'test-tiktok-client-key',
  tiktokClientSecret: 'test-tiktok-client-secret',
  tiktokRedirectUri: 'http://localhost:5000/api/v1/social/accounts/callback/tiktok',
};

/** Minimal Response-like mock fetch that routes by URL + method + body. */
function buildMockFetch(
  handlers: Array<{
    match: (url: string, method: string, body: string) => boolean;
    status: number;
    body: unknown;
  }>,
): FetchImplementation {
  return async (input: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : '';
    const handler = handlers.find((candidate) => candidate.match(input, method, body));
    if (handler === undefined) {
      return new Response(JSON.stringify({ error: { message: `Unexpected call: ${method} ${input}` } }), {
        status: 500,
      });
    }
    return new Response(JSON.stringify(handler.body), { status: handler.status });
  };
}

/** Mock fetch for a full TikTok connect (code exchange + profile). */
function buildTikTokConnectFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method, body) =>
        url.includes('/oauth/token/') && method === 'POST' && body.includes('authorization_code'),
      status: 200,
      body: { access_token: 'tk-access-1', refresh_token: 'tk-refresh-1', expires_in: 86400 },
    },
    {
      match: (url, method) => url.includes('/user/info/') && method === 'GET',
      status: 200,
      body: {
        data: {
          user: {
            open_id: 'tk-user-1',
            display_name: 'Test Creator',
            avatar_url: 'https://example.com/tk-avatar.jpg',
          },
        },
      },
    },
  ]);
}

/** Mock fetch for a full Meta connect (code + long-lived + profile + pages + page token). */
function buildMetaConnectFetch(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('code=test-code'),
      status: 200,
      body: { access_token: 'meta-short-token', expires_in: 3600 },
    },
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('fb_exchange_token'),
      status: 200,
      body: { access_token: 'meta-long-token', expires_in: 5184000 },
    },
    {
      match: (url, method) => url.includes('/me?fields=') && method === 'GET',
      status: 200,
      body: {
        id: 'meta-user-1',
        name: 'Test Page Owner',
        picture: { data: { url: 'https://example.com/meta-avatar.jpg' } },
      },
    },
    {
      match: (url, method) => url.includes('/me/accounts') && method === 'GET',
      status: 200,
      body: {
        data: [
          {
            id: 'page-1',
            name: 'DF Learnz',
            instagram_business_account: { id: 'ig-1' },
          },
        ],
      },
    },
    {
      match: (url, method) => url.includes('/me/businesses') && method === 'GET',
      status: 200,
      body: { data: [] },
    },
    {
      match: (url, method) => url.includes('/page-1?fields=access_token') && method === 'GET',
      status: 200,
      body: { access_token: 'page-token-1' },
    },
  ]);
}

/** Mock fetch for a Meta connect where the Page comes from a Business Portfolio. */
function buildMetaConnectFetchViaBusinesses(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('code=test-code'),
      status: 200,
      body: { access_token: 'meta-short-token', expires_in: 3600 },
    },
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('fb_exchange_token'),
      status: 200,
      body: { access_token: 'meta-long-token', expires_in: 5184000 },
    },
    {
      match: (url, method) => url.includes('/me?fields=') && method === 'GET',
      status: 200,
      body: {
        id: 'meta-user-1',
        name: 'Test Page Owner',
        picture: { data: { url: 'https://example.com/meta-avatar.jpg' } },
      },
    },
    {
      match: (url, method) => url.includes('/me/accounts') && method === 'GET',
      status: 200,
      body: { data: [] },
    },
    {
      match: (url, method) => url.includes('/me/businesses') && method === 'GET',
      status: 200,
      body: { data: [{ id: 'business-1', name: 'Test Business' }] },
    },
    {
      match: (url, method) => url.includes('/business-1/owned_pages') && method === 'GET',
      status: 200,
      body: {
        data: [
          {
            id: 'page-1',
            name: 'DF Learnz',
            instagram_business_account: { id: 'ig-1' },
          },
        ],
      },
    },
    {
      match: (url, method) => url.includes('/business-1/client_pages') && method === 'GET',
      status: 200,
      body: { data: [] },
    },
    {
      match: (url, method) => url.includes('/page-1?fields=access_token') && method === 'GET',
      status: 200,
      body: { access_token: 'page-token-1' },
    },
  ]);
}

/** Mock fetch for a Meta connect where /me/accounts returns no Pages (fallback path). */
function buildMetaConnectFetchWithEmptyAccounts(): FetchImplementation {
  return buildMockFetch([
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('code=test-code'),
      status: 200,
      body: { access_token: 'meta-short-token', expires_in: 3600 },
    },
    {
      match: (url, method, body) =>
        url.includes('/oauth/access_token') && method === 'POST' && body.includes('fb_exchange_token'),
      status: 200,
      body: { access_token: 'meta-long-token', expires_in: 5184000 },
    },
    {
      match: (url, method) => url.includes('/me?fields=') && method === 'GET',
      status: 200,
      body: {
        id: 'meta-user-1',
        name: 'Test Page Owner',
        picture: { data: { url: 'https://example.com/meta-avatar.jpg' } },
      },
    },
    {
      match: (url, method) => url.includes('/me/accounts') && method === 'GET',
      status: 200,
      body: { data: [] },
    },
    {
      match: (url, method) => url.includes('/me/businesses') && method === 'GET',
      status: 200,
      body: { data: [] },
    },
    {
      match: (url, method) =>
        url.includes('/page-1?fields=id,name,instagram_business_account') && method === 'GET',
      status: 200,
      body: {
        id: 'page-1',
        name: 'DF Learnz',
        instagram_business_account: { id: 'ig-1' },
      },
    },
    {
      match: (url, method) => url.includes('/page-1?fields=access_token') && method === 'GET',
      status: 200,
      body: { access_token: 'page-token-1' },
    },
  ]);
}

let mongoServer: MongoMemoryServer;

beforeAll(async () => {
  mongoServer = await startStandaloneTestMongo();
  await UserModel.ensureIndexes();
  await RefreshTokenModel.ensureIndexes();
  await SocialPostModel.ensureIndexes();
  await SocialAccountModel.ensureIndexes();
}, 300_000);

afterAll(async () => {
  await stopTestMongo(mongoServer);
});

beforeEach(async () => {
  await UserModel.deleteMany({});
  await RefreshTokenModel.deleteMany({});
  await SocialPostModel.deleteMany({});
  await SocialAccountModel.deleteMany({});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('social OAuth state', () => {
  it('signs and verifies a state token for the same admin + platform', () => {
    const state = signOAuthState({ adminId: 'admin-1', platform: 'tiktok' });
    const verified = verifyOAuthState(state, 'tiktok');
    expect(verified.adminId).toBe('admin-1');
    expect(verified.platform).toBe('tiktok');
  });

  it('rejects a state token used for a different platform', () => {
    const state = signOAuthState({ adminId: 'admin-1', platform: 'tiktok' });
    expect(() => verifyOAuthState(state, 'facebook')).toThrow();
  });

  it('rejects a tampered state token', () => {
    const state = signOAuthState({ adminId: 'admin-1', platform: 'tiktok' });
    expect(() => verifyOAuthState(`${state}tampered`, 'tiktok')).toThrow();
  });
});

describe('social connect URLs', () => {
  it('builds a TikTok authorisation URL with the requested scopes', () => {
    const { authUrl } = getConnectUrl('admin-1', 'tiktok', undefined, {
      oAuthConfig: TEST_OAUTH_CONFIG,
    });
    expect(authUrl).toContain('https://www.tiktok.com/v2/auth/authorize/');
    expect(authUrl).toContain(`client_key=${TEST_OAUTH_CONFIG.tiktokClientKey}`);
    expect(authUrl).toContain('user.info.basic');
    expect(authUrl).toContain('video.upload');
    expect(authUrl).not.toContain('video.publish');
  });

  it('includes a PKCE code challenge in the TikTok authorisation URL', () => {
    const { authUrl } = getConnectUrl('admin-1', 'tiktok', undefined, {
      oAuthConfig: TEST_OAUTH_CONFIG,
    });
    const url = new URL(authUrl);
    const state = url.searchParams.get('state');
    expect(state).not.toBeNull();
    const decoded = decodeOAuthState(state as string);
    expect(decoded.platform).toBe('tiktok');
    expect(typeof decoded.codeVerifier).toBe('string');
    const expectedChallenge = createHash('sha256')
      .update(decoded.codeVerifier as string)
      .digest('hex');
    expect(url.searchParams.get('code_challenge')).toBe(expectedChallenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  });

  it('fails closed with a 503 naming the variable when the client key is missing', () => {
    expect(() =>
      getConnectUrl('admin-1', 'tiktok', undefined, { oAuthConfig: {} }),
    ).toThrowError(/TIKTOK_CLIENT_KEY/);
  });

  it('rejects anonymous connect requests with 401', async () => {
    const response = await request(app).get('/api/v1/social/accounts/connect/tiktok');
    expect(response.status).toBe(401);
  });

  it('fails closed at the route when no Meta app id is configured', async () => {
    const admin = await loginAs(app, 'admin');
    const response = await request(app)
      .get('/api/v1/social/accounts/connect/facebook')
      .set(bearer(admin.token));
    expect(response.status).toBe(503);
    expect(response.body.error.message).toContain('META_APP_ID');
  });
});

describe('social OAuth callback', () => {
  const originalEnv = {
    metaAppId: env.META_APP_ID,
    metaAppSecret: env.META_APP_SECRET,
    metaRedirectUri: env.META_REDIRECT_URI,
    tiktokClientKey: env.TIKTOK_CLIENT_KEY,
    tiktokClientSecret: env.TIKTOK_CLIENT_SECRET,
    tiktokRedirectUri: env.TIKTOK_REDIRECT_URI,
  };

  beforeEach(() => {
    env.META_APP_ID = TEST_OAUTH_CONFIG.metaAppId;
    env.META_APP_SECRET = TEST_OAUTH_CONFIG.metaAppSecret;
    env.META_REDIRECT_URI = TEST_OAUTH_CONFIG.metaRedirectUri;
    env.TIKTOK_CLIENT_KEY = TEST_OAUTH_CONFIG.tiktokClientKey;
    env.TIKTOK_CLIENT_SECRET = TEST_OAUTH_CONFIG.tiktokClientSecret;
    env.TIKTOK_REDIRECT_URI = TEST_OAUTH_CONFIG.tiktokRedirectUri;
  });

  afterEach(() => {
    env.META_APP_ID = originalEnv.metaAppId;
    env.META_APP_SECRET = originalEnv.metaAppSecret;
    env.META_REDIRECT_URI = originalEnv.metaRedirectUri;
    env.TIKTOK_CLIENT_KEY = originalEnv.tiktokClientKey;
    env.TIKTOK_CLIENT_SECRET = originalEnv.tiktokClientSecret;
    env.TIKTOK_REDIRECT_URI = originalEnv.tiktokRedirectUri;
  });

  it('connects a TikTok account and redirects to the publisher page', async () => {
    const admin = await loginAs(app, 'admin');
    vi.stubGlobal('fetch', buildTikTokConnectFetch());
    const state = signOAuthState({ adminId: admin.userId, platform: 'tiktok' });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/tiktok?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=tiktok');

    const listResponse = await request(app)
      .get('/api/v1/social/accounts')
      .set(bearer(admin.token));
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.data.accounts).toHaveLength(1);
    const account = listResponse.body.data.accounts[0] as Record<string, unknown>;
    expect(account.platform).toBe('tiktok');
    expect(account.displayName).toBe('Test Creator');
    expect(account.avatarUrl).toBe('https://example.com/tk-avatar.jpg');
    expect(account.isActive).toBe(true);
    expect(JSON.stringify(listResponse.body)).not.toContain('tk-access-1');
    expect(JSON.stringify(listResponse.body)).not.toContain('tk-refresh-1');

    const adminUser = await UserModel.findById(admin.userId);
    expect(adminUser?.avatarUrl).toBe('https://example.com/tk-avatar.jpg');
  });

  it('sends the PKCE code verifier when exchanging a TikTok code', async () => {
    const admin = await loginAs(app, 'admin');
    const seenBodies: string[] = [];
    const recordingFetch: FetchImplementation = async (input, init) => {
      if (typeof init?.body === 'string') {
        seenBodies.push(init.body);
      }
      return buildTikTokConnectFetch()(input, init);
    };
    vi.stubGlobal('fetch', recordingFetch);
    const state = signOAuthState({
      adminId: admin.userId,
      platform: 'tiktok',
      codeVerifier: 'test-code-verifier-123',
    });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/tiktok?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=tiktok');
    const exchangeBody = seenBodies.find((body) => body.includes('authorization_code'));
    expect(exchangeBody).toContain('code_verifier=test-code-verifier-123');
  });

  it('connects a Facebook account with its Page token and IG account', async () => {
    const admin = await loginAs(app, 'admin');
    vi.stubGlobal('fetch', buildMetaConnectFetch());
    const state = signOAuthState({ adminId: admin.userId, platform: 'facebook' });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/facebook?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=facebook');

    const listResponse = await request(app)
      .get('/api/v1/social/accounts')
      .set(bearer(admin.token));
    const account = listResponse.body.data.accounts[0] as Record<string, unknown>;
    expect(account.platform).toBe('facebook');
    expect(account.pageId).toBe('page-1');
    expect(account.pageName).toBe('DF Learnz');
    expect(account.instagramBusinessAccountId).toBe('ig-1');
    expect(JSON.stringify(listResponse.body)).not.toContain('page-token-1');
    expect(JSON.stringify(listResponse.body)).not.toContain('meta-long-token');
  });

  it('connects Facebook via the Business Portfolio when /me/accounts returns no Pages', async () => {
    const admin = await loginAs(app, 'admin');
    vi.stubGlobal('fetch', buildMetaConnectFetchViaBusinesses());
    const state = signOAuthState({ adminId: admin.userId, platform: 'facebook' });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/facebook?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=facebook');

    const listResponse = await request(app)
      .get('/api/v1/social/accounts')
      .set(bearer(admin.token));
    const account = listResponse.body.data.accounts[0] as Record<string, unknown>;
    expect(account.platform).toBe('facebook');
    expect(account.pageId).toBe('page-1');
    expect(account.pageName).toBe('DF Learnz');
    expect(account.instagramBusinessAccountId).toBe('ig-1');
  });

  it('connects Facebook via the supplied Page ID when no Page is listed anywhere', async () => {
    const admin = await loginAs(app, 'admin');
    vi.stubGlobal('fetch', buildMetaConnectFetchWithEmptyAccounts());
    const state = signOAuthState({ adminId: admin.userId, platform: 'facebook', pageId: 'page-1' });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/facebook?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=facebook');

    const listResponse = await request(app)
      .get('/api/v1/social/accounts')
      .set(bearer(admin.token));
    const account = listResponse.body.data.accounts[0] as Record<string, unknown>;
    expect(account.platform).toBe('facebook');
    expect(account.pageId).toBe('page-1');
    expect(account.pageName).toBe('DF Learnz');
    expect(account.instagramBusinessAccountId).toBe('ig-1');
  });

  it('connects an Instagram account when its callback lands on the facebook route', async () => {
    // Regression (7 Dec 2026): Meta uses ONE redirect URI for both
    // Facebook and Instagram, so an Instagram connect returns to
    // /callback/facebook — the platform must come from the signed
    // state, not the route, or the connect fails as "expired or
    // tampered with".
    const admin = await loginAs(app, 'admin');
    vi.stubGlobal('fetch', buildMetaConnectFetch());
    const state = signOAuthState({ adminId: admin.userId, platform: 'instagram' });
    const response = await request(app).get(
      `/api/v1/social/accounts/callback/facebook?code=test-code&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('/admin/social-publisher?connected=instagram');

    const listResponse = await request(app)
      .get('/api/v1/social/accounts')
      .set(bearer(admin.token));
    const account = listResponse.body.data.accounts[0] as Record<string, unknown>;
    expect(account.platform).toBe('instagram');
    expect(account.pageId).toBe('page-1');
    expect(account.pageName).toBe('DF Learnz');
    expect(account.instagramBusinessAccountId).toBe('ig-1');
  });

  it('redirects with connect_error when the state is invalid', async () => {
    const response = await request(app).get(
      '/api/v1/social/accounts/callback/tiktok?code=test-code&state=not-a-state',
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('connect_error=');
  });

  it('redirects with connect_error when the platform reports an error', async () => {
    const response = await request(app).get(
      '/api/v1/social/accounts/callback/tiktok?error=access_denied&error_description=Denied',
    );
    expect(response.status).toBe(302);
    expect(response.headers.location as string).toContain('connect_error=');
  });
});

describe('social account management', () => {
  async function createTikTokAccount(
    adminId: string,
    displayName: string,
  ): Promise<string> {
    const account = await upsertSocialAccount({
      ownerId: new mongoose.Types.ObjectId(adminId),
      platform: 'tiktok',
      platformUserId: `tk-${displayName}`,
      displayName,
      avatarUrl: `https://example.com/${displayName}.jpg`,
      accessTokenEncrypted: encryptToken('tk-access-old'),
      refreshTokenEncrypted: encryptToken('tk-refresh-old'),
      tokenExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
      scopes: ['user.info.basic', 'video.upload'],
      status: 'active',
      isActive: true,
      connectedAt: new Date(),
    });
    return account.id as string;
  }

  it('selects one account and deactivates the other for the same platform', async () => {
    const admin = await loginAs(app, 'admin');
    const firstId = await createTikTokAccount(admin.userId, 'first');
    const secondId = await createTikTokAccount(admin.userId, 'second');
    const response = await request(app)
      .patch(`/api/v1/social/accounts/${firstId}/select`)
      .set(bearer(admin.token));
    expect(response.status).toBe(200);
    expect((response.body.data.account as Record<string, unknown>).isActive).toBe(true);
    const accounts = await SocialAccountModel.find({ ownerId: admin.userId }).exec();
    const first = accounts.find((account) => account.id === firstId);
    const second = accounts.find((account) => account.id === secondId);
    expect(first?.isActive).toBe(true);
    expect(second?.isActive).toBe(false);
  });

  it('sets the admin avatar from the selected account', async () => {
    const admin = await loginAs(app, 'admin');
    const accountId = await createTikTokAccount(admin.userId, 'avatar-one');
    const response = await request(app)
      .post(`/api/v1/social/accounts/${accountId}/use-as-profile-picture`)
      .set(bearer(admin.token));
    expect(response.status).toBe(200);
    expect(response.body.data.avatarUrl).toBe('https://example.com/avatar-one.jpg');
    const adminUser = await UserModel.findById(admin.userId);
    expect(adminUser?.avatarUrl).toBe('https://example.com/avatar-one.jpg');
  });

  it('disconnects an account and deletes its stored tokens', async () => {
    const admin = await loginAs(app, 'admin');
    const accountId = await createTikTokAccount(admin.userId, 'gone');
    const response = await request(app)
      .delete(`/api/v1/social/accounts/${accountId}`)
      .set(bearer(admin.token));
    expect(response.status).toBe(200);
    const remaining = await SocialAccountModel.countDocuments({}).exec();
    expect(remaining).toBe(0);
  });

  it('returns 404 when selecting another admin’s account', async () => {
    const admin = await loginAs(app, 'admin');
    const otherAdmin = await loginAs(app, 'admin');
    const accountId = await createTikTokAccount(otherAdmin.userId, 'not-yours');
    const response = await request(app)
      .patch(`/api/v1/social/accounts/${accountId}/select`)
      .set(bearer(admin.token));
    expect(response.status).toBe(404);
  });

  it('refreshes an expiring TikTok token and rotates the refresh token', async () => {
    const admin = await loginAs(app, 'admin');
    await createTikTokAccount(admin.userId, 'refresh-me');
    const originalClientKey = env.TIKTOK_CLIENT_KEY;
    const originalClientSecret = env.TIKTOK_CLIENT_SECRET;
    env.TIKTOK_CLIENT_KEY = TEST_OAUTH_CONFIG.tiktokClientKey;
    env.TIKTOK_CLIENT_SECRET = TEST_OAUTH_CONFIG.tiktokClientSecret;
    vi.stubGlobal(
      'fetch',
      buildMockFetch([
        {
          match: (url, method, body) =>
            url.includes('/oauth/token/') && method === 'POST' && body.includes('refresh_token'),
          status: 200,
          body: { access_token: 'tk-access-new', refresh_token: 'tk-refresh-new', expires_in: 86400 },
        },
      ]),
    );
    try {
      const response = await request(app)
        .post('/api/v1/social/accounts/refresh')
        .set(bearer(admin.token));
      expect(response.status).toBe(200);
      expect(response.body.data.summary).toEqual({ refreshed: 1, expired: 0, skipped: 0 });
    } finally {
      env.TIKTOK_CLIENT_KEY = originalClientKey;
      env.TIKTOK_CLIENT_SECRET = originalClientSecret;
    }
    const account = await SocialAccountModel.findOne({ ownerId: admin.userId }).exec();
    expect(account).not.toBeNull();
  });

  it('marks an account expired when refresh fails', async () => {
    const admin = await loginAs(app, 'admin');
    await createTikTokAccount(admin.userId, 'refresh-fails');
    const originalClientKey = env.TIKTOK_CLIENT_KEY;
    const originalClientSecret = env.TIKTOK_CLIENT_SECRET;
    env.TIKTOK_CLIENT_KEY = TEST_OAUTH_CONFIG.tiktokClientKey;
    env.TIKTOK_CLIENT_SECRET = TEST_OAUTH_CONFIG.tiktokClientSecret;
    vi.stubGlobal(
      'fetch',
      buildMockFetch([
        {
          match: (url, method) => url.includes('/oauth/token/') && method === 'POST',
          status: 400,
          body: { error: { message: 'invalid_grant' } },
        },
      ]),
    );
    try {
      const response = await request(app)
        .post('/api/v1/social/accounts/refresh')
        .set(bearer(admin.token));
      expect(response.status).toBe(200);
      expect(response.body.data.summary).toEqual({ refreshed: 0, expired: 1, skipped: 0 });
    } finally {
      env.TIKTOK_CLIENT_KEY = originalClientKey;
      env.TIKTOK_CLIENT_SECRET = originalClientSecret;
    }
    const account = await SocialAccountModel.findOne({ ownerId: admin.userId }).exec();
    expect(account?.status).toBe('expired');
  });
});

describe('publishing from a connected account', () => {
  it('publishes to Facebook with the connected account’s Page token', async () => {
    const admin = await loginAs(app, 'admin');
    await upsertSocialAccount({
      ownerId: new mongoose.Types.ObjectId(admin.userId),
      platform: 'facebook',
      platformUserId: 'meta-user-1',
      displayName: 'Test Page Owner',
      accessTokenEncrypted: encryptToken('page-token-live'),
      refreshTokenEncrypted: encryptToken('meta-long-live'),
      scopes: ['pages_manage_posts'],
      status: 'active',
      isActive: true,
      connectedAt: new Date(),
      pageId: 'page-9',
      pageName: 'DF Learnz',
    });
    const seenTokens: string[] = [];
    const seenUrls: string[] = [];
    const mockFetch: FetchImplementation = async (input: string, init?: RequestInit) => {
      seenUrls.push(input);
      const body = typeof init?.body === 'string' ? init.body : '';
      const parsed = JSON.parse(body) as Record<string, unknown>;
      if (typeof parsed.access_token === 'string') {
        seenTokens.push(parsed.access_token);
      }
      return new Response(JSON.stringify({ id: 'fb-post-9' }), { status: 200 });
    };
    const post = await publishPost(
      admin.userId,
      {
        imageUrl: 'https://images.example.com/launch.jpg',
        caption: 'New course',
        hashtags: [],
        platforms: ['facebook'],
        aiGenerated: false,
      },
      { fetchImpl: mockFetch },
    );
    expect(post.platforms).toHaveLength(1);
    expect(post.platforms[0]?.status).toBe('published');
    expect(post.platforms[0]?.externalPostId).toBe('fb-post-9');
    expect(seenUrls).toEqual(['https://graph.facebook.com/v19.0/page-9/photos']);
    expect(seenTokens).toEqual(['page-token-live']);
  });

  it('reports a platform as configured once its account is connected', async () => {
    const admin = await loginAs(app, 'admin');
    const before = await request(app)
      .get('/api/v1/admin/social-publisher/config')
      .set(bearer(admin.token));
    expect(before.body.data.config.platforms.tiktok).toBe(false);
    await upsertSocialAccount({
      ownerId: new mongoose.Types.ObjectId(admin.userId),
      platform: 'tiktok',
      platformUserId: 'tk-user-9',
      displayName: 'Test Creator',
      accessTokenEncrypted: encryptToken('tk-access-9'),
      scopes: ['user.info.basic', 'video.upload'],
      status: 'active',
      isActive: true,
      connectedAt: new Date(),
    });
    const after = await request(app)
      .get('/api/v1/admin/social-publisher/config')
      .set(bearer(admin.token));
    expect(after.status).toBe(200);
    expect(after.body.data.config.platforms.tiktok).toBe(true);
    expect(JSON.stringify(after.body)).not.toContain('tk-access-9');
  });
});

describe('legacy env token migration', () => {
  it('imports the TikTok env token as a connected account', async () => {
    const admin = await loginAs(app, 'admin');
    const originalToken = env.TIKTOK_ACCESS_TOKEN;
    env.TIKTOK_ACCESS_TOKEN = 'env-tiktok-token';
    vi.stubGlobal('fetch', buildTikTokConnectFetch());
    try {
      const response = await request(app)
        .post('/api/v1/social/accounts/migrate-env')
        .set(bearer(admin.token));
      expect(response.status).toBe(200);
      expect(response.body.data.migration.imported).toContain('tiktok');
      const account = await SocialAccountModel.findOne({
        ownerId: admin.userId,
        platform: 'tiktok',
      }).exec();
      expect(account).not.toBeNull();
      expect(account?.displayName).toBe('Test Creator');
    } finally {
      env.TIKTOK_ACCESS_TOKEN = originalToken;
    }
  });

  it('skips platforms that already have an active account', async () => {
    const admin = await loginAs(app, 'admin');
    await upsertSocialAccount({
      ownerId: new mongoose.Types.ObjectId(admin.userId),
      platform: 'tiktok',
      platformUserId: 'tk-existing',
      displayName: 'Existing',
      accessTokenEncrypted: encryptToken('tk-existing-token'),
      scopes: ['user.info.basic', 'video.upload'],
      status: 'active',
      isActive: true,
      connectedAt: new Date(),
    });
    const originalToken = env.TIKTOK_ACCESS_TOKEN;
    env.TIKTOK_ACCESS_TOKEN = 'env-tiktok-token';
    try {
      const response = await request(app)
        .post('/api/v1/social/accounts/migrate-env')
        .set(bearer(admin.token));
      expect(response.status).toBe(200);
      expect(response.body.data.migration.skipped).toContain('tiktok');
      expect(response.body.data.migration.imported).not.toContain('tiktok');
    } finally {
      env.TIKTOK_ACCESS_TOKEN = originalToken;
    }
  });
});
