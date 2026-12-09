import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// 128 random bits per code. Store only subject-bound SHA-256 digests.
// No low-entropy numeric recovery codes or reversible storage.
export function createRecoveryCodes(userId: string) {
  const codes = Array.from({ length: 8 }, () => randomBytes(16).toString('hex'));
  return { codes, hashes: codes.map(code => recoveryDigest(userId, code)) };
}
function recoveryDigest(userId: string, code: string): string {
  return createHash('sha256').update('dialpulse-mfa-recovery-v1\0').update(userId).update('\0').update(code).digest('hex');
}
export function consumeRecoveryCode(userId: string, hashes: string[], code: unknown): string[] | null {
  if (typeof code !== 'string' || !/^[a-f0-9]{32}$/i.test(code)) return null;
  const digest = Buffer.from(recoveryDigest(userId, code.toLowerCase()), 'hex');
  let matched = -1;
  hashes.forEach((hash, index) => {
    if (/^[a-f0-9]{64}$/.test(hash) && timingSafeEqual(digest, Buffer.from(hash, 'hex'))) matched = index;
  });
  return matched < 0 ? null : hashes.filter((_, index) => index !== matched);
}
