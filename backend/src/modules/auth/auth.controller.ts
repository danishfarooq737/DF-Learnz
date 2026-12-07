import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { CSRF_COOKIE_NAME } from '../../middleware/csrf';
import { sendSuccess } from '../../utils/apiResponse';
import { unauthorizedError } from '../../utils/appError';
import { hashOpaqueToken, REFRESH_TOKEN_TTL_MS } from '../../utils/tokens';
import {
  changeUserPassword,
  getCurrentUser,
  loginUser,
  loginWithGoogle,
  logoutUser,
  refreshSession,
  registerUser,
  requestPasswordReset,
  resendVerificationEmail,
  resetUserPassword,
  updateUserProfile,
  verifyUserEmail,
  GENERIC_REGISTRATION_MESSAGE,
  type SessionTokens,
} from './auth.service';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  GoogleSignInInput,
  LoginInput,
  RegisterInput,
  ResendVerificationInput,
  ResetPasswordInput,
  UpdateProfileInput,
  VerifyEmailInput,
} from './auth.validators';

/** Name of the HttpOnly cookie carrying the refresh token. */
export const REFRESH_COOKIE_NAME = 'df_refresh_token';

/**
 * Cookie SameSite mode. The deployed frontend (Vercel) and backend
 * (Render) live on different sites, so production cookies must use
 * SameSite=None (which requires Secure) — with Lax the browser
 * withholds them on cross-site fetch calls, /auth/refresh fails, and
 * every page refresh drops the user back to login. Locally the
 * frontend and backend are same-site, so Lax stays: None without
 * Secure would be rejected by the browser.
 */
function cookieSameSite(): 'lax' | 'none' {
  return env.NODE_ENV === 'production' ? 'none' : 'lax';
}

function setSessionCookies(
  response: Response,
  refreshToken: string,
  csrfToken: string,
): void {
  const secureCookies = env.NODE_ENV === 'production';
  const sameSite = cookieSameSite();
  response.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: secureCookies,
    sameSite,
    path: '/api/v1/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
  response.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: secureCookies,
    sameSite,
    path: '/',
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

function clearSessionCookies(response: Response): void {
  const secureCookies = env.NODE_ENV === 'production';
  const sameSite = cookieSameSite();
  response.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: secureCookies,
    sameSite,
    path: '/api/v1/auth',
  });
  response.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: secureCookies,
    sameSite,
    path: '/',
  });
}

/** Returns the authenticated user's id. Throws 401 when the route ran without authentication. */
function requireAuthenticatedUserId(request: Request): string {
  const userId = request.user?.id;
  if (userId === undefined) {
    throw unauthorizedError('Authentication is required');
  }
  return userId;
}

function sendSession(
  response: Response,
  statusCode: number,
  session: SessionTokens,
  message: string,
): void {
  setSessionCookies(response, session.refreshToken, session.csrfToken);
  sendSuccess(
    response,
    statusCode,
    { accessToken: session.accessToken, csrfToken: session.csrfToken, user: session.user },
    message,
  );
}

/** POST /api/v1/auth/register — creates a student account (role can never be client-set). */
export async function register(request: Request, response: Response): Promise<void> {
  const input = request.body as RegisterInput;
  const result = await registerUser(input);
  sendSuccess(response, 201, result, GENERIC_REGISTRATION_MESSAGE);
}

/** POST /api/v1/auth/login — issues an access token and a rotating refresh token. */
export async function login(request: Request, response: Response): Promise<void> {
  const input = request.body as LoginInput;
  const session = await loginUser(input);
  sendSession(response, 200, session, 'Logged in successfully');
}

/** POST /api/v1/auth/google — signs in (or registers) with a Google ID token. */
export async function googleSignIn(request: Request, response: Response): Promise<void> {
  const input = request.body as GoogleSignInInput;
  const session = await loginWithGoogle(input);
  sendSession(response, 200, session, 'Signed in with Google');
}

/**
 * POST /api/v1/auth/refresh — rotates the refresh token (CSRF-protected).
 * The refresh token is read from the HttpOnly cookie, never from the body.
 */
export async function refresh(request: Request, response: Response): Promise<void> {
  const refreshTokenValue = request.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (refreshTokenValue === undefined || refreshTokenValue === '') {
    response.status(401).json({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Invalid or expired refresh token' },
    });
    return;
  }
  const session = await refreshSession(refreshTokenValue);
  sendSession(response, 200, session, 'Session refreshed');
}

/** POST /api/v1/auth/logout — revokes the refresh token and clears both cookies. */
export async function logout(request: Request, response: Response): Promise<void> {
  const refreshTokenValue = request.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  await logoutUser(refreshTokenValue);
  clearSessionCookies(response);
  sendSuccess(response, 200, { loggedOut: true }, 'Logged out successfully');
}

/** GET /api/v1/auth/me — the authenticated user's public profile. */
export async function getMe(request: Request, response: Response): Promise<void> {
  const user = await getCurrentUser(requireAuthenticatedUserId(request));
  sendSuccess(response, 200, { user }, 'Current user retrieved');
}

/** POST /api/v1/auth/verify-email — verifies an email address from a link token. */
export async function verifyEmail(request: Request, response: Response): Promise<void> {
  const input = request.body as VerifyEmailInput;
  const user = await verifyUserEmail(input.token);
  sendSuccess(response, 200, { user }, 'Email address verified');
}

/** POST /api/v1/auth/resend-verification — generic response, never reveals account existence. */
export async function resendVerification(request: Request, response: Response): Promise<void> {
  const input = request.body as ResendVerificationInput;
  const result = await resendVerificationEmail(input);
  sendSuccess(response, 200, result, result.message);
}

/** POST /api/v1/auth/forgot-password — generic response, never reveals account existence. */
export async function forgotPassword(request: Request, response: Response): Promise<void> {
  const input = request.body as ForgotPasswordInput;
  const result = await requestPasswordReset(input);
  sendSuccess(response, 200, result, result.message);
}

/** POST /api/v1/auth/reset-password — completes a password reset from a one-time token. */
export async function resetPassword(request: Request, response: Response): Promise<void> {
  const input = request.body as ResetPasswordInput;
  const user = await resetUserPassword(input);
  sendSuccess(response, 200, { user }, 'Password has been reset');
}

/**
 * POST /api/v1/auth/change-password — changes the password and revokes other
 * sessions. The current session keeps working.
 */
export async function changePassword(request: Request, response: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(request);
  const input = request.body as ChangePasswordInput;
  const refreshTokenValue = request.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  const currentRefreshTokenHash =
    refreshTokenValue === undefined ? undefined : hashOpaqueToken(refreshTokenValue);
  const user = await changeUserPassword(userId, input, currentRefreshTokenHash);
  sendSuccess(response, 200, { user }, 'Password changed successfully');
}

/** PATCH /api/v1/auth/profile — updates the authenticated user's display profile. */
export async function updateProfile(request: Request, response: Response): Promise<void> {
  const userId = requireAuthenticatedUserId(request);
  const input = request.body as UpdateProfileInput;
  const user = await updateUserProfile(userId, input);
  sendSuccess(response, 200, { user }, 'Profile updated');
}
