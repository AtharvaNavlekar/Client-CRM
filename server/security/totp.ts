import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { parseUtcTimestampMs } from './utcTimestamp';

export function mfaKey(): Buffer | null {
  const raw = process.env.MFA_ENCRYPTION_KEY?.trim();
  return raw && /^[a-fA-F0-9]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : null;
}

export function base32(secret: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0, output = '';
  for (const byte of secret) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function encryptFactor(secret: Buffer, userId: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(userId));
  const encrypted = Buffer.concat([cipher.update(secret), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(v => v.toString('hex')).join('.');
}

export function decryptFactor(value: string, userId: string, key: Buffer): Buffer {
  const [iv, tag, encrypted, ...extra] = value.split('.');
  if (extra.length || !/^[a-f0-9]{24}$/.test(iv || '') || !/^[a-f0-9]{32}$/.test(tag || '') || !/^[a-f0-9]{40}$/.test(encrypted || '')) throw new Error('Invalid MFA factor');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'hex'));
  decipher.setAAD(Buffer.from(userId));
  decipher.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'hex')), decipher.final()]);
}

// RFC 4226/6238: six digits, HMAC-SHA1, 30-second steps.
export function totpAt(secret: Buffer, counter: number): string {
  const input = Buffer.alloc(8);
  input.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(input).digest();
  const offset = digest[digest.length - 1] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

export function matchTotp(secret: Buffer, code: unknown, lastCounter: number, now = Date.now()): number | null {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  let matched: number | null = null;
  for (const counter of [current - 1, current, current + 1]) {
    if (counter >= 0 && counter > lastCounter && timingSafeEqual(Buffer.from(code), Buffer.from(totpAt(secret, counter)))) matched = counter;
  }
  return matched;
}

export function freshMfa(value: string | null | undefined, now = Date.now()): boolean {
  if (!value) return false;
  const age = now - parseUtcTimestampMs(value);
  return Number.isFinite(age) && age >= 0 && age <= 5 * 60 * 1000;
}

// Current key for new writes, previous key only for migration reads.
// Missing current key is never silently replaced by the previous key.
export function decryptWithRotation(value: string, userId: string, current: Buffer, previous?: Buffer | null): { secret: Buffer; needsRotation: boolean } {
  try { return { secret: decryptFactor(value, userId, current), needsRotation: false }; }
  catch (error) {
    if (!previous) throw error;
    return { secret: decryptFactor(value, userId, previous), needsRotation: true };
  }
}

export function previousMfaKey(): Buffer | null {
  const raw = process.env.MFA_PREVIOUS_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  if (!/^[a-fA-F0-9]{64}$/.test(raw)) throw new Error('Invalid previous MFA encryption key');
  return Buffer.from(raw, 'hex');
}
