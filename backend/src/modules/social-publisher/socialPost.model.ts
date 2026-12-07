import mongoose, { type HydratedDocument, Schema } from 'mongoose';
import type { SocialPlatform, SocialPublishStatus } from '../../services/social/socialPublishers';

/**
 * A social post: one image + caption published (or attempted) from the
 * admin panel to one or more platforms. History is the point — every
 * publish attempt is recorded with its per-platform outcome, so an
 * admin can always see what was posted, where, when, and whether it
 * worked. A failed platform never blocks the record: the post is
 * stored with that platform marked failed and the provider's error.
 */

export interface SocialPlatformResultAttributes {
  platform: SocialPlatform;
  status: SocialPublishStatus;
  externalPostId?: string;
  error?: string;
  publishedAt?: Date;
}

export interface SocialPostAttributes {
  /** Admin who published the post. */
  createdBy: mongoose.Types.ObjectId;
  /** Public URL of the posted image. */
  imageUrl: string;
  /** Caption text as published (admin-edited, not necessarily AI-written). */
  caption: string;
  hashtags: string[];
  /** One entry per requested platform, with its own outcome. */
  platforms: SocialPlatformResultAttributes[];
  /** True when the caption came from the AI provider. */
  aiGenerated: boolean;
}

export interface SocialPostDocument extends SocialPostAttributes, mongoose.Document {
  createdAt: Date;
  updatedAt: Date;
}

export type SocialPostModel = mongoose.Model<SocialPostDocument>;

/** The public shape of a social post, as list/detail endpoints return it. */
export interface SocialPlatformResultView {
  platform: SocialPlatform;
  status: SocialPublishStatus;
  externalPostId?: string;
  error?: string;
  publishedAt?: string;
}

export interface SocialPostView {
  id: string;
  imageUrl: string;
  caption: string;
  hashtags: string[];
  platforms: SocialPlatformResultView[];
  aiGenerated: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

const socialPlatformResultSchema = new Schema<SocialPlatformResultAttributes>(
  {
    platform: {
      type: String,
      enum: ['instagram', 'facebook', 'tiktok'],
      required: true,
    },
    status: {
      type: String,
      enum: ['published', 'failed', 'not_configured', 'draft'],
      required: true,
    },
    externalPostId: { type: String, required: false, trim: true },
    error: { type: String, required: false, trim: true, maxlength: 500 },
    publishedAt: { type: Date, required: false },
  },
  { _id: false },
);

const socialPostSchema = new Schema<SocialPostDocument, SocialPostModel>(
  {
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    imageUrl: { type: String, required: true, trim: true, maxlength: 2000 },
    caption: { type: String, required: true, trim: true, maxlength: 2200 },
    hashtags: [{ type: String, trim: true, maxlength: 50 }],
    platforms: { type: [socialPlatformResultSchema], required: true },
    aiGenerated: { type: Boolean, default: false, required: true },
  },
  { timestamps: true },
);

/** Admin post history, newest first. */
socialPostSchema.index({ createdBy: 1, createdAt: -1 });
socialPostSchema.index({ createdAt: -1 });

export type SocialPostHydratedDocument = HydratedDocument<SocialPostDocument>;

export const SocialPostModel: SocialPostModel =
  (mongoose.models.SocialPost as SocialPostModel | undefined) ??
  mongoose.model<SocialPostDocument, SocialPostModel>('SocialPost', socialPostSchema);

/** Converts a social post document into its public shape. */
export function toSocialPostView(post: SocialPostDocument): SocialPostView {
  return {
    id: post.id as string,
    imageUrl: post.imageUrl,
    caption: post.caption,
    hashtags: [...post.hashtags],
    platforms: post.platforms.map((platformResult) => {
      const view: SocialPlatformResultView = {
        platform: platformResult.platform,
        status: platformResult.status,
      };
      if (platformResult.externalPostId !== undefined) {
        view.externalPostId = platformResult.externalPostId;
      }
      if (platformResult.error !== undefined) {
        view.error = platformResult.error;
      }
      if (platformResult.publishedAt !== undefined) {
        view.publishedAt = platformResult.publishedAt.toISOString();
      }
      return view;
    }),
    aiGenerated: post.aiGenerated,
    createdBy: post.createdBy.toString(),
    createdAt: post.createdAt.toISOString(),
    updatedAt: post.updatedAt.toISOString(),
  };
}
