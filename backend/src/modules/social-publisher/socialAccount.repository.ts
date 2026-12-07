import mongoose from 'mongoose';
import {
  SocialAccountModel,
  type SocialAccountAttributes,
  type SocialAccountDocument,
} from './socialAccount.model';
import type { SocialPlatform } from '../../services/social/socialPublishers';

/** All accounts of one admin, newest first. */
export async function listSocialAccountsByOwner(
  ownerId: string,
): Promise<SocialAccountDocument[]> {
  return SocialAccountModel.find({ ownerId: new mongoose.Types.ObjectId(ownerId) })
    .sort({ createdAt: -1 })
    .exec();
}

/** The active account for one (owner, platform), or null. */
export async function findActiveSocialAccount(
  ownerId: string,
  platform: SocialPlatform,
): Promise<SocialAccountDocument | null> {
  return SocialAccountModel.findOne({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    platform,
    isActive: true,
  }).exec();
}

/** One account by id, only when it belongs to the given owner. */
export async function findSocialAccountById(
  accountId: string,
  ownerId: string,
): Promise<SocialAccountDocument | null> {
  if (!mongoose.Types.ObjectId.isValid(accountId)) {
    return null;
  }
  return SocialAccountModel.findOne({
    _id: new mongoose.Types.ObjectId(accountId),
    ownerId: new mongoose.Types.ObjectId(ownerId),
  }).exec();
}

/**
 * Creates or refreshes the account row for one (owner, platform,
 * platform user). A reconnect updates the stored tokens and profile
 * instead of creating a duplicate row. When the row is active, every
 * other active account for the same (owner, platform) is deactivated
 * first — the partial unique index allows only one active account,
 * and the upsert itself would otherwise fail on it.
 */
export async function upsertSocialAccount(
  attributes: SocialAccountAttributes,
): Promise<SocialAccountDocument> {
  if (attributes.isActive) {
    await SocialAccountModel.updateMany(
      { ownerId: attributes.ownerId, platform: attributes.platform, isActive: true },
      { $set: { isActive: false } },
    ).exec();
  }
  const account = await SocialAccountModel.findOneAndUpdate(
    {
      ownerId: attributes.ownerId,
      platform: attributes.platform,
      platformUserId: attributes.platformUserId,
    },
    { $set: attributes },
    { new: true, upsert: true },
  ).exec();
  if (account === null) {
    throw new Error('Social account upsert returned no document');
  }
  return account;
}

/** Deactivates every account of one (owner, platform) except the given one. */
export async function deactivateOtherSocialAccounts(
  ownerId: string,
  platform: SocialPlatform,
  keepAccountId: string,
): Promise<void> {
  await SocialAccountModel.updateMany(
    {
      ownerId: new mongoose.Types.ObjectId(ownerId),
      platform,
      _id: { $ne: new mongoose.Types.ObjectId(keepAccountId) },
    },
    { $set: { isActive: false } },
  ).exec();
}

/** Deletes one account row (tokens go with it). */
export async function deleteSocialAccount(account: SocialAccountDocument): Promise<void> {
  await account.deleteOne();
}

/** Accounts whose stored token is due for a refresh attempt. */
export async function findSocialAccountsDueForRefresh(
  refreshBefore: Date,
): Promise<SocialAccountDocument[]> {
  return SocialAccountModel.find({
    status: 'active',
    tokenExpiresAt: { $ne: null, $lte: refreshBefore },
  }).exec();
}
