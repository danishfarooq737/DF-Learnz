import mongoose, { type HydratedDocument, Schema } from 'mongoose';
import type { SocialPlatform } from '../../services/social/socialPublishers';

/**
 * A connected social account: one admin's OAuth authorisation for one
 * platform. Publishing never reads a hardcoded account — it resolves
 * the admin's ACTIVE account for the requested platform and decrypts
 * that account's token at call time. The legacy .env tokens stay only
 * as a fallback while no connected account exists for a platform.
 *
 * Token storage: access/refresh tokens are stored ENCRYPTED
 * (AES-256-GCM, see services/social/tokenEncryption). The database
 * never holds a plaintext token, and no endpoint ever returns one.
 *
 * One active account per (owner, platform): the partial unique index
 * on (ownerId, platform, isActive) enforces it. An admin may connect
 * several accounts per platform, but only one is active — the one
 * publishing uses — and switching it is a single update.
 */

export type SocialAccountStatus = 'active' | 'expired' | 'revoked';

export interface SocialAccountAttributes {
  /** Admin who connected the account. */
  ownerId: mongoose.Types.ObjectId;
  platform: SocialPlatform;
  /** Platform's user id (TikTok open_id, Meta user id). */
  platformUserId: string;
  displayName: string;
  avatarUrl?: string | undefined;
  /** AES-256-GCM encrypted access token (never plaintext). */
  accessTokenEncrypted: string;
  /** AES-256-GCM encrypted refresh token, when the platform issues one. */
  refreshTokenEncrypted?: string | undefined;
  /** When the access token expires (null when the platform gives none). */
  tokenExpiresAt?: Date | undefined;
  /** Meta only: the Facebook Page posts go to. */
  pageId?: string | undefined;
  /** Meta only: the Page's display name, shown in the admin panel. */
  pageName?: string | undefined;
  /** Meta only: Instagram Business/Creator account linked to the Page. */
  instagramBusinessAccountId?: string | undefined;
  /** OAuth scopes granted for this account. */
  scopes: string[];
  status: SocialAccountStatus;
  /** The publishing account for this (owner, platform). */
  isActive: boolean;
  connectedAt: Date;
  lastRefreshedAt?: Date | undefined;
}

export interface SocialAccountDocument extends SocialAccountAttributes, mongoose.Document {
  createdAt: Date;
  updatedAt: Date;
}

export type SocialAccountModel = mongoose.Model<SocialAccountDocument>;

/** The public shape of a connected account — tokens are never included. */
export interface SocialAccountView {
  id: string;
  platform: SocialPlatform;
  platformUserId: string;
  displayName: string;
  avatarUrl?: string;
  pageId?: string;
  pageName?: string;
  instagramBusinessAccountId?: string;
  scopes: string[];
  status: SocialAccountStatus;
  isActive: boolean;
  tokenExpiresAt?: string;
  connectedAt: string;
  lastRefreshedAt?: string;
}

const socialAccountSchema = new Schema<SocialAccountDocument, SocialAccountModel>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    platform: {
      type: String,
      enum: ['instagram', 'facebook', 'tiktok'],
      required: true,
    },
    platformUserId: { type: String, required: true, trim: true, maxlength: 200 },
    displayName: { type: String, required: true, trim: true, maxlength: 200 },
    avatarUrl: { type: String, required: false, trim: true, maxlength: 2000 },
    accessTokenEncrypted: { type: String, required: true },
    refreshTokenEncrypted: { type: String, required: false },
    tokenExpiresAt: { type: Date, required: false },
    pageId: { type: String, required: false, trim: true, maxlength: 100 },
    pageName: { type: String, required: false, trim: true, maxlength: 200 },
    instagramBusinessAccountId: { type: String, required: false, trim: true, maxlength: 100 },
    scopes: [{ type: String, trim: true, maxlength: 100 }],
    status: {
      type: String,
      enum: ['active', 'expired', 'revoked'],
      default: 'active',
      required: true,
    },
    isActive: { type: Boolean, default: true, required: true },
    connectedAt: { type: Date, default: () => new Date(), required: true },
    lastRefreshedAt: { type: Date, required: false },
  },
  { timestamps: true },
);

/** One row per (owner, platform, platform user) — reconnecting refreshes it. */
socialAccountSchema.index({ ownerId: 1, platform: 1, platformUserId: 1 }, { unique: true });

/** At most one active account per (owner, platform). */
socialAccountSchema.index(
  { ownerId: 1, platform: 1, isActive: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);

socialAccountSchema.index({ ownerId: 1, platform: 1, createdAt: -1 });

export type SocialAccountHydratedDocument = HydratedDocument<SocialAccountDocument>;

export const SocialAccountModel: SocialAccountModel =
  (mongoose.models.SocialAccount as SocialAccountModel | undefined) ??
  mongoose.model<SocialAccountDocument, SocialAccountModel>(
    'SocialAccount',
    socialAccountSchema,
  );

/** Converts a connected-account document into its public shape (no tokens). */
export function toSocialAccountView(account: SocialAccountDocument): SocialAccountView {
  const view: SocialAccountView = {
    id: account.id as string,
    platform: account.platform,
    platformUserId: account.platformUserId,
    displayName: account.displayName,
    scopes: [...account.scopes],
    status: account.status,
    isActive: account.isActive,
    connectedAt: account.connectedAt.toISOString(),
  };
  if (account.avatarUrl !== undefined) {
    view.avatarUrl = account.avatarUrl;
  }
  if (account.pageId !== undefined) {
    view.pageId = account.pageId;
  }
  if (account.pageName !== undefined) {
    view.pageName = account.pageName;
  }
  if (account.instagramBusinessAccountId !== undefined) {
    view.instagramBusinessAccountId = account.instagramBusinessAccountId;
  }
  if (account.tokenExpiresAt !== undefined) {
    view.tokenExpiresAt = account.tokenExpiresAt.toISOString();
  }
  if (account.lastRefreshedAt !== undefined) {
    view.lastRefreshedAt = account.lastRefreshedAt.toISOString();
  }
  return view;
}
