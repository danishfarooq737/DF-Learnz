import { afterEach, describe, expect, it } from 'vitest';
import { env } from '../config/env';
import {
  decryptToken,
  encryptToken,
  isTokenEncryptionConfigured,
} from '../services/social/tokenEncryption';

/**
 * Token encryption tests. The key comes from the test setup (a fixed
 * dummy key) — tests mutate `env.SOCIAL_TOKEN_ENCRYPTION_KEY` to prove
 * the fail-closed behaviour, then restore it.
 */

const TEST_KEY = env.SOCIAL_TOKEN_ENCRYPTION_KEY;

afterEach(() => {
  env.SOCIAL_TOKEN_ENCRYPTION_KEY = TEST_KEY;
});

describe('token encryption', () => {
  it('round-trips a token and never returns the plaintext in the payload', () => {
    const plaintextToken = 'page-token-abc123';
    const encrypted = encryptToken(plaintextToken);
    expect(encrypted).not.toContain(plaintextToken);
    expect(encrypted.startsWith('v1.')).toBe(true);
    expect(decryptToken(encrypted)).toBe(plaintextToken);
  });

  it('produces a different payload for the same token every time (random IV)', () => {
    const first = encryptToken('same-token');
    const second = encryptToken('same-token');
    expect(first).not.toBe(second);
    expect(decryptToken(first)).toBe('same-token');
    expect(decryptToken(second)).toBe('same-token');
  });

  it('rejects a tampered payload', () => {
    const encrypted = encryptToken('tamper-me');
    const segments = encrypted.split('.');
    const tamperedCiphertext = `${segments[0]}.${segments[1]}.${segments[2]}.${segments[3]?.replace(/.$/, 'A') ?? ''}`;
    expect(() => decryptToken(tamperedCiphertext)).toThrow();
  });

  it('rejects a payload with an unknown version', () => {
    expect(() => decryptToken('v9.aaaa.bbbb.cccc')).toThrow();
  });

  it('fails closed with a 503 when the key is missing', () => {
    env.SOCIAL_TOKEN_ENCRYPTION_KEY = undefined;
    expect(isTokenEncryptionConfigured()).toBe(false);
    expect(() => encryptToken('some-token')).toThrowError(/SOCIAL_TOKEN_ENCRYPTION_KEY/);
  });

  it('fails closed with a 503 when the key is malformed', () => {
    env.SOCIAL_TOKEN_ENCRYPTION_KEY = 'too-short';
    expect(isTokenEncryptionConfigured()).toBe(false);
    expect(() => encryptToken('some-token')).toThrowError(/SOCIAL_TOKEN_ENCRYPTION_KEY/);
  });

  it('cannot decrypt with a different key', () => {
    const encrypted = encryptToken('key-sensitive-token');
    env.SOCIAL_TOKEN_ENCRYPTION_KEY =
      'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
    expect(() => decryptToken(encrypted)).toThrow();
  });

  it('accepts a base64 key as well as a hex key', () => {
    const base64Key = Buffer.from(
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      'hex',
    ).toString('base64');
    env.SOCIAL_TOKEN_ENCRYPTION_KEY = base64Key;
    expect(isTokenEncryptionConfigured()).toBe(true);
    const encrypted = encryptToken('base64-key-token');
    expect(decryptToken(encrypted)).toBe('base64-key-token');
  });
});
