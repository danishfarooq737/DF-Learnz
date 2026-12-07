import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { badGatewayError, serviceUnavailableError, unauthorizedError } from '../../utils/appError';
import { logger } from '../../utils/logger';
import type { FetchImplementation, SocialPlatform } from './socialPublishers';

/**
 * Platform OAuth client for connected social accounts. Every function
 * here is a plain HTTP call against the platform's public OAuth API —
 * no SDK, no paid service. `fetchImpl` is injectable so tests can pass
 * a mock fetch; production code uses the global fetch.
 *
 * Scopes requested (only what the apps already have or can get free):
 * - Meta: public_profile, pages_show_list, pages_read_engagement,
 *   pages_manage_posts, instagram_basic, instagram_content_publish,
 *   business_management.
 *   (App review is needed before OTHER users can grant these; the app
 *   owner's own account works in development mode.)
 *   NOTE: `email` is deliberately NOT requested — the app uses
 *   "Facebook Login for Business", which rejects the `email` scope
 *   with "Invalid Scopes: email". The connect flow only needs the
 *   profile name/picture (public_profile) and the Page/Instagram
 *   permissions, never the email address.
 *   NOTE: `business_management` is required — under the New Pages
 *   Experience a Page administered through a Business Portfolio has
 *   no classic Page role, so `/me/accounts` returns an empty list
 *   even though the account owns the Page. With this scope the
 *   connect flow also reads the portfolio's owned/client Pages
 *   (see fetchMetaPagesFromBusinesses). Verified against live
 *   reports 7 Dec 2026.
 * - TikTok: user.info.basic, video.upload. video.publish is NOT
 *   requested: the sandbox app does not have it, and DIRECT_POST needs
 *   that scope plus TikTok approval — MEDIA_UPLOAD (inbox draft) is
 *   the mode the current scope allows.
 *   TikTok PKCE: the authorisation URL always carries a S256
 *   `code_challenge` (hex SHA256, per TikTok's docs) and the exchange
 *   sends the matching `code_verifier`. TikTok's web guide does not
 *   require PKCE, but the authorisation page rejects the flow with
 *   "correct the following: code_challenge" when the app also has a
 *   Desktop configuration (seen 7 Dec 2026) — sending PKCE for every
 *   TikTok connect covers both. The verifier travels inside the
 *   signed state token, so no server-side store is needed.
 *
 * The OAuth `state` is a short-lived signed JWT (10 minutes) carrying
 * the admin id and the platform — it is unguessable and tamper-proof,
 * so the callback needs no server-side state store and cannot be
 * replayed for another admin or platform.
 */

export const META_OAUTH_SCOPES = [
  'public_profile',
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_posts',
  'instagram_basic',
  'instagram_content_publish',
  'business_management',
];

export const TIKTOK_OAUTH_SCOPES = ['user.info.basic', 'video.upload'];

/**
 * How long a connect request stays valid. 30 minutes: the admin may
 * need to switch Facebook accounts or approve permissions on the
 * platform side before the callback returns, and a 10-minute window
 * expired on real users (7 Dec 2026). The state is a signed JWT bound
 * to one admin + platform, so a longer window does not widen access.
 */
const OAUTH_STATE_TTL_SECONDS = 30 * 60;
const OAUTH_STATE_TYPE = 'social_oauth_state';

const META_OAUTH_BASE_URL = 'https://www.facebook.com/v19.0/dialog/oauth';
const META_GRAPH_BASE_URL = 'https://graph.facebook.com/v19.0';
const TIKTOK_OAUTH_BASE_URL = 'https://www.tiktok.com/v2/auth/authorize/';
const TIKTOK_API_BASE_URL = 'https://open.tiktokapis.com/v2';

/** OAuth client credentials, resolved from env (tests inject values). */
export interface SocialOAuthConfig {
  metaAppId?: string | undefined;
  metaAppSecret?: string | undefined;
  metaRedirectUri?: string | undefined;
  tiktokClientKey?: string | undefined;
  tiktokClientSecret?: string | undefined;
  tiktokRedirectUri?: string | undefined;
}

/** Resolves the OAuth client configuration from the environment. */
export function readSocialOAuthConfig(): SocialOAuthConfig {
  return {
    metaAppId: env.META_APP_ID,
    metaAppSecret: env.META_APP_SECRET,
    metaRedirectUri: env.META_REDIRECT_URI,
    tiktokClientKey: env.TIKTOK_CLIENT_KEY,
    tiktokClientSecret: env.TIKTOK_CLIENT_SECRET,
    tiktokRedirectUri: env.TIKTOK_REDIRECT_URI,
  };
}

/** The payload carried by a signed OAuth state token. */
export interface OAuthStatePayload {
  adminId: string;
  platform: SocialPlatform;
  /** Meta only: the admin's preferred Page id, when they picked one first. */
  pageId?: string | undefined;
  /** TikTok only: the PKCE code verifier for this connect attempt. */
  codeVerifier?: string | undefined;
}

/** A PKCE code verifier + challenge pair for the TikTok authorisation flow. */
export interface TikTokPkcePair {
  codeVerifier: string;
  codeChallenge: string;
}

/**
 * Generates a fresh PKCE pair. TikTok requires the challenge to be the
 * HEX encoding of SHA256(code_verifier) with method S256 — not the
 * base64url encoding other providers use.
 */
export function generateTikTokPkcePair(): TikTokPkcePair {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const bytes = randomBytes(64);
  let codeVerifier = '';
  for (const byte of bytes) {
    codeVerifier += alphabet[byte % alphabet.length];
  }
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('hex');
  return { codeVerifier, codeChallenge };
}

/** Signs a 30-minute OAuth state token for one admin + platform. */
export function signOAuthState(payload: OAuthStatePayload): string {
  const tokenPayload = {
    sub: payload.adminId,
    platform: payload.platform,
    type: OAUTH_STATE_TYPE,
    ...(payload.pageId !== undefined ? { pageId: payload.pageId } : {}),
    ...(payload.codeVerifier !== undefined ? { codeVerifier: payload.codeVerifier } : {}),
  };
  return jwt.sign(tokenPayload, env.JWT_ACCESS_SECRET, {
    expiresIn: OAUTH_STATE_TTL_SECONDS,
  });
}

/**
 * Verifies a returned OAuth state token (signature, expiry, type) and
 * returns its payload — the platform comes FROM the signed state.
 *
 * This matters because Meta uses ONE redirect URI for both Facebook and
 * Instagram (META_REDIRECT_URI points at /callback/facebook), so an
 * Instagram connect lands on the facebook callback route. Trusting the
 * route's platform here rejected every Instagram connect with "expired
 * or was tampered with" (found 7 Dec 2026). The state is a signed JWT,
 * so the platform inside it is tamper-proof.
 */
export function decodeOAuthState(state: string): OAuthStatePayload {
  let decoded: unknown;
  try {
    decoded = jwt.verify(state, env.JWT_ACCESS_SECRET);
  } catch {
    throw unauthorizedError('The social connect request expired or was tampered with — start the connect flow again');
  }
  if (typeof decoded !== 'object' || decoded === null) {
    throw unauthorizedError('The social connect request expired or was tampered with — start the connect flow again');
  }
  const candidate = decoded as {
    sub?: unknown;
    platform?: unknown;
    type?: unknown;
    pageId?: unknown;
    codeVerifier?: unknown;
  };
  if (
    candidate.type !== OAUTH_STATE_TYPE ||
    typeof candidate.sub !== 'string' ||
    (candidate.platform !== 'facebook' &&
      candidate.platform !== 'instagram' &&
      candidate.platform !== 'tiktok')
  ) {
    throw unauthorizedError('The social connect request expired or was tampered with — start the connect flow again');
  }
  const verified: OAuthStatePayload = { adminId: candidate.sub, platform: candidate.platform };
  if (typeof candidate.pageId === 'string' && candidate.pageId !== '') {
    verified.pageId = candidate.pageId;
  }
  if (typeof candidate.codeVerifier === 'string' && candidate.codeVerifier !== '') {
    verified.codeVerifier = candidate.codeVerifier;
  }
  return verified;
}

/** Verifies a returned OAuth state token (signature, expiry, platform). */
export function verifyOAuthState(state: string, platform: SocialPlatform): OAuthStatePayload {
  const decoded = decodeOAuthState(state);
  if (decoded.platform !== platform) {
    throw unauthorizedError('The social connect request expired or was tampered with — start the connect flow again');
  }
  return decoded;
}

/** A required OAuth client value, or a 503 naming the variable. */
function requireOAuthValue(value: string | undefined, envName: string): string {
  if (value === undefined || value === '') {
    throw serviceUnavailableError(
      `Social connect is not configured — set ${envName} before connecting a social account`,
    );
  }
  return value;
}

/** Reads a fetch response body as JSON, tolerating empty bodies. */
async function readResponseJson(response: Response): Promise<Record<string, unknown>> {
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

/** The provider's error message, when it gives one. */
function providerErrorMessage(body: Record<string, unknown>): string | undefined {
  const error = body.error as { message?: unknown; error_description?: unknown } | undefined;
  if (typeof error?.message === 'string' && error.message !== '') {
    return error.message;
  }
  if (typeof body.error_description === 'string' && body.error_description !== '') {
    return body.error_description;
  }
  if (typeof body.message === 'string' && body.message !== '') {
    return body.message;
  }
  return undefined;
}

/** POSTs a form-encoded body and returns the parsed JSON + status. */
async function postForm(
  fetchImpl: FetchImplementation,
  url: string,
  fields: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const encodedFields = new URLSearchParams(fields);
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: encodedFields.toString(),
  });
  return { status: response.status, body: await readResponseJson(response) };
}

/** GETs a JSON endpoint with a Bearer token. */
async function getWithBearerToken(
  fetchImpl: FetchImplementation,
  url: string,
  accessToken: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return { status: response.status, body: await readResponseJson(response) };
}

/** A token response: access token, optional refresh token, optional expiry. */
export interface OAuthTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds?: number;
}

/** Extracts a token result from a provider body, or throws a 502. */
function toTokenResult(
  body: Record<string, unknown>,
  status: number,
  platformLabel: string,
): OAuthTokenResult {
  const accessToken = body.access_token;
  if (status < 200 || status >= 300 || typeof accessToken !== 'string' || accessToken === '') {
    throw badGatewayError(
      providerErrorMessage(body) ?? `${platformLabel} refused the authorisation (HTTP ${status})`,
    );
  }
  const result: OAuthTokenResult = { accessToken };
  if (typeof body.refresh_token === 'string' && body.refresh_token !== '') {
    result.refreshToken = body.refresh_token;
  }
  if (typeof body.expires_in === 'number') {
    result.expiresInSeconds = body.expires_in;
  }
  return result;
}

/** Builds the Meta (Facebook Login) authorisation URL. */
export function buildMetaAuthUrl(config: SocialOAuthConfig, state: string): string {
  const appId = requireOAuthValue(config.metaAppId, 'META_APP_ID');
  const redirectUri = requireOAuthValue(config.metaRedirectUri, 'META_REDIRECT_URI');
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: META_OAUTH_SCOPES.join(','),
    response_type: 'code',
  });
  return `${META_OAUTH_BASE_URL}?${params.toString()}`;
}

/** Builds the TikTok (Login Kit) authorisation URL. */
export function buildTikTokAuthUrl(
  config: SocialOAuthConfig,
  state: string,
  codeChallenge?: string,
): string {
  const clientKey = requireOAuthValue(config.tiktokClientKey, 'TIKTOK_CLIENT_KEY');
  const redirectUri = requireOAuthValue(config.tiktokRedirectUri, 'TIKTOK_REDIRECT_URI');
  const params = new URLSearchParams({
    client_key: clientKey,
    redirect_uri: redirectUri,
    state,
    scope: TIKTOK_OAUTH_SCOPES.join(','),
    response_type: 'code',
    ...(codeChallenge !== undefined
      ? { code_challenge: codeChallenge, code_challenge_method: 'S256' }
      : {}),
  });
  return `${TIKTOK_OAUTH_BASE_URL}?${params.toString()}`;
}

/** Builds the authorisation URL for one platform. */
export function buildAuthUrl(
  platform: SocialPlatform,
  config: SocialOAuthConfig,
  state: string,
  codeChallenge?: string,
): string {
  if (platform === 'facebook' || platform === 'instagram') {
    return buildMetaAuthUrl(config, state);
  }
  return buildTikTokAuthUrl(config, state, codeChallenge);
}

/** Exchanges a Meta authorisation code for a short-lived user token. */
export async function exchangeMetaCode(
  fetchImpl: FetchImplementation,
  config: SocialOAuthConfig,
  code: string,
): Promise<OAuthTokenResult> {
  const appId = requireOAuthValue(config.metaAppId, 'META_APP_ID');
  const appSecret = requireOAuthValue(config.metaAppSecret, 'META_APP_SECRET');
  const redirectUri = requireOAuthValue(config.metaRedirectUri, 'META_REDIRECT_URI');
  const { status, body } = await postForm(fetchImpl, `${META_GRAPH_BASE_URL}/oauth/access_token`, {
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  return toTokenResult(body, status, 'Meta');
}

/** Exchanges a short-lived Meta user token for a 60-day long-lived one. */
export async function exchangeMetaLongLivedToken(
  fetchImpl: FetchImplementation,
  config: SocialOAuthConfig,
  shortLivedToken: string,
): Promise<OAuthTokenResult> {
  const appId = requireOAuthValue(config.metaAppId, 'META_APP_ID');
  const appSecret = requireOAuthValue(config.metaAppSecret, 'META_APP_SECRET');
  const { status, body } = await postForm(fetchImpl, `${META_GRAPH_BASE_URL}/oauth/access_token`, {
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLivedToken,
  });
  return toTokenResult(body, status, 'Meta');
}

/** A Meta user profile (id, name, picture URL). */
export interface MetaProfile {
  id: string;
  name: string;
  pictureUrl?: string;
}

/** Fetches the Meta user profile for a user token. */
export async function fetchMetaProfile(
  fetchImpl: FetchImplementation,
  userToken: string,
): Promise<MetaProfile> {
  const url = `${META_GRAPH_BASE_URL}/me?fields=id,name,picture.type(large)&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok || typeof body.id !== 'string' || typeof body.name !== 'string') {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the profile request (HTTP ${response.status})`,
    );
  }
  const picture = body.picture as { data?: { url?: unknown } } | undefined;
  const pictureUrl = picture?.data?.url;
  const profile: MetaProfile = { id: body.id, name: body.name };
  if (typeof pictureUrl === 'string' && pictureUrl !== '') {
    profile.pictureUrl = pictureUrl;
  }
  return profile;
}

/** One Facebook Page the user manages, with its linked IG account. */
export interface MetaPage {
  id: string;
  name: string;
  instagramBusinessAccountId?: string;
}

/** Fetches the Pages the Meta user manages (with linked IG accounts). */
export async function fetchMetaPages(
  fetchImpl: FetchImplementation,
  userToken: string,
): Promise<MetaPage[]> {
  const url = `${META_GRAPH_BASE_URL}/me/accounts?fields=id,name,instagram_business_account&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok || !Array.isArray(body.data)) {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the Pages request (HTTP ${response.status})`,
    );
  }
  const pages: MetaPage[] = [];
  for (const entry of body.data as Array<Record<string, unknown>>) {
    if (typeof entry.id !== 'string' || typeof entry.name !== 'string') {
      continue;
    }
    const page: MetaPage = { id: entry.id, name: entry.name };
    const instagramAccount = entry.instagram_business_account as { id?: unknown } | undefined;
    if (typeof instagramAccount?.id === 'string') {
      page.instagramBusinessAccountId = instagramAccount.id;
    }
    pages.push(page);
  }
  return pages;
}

/** Fetches one Page directly by id (with its linked IG account).
 *
 * Fallback for accounts where `/me/accounts` returns an empty list
 * even though the account owns a Page — seen in production 1 Dec 2026
 * (the "DF Learnz" Page: `/{pageId}?fields=access_token` worked in
 * Graph API Explorer while `me/accounts` was empty). The caller uses
 * this with the configured META_PAGE_ID when the list comes back empty.
 */
export async function fetchMetaPageById(
  fetchImpl: FetchImplementation,
  pageId: string,
  userToken: string,
): Promise<MetaPage> {
  const url = `${META_GRAPH_BASE_URL}/${encodeURIComponent(pageId)}?fields=id,name,instagram_business_account&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok || typeof body.id !== 'string' || typeof body.name !== 'string') {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the Page request (HTTP ${response.status})`,
    );
  }
  const page: MetaPage = { id: body.id, name: body.name };
  const instagramAccount = body.instagram_business_account as { id?: unknown } | undefined;
  if (typeof instagramAccount?.id === 'string') {
    page.instagramBusinessAccountId = instagramAccount.id;
  }
  return page;
}

/** Derives a Page access token from a user token (never expires for long-lived users). */
export async function fetchMetaPageToken(
  fetchImpl: FetchImplementation,
  pageId: string,
  userToken: string,
): Promise<string> {
  const url = `${META_GRAPH_BASE_URL}/${encodeURIComponent(pageId)}?fields=access_token&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok || typeof body.access_token !== 'string' || body.access_token === '') {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the Page token request (HTTP ${response.status})`,
    );
  }
  return body.access_token;
}

/** Parses a Graph API Page list payload into MetaPage entries. */
function parseMetaPages(body: unknown): MetaPage[] {
  if (typeof body !== 'object' || body === null || !Array.isArray((body as { data?: unknown }).data)) {
    return [];
  }
  const pages: MetaPage[] = [];
  for (const entry of (body as { data: Array<Record<string, unknown>> }).data) {
    if (typeof entry.id !== 'string' || typeof entry.name !== 'string') {
      continue;
    }
    const page: MetaPage = { id: entry.id, name: entry.name };
    const instagramAccount = entry.instagram_business_account as { id?: unknown } | undefined;
    if (typeof instagramAccount?.id === 'string') {
      page.instagramBusinessAccountId = instagramAccount.id;
    }
    pages.push(page);
  }
  return pages;
}

/** Fetches the Business Portfolios the Meta user can access. */
export async function fetchMetaBusinesses(
  fetchImpl: FetchImplementation,
  userToken: string,
): Promise<string[]> {
  const url = `${META_GRAPH_BASE_URL}/me/businesses?fields=id,name&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok || typeof body !== 'object' || body === null || !Array.isArray((body as { data?: unknown }).data)) {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the businesses request (HTTP ${response.status})`,
    );
  }
  const ids: string[] = [];
  for (const entry of (body as { data: Array<Record<string, unknown>> }).data) {
    if (typeof entry.id === 'string') {
      ids.push(entry.id);
    }
  }
  return ids;
}

/** Fetches the Pages a Business Portfolio owns (with linked IG accounts). */
export async function fetchBusinessOwnedPages(
  fetchImpl: FetchImplementation,
  businessId: string,
  userToken: string,
): Promise<MetaPage[]> {
  const url = `${META_GRAPH_BASE_URL}/${encodeURIComponent(businessId)}/owned_pages?fields=id,name,instagram_business_account&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok) {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the owned Pages request (HTTP ${response.status})`,
    );
  }
  return parseMetaPages(body);
}

/** Fetches the Pages a Business Portfolio is a client of (with linked IG accounts). */
export async function fetchBusinessClientPages(
  fetchImpl: FetchImplementation,
  businessId: string,
  userToken: string,
): Promise<MetaPage[]> {
  const url = `${META_GRAPH_BASE_URL}/${encodeURIComponent(businessId)}/client_pages?fields=id,name,instagram_business_account&access_token=${encodeURIComponent(userToken)}`;
  const response = await fetchImpl(url);
  const body = await readResponseJson(response);
  if (!response.ok) {
    throw badGatewayError(
      providerErrorMessage(body) ?? `Meta refused the client Pages request (HTTP ${response.status})`,
    );
  }
  return parseMetaPages(body);
}

/**
 * Fetches the Pages reachable through the user's Business Portfolios
 * (owned + client Pages, deduplicated by id). Best-effort: any failure
 * (e.g. the token was granted before `business_management` was added)
 * returns what was found so far instead of failing the connect — the
 * `/me/accounts` list is still tried first by the caller.
 */
export async function fetchMetaPagesFromBusinesses(
  fetchImpl: FetchImplementation,
  userToken: string,
): Promise<MetaPage[]> {
  try {
    const businesses = await fetchMetaBusinesses(fetchImpl, userToken);
    const found = new Map<string, MetaPage>();
    for (const businessId of businesses) {
      const [owned, client] = await Promise.all([
        fetchBusinessOwnedPages(fetchImpl, businessId, userToken).catch(() => [] as MetaPage[]),
        fetchBusinessClientPages(fetchImpl, businessId, userToken).catch(() => [] as MetaPage[]),
      ]);
      for (const page of [...owned, ...client]) {
        if (!found.has(page.id)) {
          found.set(page.id, page);
        }
      }
    }
    return [...found.values()];
  } catch (error) {
    logger.warn({ error }, 'Meta business portfolio Page lookup failed (best-effort)');
    return [];
  }
}

/** Revokes a Meta user token (best-effort: failures are logged, not fatal). */
export async function revokeMetaToken(
  fetchImpl: FetchImplementation,
  userToken: string,
): Promise<void> {
  try {
    await fetchImpl(`${META_GRAPH_BASE_URL}/me/permissions?access_token=${encodeURIComponent(userToken)}`, {
      method: 'DELETE',
    });
  } catch (error) {
    logger.warn({ error }, 'Meta token revocation failed (best-effort)');
  }
}

/** A TikTok user profile (open_id, display name, avatar). */
export interface TikTokProfile {
  openId: string;
  displayName: string;
  avatarUrl?: string;
}

/** Fetches the TikTok user profile for an access token. */
export async function fetchTikTokProfile(
  fetchImpl: FetchImplementation,
  accessToken: string,
): Promise<TikTokProfile> {
  const url = `${TIKTOK_API_BASE_URL}/user/info/?fields=open_id,display_name,avatar_url`;
  const { status, body } = await getWithBearerToken(fetchImpl, url, accessToken);
  const data = body.data as { user?: Record<string, unknown> } | undefined;
  const user = data?.user;
  if (status < 200 || status >= 300 || typeof user?.open_id !== 'string') {
    throw badGatewayError(
      providerErrorMessage(body) ?? `TikTok refused the profile request (HTTP ${status})`,
    );
  }
  const profile: TikTokProfile = {
    openId: user.open_id,
    displayName:
      typeof user.display_name === 'string' && user.display_name !== ''
        ? user.display_name
        : 'TikTok user',
  };
  if (typeof user.avatar_url === 'string' && user.avatar_url !== '') {
    profile.avatarUrl = user.avatar_url;
  }
  return profile;
}

/** Exchanges a TikTok authorisation code for tokens (24h access token). */
export async function exchangeTikTokCode(
  fetchImpl: FetchImplementation,
  config: SocialOAuthConfig,
  code: string,
  codeVerifier?: string,
): Promise<OAuthTokenResult> {
  const clientKey = requireOAuthValue(config.tiktokClientKey, 'TIKTOK_CLIENT_KEY');
  const clientSecret = requireOAuthValue(config.tiktokClientSecret, 'TIKTOK_CLIENT_SECRET');
  const redirectUri = requireOAuthValue(config.tiktokRedirectUri, 'TIKTOK_REDIRECT_URI');
  const { status, body } = await postForm(fetchImpl, `${TIKTOK_API_BASE_URL}/oauth/token/`, {
    client_key: clientKey,
    client_secret: clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    ...(codeVerifier !== undefined ? { code_verifier: codeVerifier } : {}),
  });
  return toTokenResult(body, status, 'TikTok');
}

/** Refreshes a TikTok access token (rotates the refresh token — save the new one). */
export async function refreshTikTokToken(
  fetchImpl: FetchImplementation,
  config: SocialOAuthConfig,
  refreshToken: string,
): Promise<OAuthTokenResult> {
  const clientKey = requireOAuthValue(config.tiktokClientKey, 'TIKTOK_CLIENT_KEY');
  const clientSecret = requireOAuthValue(config.tiktokClientSecret, 'TIKTOK_CLIENT_SECRET');
  const { status, body } = await postForm(fetchImpl, `${TIKTOK_API_BASE_URL}/oauth/token/`, {
    client_key: clientKey,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });
  return toTokenResult(body, status, 'TikTok');
}

/** Revokes a TikTok token (best-effort: failures are logged, not fatal). */
export async function revokeTikTokToken(
  fetchImpl: FetchImplementation,
  config: SocialOAuthConfig,
  accessToken: string,
): Promise<void> {
  try {
    const clientKey = requireOAuthValue(config.tiktokClientKey, 'TIKTOK_CLIENT_KEY');
    const clientSecret = requireOAuthValue(config.tiktokClientSecret, 'TIKTOK_CLIENT_SECRET');
    await postForm(fetchImpl, `${TIKTOK_API_BASE_URL}/oauth/revoke/`, {
      client_key: clientKey,
      client_secret: clientSecret,
      token: accessToken,
    });
  } catch (error) {
    logger.warn({ error }, 'TikTok token revocation failed (best-effort)');
  }
}
