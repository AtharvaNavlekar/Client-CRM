import http from 'http';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcryptjs from 'bcryptjs';
import { JWT_SECRET } from '../server/auth';
import { validateLeadCommunicationCompliance } from '../server/compliance';
import { Lead, User } from '../src/types';

interface TestResult {
  name: string;
  category: 'Token Validation' | 'Admin Route Authorization' | 'Compliance Enforcement' | 'Password Authentication';
  passed: boolean;
  details: string;
  expectedStatus?: number;
  actualStatus?: number;
}

const BASE_URL = process.env.TEST_URL || 'http://localhost:3000';

function httpRequest(
  endpoint: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: any;
  } = {}
): Promise<{ status: number; data: any; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const url = new URL(endpoint, BASE_URL);
    const bodyStr = options.body ? JSON.stringify(options.body) : undefined;

    const req = http.request(
      url,
      {
        method: options.method || 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr).toString() } : {}),
          ...options.headers
        }
      },
      (res) => {
        let rawData = '';
        res.on('data', (chunk) => {
          rawData += chunk;
        });
        res.on('end', () => {
          let parsedData = null;
          try {
            parsedData = JSON.parse(rawData);
          } catch {
            parsedData = rawData;
          }
          resolve({
            status: res.statusCode || 0,
            data: parsedData,
            headers: res.headers
          });
        });
      }
    );

    req.on('error', (err) => reject(err));
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

async function runTests() {
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log('\x1b[1m\x1b[36m  DIALPULSE CRM — AUTH & COMPLIANCE VERIFICATION TEST SUITE          \x1b[0m');
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m\n');

  const results: TestResult[] = [];

  // Seed user credentials
  const adminEmail = 'rahul@telecrm.in';
  const repEmail = 'amit@telecrm.in';
  const validPassword = 'password123';

  // --------------------------------------------------------------------------
  // Category 1: Password Authentication with bcrypt
  // --------------------------------------------------------------------------
  console.log('\x1b[1m\x1b[35m[CATEGORY 1] Password Authentication & Hashing (bcrypt)\x1b[0m');

  // 1.1 Login with wrong password
  const wrongPassRes = await httpRequest('/api/auth/login', {
    method: 'POST',
    body: { email: adminEmail, password: 'WrongPassword999!' }
  });
  results.push({
    name: 'Reject invalid password with HTTP 401',
    category: 'Password Authentication',
    passed: wrongPassRes.status === 401,
    details: wrongPassRes.status === 401
      ? 'Enforced: Login rejected when invalid password provided.'
      : `Failed: Expected HTTP 401, got ${wrongPassRes.status}`,
    expectedStatus: 401,
    actualStatus: wrongPassRes.status
  });

  const missingAccount = await httpRequest('/api/auth/login', {
    method: 'POST', body: { email: `missing-${randomUUID()}@example.test`, password: 'WrongPassword999!' }
  });
  results.push({ name: 'Unknown account and invalid password share generic rejection', category: 'Password Authentication',
    passed: missingAccount.status === 401 && JSON.stringify(missingAccount.data) === JSON.stringify(wrongPassRes.data),
    details: `Unknown account status: ${missingAccount.status}`, expectedStatus: 401, actualStatus: missingAccount.status });

  // 1.2 Login with valid bcrypt password
  const validLoginRes = await httpRequest('/api/auth/login', {
    method: 'POST',
    body: { email: adminEmail, password: validPassword }
  });
  const adminToken = validLoginRes.data?.token;
  results.push({
    name: 'Accept valid bcrypt password and issue JWT token',
    category: 'Password Authentication',
    passed: validLoginRes.status === 200 && Boolean(adminToken),
    details: validLoginRes.status === 200 && adminToken
      ? 'Verified: Bcrypt hash comparison succeeded, JWT token received.'
      : `Failed: Could not log in with valid credentials (status: ${validLoginRes.status})`,
    expectedStatus: 200,
    actualStatus: validLoginRes.status
  });

  // Log in as Rep
  const repLoginRes = await httpRequest('/api/auth/login', {
    method: 'POST',
    body: { email: repEmail, password: validPassword }
  });
  const repToken = repLoginRes.data?.token;

  // Defensive input checks: no coercion and no silent bcrypt truncation.
  for (const [name, password] of [
    ['Reject oversized password before bcrypt', 'x'.repeat(10000)],
    ['Reject password exceeding 72 UTF-8 bytes', 'é'.repeat(37)],
    ['Reject non-string password', { value: 'not-a-password' }]
  ] as const) {
    const response = await httpRequest('/api/auth/login', {
      method: 'POST', body: { email: `invalid-${randomUUID()}@example.test`, password }
    });
    results.push({ name, category: 'Password Authentication', passed: response.status === 400,
      details: `Expected HTTP 400, received ${response.status}`, expectedStatus: 400, actualStatus: response.status });
  }

  // Even an authorized tenant user manager must not create a platform role.
  for (const role of ['platform_admin', 'platform_support', 'platform_security', 'unknown-role']) {
    const response = await httpRequest('/api/users', {
      method: 'POST', headers: { Authorization: `Bearer ${adminToken}` },
      body: { name: 'Security regression fixture', email: `role-${randomUUID()}@example.test`, role }
    });
    results.push({ name: `Reject tenant invitation with role ${role}`, category: 'Admin Route Authorization',
      passed: response.status === 400 && response.data?.code === 'INVALID_ROLE',
      details: `Expected HTTP 400 INVALID_ROLE, received ${response.status}`, expectedStatus: 400, actualStatus: response.status });
  }
  const oversizedInvite = await httpRequest('/api/users', {
    method: 'POST', headers: { Authorization: `Bearer ${adminToken}` },
    body: { name: 'Security regression fixture', email: `password-${randomUUID()}@example.test`, role: 'telecaller', password: 'x'.repeat(10000) }
  });
  results.push({ name: 'Reject oversized invitation password', category: 'Password Authentication',
    passed: oversizedInvite.status === 400, details: `Expected HTTP 400, received ${oversizedInvite.status}`,
    expectedStatus: 400, actualStatus: oversizedInvite.status });

  // --------------------------------------------------------------------------
  // Category 2: Token Validation & Express Middleware
  // --------------------------------------------------------------------------
  console.log('\x1b[1m\x1b[35m[CATEGORY 2] JWT Token Validation (authenticateToken Middleware)\x1b[0m');

  // 2.1 Missing token
  const noTokenRes = await httpRequest('/api/leads');
  results.push({
    name: 'Reject request missing Authorization header with HTTP 401',
    category: 'Token Validation',
    passed: noTokenRes.status === 401,
    details: noTokenRes.status === 401
      ? 'Protected: Unauthenticated request rejected with HTTP 401 UNAUTHORIZED.'
      : `Vulnerability: Expected 401, got ${noTokenRes.status}`,
    expectedStatus: 401,
    actualStatus: noTokenRes.status
  });

  // 2.2 Tampered / invalid token
  const badTokenRes = await httpRequest('/api/leads', {
    headers: { Authorization: 'Bearer this-is-a-completely-forged-jwt-token' }
  });
  results.push({
    name: 'Reject malformed / tampered JWT token with HTTP 401',
    category: 'Token Validation',
    passed: badTokenRes.status === 401,
    details: badTokenRes.status === 401
      ? 'Protected: Invalid token signature rejected with HTTP 401 INVALID_TOKEN.'
      : `Vulnerability: Expected 401, got ${badTokenRes.status}`,
    expectedStatus: 401,
    actualStatus: badTokenRes.status
  });

  // 2.3 Algorithm "none" token
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify({ id: 'usr-1', email: adminEmail, role: 'Admin', type: 'access' })).toString('base64url');
  const algNoneToken = `${headerB64}.${payloadB64}.`;
  const noneRes = await httpRequest('/api/leads', {
    headers: { Authorization: `Bearer ${algNoneToken}` }
  });
  results.push({
    name: 'Reject unsigned algorithm "none" token with HTTP 401',
    category: 'Token Validation',
    passed: noneRes.status === 401,
    details: noneRes.status === 401
      ? 'Protected: Algorithm "none" bypass attempt rejected with HTTP 401.'
      : `Vulnerability: Expected 401, got ${noneRes.status}`,
    expectedStatus: 401,
    actualStatus: noneRes.status
  });

  // 2.4 Expired token
  const expiredToken = jwt.sign(
    { id: 'usr-1', email: adminEmail, role: 'Admin', type: 'access' },
    JWT_SECRET,
    { expiresIn: -60 }
  );
  const expiredRes = await httpRequest('/api/leads', {
    headers: { Authorization: `Bearer ${expiredToken}` }
  });
  results.push({
    name: 'Reject expired JWT token with HTTP 401',
    category: 'Token Validation',
    passed: expiredRes.status === 401,
    details: expiredRes.status === 401
      ? 'Protected: Expired token rejected with HTTP 401 TOKEN_EXPIRED.'
      : `Vulnerability: Expected 401, got ${expiredRes.status}`,
    expectedStatus: 401,
    actualStatus: expiredRes.status
  });

  // 2.5 Session revocation upon logout
  const tempLogin = await httpRequest('/api/auth/login', {
    method: 'POST',
    body: { email: adminEmail, password: validPassword }
  });
  const sessionToken = tempLogin.data?.token;
  await httpRequest('/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${sessionToken}` },
    body: { refreshToken: tempLogin.data?.refreshToken }
  });
  const revokedAccessRes = await httpRequest('/api/leads', {
    headers: { Authorization: `Bearer ${sessionToken}` }
  });
  results.push({
    name: 'Reject revoked session token after logout with HTTP 401',
    category: 'Token Validation',
    passed: revokedAccessRes.status === 401,
    details: revokedAccessRes.status === 401
      ? 'Protected: Revoked token rejected with HTTP 401 TOKEN_REVOKED.'
      : `Vulnerability: Token usable after logout (status: ${revokedAccessRes.status})`,
    expectedStatus: 401,
    actualStatus: revokedAccessRes.status
  });

  // --------------------------------------------------------------------------
  // Session-family regression: use actual HTTP cookies, never synthetic refresh tokens.
  const loginForRefresh = () => httpRequest('/api/auth/login', {
    method: 'POST', body: { email: adminEmail, password: validPassword }
  });
  const refreshCookie = (response: Awaited<ReturnType<typeof httpRequest>>): string => {
    const cookie = response.headers['set-cookie']?.find(value => value.startsWith('refreshToken='));
    if (!cookie) throw new Error('Refresh fixture did not return a cookie');
    return cookie.split(';')[0];
  };
  const refresh = (cookie: string) => httpRequest('/api/auth/refresh', {
    method: 'POST', headers: { Cookie: cookie }
  });
  const access = (token: string) => httpRequest('/api/auth/me', {
    headers: { Authorization: `Bearer ${token}` }
  });
  const checkSession = (name: string, passed: boolean, details: string) => {
    results.push({ name, category: 'Token Validation', passed, details });
  };

  const rotationLogin = await loginForRefresh();
  const originalCookie = refreshCookie(rotationLogin);
  // Browser-origin rejection must occur before consuming the legitimate cookie.
  const appOrigin = new URL(BASE_URL).origin;
  for (const [label, headers] of [
    ['cross-site', { Origin: 'https://untrusted.example.test', 'Sec-Fetch-Site': 'cross-site' }],
    ['same-site sibling', { Origin: 'https://sibling.example.test', 'Sec-Fetch-Site': 'same-site' }],
    ['opaque origin', { Origin: 'null' }],
    ['foreign Origin with same-origin metadata', { Origin: 'https://untrusted.example.test', 'Sec-Fetch-Site': 'same-origin' }],
    ['foreign Referer', { Referer: 'https://untrusted.example.test/form' }],
    ['simple form without browser metadata', { 'Content-Type': 'application/x-www-form-urlencoded' }]
  ] as [string, Record<string, string>][]) {
    const denied = await httpRequest('/api/auth/refresh', {
      method: 'POST', headers: { Cookie: originalCookie, ...headers }
    });
    checkSession(`CSRF: reject ${label} refresh`,
      denied.status === 403 && denied.data?.code === 'CSRF_REJECTED',
      `HTTP ${denied.status}`);
  }
  const csrfLogin = await httpRequest('/api/auth/login', {
    method: 'POST', headers: { Origin: 'https://untrusted.example.test' },
    body: { email: adminEmail, password: validPassword }
  });
  checkSession('CSRF: reject cross-origin login without setting cookie',
    csrfLogin.status === 403 && !csrfLogin.headers['set-cookie'], `HTTP ${csrfLogin.status}`);
  const csrfLogout = await httpRequest('/api/auth/logout', {
    method: 'POST', headers: { Origin: 'https://untrusted.example.test', Authorization: `Bearer ${rotationLogin.data?.token}` }
  });
  checkSession('CSRF: reject cross-origin logout',
    csrfLogout.status === 403 && csrfLogout.data?.code === 'CSRF_REJECTED', `HTTP ${csrfLogout.status}`);
  const beforeRotation = await httpRequest('/api/auth/sessions', { headers: { Authorization: `Bearer ${rotationLogin.data?.token}` } });
  const originalDeadline = beforeRotation.data?.sessions?.find((s: any) => s.current)?.expiresAt;
  const wrongSubject = await httpRequest('/api/auth/refresh', {
    method: 'POST', headers: { Cookie: originalCookie }, body: { expectedUserId: 'unrelated-test-user' }
  });
  checkSession('Refresh rejects stale-tab identity mismatch without consuming cookie',
    wrongSubject.status === 401, `Mismatched refresh: ${wrongSubject.status}`);
  const rotated = await httpRequest('/api/auth/refresh', {
    method: 'POST', headers: { Cookie: originalCookie, Origin: appOrigin, 'Sec-Fetch-Site': 'same-origin' }
  });
  const newCookie = refreshCookie(rotated);
  const currentAccess = await access(rotated.data?.token);
  const afterRotation = await httpRequest('/api/auth/sessions', { headers: { Authorization: `Bearer ${rotated.data?.token}` } });
  const rotatedDeadline = afterRotation.data?.sessions?.find((s: any) => s.current)?.expiresAt;
  checkSession('Refresh preserves absolute session expiry',
    beforeRotation.status === 200 && afterRotation.status === 200 && typeof originalDeadline === 'string' && originalDeadline === rotatedDeadline,
    'Original and replacement session deadlines must match');
  const previousAccess = await access(rotationLogin.data?.token);
  checkSession('Refresh rotates cookie and revokes old access session',
    rotated.status === 200 && newCookie !== originalCookie && currentAccess.status === 200 && previousAccess.status === 401,
    `Rotation: ${rotated.status}; new access: ${currentAccess.status}; old access: ${previousAccess.status}`);

  const logoutRotated = await httpRequest('/api/auth/logout', {
    method: 'POST', headers: { Authorization: `Bearer ${rotated.data?.token}`, Cookie: newCookie }
  });
  const afterLogout = await refresh(newCookie);
  checkSession('Logout revokes rotated family and blocks further refresh',
    logoutRotated.status === 200 && afterLogout.status === 401,
    `Logout: ${logoutRotated.status}; refresh after logout: ${afterLogout.status}`);

  const racingLogin = await loginForRefresh();
  const racingCookie = refreshCookie(racingLogin);
  const simultaneous = await Promise.all([refresh(racingCookie), refresh(racingCookie)]);
  const winners = simultaneous.filter(response => response.status === 200);
  const rejected = simultaneous.filter(response => response.status === 401 && response.data?.code === 'TOKEN_REUSE_DETECTED');
  checkSession('Concurrent refresh permits exactly one rotation and detects replay',
    winners.length === 1 && rejected.length === 1,
    `Successful rotations: ${winners.length}; rejected replays: ${rejected.length}`);
  const winner = winners[0];
  const replayAccess = winner ? await access(winner.data?.token) : null;
  checkSession('Replay invalidates the successor access token',
    Boolean(replayAccess && replayAccess.status === 401),
    `Successor access after replay: ${replayAccess?.status ?? 'unavailable'}`);

  // --------------------------------------------------------------------------
  // Category 3: Admin Route Authorization (checkUserPermission & RBAC)
  // --------------------------------------------------------------------------
  console.log('\x1b[1m\x1b[35m[CATEGORY 3] Admin Route Authorization & RBAC Helpers\x1b[0m');

  // 3.1 Non-admin unauthorized access to /api/users
  const repCreateUserRes = await httpRequest('/api/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${repToken}` },
    body: {
      name: 'Unauthorized User',
      email: 'hacker@example.com',
      role: 'Admin'
    }
  });
  results.push({
    name: 'Block non-admin from creating users (POST /api/users) with HTTP 403',
    category: 'Admin Route Authorization',
    passed: repCreateUserRes.status === 403,
    details: repCreateUserRes.status === 403
      ? 'Enforced: Non-admin rejected with HTTP 403 FORBIDDEN.'
      : `Vulnerability: Non-admin created user (status: ${repCreateUserRes.status})`,
    expectedStatus: 403,
    actualStatus: repCreateUserRes.status
  });

  // 3.2 Non-admin unauthorized access to /api/settings/roles
  const repUpdateRolesRes = await httpRequest('/api/settings/roles', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${repToken}` },
    body: { rolePermissions: [] }
  });
  results.push({
    name: 'Block non-admin from modifying role permissions (PUT /api/settings/roles) with HTTP 403',
    category: 'Admin Route Authorization',
    passed: repUpdateRolesRes.status === 403,
    details: repUpdateRolesRes.status === 403
      ? 'Enforced: Non-admin cannot alter security roles (HTTP 403 FORBIDDEN).'
      : `Vulnerability: Non-admin modified roles (status: ${repUpdateRolesRes.status})`,
    expectedStatus: 403,
    actualStatus: repUpdateRolesRes.status
  });

  // 3.3 Non-admin unauthorized access to /api/settings/fields
  const repUpdateFieldsRes = await httpRequest('/api/settings/fields', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${repToken}` },
    body: { customFields: [] }
  });
  results.push({
    name: 'Block non-admin from modifying custom fields (PUT /api/settings/fields) with HTTP 403',
    category: 'Admin Route Authorization',
    passed: repUpdateFieldsRes.status === 403,
    details: repUpdateFieldsRes.status === 403
      ? 'Enforced: Non-admin cannot modify lead fields configuration.'
      : `Vulnerability: Non-admin modified fields (status: ${repUpdateFieldsRes.status})`,
    expectedStatus: 403,
    actualStatus: repUpdateFieldsRes.status
  });

  // 3.4 Non-admin unauthorized database reset (/api/reset-data)
  const repResetDbRes = await httpRequest('/api/reset-data', {
    method: 'POST',
    headers: { Authorization: `Bearer ${repToken}` }
  });
  results.push({
    name: 'Block non-admin from resetting database (POST /api/reset-data) with HTTP 403',
    category: 'Admin Route Authorization',
    passed: repResetDbRes.status === 403,
    details: repResetDbRes.status === 403
      ? 'Enforced: Database reset strictly restricted to Admin role.'
      : `Vulnerability: Database reset accessible to non-admin (status: ${repResetDbRes.status})`,
    expectedStatus: 403,
    actualStatus: repResetDbRes.status
  });

  // 3.5 Admin authorized access to /api/settings/fields
  const adminUpdateFieldsRes = await httpRequest('/api/settings/fields', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      customFields: [
        { id: 'cf-test', name: 'Test Field', type: 'text', required: false }
      ]
    }
  });
  results.push({
    name: 'Allow authorized Admin access to /api/settings/fields with HTTP 200',
    category: 'Admin Route Authorization',
    passed: adminUpdateFieldsRes.status === 200,
    details: adminUpdateFieldsRes.status === 200
      ? 'Allowed: Admin permission verified successfully.'
      : `Failed: Admin got ${adminUpdateFieldsRes.status}`,
    expectedStatus: 200,
    actualStatus: adminUpdateFieldsRes.status
  });

  // --------------------------------------------------------------------------
  // Category 4: Lead Communication Compliance (Opt-Out & Fatigue Status)
  // --------------------------------------------------------------------------
  console.log('\x1b[1m\x1b[35m[CATEGORY 4] Lead Outreach Compliance Enforcement\x1b[0m');

  // Fetch leads to find or create test leads
  const leadsRes = await httpRequest('/api/leads', {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  const leads: Lead[] = Array.isArray(leadsRes.data) ? leadsRes.data : [];

  // Create an opted-out lead
  const optOutLeadRes = await httpRequest('/api/leads', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      name: 'Rohan Verma (DND)',
      phone: '+91 99999 11111',
      source: 'Website',
      stage: 'New',
      preferences: {
        preferredChannel: 'Any',
        preferredTimeWindow: 'Anytime',
        allowedTopics: ['General'],
        isPaused30Days: false,
        isOptedOut: true,
        optOutReason: 'Customer explicitly requested Do Not Disturb.',
        updatedAt: new Date().toISOString()
      }
    }
  });
  const optedOutLeadId = optOutLeadRes.data?.id || (leads.find(l => l.preferences?.isOptedOut)?.id);

  // 4.1 Attempt to call opted-out lead
  const callOptedOutRes = await httpRequest('/api/calls', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      leadId: optedOutLeadId,
      duration: 30,
      notes: 'Attempting call to opted out customer'
    }
  });
  const callBlocked = callOptedOutRes.status === 403 && callOptedOutRes.data?.code === 'LEAD_OPTED_OUT';
  results.push({
    name: 'Block outbound call to opted-out lead with HTTP 403 (LEAD_OPTED_OUT)',
    category: 'Compliance Enforcement',
    passed: callBlocked,
    details: callBlocked
      ? 'Enforced: Call rejected with HTTP 403 LEAD_OPTED_OUT before saving to database.'
      : `Vulnerability: Call allowed or incorrect code (HTTP ${callOptedOutRes.status}: ${JSON.stringify(callOptedOutRes.data)})`,
    expectedStatus: 403,
    actualStatus: callOptedOutRes.status
  });

  // 4.2 Attempt to send message to opted-out lead
  const msgOptedOutRes = await httpRequest('/api/messages', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      leadId: optedOutLeadId,
      direction: 'outbound',
      text: 'Special promo offer for you!'
    }
  });
  const msgBlocked = msgOptedOutRes.status === 403 && msgOptedOutRes.data?.code === 'LEAD_OPTED_OUT';
  results.push({
    name: 'Block outbound WhatsApp message to opted-out lead with HTTP 403 (LEAD_OPTED_OUT)',
    category: 'Compliance Enforcement',
    passed: msgBlocked,
    details: msgBlocked
      ? 'Enforced: WhatsApp message rejected before database save.'
      : `Vulnerability: Message allowed (HTTP ${msgOptedOutRes.status})`,
    expectedStatus: 403,
    actualStatus: msgOptedOutRes.status
  });

  // 4.3 Create a lead with fatigueStatus = 'capped' and verify outreach blocked
  const cappedLeadRes = await httpRequest('/api/leads', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      name: 'Ananya Deshmukh (High Fatigue)',
      phone: '+91 98888 22222',
      source: 'Website',
      stage: 'Contacted',
      fatigueStatus: 'capped',
      contactAttempts7d: { calls: 5, whatsapp: 5, sms: 2 },
      preferences: {
        preferredChannel: 'Any',
        preferredTimeWindow: 'Anytime',
        allowedTopics: ['Product'],
        isPaused30Days: false,
        isOptedOut: false,
        updatedAt: new Date().toISOString()
      }
    }
  });
  const cappedLeadId = cappedLeadRes.data?.id;

  const callCappedRes = await httpRequest('/api/calls', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: {
      leadId: cappedLeadId,
      duration: 45,
      notes: 'Testing call to fatigue-capped lead'
    }
  });
  const cappedBlocked = (callCappedRes.status === 429 || callCappedRes.status === 403) &&
    (callCappedRes.data?.code === 'FATIGUE_CAP_EXCEEDED' || callCappedRes.data?.code === 'CALL_CAP_EXCEEDED');
  results.push({
    name: 'Block outreach to fatigue-capped lead (status: "capped")',
    category: 'Compliance Enforcement',
    passed: cappedBlocked,
    details: cappedBlocked
      ? `Enforced: Outreach to contact-capped lead rejected with HTTP ${callCappedRes.status} (${callCappedRes.data?.code}).`
      : `Vulnerability: Call allowed to capped lead (status: ${callCappedRes.status})`,
    expectedStatus: 429,
    actualStatus: callCappedRes.status
  });

  // 4.4 Direct unit test of shared validateLeadCommunicationCompliance function
  const mockOptedOutLead: Lead = {
    id: 'mock-1',
    name: 'Unit Test Lead',
    phone: '+91 99999 00000',
    source: 'Website',
    stage: 'New',
    assignedRepId: 'usr-1',
    assignedRepName: 'Priya Sharma',
    createdDate: new Date().toISOString(),
    notes: 'Unit test',
    preferences: {
      isOptedOut: true,
      optOutReason: 'Explicit unsubscribe',
      preferredChannel: 'Any',
      preferredTimeWindow: 'Anytime',
      allowedTopics: [],
      isPaused30Days: false,
      updatedAt: new Date().toISOString()
    }
  };

  const directCheck = await validateLeadCommunicationCompliance(mockOptedOutLead, 'Call', {
    timestamp: new Date('2026-09-07T14:00:00+05:30') // During working hours
  });
  results.push({
    name: 'Shared validateLeadCommunicationCompliance() function unit verification',
    category: 'Compliance Enforcement',
    passed: !directCheck.allowed && directCheck.code === 'LEAD_OPTED_OUT',
    details: !directCheck.allowed
      ? `Verified: Shared compliance function returned allowed=false (${directCheck.code}: ${directCheck.reason}).`
      : 'Failed: Function incorrectly allowed outreach to opted-out lead.'
  });

  // Clean up ephemeral test leads created during Category 4
  for (const tempId of [optedOutLeadId, cappedLeadId]) {
    if (tempId) {
      await httpRequest(`/api/leads/${tempId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` }
      }).catch(() => {});
    }
  }

  // --------------------------------------------------------------------------
  // Summary & Reporting
  // --------------------------------------------------------------------------
  console.log('\n\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log('\x1b[1m\x1b[36m  TEST EXECUTION RESULTS                                              \x1b[0m');
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  let passCount = 0;
  for (const r of results) {
    if (r.passed) {
      passCount++;
      console.log(`  \x1b[32m[PASS]\x1b[0m \x1b[1m${r.name}\x1b[0m`);
      console.log(`         \x1b[90m↳ ${r.details}\x1b[0m`);
    } else {
      console.log(`  \x1b[31m[FAIL]\x1b[0m \x1b[1m${r.name}\x1b[0m`);
      console.log(`         \x1b[31m↳ ${r.details}\x1b[0m`);
    }
  }

  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');
  console.log(`  Total Tests Run: ${results.length}`);
  console.log(`  Passed Checks  : \x1b[32m${passCount}\x1b[0m`);
  console.log(`  Failed Checks  : ${results.length - passCount > 0 ? `\x1b[31m${results.length - passCount}\x1b[0m` : '\x1b[32m0\x1b[0m'}`);
  console.log('\x1b[1m\x1b[36m======================================================================\x1b[0m');

  if (passCount === results.length) {
    console.log('\x1b[32m\x1b[1mAll auth and compliance tests passed successfully!\x1b[0m\n');
    process.exit(0);
  } else {
    console.error('\x1b[31m\x1b[1mSome tests failed.\x1b[0m\n');
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
