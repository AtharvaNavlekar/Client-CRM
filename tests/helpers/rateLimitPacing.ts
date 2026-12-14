import assert from 'node:assert/strict';

export interface PacedApiResponse {
  status: number;
  data: any;
  headers: Headers;
}

interface BucketBudget {
  remaining: number;
  resetAtMs: number;
}

const MAX_PROACTIVE_WAIT_MS = 65_000;
const LOW_REMAINING_THRESHOLD = 2;

function parseDraft8RateLimitHeader(headerValue: string | null): {
  remaining: number;
  resetSec: number;
} | null {
  if (!headerValue) return null;
  // Draft-8 format: "<policy>";r=<remaining>;t=<resetSeconds>
  const rMatch = /(?:^|[;,]\s*)r=(\d+)/i.exec(headerValue);
  const tMatch = /(?:^|[;,]\s*)t=(\d+)/i.exec(headerValue);
  if (!rMatch || !tMatch) return null;
  const remaining = Number(rMatch[1]);
  const resetSec = Number(tMatch[1]);
  if (!Number.isFinite(remaining) || !Number.isFinite(resetSec)) return null;
  return { remaining, resetSec };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Test-only API client helper that respects production Draft-8 `RateLimit` headers
 * by proactively pacing BEFORE issuing the next request when an actor's short-window
 * budget is nearly exhausted (`remaining <= 2`, `reset <= 65s`).
 *
 * Security invariants:
 * - Does NOT weaken, disable, or bypass any production rate limit.
 * - Does NOT retry requests or replay non-idempotent mutations after receiving 429.
 * - Does NOT treat 429 as a passing substitute for 200/201/400/403/404 assertions.
 */
export function createPacedApiClient(baseUrl: string, defaultPassword: string) {
  const tokenBudgets = new Map<string, BucketBudget>();
  const loginTokenCache = new Map<string, string>();

  async function paceBeforeRequest(bucketKey: string): Promise<void> {
    const budget = tokenBudgets.get(bucketKey);
    if (!budget) return;
    if (budget.remaining > LOW_REMAINING_THRESHOLD) return;
    const waitMs = budget.resetAtMs - Date.now() + 250;
    if (waitMs > 0 && waitMs <= MAX_PROACTIVE_WAIT_MS) {
      await sleep(waitMs);
    }
    tokenBudgets.delete(bucketKey);
  }

  function recordBudget(bucketKey: string, headers: Headers): void {
    const parsed = parseDraft8RateLimitHeader(headers.get('ratelimit'));
    if (!parsed) return;
    tokenBudgets.set(bucketKey, {
      remaining: parsed.remaining,
      resetAtMs: Date.now() + parsed.resetSec * 1000,
    });
  }

  async function call(
    token: string | null,
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {}
  ): Promise<PacedApiResponse> {
    const bucketKey = token ? `tok:${token.slice(-16)}` : 'anon';
    await paceBeforeRequest(bucketKey);

    const headers: Record<string, string> = { ...extraHeaders };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    recordBudget(bucketKey, response.headers);

    return {
      status: response.status,
      data: await response.json().catch(() => null),
      headers: response.headers,
    };
  }

  async function login(email: string, options: { password?: string; forceFresh?: boolean } = {}): Promise<string> {
    const normalizedEmail = email.trim().toLowerCase();
    if (!options.forceFresh && loginTokenCache.has(normalizedEmail)) {
      return loginTokenCache.get(normalizedEmail)!;
    }

    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: options.password ?? defaultPassword }),
    });
    assert.equal(response.status, 200, `Login failed for ${email} (status=${response.status})`);
    const data = await response.json();
    assert.equal(typeof data.token, 'string');
    loginTokenCache.set(normalizedEmail, data.token);
    return data.token;
  }

  return { call, login };
}
