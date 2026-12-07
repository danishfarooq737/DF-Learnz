import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../../config/env';
import { serviceUnavailableError } from '../../utils/appError';

/**
 * AES-256-GCM token encryption for connected social accounts. Tokens
 * are encrypted before they reach MongoDB and decrypted only at the
 * moment a publish or refresh call needs them — they are never sent to
 * the frontend and never written to logs.
 *
 * Key format (env SOCIAL_TOKEN_ENCRYPTION_KEY): 32 bytes, either as
 * 64 hex characters or as base64 (44 characters with padding).
 * Generate one with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *
 * Stored payload format: `v1.<iv>.<authTag>.<ciphertext>` (base64url
 * segments). The version prefix lets a future algorithm change be
 * detected instead of silently decrypting garbage.
 *
 * Fail-closed: when the key is missing or malformed, every encrypt /
 * decrypt attempt throws a 503 naming the variable — an account
 * operation must never proceed with an unencrypted token.
 */

const ENCRYPTION_KEY_ENV_NAME = 'SOCIAL_TOKEN_ENCRYPTION_KEY';
const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const IV_BYTE_LENGTH = 12;
const KEY_BYTE_LENGTH = 32;
const PAYLOAD_VERSION = 'v1';

/** Parses the configured key into 32 raw bytes, or null when unusable. */
function parseEncryptionKey(rawKey: string | undefined): Buffer | null {
  if (rawKey === undefined || rawKey === '') {
    return null;
  }
  const hexPattern = /^[0-9a-fA-F]{64}$/;
  if (hexPattern.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  const base64Pattern = /^[A-Za-z0-9+/]{43}=$/;
  if (base64Pattern.test(rawKey)) {
    const decoded = Buffer.from(rawKey, 'base64');
    return decoded.length === KEY_BYTE_LENGTH ? decoded : null;
  }
  return null;
}

/** True when a usable encryption key is configured. */
export function isTokenEncryptionConfigured(): boolean {
  return parseEncryptionKey(env.SOCIAL_TOKEN_ENCRYPTION_KEY) !== null;
}

/** The configured key, or a 503 naming the variable when it is unusable. */
function requireEncryptionKey(): Buffer {
  const parsedKey = parseEncryptionKey(env.SOCIAL_TOKEN_ENCRYPTION_KEY);
  if (parsedKey === null) {
    throw serviceUnavailableError(
      `Social account tokens cannot be stored securely — set ${ENCRYPTION_KEY_ENV_NAME} to a 32-byte key (64 hex characters) before connecting a social account`,
    );
  }
  return parsedKey;
}

/** Encrypts one token value into a versioned, self-describing payload. */
export function encryptToken(plaintextToken: string): string {
  const encryptionKey = requireEncryptionKey();
  const initializationVector = randomBytes(IV_BYTE_LENGTH);
  const cipher = createCipheriv(ENCRYPTION_ALGORITHM, encryptionKey, initializationVector);
  const ciphertext = Buffer.concat([
    cipher.update(plaintextToken, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  const segments = [
    initializationVector.toString('base64url'),
    authTag.toString('base64url'),
    ciphertext.toString('base64url'),
  ];
  return `${PAYLOAD_VERSION}.${segments.join('.')}`;
}

/** Splits a stored payload into its three base64url segments, or null. */
function splitEncryptedPayload(payload: string): [Buffer, Buffer, Buffer] | null {
  const segments = payload.split('.');
  if (segments.length !== 4 || segments[0] !== PAYLOAD_VERSION) {
    return null;
  }
  const segmentBuffers = segments.slice(1).map((segment) => Buffer.from(segment, 'base64url'));
  const initializationVector = segmentBuffers[0];
  const authTag = segmentBuffers[1];
  const ciphertext = segmentBuffers[2];
  if (
    initializationVector === undefined ||
    authTag === undefined ||
    ciphertext === undefined ||
    initializationVector.length !== IV_BYTE_LENGTH
  ) {
    return null;
  }
  return [initializationVector, authTag, ciphertext];
}

/** Decrypts a stored payload back into the original token value. */
export function decryptToken(payload: string): string {
  const encryptionKey = requireEncryptionKey();
  const splitPayload = splitEncryptedPayload(payload);
  if (splitPayload === null) {
    throw serviceUnavailableError(
      'A stored social account token could not be read — it was saved in an unknown format',
    );
  }
  const [initializationVector, authTag, ciphertext] = splitPayload;
  try {
    const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, encryptionKey, initializationVector);
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString('utf8');
  } catch {
    throw serviceUnavailableError(
      'A stored social account token could not be decrypted — the encryption key may have changed; reconnect the account',
    );
  }
}

/**
 * Constant-time equality for short opaque values (used by tests and by
 * future state checks). Never use `===` to compare secrets.
 */
export function constantTimeEqual(firstValue: string, secondValue: string): boolean {
  const firstBuffer = Buffer.from(firstValue, 'utf8');
  const secondBuffer = Buffer.from(secondValue, 'utf8');
  if (firstBuffer.length !== secondBuffer.length) {
    return false;
  }
  return timingSafeEqual(firstBuffer, secondBuffer);
}
