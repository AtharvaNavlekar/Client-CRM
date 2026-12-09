import { randomBytes } from 'node:crypto';

// Numeric seconds or explicitly supported duration units; never interpret a
// malformed value as a longer lifetime. Empty .env.example values use defaults.
export function resolveAccessTokenExpiry(raw?: string): number {
  const value = raw?.trim() || '900';
  const match = /^(\d+)\s*(s|sec|seconds?|m|min|minutes?|h|hours?)?$/i.exec(value);
  if (!match) throw new Error('Invalid JWT_EXPIRY: use seconds or s/m/h units');
  const unit = match[2]?.toLowerCase() || 's';
  const factor = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
  const seconds = Number(match[1]) * factor;
  if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 900) {
    throw new Error('Invalid JWT_EXPIRY: access lifetime must be 1–900 seconds');
  }
  return seconds;
}

export function resolveSigningSecret(raw: string | undefined, strictProduction: boolean): string {
  const value = raw?.trim();
  if (strictProduction) {
    if (!value || Buffer.byteLength(value, 'utf8') < 32 || new Set(value).size < 12 ||
        /^(?:change[-_ ]?me|replace|your[-_ ]|example|placeholder|dev[-_ ]|test[-_ ])/i.test(value)) {
      throw new Error('FATAL: JWT_SECRET must be a strong randomly generated secret of at least 32 bytes in production.');
    }
  }
  return value || randomBytes(64).toString('hex');
}
