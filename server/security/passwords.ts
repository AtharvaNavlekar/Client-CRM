import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

export function isBcryptPasswordInput(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 72 &&
    Buffer.byteLength(value, 'utf8') <= 72;
}

export function hashPassword(password: string): string {
  if (!isBcryptPasswordInput(password)) throw new Error('Invalid password length or type');
  return bcrypt.hashSync(password, 10);
}

export async function hashPasswordAsync(password: string): Promise<string> {
  if (!isBcryptPasswordInput(password)) throw new Error('Invalid password length or type');
  return bcrypt.hash(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return isBcryptPasswordInput(password) && bcrypt.compareSync(password, hash);
}

// One dummy hash per process, not per request. Missing identities still incur
// comparable bcrypt work. This reduces an enumeration signal, not a guarantee
// of constant-time HTTP behavior. Distributed throttling remains mandatory.
const dummyHash = hashPassword(randomBytes(32).toString('hex'));
export async function verifyLoginPassword(password: unknown, hash?: string | null): Promise<boolean> {
  if (!isBcryptPasswordInput(password)) return false;
  const matched = await bcrypt.compare(password, hash || dummyHash);
  return Boolean(hash && matched);
}
