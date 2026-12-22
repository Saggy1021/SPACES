import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LEN = 32;

/**
 * Hashes a 6-digit PIN or custom password using scrypt with a random 16-byte salt.
 * Never stores plaintext credentials.
 */
export function hashLockSecret(secret: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(secret, salt, KEY_LEN).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Constant-time verification of a PIN/password against its stored scrypt hash.
 */
export function verifyLockSecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = scryptSync(secret, salt, KEY_LEN);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function generateUnlockToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString('hex');
  const hash = createHash('sha256').update(raw).digest('hex');
  return { raw, hash };
}

export function hashUnlockToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}
