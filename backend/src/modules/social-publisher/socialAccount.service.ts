import mongoose from 'mongoose';
import type { UserDocument } from '../../modules/users/user.model';
import { findUserById, saveUser } from '../../modules/users/user.repository';
import {
  badRequestError,
  notFoundError,
  serviceUnavailableError,
  unauthorizedError,
} from '../../utils/appError';
import { logger } from '../../utils/logger';
import { decryptToken, encryptToken } from '../../services/social/tokenEncryption';
import {
  buildAuthUrl,
  decodeOAuthState,
  exchangeMetaCode,
  exchangeMetaLongLivedToken,
  fetchMetaPageById,
  fetchMetaPagesFromBusinesses,
  fetchMetaPageToken,
  fetchMetaPages,
  fetchMetaProfile,
  fetchTikTokProfile,
  exchangeTikTokCode,
  generateTikTokPkcePair,
  readSocialOAuthConfig,
  refreshTikTokToken,
  revokeMetaToken,
  revokeTikTokToken,
  signOAuthState,
  type OAuthTokenResult,
  type SocialOAuthConfig,
} from '../../services/social/socialOAuth';
import {
  readSocialPublisherConfig,
  type FetchImplementation,
  type SocialPlatform,
  type SocialPublisherConfig,
} from '../../services/social/socialPublishers';
import {
  deactivateOtherSocialAccounts,
  deleteSocialAccount,
  findActiveSocialAccount,
  findSocialAccountById,
  findSocialAccountsDueForRefresh,
  listSocialAccountsByOwner,
  upsertSocialAccount,
} from '../../modules/social-publisher/socialAccount.repository';
import {
  toSocialAccountView,
  type SocialAccountView,
} from '../../modules/social-publisher/socialAccount.model';

/**
 * Connected social accounts service (admin only). The publish flow
 * resolves credentials from the admin's ACTIVE connected account and
 * decrypts its token at call time; the legacy .env tokens are only a
 * fallback while no connected account exists for a platform, so an
 * existing deployment keeps working until the admin connects accounts.
 *
 * Avatar rule (documented choice): connecting an account sets the
 * admin's profile picture from that account's avatar ONLY when the
 * admin has no avatar yet. The admin can always pick an account's
 * avatar explicitly with "use as profile picture".
 *
 * Meta accounts store the PAGE token as the access token and the
 * long-lived USER token as the refresh token — the Page token is
 * re-derived from the user token whenever it is refreshed.
 */

export interface SocialAccountOverrides {
  fetchImpl?: FetchImplementation;
  oAuthConfig?: SocialOAuthConfig;
}

const META_TOKEN_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const TIKTOK_TOKEN_REFRESH_WINDOW_MS = 6 * 60 * 60 * 1000;
const MILLISECONDS_PER_SECOND = 1000;

/** A date `seconds` in the future, or undefined when no expiry was given. */
function expiryDateFromSeconds(seconds: number | undefined): Date | undefined {
  if (seconds === undefined) {
    return undefined;
  }
  return new Date(Date.now() + seconds * MILLISECONDS_PER_SECOND);
}

/** The fetch implementation for platform calls (global fetch in production). */
function resolveFetch(overrides: SocialAccountOverrides): FetchImplementation {
  return overrides.fetchImpl ?? fetch;
}

/** The OAuth client configuration (env in production, injected in tests). */
function resolveOAuthConfig(overrides: SocialAccountOverrides): SocialOAuthConfig {
  return overrides.oAuthConfig ?? readSocialOAuthConfig();
}

/** Loads the admin, or 401 when the account no longer exists. */
async function requireAdmin(adminId: string): Promise<UserDocument> {
  const admin = await findUserById(adminId);
  if (admin === null) {
    throw unauthorizedError('Authentication is required');
  }
  return admin;
}

/**
 * GET /connect/:platform — builds the platform authorisation URL for
 * one admin. The signed state token binds the request to the admin and
 * the platform for 30 minutes. TikTok connects also generate a fresh
 * PKCE pair per attempt: the verifier rides inside the signed state,
 * the challenge goes on the authorisation URL.
 */
export function getConnectUrl(
  adminId: string,
  platform: SocialPlatform,
  pageId: string | undefined,
  overrides: SocialAccountOverrides = {},
): { authUrl: string } {
  if (platform === 'tiktok') {
    const pkce = generateTikTokPkcePair();
    const state = signOAuthState({ adminId, platform, pageId, codeVerifier: pkce.codeVerifier });
    const authUrl = buildAuthUrl(platform, resolveOAuthConfig(overrides), state, pkce.codeChallenge);
    return { authUrl };
  }
  const state = signOAuthState({ adminId, platform, pageId });
  const authUrl = buildAuthUrl(platform, resolveOAuthConfig(overrides), state);
  return { authUrl };
}

/** Profile data collected from a platform during connect. */
interface ConnectedProfile {
  platformUserId: string;
  displayName: string;
  avatarUrl?: string | undefined;
}

/** The tokens + profile a connect flow produced, ready to store. */
interface ConnectedAccountData {
  profile: ConnectedProfile;
  accessToken: string;
  refreshToken?: string | undefined;
  tokenExpiresAt?: Date | undefined;
  pageId?: string | undefined;
  pageName?: string | undefined;
  instagramBusinessAccountId?: string | undefined;
}

/** Sets the admin avatar from a connected profile, only when none is set. */
async function adoptAvatarWhenUnset(
  adminId: string,
  avatarUrl: string | undefined,
): Promise<void> {
  if (avatarUrl === undefined) {
    return;
  }
  const admin = await findUserById(adminId);
  if (admin === null || (admin.avatarUrl !== undefined && admin.avatarUrl !== '')) {
    return;
  }
  admin.avatarUrl = avatarUrl;
  await saveUser(admin);
}

/** Persists a connected account and activates it for its platform. */
async function storeConnectedAccount(
  adminId: string,
  platform: SocialPlatform,
  connected: ConnectedAccountData,
  scopes: string[],
): Promise<SocialAccountView> {
  const ownerId = new mongoose.Types.ObjectId(adminId);
  const account = await upsertSocialAccount({
    ownerId,
    platform,
    platformUserId: connected.profile.platformUserId,
    displayName: connected.profile.displayName,
    avatarUrl: connected.profile.avatarUrl,
    accessTokenEncrypted: encryptToken(connected.accessToken),
    refreshTokenEncrypted:
      connected.refreshToken !== undefined ? encryptToken(connected.refreshToken) : undefined,
    tokenExpiresAt: connected.tokenExpiresAt,
    pageId: connected.pageId,
    pageName: connected.pageName,
    instagramBusinessAccountId: connected.instagramBusinessAccountId,
    scopes,
    status: 'active',
    isActive: true,
    connectedAt: new Date(),
  });
  await deactivateOtherSocialAccounts(adminId, platform, account.id as string);
  await adoptAvatarWhenUnset(adminId, connected.profile.avatarUrl);
  return toSocialAccountView(account);
}

/** Picks the Page for a Meta connect: the hinted Page, else the first one. */
function pickMetaPage(
  pages: Array<{ id: string; name: string; instagramBusinessAccountId?: string }>,
  pageIdHint: string | undefined,
  platform: SocialPlatform,
): { id: string; name: string; instagramBusinessAccountId?: string } {
  if (pages.length === 0) {
    throw badRequestError(
      'This Facebook account manages no Facebook Page — create a Page first, then connect again',
    );
  }
  const hintedPage =
    pageIdHint !== undefined ? pages.find((page) => page.id === pageIdHint) : undefined;
  const pickedPage = hintedPage ?? pages[0];
  if (pickedPage === undefined) {
    throw badRequestError('No Facebook Page could be selected for this account');
  }
  if (platform === 'instagram' && pickedPage.instagramBusinessAccountId === undefined) {
    throw badRequestError(
      'The selected Facebook Page has no linked Instagram Business/Creator account — link one in Meta Business Suite, then connect again',
    );
  }
  return pickedPage;
}

/** Completes a Meta (Facebook/Instagram) connect from an auth code. */
async function completeMetaConnect(
  adminId: string,
  platform: SocialPlatform,
  code: string,
  pageIdHint: string | undefined,
  overrides: SocialAccountOverrides,
): Promise<SocialAccountView> {
  const fetchImpl = resolveFetch(overrides);
  const oAuthConfig = resolveOAuthConfig(overrides);
  const shortToken = await exchangeMetaCode(fetchImpl, oAuthConfig, code);
  const longLived = await exchangeMetaLongLivedToken(fetchImpl, oAuthConfig, shortToken.accessToken);
  const profile = await fetchMetaProfile(fetchImpl, longLived.accessToken);
  const listedPages = await fetchMetaPages(fetchImpl, longLived.accessToken);
  // Pages administered through a Business Portfolio (the norm under the
  // New Pages Experience) have no classic Page role, so /me/accounts
  // does not list them — merge in the portfolio's owned + client Pages.
  const portfolioPages = await fetchMetaPagesFromBusinesses(fetchImpl, longLived.accessToken);
  const pagesById = new Map<string, { id: string; name: string; instagramBusinessAccountId?: string }>();
  for (const page of [...listedPages, ...portfolioPages]) {
    if (!pagesById.has(page.id)) {
      pagesById.set(page.id, page);
    }
  }
  let pages = [...pagesById.values()];
  if (pages.length === 0 && pageIdHint !== undefined && pageIdHint !== '') {
    // Last resort: the admin supplied their own Page ID when starting
    // the connect (per-admin — never a shared .env value, so another
    // admin's connect can never pick up someone else's Page).
    logger.info('Meta returned no Pages from any source; falling back to the supplied Page ID hint');
    pages = [await fetchMetaPageById(fetchImpl, pageIdHint, longLived.accessToken)];
  }
  const pickedPage = pickMetaPage(pages, pageIdHint, platform);
  const pageToken = await fetchMetaPageToken(fetchImpl, pickedPage.id, longLived.accessToken);
  const scopes =
    platform === 'instagram'
      ? ['instagram_basic', 'instagram_content_publish', 'pages_show_list', 'pages_read_engagement']
      : ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
  return storeConnectedAccount(
    adminId,
    platform,
    {
      profile: { platformUserId: profile.id, displayName: profile.name, avatarUrl: profile.pictureUrl },
      accessToken: pageToken,
      refreshToken: longLived.accessToken,
      tokenExpiresAt: expiryDateFromSeconds(longLived.expiresInSeconds),
      pageId: pickedPage.id,
      pageName: pickedPage.name,
      instagramBusinessAccountId: pickedPage.instagramBusinessAccountId,
    },
    scopes,
  );
}

/** Completes a TikTok connect from an auth code. */
async function completeTikTokConnect(
  adminId: string,
  code: string,
  codeVerifier: string | undefined,
  overrides: SocialAccountOverrides,
): Promise<SocialAccountView> {
  const fetchImpl = resolveFetch(overrides);
  const oAuthConfig = resolveOAuthConfig(overrides);
  const tokens = await exchangeTikTokCode(fetchImpl, oAuthConfig, code, codeVerifier);
  const profile = await fetchTikTokProfile(fetchImpl, tokens.accessToken);
  return storeConnectedAccount(
    adminId,
    'tiktok',
    {
      profile: {
        platformUserId: profile.openId,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      },
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      tokenExpiresAt: expiryDateFromSeconds(tokens.expiresInSeconds),
    },
    ['user.info.basic', 'video.upload'],
  );
}

/**
 * GET /callback/:platform — finishes the OAuth flow: validates the
 * signed state, exchanges the code, fetches the platform profile and
 * stores the connected account. The admin id comes from the state
 * token (the platform redirect carries no Bearer token). The platform
 * is read FROM the state, not from the route: Meta redirects both
 * Facebook and Instagram to the same /callback/facebook URI, so the
 * route platform is wrong for Instagram.
 */
export async function handleOAuthCallback(
  _routePlatform: SocialPlatform,
  code: string,
  state: string,
  overrides: SocialAccountOverrides = {},
): Promise<{ account: SocialAccountView; adminId: string; platform: SocialPlatform }> {
  const statePayload = decodeOAuthState(state);
  const platform = statePayload.platform;
  await requireAdmin(statePayload.adminId);
  if (platform === 'facebook' || platform === 'instagram') {
    const account = await completeMetaConnect(
      statePayload.adminId,
      platform,
      code,
      statePayload.pageId,
      overrides,
    );
    return { account, adminId: statePayload.adminId, platform };
  }
  const account = await completeTikTokConnect(
    statePayload.adminId,
    code,
    statePayload.codeVerifier,
    overrides,
  );
  return { account, adminId: statePayload.adminId, platform };
}

/** GET / — the admin's connected accounts (tokens never included). */
export async function listSocialAccounts(adminId: string): Promise<SocialAccountView[]> {
  const accounts = await listSocialAccountsByOwner(adminId);
  return accounts.map((account) => toSocialAccountView(account));
}

/** PATCH /:accountId/select — makes one account the publishing account. */
export async function selectSocialAccount(
  adminId: string,
  accountId: string,
): Promise<SocialAccountView> {
  const account = await findSocialAccountById(accountId, adminId);
  if (account === null) {
    throw notFoundError('Social account');
  }
  if (account.status !== 'active') {
    throw badRequestError('An expired or revoked account cannot be selected — reconnect it first');
  }
  await deactivateOtherSocialAccounts(adminId, account.platform, account.id as string);
  account.isActive = true;
  await account.save();
  return toSocialAccountView(account);
}

/** Revokes the platform token for one account (best-effort, never fatal). */
async function revokeAccountToken(
  account: { platform: SocialPlatform; accessTokenEncrypted: string; refreshTokenEncrypted?: string | undefined },
  overrides: SocialAccountOverrides,
): Promise<void> {
  const fetchImpl = resolveFetch(overrides);
  const oAuthConfig = resolveOAuthConfig(overrides);
  try {
    if (account.platform === 'facebook' || account.platform === 'instagram') {
      if (account.refreshTokenEncrypted !== undefined) {
        await revokeMetaToken(fetchImpl, decryptToken(account.refreshTokenEncrypted));
      }
      return;
    }
    if (account.platform === 'tiktok') {
      await revokeTikTokToken(fetchImpl, oAuthConfig, decryptToken(account.accessTokenEncrypted));
    }
  } catch (error) {
    logger.warn({ error }, 'Social account token revocation failed (best-effort)');
  }
}

/** DELETE /:accountId — revokes the token at the platform, then deletes the row. */
export async function disconnectSocialAccount(
  adminId: string,
  accountId: string,
  overrides: SocialAccountOverrides = {},
): Promise<void> {
  const account = await findSocialAccountById(accountId, adminId);
  if (account === null) {
    throw notFoundError('Social account');
  }
  await revokeAccountToken(account, overrides);
  await deleteSocialAccount(account);
}

/** POST /:accountId/use-as-profile-picture — sets the admin avatar from the account. */
export async function useAccountAsProfilePicture(
  adminId: string,
  accountId: string,
): Promise<{ avatarUrl: string }> {
  const account = await findSocialAccountById(accountId, adminId);
  if (account === null) {
    throw notFoundError('Social account');
  }
  if (account.avatarUrl === undefined || account.avatarUrl === '') {
    throw badRequestError('This connected account has no profile picture to use');
  }
  const admin = await requireAdmin(adminId);
  admin.avatarUrl = account.avatarUrl;
  await saveUser(admin);
  return { avatarUrl: account.avatarUrl };
}

/**
 * PATCH /:accountId/page — switches the Facebook Page (and linked IG
 * account) of a Meta account, re-deriving the Page token from the
 * stored long-lived user token. Meta only.
 */
export async function setAccountPage(
  adminId: string,
  accountId: string,
  pageId: string,
  overrides: SocialAccountOverrides = {},
): Promise<SocialAccountView> {
  const account = await findSocialAccountById(accountId, adminId);
  if (account === null) {
    throw notFoundError('Social account');
  }
  if (account.platform !== 'facebook' && account.platform !== 'instagram') {
    throw badRequestError('Only Facebook and Instagram accounts have Pages to switch');
  }
  if (account.refreshTokenEncrypted === undefined) {
    throw serviceUnavailableError(
      'This account has no stored Meta user token — reconnect it to switch Pages',
    );
  }
  const fetchImpl = resolveFetch(overrides);
  const userToken = decryptToken(account.refreshTokenEncrypted);
  const pages = await fetchMetaPages(fetchImpl, userToken);
  const pickedPage = pages.find((page) => page.id === pageId);
  if (pickedPage === undefined) {
    throw badRequestError('This Facebook account does not manage that Page');
  }
  if (
    account.platform === 'instagram' &&
    pickedPage.instagramBusinessAccountId === undefined
  ) {
    throw badRequestError('The selected Page has no linked Instagram Business/Creator account');
  }
  account.pageId = pickedPage.id;
  account.pageName = pickedPage.name;
  account.instagramBusinessAccountId = pickedPage.instagramBusinessAccountId;
  account.accessTokenEncrypted = encryptToken(
    await fetchMetaPageToken(fetchImpl, pickedPage.id, userToken),
  );
  await account.save();
  return toSocialAccountView(account);
}

/** Whether one account's token is due for a refresh attempt. */
function isRefreshDue(
  account: { platform: SocialPlatform; tokenExpiresAt?: Date | undefined },
  now: Date,
): boolean {
  if (account.tokenExpiresAt === undefined) {
    return false;
  }
  if (account.platform === 'tiktok') {
    return account.tokenExpiresAt.getTime() <= now.getTime() + TIKTOK_TOKEN_REFRESH_WINDOW_MS;
  }
  if (account.platform === 'facebook' || account.platform === 'instagram') {
    return account.tokenExpiresAt.getTime() <= now.getTime() + META_TOKEN_REFRESH_WINDOW_MS;
  }
  return false;
}

/** Marks one account expired after a failed refresh. */
async function markAccountExpired(
  account: { save: () => Promise<unknown>; status: string },
): Promise<void> {
  account.status = 'expired';
  await account.save();
}

/** Refreshes one TikTok account (rotates the refresh token). */
async function refreshTikTokAccount(
  account: {
    refreshTokenEncrypted?: string | undefined;
    accessTokenEncrypted: string;
    tokenExpiresAt?: Date | undefined;
    lastRefreshedAt?: Date | undefined;
    save: () => Promise<unknown>;
  },
  overrides: SocialAccountOverrides,
): Promise<boolean> {
  if (account.refreshTokenEncrypted === undefined) {
    return false;
  }
  const refreshed: OAuthTokenResult = await refreshTikTokToken(
    resolveFetch(overrides),
    resolveOAuthConfig(overrides),
    decryptToken(account.refreshTokenEncrypted),
  );
  account.accessTokenEncrypted = encryptToken(refreshed.accessToken);
  if (refreshed.refreshToken !== undefined) {
    account.refreshTokenEncrypted = encryptToken(refreshed.refreshToken);
  }
  account.tokenExpiresAt = expiryDateFromSeconds(refreshed.expiresInSeconds);
  account.lastRefreshedAt = new Date();
  await account.save();
  return true;
}

/** Refreshes one Meta account (new long-lived user token + Page token). */
async function refreshMetaAccount(
  account: {
    refreshTokenEncrypted?: string | undefined;
    accessTokenEncrypted: string;
    tokenExpiresAt?: Date | undefined;
    lastRefreshedAt?: Date | undefined;
    pageId?: string | undefined;
    save: () => Promise<unknown>;
  },
  overrides: SocialAccountOverrides,
): Promise<boolean> {
  if (account.refreshTokenEncrypted === undefined || account.pageId === undefined) {
    return false;
  }
  const fetchImpl = resolveFetch(overrides);
  const oAuthConfig = resolveOAuthConfig(overrides);
  const longLived = await exchangeMetaLongLivedToken(
    fetchImpl,
    oAuthConfig,
    decryptToken(account.refreshTokenEncrypted),
  );
  account.refreshTokenEncrypted = encryptToken(longLived.accessToken);
  account.accessTokenEncrypted = encryptToken(
    await fetchMetaPageToken(fetchImpl, account.pageId, longLived.accessToken),
  );
  account.tokenExpiresAt = expiryDateFromSeconds(longLived.expiresInSeconds);
  account.lastRefreshedAt = new Date();
  await account.save();
  return true;
}

/** Refreshes one account when its platform supports it. */
async function refreshOneSocialAccount(
  account: Parameters<typeof refreshTikTokAccount>[0] & { platform: SocialPlatform },
  overrides: SocialAccountOverrides,
): Promise<boolean> {
  if (account.platform === 'tiktok') {
    return refreshTikTokAccount(account, overrides);
  }
  if (account.platform === 'facebook' || account.platform === 'instagram') {
    return refreshMetaAccount(account, overrides);
  }
  return false;
}

export interface RefreshSummary {
  refreshed: number;
  expired: number;
  skipped: number;
}

/**
 * POST /refresh + the scheduled job — refreshes every active account
 * whose token is close to expiry. A failed refresh marks the account
 * 'expired' (visible in the list) instead of deleting it, so the admin
 * can reconnect.
 */
export async function refreshDueSocialAccounts(
  overrides: SocialAccountOverrides = {},
): Promise<RefreshSummary> {
  const refreshBefore = new Date(Date.now() + META_TOKEN_REFRESH_WINDOW_MS);
  const candidates = await findSocialAccountsDueForRefresh(refreshBefore);
  const summary: RefreshSummary = { refreshed: 0, expired: 0, skipped: 0 };
  const now = new Date();
  for (const account of candidates) {
    if (!isRefreshDue(account, now)) {
      summary.skipped += 1;
      continue;
    }
    try {
      const refreshed = await refreshOneSocialAccount(account, overrides);
      if (refreshed) {
        summary.refreshed += 1;
      } else {
        summary.skipped += 1;
      }
    } catch (error) {
      logger.warn(
        { error, accountId: account.id, platform: account.platform },
        'Social account token refresh failed — marking account expired',
      );
      await markAccountExpired(account);
      summary.expired += 1;
    }
  }
  return summary;
}

/** Legacy .env config for one platform, or undefined when not configured. */
function legacyEnvConfigForPlatform(platform: SocialPlatform): SocialPublisherConfig | undefined {
  const envConfig = readSocialPublisherConfig();
  if (platform === 'facebook') {
    if (envConfig.metaPageAccessToken !== undefined && envConfig.metaPageId !== undefined) {
      return { metaPageAccessToken: envConfig.metaPageAccessToken, metaPageId: envConfig.metaPageId };
    }
    return undefined;
  }
  if (platform === 'instagram') {
    if (
      envConfig.metaPageAccessToken !== undefined &&
      envConfig.metaInstagramBusinessAccountId !== undefined
    ) {
      return {
        metaPageAccessToken: envConfig.metaPageAccessToken,
        metaInstagramBusinessAccountId: envConfig.metaInstagramBusinessAccountId,
      };
    }
    return undefined;
  }
  if (platform === 'tiktok') {
    if (envConfig.tiktokAccessToken !== undefined) {
      return { tiktokAccessToken: envConfig.tiktokAccessToken };
    }
    return undefined;
  }
  return undefined;
}

/** Builds publisher config from one active account (decrypts its token). */
function accountPublisherConfig(
  account: {
    platform: SocialPlatform;
    accessTokenEncrypted: string;
    pageId?: string | undefined;
    instagramBusinessAccountId?: string | undefined;
    platformUserId: string;
  },
): SocialPublisherConfig {
  const accessToken = decryptToken(account.accessTokenEncrypted);
  if (account.platform === 'facebook') {
    return { metaPageAccessToken: accessToken, metaPageId: account.pageId };
  }
  if (account.platform === 'instagram') {
    return {
      metaPageAccessToken: accessToken,
      metaInstagramBusinessAccountId: account.instagramBusinessAccountId,
    };
  }
  return { tiktokAccessToken: accessToken };
}

export interface ResolvedPublisherConfig {
  config: SocialPublisherConfig | undefined;
  /** 'account' = connected account, 'legacy-env' = .env fallback, 'none' = not configured. */
  source: 'account' | 'legacy-env' | 'none';
}

/**
 * Resolves the publisher credentials for one admin + platform: the
 * ACTIVE connected account first, the legacy .env token when no
 * account exists. A stored token is decrypted only here, at call time.
 */
export async function resolvePublisherConfigForAdmin(
  adminId: string,
  platform: SocialPlatform,
): Promise<ResolvedPublisherConfig> {
  const account = await findActiveSocialAccount(adminId, platform);
  if (account !== null && account.status === 'active') {
    return { config: accountPublisherConfig(account), source: 'account' };
  }
  const legacyConfig = legacyEnvConfigForPlatform(platform);
  if (legacyConfig !== undefined) {
    return { config: legacyConfig, source: 'legacy-env' };
  }
  return { config: undefined, source: 'none' };
}

/** Per-platform configuration booleans for one admin (DB account or env fallback). */
export async function getPublisherConfigViewForAdmin(
  adminId: string,
): Promise<{ platforms: Record<SocialPlatform, boolean> }> {
  const platforms: SocialPlatform[] = ['instagram', 'facebook', 'tiktok'];
  const resolved: Record<SocialPlatform, boolean> = {
    instagram: false,
    facebook: false,
    tiktok: false,
  };
  for (const platform of platforms) {
    const { source } = await resolvePublisherConfigForAdmin(adminId, platform);
    resolved[platform] = source !== 'none';
  }
  return { platforms: resolved };
}

/**
 * POST /migrate-env — imports the legacy .env tokens as connected
 * accounts (one per platform), fetching the profile name/avatar from
 * each platform where possible. Platforms with no env token, or with
 * an active account already, are skipped. Migrated Meta accounts are
 * keyed by Page id (a Page token cannot identify the Meta user), so a
 * later OAuth reconnect creates the canonical user-keyed row and the
 * migrated row can then be disconnected.
 */
export async function migrateEnvTokens(
  adminId: string,
  overrides: SocialAccountOverrides = {},
): Promise<{ imported: SocialPlatform[]; skipped: SocialPlatform[] }> {
  const fetchImpl = resolveFetch(overrides);
  const envConfig = readSocialPublisherConfig();
  const imported: SocialPlatform[] = [];
  const skipped: SocialPlatform[] = [];
  const platforms: SocialPlatform[] = ['facebook', 'instagram', 'tiktok'];
  for (const platform of platforms) {
    const existing = await findActiveSocialAccount(adminId, platform);
    if (existing !== null) {
      skipped.push(platform);
      continue;
    }
    const migrated = await migrateOneEnvToken(adminId, platform, envConfig, fetchImpl);
    if (migrated) {
      imported.push(platform);
    } else {
      skipped.push(platform);
    }
  }
  return { imported, skipped };
}

/** Imports one platform's env token, or false when there is nothing to import. */
async function migrateOneEnvToken(
  adminId: string,
  platform: SocialPlatform,
  envConfig: SocialPublisherConfig,
  fetchImpl: FetchImplementation,
): Promise<boolean> {
  if (platform === 'facebook' || platform === 'instagram') {
    return migrateMetaEnvToken(adminId, platform, envConfig, fetchImpl);
  }
  if (platform === 'tiktok') {
    return migrateTikTokEnvToken(adminId, envConfig, fetchImpl);
  }
  return false;
}

/** Migrates the Meta Page token (profile = the Page itself). */
async function migrateMetaEnvToken(
  adminId: string,
  platform: SocialPlatform,
  envConfig: SocialPublisherConfig,
  fetchImpl: FetchImplementation,
): Promise<boolean> {
  if (envConfig.metaPageAccessToken === undefined || envConfig.metaPageId === undefined) {
    return false;
  }
  const pageId = envConfig.metaPageId;
  let pageName = 'Facebook Page';
  let instagramBusinessAccountId: string | undefined;
  try {
    const pageResponse = await fetchImpl(
      `https://graph.facebook.com/v19.0/${encodeURIComponent(pageId)}?fields=name,instagram_business_account&access_token=${encodeURIComponent(envConfig.metaPageAccessToken)}`,
    );
    const pageBody = (await pageResponse.json()) as Record<string, unknown>;
    if (typeof pageBody.name === 'string') {
      pageName = pageBody.name;
    }
    const instagramAccount = pageBody.instagram_business_account as { id?: unknown } | undefined;
    if (typeof instagramAccount?.id === 'string') {
      instagramBusinessAccountId = instagramAccount.id;
    }
  } catch (error) {
    logger.warn({ error }, 'Meta env-token migration could not fetch the Page profile');
  }
  if (platform === 'instagram' && instagramBusinessAccountId === undefined) {
    return false;
  }
  await storeConnectedAccount(
    adminId,
    platform,
    {
      profile: {
        platformUserId: `page:${pageId}`,
        displayName: pageName,
        avatarUrl: undefined,
      },
      accessToken: envConfig.metaPageAccessToken,
      pageId,
      pageName,
      instagramBusinessAccountId,
    },
    platform === 'instagram'
      ? ['instagram_basic', 'instagram_content_publish']
      : ['pages_manage_posts'],
  );
  return true;
}

/** Migrates the TikTok env token (profile fetched from TikTok). */
async function migrateTikTokEnvToken(
  adminId: string,
  envConfig: SocialPublisherConfig,
  fetchImpl: FetchImplementation,
): Promise<boolean> {
  if (envConfig.tiktokAccessToken === undefined) {
    return false;
  }
  let profile: { openId: string; displayName: string; avatarUrl?: string } = {
    openId: 'tiktok-env-token',
    displayName: 'TikTok account',
  };
  try {
    const fetched = await fetchTikTokProfile(fetchImpl, envConfig.tiktokAccessToken);
    profile = fetched;
  } catch (error) {
    logger.warn({ error }, 'TikTok env-token migration could not fetch the profile');
  }
  await storeConnectedAccount(
    adminId,
    'tiktok',
    {
      profile: { platformUserId: profile.openId, displayName: profile.displayName, avatarUrl: profile.avatarUrl },
      accessToken: envConfig.tiktokAccessToken,
    },
    ['user.info.basic', 'video.upload'],
  );
  return true;
}
