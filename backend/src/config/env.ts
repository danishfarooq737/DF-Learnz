import dotenv from 'dotenv';
import { z } from 'zod';
import { logger } from '../utils/logger';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  FRONTEND_URL: z.string().url('FRONTEND_URL must be a valid URL').default('http://localhost:5173'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long'),
  AI_PROVIDER: z.string().default('gemini'),
  AI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('gemini-3.5-flash-lite'),
  REDIS_URL: z.string().optional(),
  STORAGE_PROVIDER: z.string().default('s3'),
  STORAGE_BUCKET: z.string().optional(),
  STORAGE_ACCESS_KEY: z.string().optional(),
  STORAGE_SECRET_KEY: z.string().optional(),
  STORAGE_ENDPOINT: z.string().optional(),
  /** Local directory for generated certificate PDFs (Sprint 7). */
  CERTIFICATE_STORAGE_PATH: z.string().optional(),
  EMAIL_PROVIDER: z.string().optional(),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  /** Display name shown as the email sender (e.g. DF Learn). Plain text, no quotes. */
  EMAIL_FROM_NAME: z.string().optional(),
  /** Generic SMTP (Gmail) settings. SMTP_PASS is a Gmail app password, never the login password. */
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.string().default('465'),
  SMTP_SECURE: z.string().default('true'),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** Google OAuth client ID for "Sign in with Google" (public identifier, also used by the frontend). */
  GOOGLE_CLIENT_ID: z.string().optional(),
  /**
   * Social Publisher (admin panel) — all optional. Missing tokens never
   * fake a publish: each platform reports "not configured" until its
   * credentials are set. Values are secrets; only the NAMES are ever
   * exposed (via the /config endpoint as booleans).
   */
  /** Long-lived Facebook Page access token (Meta Graph API). */
  META_PAGE_ACCESS_TOKEN: z.string().optional(),
  /** Facebook Page id that owns the posts. */
  META_PAGE_ID: z.string().optional(),
  /** Instagram Business/Creator account id linked to the Facebook Page. */
  META_INSTAGRAM_BUSINESS_ACCOUNT_ID: z.string().optional(),
  /** TikTok Content Posting API access token (video.upload scope; expires after ~24 hours). */
  TIKTOK_ACCESS_TOKEN: z.string().optional(),
  /** Public base URL serving locally stored social images (Instagram needs a public URL). */
  SOCIAL_IMAGE_BASE_URL: z.string().optional(),
  /**
   * Dynamic social accounts (OAuth connect flow) — all optional at boot.
   * Each platform's connect flow fails closed with a clear error naming
   * the missing variable when it is used without its credentials.
   * SOCIAL_TOKEN_ENCRYPTION_KEY encrypts stored account tokens
   * (AES-256-GCM): 32 bytes as 64 hex characters or base64. Generate
   * with: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   * The legacy .env tokens above stay as a fallback when no connected
   * account exists for a platform.
   */
  SOCIAL_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_REDIRECT_URI: z.string().optional(),
  TIKTOK_CLIENT_KEY: z.string().optional(),
  TIKTOK_CLIENT_SECRET: z.string().optional(),
  TIKTOK_REDIRECT_URI: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

/**
 * Validates a raw environment object against the schema.
 * Exported separately from the singleton so it can be unit tested
 * without reloading the module.
 */
export function parseEnv(source: NodeJS.ProcessEnv): AppEnv {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    logger.fatal({ details }, 'Environment validation failed — refusing to start');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

/**
 * Validated application environment. Importing this module validates the
 * process environment and fails fast (throws) when critical configuration
 * is missing or malformed. This is intentional: a misconfigured server
 * must never boot silently.
 */
export const env: AppEnv = parseEnv(process.env);
