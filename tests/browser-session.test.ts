import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionSnapshot, replaceBrowserSession, applyRefreshedSession, withSessionCookieLock } from '../src/services/browserSession';
import { api, setStoredTokens } from '../src/services/api';

test('memory credential state rejects stale generation and mismatched subject', () => {
  replaceBrowserSession('first', 'user-a');
  const before = sessionSnapshot();
  assert.equal(applyRefreshedSession(before.generation, 'wrong', 'user-b'), false);
  assert.equal(sessionSnapshot().token, 'first');
  replaceBrowserSession(null);
  assert.equal(applyRefreshedSession(before.generation, 'late', 'user-a'), false);
  assert.equal(sessionSnapshot().token, null);
});

test('cookie operations serialize and recover after failure', async () => {
  const order: string[] = [];
  const first = withSessionCookieLock(async () => {
    order.push('first:start');
    await Promise.resolve();
    order.push('first:end');
    throw new Error('test failure');
  });
  const second = withSessionCookieLock(async () => { order.push('second'); return 2; });
  await assert.rejects(first);
  assert.equal(await second, 2);
  assert.deepEqual(order, ['first:start', 'first:end', 'second']);
});

test('parallel unauthorized requests share refresh and settle on failure', async () => {
  const originalFetch = globalThis.fetch;
  let refreshes = 0;
  try {
    setStoredTokens('expired-test-token', 'user-a');
    globalThis.fetch = async (input, init) => {
      if (String(input) === '/api/auth/refresh') {
        refreshes++;
        assert.equal(JSON.parse(String(init?.body)).expectedUserId, 'user-a');
        await new Promise(resolve => setTimeout(resolve, 10));
        return new Response('{}', { status: 401 });
      }
      return new Response('{}', { status: 401 });
    };
    const results = await Promise.allSettled([api.getCurrentUser(), api.getCurrentUser(), api.getCurrentUser()]);
    assert.equal(refreshes, 1);
    assert.ok(results.every(result => result.status === 'rejected'));
    assert.equal(sessionSnapshot().token, null);
  } finally {
    globalThis.fetch = originalFetch;
    setStoredTokens(null);
  }
});

test('parallel requests retry with one refreshed token', async () => {
  const originalFetch = globalThis.fetch;
  let refreshes = 0;
  try {
    setStoredTokens('expired-test-token', 'user-a');
    globalThis.fetch = async (input, init) => {
      if (String(input) === '/api/auth/refresh') {
        refreshes++;
        await new Promise(resolve => setTimeout(resolve, 10));
        return Response.json({ token: 'fresh-test-token', userId: 'user-a' });
      }
      const token = new Headers(init?.headers).get('Authorization');
      return token === 'Bearer fresh-test-token'
        ? Response.json({ user: { id: 'user-a' } })
        : new Response('{}', { status: 401 });
    };
    const results = await Promise.all([api.getCurrentUser(), api.getCurrentUser()]);
    assert.equal(refreshes, 1);
    assert.ok(results.every(result => result.user.id === 'user-a'));
  } finally {
    globalThis.fetch = originalFetch;
    setStoredTokens(null);
  }
});

test('logout without a verified in-memory identity does not claim server revocation', async () => {
  setStoredTokens(null);
  const originalFetch=globalThis.fetch;
  try {
    globalThis.fetch=async()=>{throw new Error('unexpected network request')};
    await assert.rejects(api.logout(), /Server logout could not be confirmed/);
    assert.equal(sessionSnapshot().token,null);
  } finally {globalThis.fetch=originalFetch;}
});


test('MFA start omits the form code; other MFA actions retain the verification code', async () => {
  const originalFetch = globalThis.fetch;
  const password = 'synthetic-test-password';
  const code = '123456';
  const calls: string[] = [];
  try {
    setStoredTokens('synthetic-test-token', 'user-a');
    globalThis.fetch = async (input, init) => {
      const endpoint = String(input);
      calls.push(endpoint);
      assert.equal(init?.method, 'POST');
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer synthetic-test-token');
      const body = JSON.parse(String(init?.body));
      if (endpoint === '/api/auth/mfa/start') {
        assert.deepEqual(body, { password });
        return Response.json({ secret: 'synthetic-key' });
      }
      assert.deepEqual(body, { password, code });
      return Response.json({ success: true });
    };
    assert.equal((await api.mfaAction('start', password, '')).secret, 'synthetic-key');
    await api.mfaAction('start', password, code);
    await api.mfaAction('step-up', password, code);
    await api.mfaAction('recovery-codes', password, code);
    await api.mfaAction('confirm', password, code);
    assert.deepEqual(calls, ['/api/auth/mfa/start', '/api/auth/mfa/start', '/api/auth/mfa/step-up', '/api/auth/mfa/recovery-codes', '/api/auth/mfa/confirm']);
    assert.equal(sessionSnapshot().token, null);
  } finally {
    globalThis.fetch = originalFetch;
    setStoredTokens(null);
  }
});

test('expired JWT proactively refreshes before hitting /api/dashboard/summary so zero 401s reach the endpoint', async () => {
  const originalFetch = globalThis.fetch;
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const expiredJwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: 'user-a', exp: Math.floor(Date.now() / 1000) - 60 })}.sig`;
  const freshJwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: 'user-a', exp: Math.floor(Date.now() / 1000) + 600 })}.sig`;
  let refreshes = 0;
  let dashboardCalls = 0;
  try {
    setStoredTokens(expiredJwt, 'user-a');
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        refreshes++;
        await new Promise((resolve) => setTimeout(resolve, 10));
        return Response.json({ token: freshJwt, userId: 'user-a' });
      }
      if (url.startsWith('/api/dashboard/summary')) {
        dashboardCalls++;
        assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${freshJwt}`);
        return Response.json({ generatedAt: new Date().toISOString() });
      }
      throw new Error(`Unexpected endpoint: ${url}`);
    };
    await Promise.all([
      api.getDashboardSummary({ period: 'this_month' }),
      api.getDashboardSummary({ period: 'this_month' })
    ]);
    assert.equal(refreshes, 1);
    assert.equal(dashboardCalls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    setStoredTokens(null);
  }
});

test('expired JWT with failed refresh aborts before sending any 401 request to /api/dashboard/summary', async () => {
  const originalFetch = globalThis.fetch;
  const encode = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const expiredJwt = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ id: 'user-a', exp: Math.floor(Date.now() / 1000) - 60 })}.sig`;
  let refreshes = 0;
  let dashboardCalls = 0;
  try {
    setStoredTokens(expiredJwt, 'user-a');
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url === '/api/auth/refresh') {
        refreshes++;
        return new Response('{}', { status: 401 });
      }
      if (url.startsWith('/api/dashboard/summary')) {
        dashboardCalls++;
        return new Response('{}', { status: 401 });
      }
      throw new Error(`Unexpected endpoint: ${url}`);
    };
    const results = await Promise.allSettled([
      api.getDashboardSummary({ period: 'this_month' }),
      api.getDashboardSummary({ period: 'this_month' })
    ]);
    assert.equal(refreshes, 1);
    assert.equal(dashboardCalls, 0);
    assert.ok(results.every((r) => r.status === 'rejected'));
    assert.equal(sessionSnapshot().token, null);
  } finally {
    globalThis.fetch = originalFetch;
    setStoredTokens(null);
  }
});
