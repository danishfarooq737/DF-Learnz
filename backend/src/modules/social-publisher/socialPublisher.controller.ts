import type { Request, Response } from 'express';
import { sendSuccess } from '../../utils/apiResponse';
import { requireAuthenticatedUserId } from '../../utils/requestUser';
import {
  generateCaption as generateCaptionService,
  getSocialPost as getSocialPostService,
  getSocialPublisherConfig as getSocialPublisherConfigService,
  listSocialPosts as listSocialPostsService,
  publishPost as publishPostService,
} from './socialPublisher.service';
import type {
  GenerateCaptionInput,
  PublishPostInput,
  SocialPostIdParams,
  SocialPostListQuery,
} from './socialPublisher.validators';

/** POST /api/v1/admin/social-publisher/caption — AI caption + hashtags. */
export async function generateCaption(request: Request, response: Response): Promise<void> {
  const input = request.body as GenerateCaptionInput;
  const result = await generateCaptionService(input);
  sendSuccess(response, 200, { caption: result }, 'Caption generated');
}

/** POST /api/v1/admin/social-publisher/publish — one-click publish. */
export async function publishPost(request: Request, response: Response): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const input = request.body as PublishPostInput;
  const result = await publishPostService(adminId, input);
  sendSuccess(response, 201, { post: result }, 'Post published');
}

/** GET /api/v1/admin/social-publisher/posts — admin post history. */
export async function listSocialPosts(request: Request, response: Response): Promise<void> {
  const query = request.validatedQuery as SocialPostListQuery;
  const result = await listSocialPostsService(query);
  sendSuccess(response, 200, result, 'Social posts retrieved');
}

/** GET /api/v1/admin/social-publisher/posts/:postId — one history entry. */
export async function getSocialPost(request: Request, response: Response): Promise<void> {
  const { postId } = request.validatedParams as SocialPostIdParams;
  const result = await getSocialPostService(postId);
  sendSuccess(response, 200, { post: result }, 'Social post retrieved');
}

/** GET /api/v1/admin/social-publisher/config — configured platforms (booleans only). */
export async function getSocialPublisherConfig(
  request: Request,
  response: Response,
): Promise<void> {
  const adminId = requireAuthenticatedUserId(request);
  const result = await getSocialPublisherConfigService(adminId);
  sendSuccess(response, 200, { config: result }, 'Social publisher configuration retrieved');
}
