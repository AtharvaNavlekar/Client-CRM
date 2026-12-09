// Access credentials are intentionally memory-only. The server owns the
// HttpOnly refresh cookie. Storage migration only removes legacy values.
let accessToken: string | null = null;
let subject: string | null = null;
let generation = 0;

export function clearLegacyCredentials(): void {
  if (typeof window === 'undefined') return;
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try {
      const storage = window[name];
      for (const key of ['dialpulse_access_token', 'dialpulse_token', 'telecrm_token', 'telecrm_user_id']) {
        storage.removeItem(key);
      }
    } catch { /* Storage may be unavailable in a restricted iframe. */ }
  }
}

clearLegacyCredentials();

export function sessionSnapshot() {
  return { token: accessToken, subject, generation };
}

export function replaceBrowserSession(token: string | null, userId: string | null = null): void {
  generation++;
  accessToken = token;
  subject = token ? userId : null;
  clearLegacyCredentials();
}

export function applyRefreshedSession(expectedGeneration: number, token: string, userId: string): boolean {
  if (generation !== expectedGeneration || (subject && subject !== userId)) return false;
  accessToken = token;
  subject = userId;
  return true;
}

// Serialize cookie mutations within a tab AND across same-origin tabs in
// browsers supporting Web Locks. No credential is broadcast or persisted.
// Older browsers retain in-tab serialization; cross-tab replay still fails closed.
let queue: Promise<unknown> = Promise.resolve();
export function withSessionCookieLock<T>(operation: () => Promise<T>): Promise<T> {
  const execute = () => typeof navigator !== 'undefined' && navigator.locks
    ? navigator.locks.request('dialpulse-auth-cookie-v1', { mode: 'exclusive' }, operation)
    : operation();
  const result = queue.then(execute, execute);
  queue = result.then(() => undefined, () => undefined);
  return result;
}
