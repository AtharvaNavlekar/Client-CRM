import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { eq } from 'drizzle-orm';

import { isQuietHours, evaluateCompliance } from '../server/compliance';
import {
  Counter,
  Histogram,
  escapePrometheusLabelValue,
  metricsRegistry,
} from '../server/infrastructure/metrics';
import { BoundedExpiryMap, loadRateLimitConfig } from '../server/middleware/rateLimits';
import { hashPasswordAsync } from '../server/security/passwords';
import { detectDebuggerTimingAnomaly } from '../src/utils/deterrence';
import type { ContactFrequencyRules, Lead, SecurityContext } from '../src/types';

let appTempDir = '';
let httpServer: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let savedEnv: Record<string, string | undefined> = {};

let serverMod: typeof import('../server');
let clientMod: typeof import('../server/db/client');
let initMod: typeof import('../server/db/init');
let schemaMod: typeof import('../server/db/schema');
let complianceServiceMod: typeof import('../server/services/complianceService');
let complianceMod: typeof import('../server/compliance');
let compliancePolicyRepoMod: typeof import('../server/repositories/compliancePolicyRepository');

const BASE_POLICY: ContactFrequencyRules = {
  callCapMaxAttempts: 5,
  callCapDays: 7,
  whatsAppCapMaxAttempts: 2,
  whatsAppCapDays: 30,
  smsCapMaxAttempts: 2,
  smsCapDays: 14,
  quietHoursEnabled: true,
  quietHoursStart: '00:00',
  quietHoursEnd: '06:00',
  enforceTimezone: 'UTC',
  timezone: 'UTC',
  optOutEnforcement: true,
  dncEnforcement: true,
  pauseEnforcement: true,
  preferredChannelEnforcement: true,
};

function makeSyntheticLead(overrides: Partial<Lead> = {}): Lead {
  return {
    id: `lead-${randomUUID()}`,
    tenantId: 'tenant-apex',
    name: 'Synthetic Phase 2 Lead',
    phone: '+919999900001',
    email: 'lead@example.test',
    source: 'Website',
    stage: 'New Lead',
    value: 50000,
    assignedRepId: 'user-owner',
    assignedRepName: 'Owner',
    teamId: null,
    createdDate: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    version: 1,
    notes: '',
    tags: [],
    callCount: 0,
    ...overrides,
  } as Lead;
}

async function loginAs(email: string, password: string): Promise<{ token: string; user: any }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status}`);
  return res.json();
}

async function apiJson(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

before(async () => {
  appTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-phase2-app-'));
  savedEnv = {
    DIALPULSE_NO_AUTOSTART: process.env.DIALPULSE_NO_AUTOSTART,
    USE_EMBEDDED_POSTGRES: process.env.USE_EMBEDDED_POSTGRES,
    PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR,
    K_SERVICE: process.env.K_SERVICE,
    NODE_ENV: process.env.NODE_ENV,
    APP_ENV: process.env.APP_ENV,
    DIALPULSE_ENV: process.env.DIALPULSE_ENV,
    MFA_ENCRYPTION_KEY: process.env.MFA_ENCRYPTION_KEY,
    ENABLE_DEV_PROVISIONING: process.env.ENABLE_DEV_PROVISIONING,
    SKIP_DEV_PROVISIONING: process.env.SKIP_DEV_PROVISIONING,
    RATE_LIMIT_STORE: process.env.RATE_LIMIT_STORE,
    RATE_LIMIT_REQUIRE_REDIS: process.env.RATE_LIMIT_REQUIRE_REDIS,
  };

  process.env.DIALPULSE_NO_AUTOSTART = 'true';
  process.env.USE_EMBEDDED_POSTGRES = 'true';
  process.env.PGLITE_DATA_DIR = appTempDir;
  delete process.env.K_SERVICE;
  delete process.env.APP_ENV;
  delete process.env.DIALPULSE_ENV;
  process.env.NODE_ENV = 'development';
  process.env.ENABLE_DEV_PROVISIONING = 'true';
  process.env.SKIP_DEV_PROVISIONING = 'false';
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.RATE_LIMIT_STORE = 'memory';
  process.env.RATE_LIMIT_REQUIRE_REDIS = 'false';

  clientMod = await import('../server/db/client');
  initMod = await import('../server/db/init');
  schemaMod = await import('../server/db/schema');
  complianceServiceMod = await import('../server/services/complianceService');
  complianceMod = await import('../server/compliance');
  compliancePolicyRepoMod = await import('../server/repositories/compliancePolicyRepository');
  serverMod = await import('../server');

  await initMod.initializeDatabase();

  const testApp = express();
  await serverMod.configureApp(testApp, {
    skipDatabaseInit: true,
    rateLimiterOptions: {
      config: loadRateLimitConfig({
        NODE_ENV: 'test',
        RATE_LIMIT_STORE: 'memory',
        RATE_LIMIT_REQUIRE_REDIS: 'false',
      }),
    },
  });

  httpServer = createServer(testApp);
  await new Promise<void>((resolve, reject) => {
    httpServer!.once('listening', resolve);
    httpServer!.once('error', reject);
    httpServer!.listen(0, '127.0.0.1');
  });
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (httpServer) {
    await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
  }
  await clientMod?.closeDatabaseConnections?.();
  if (appTempDir) {
    fs.rmSync(appTempDir, { recursive: true, force: true });
  }
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test('Task 2A (pure): isQuietHours handles 00:xx midnight boundaries without falsy coercion', () => {
  const windowZeroStart: ContactFrequencyRules = {
    ...BASE_POLICY,
    quietHoursEnabled: true,
    quietHoursStart: '00:00',
    quietHoursEnd: '06:00',
    timezone: 'UTC',
  };
  assert.equal(isQuietHours(windowZeroStart, new Date('2026-06-15T00:00:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroStart, new Date('2026-06-15T00:15:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroStart, new Date('2026-06-15T05:59:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroStart, new Date('2026-06-15T06:00:00Z'), 'UTC').isQuiet, false);
  assert.equal(isQuietHours(windowZeroStart, new Date('2026-06-15T19:30:00Z'), 'UTC').isQuiet, false);
  assert.equal(
    isQuietHours(windowZeroStart, new Date('2026-06-15T00:15:00Z'), 'UTC').window,
    '00:00 - 06:00 (UTC)'
  );

  const windowZeroEnd: ContactFrequencyRules = {
    ...BASE_POLICY,
    quietHoursEnabled: true,
    quietHoursStart: '23:30',
    quietHoursEnd: '00:30',
    timezone: 'UTC',
  };
  assert.equal(isQuietHours(windowZeroEnd, new Date('2026-06-15T23:45:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroEnd, new Date('2026-06-15T00:00:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroEnd, new Date('2026-06-15T00:29:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowZeroEnd, new Date('2026-06-15T00:30:00Z'), 'UTC').isQuiet, false);
  assert.equal(isQuietHours(windowZeroEnd, new Date('2026-06-15T09:00:00Z'), 'UTC').isQuiet, false);

  const windowEndMidnight: ContactFrequencyRules = {
    ...BASE_POLICY,
    quietHoursEnabled: true,
    quietHoursStart: '19:00',
    quietHoursEnd: '00:00',
    timezone: 'UTC',
  };
  assert.equal(isQuietHours(windowEndMidnight, new Date('2026-06-15T20:00:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowEndMidnight, new Date('2026-06-15T23:59:00Z'), 'UTC').isQuiet, true);
  assert.equal(isQuietHours(windowEndMidnight, new Date('2026-06-15T00:00:00Z'), 'UTC').isQuiet, false);
  assert.equal(isQuietHours(windowEndMidnight, new Date('2026-06-15T18:59:00Z'), 'UTC').isQuiet, false);
});

test('Task 2A (pure): evaluateCompliance parses offset-less pausedUntil deterministically as UTC', () => {
  const lead = makeSyntheticLead({
    preferences: {
      isOptedOut: false,
      isPaused30Days: true,
      pausedUntil: '2026-06-15T10:00:00',
      preferredChannel: 'Any',
    } as any,
  });
  const policy: ContactFrequencyRules = {
    ...BASE_POLICY,
    quietHoursEnabled: false,
  };

  const beforePauseEnd = evaluateCompliance({
    lead,
    channel: 'Call',
    policy,
    recentCallCount: 0,
    recentMessageCount: 0,
    recentSmsCount: 0,
    timestamp: new Date('2026-06-15T09:59:59Z'),
  });
  assert.equal(beforePauseEnd.allowed, false);
  assert.equal(beforePauseEnd.code, 'PAUSED');

  const afterPauseEnd = evaluateCompliance({
    lead,
    channel: 'Call',
    policy,
    recentCallCount: 0,
    recentMessageCount: 0,
    recentSmsCount: 0,
    timestamp: new Date('2026-06-15T10:00:01Z'),
  });
  assert.equal(afterPauseEnd.allowed, true);
});

test('Task 2A (DB + HTTP): SMS cap enforces DB message counts without polluting WhatsApp capacity', async () => {
  const ownerId = `owner-p2-${randomUUID()}`;
  const ownerEmail = `owner-p2-${randomUUID()}@example.test`;
  const ownerPassword = randomBytes(18).toString('hex');
  await clientMod.db.insert(schemaMod.users).values({
    id: ownerId,
    email: ownerEmail,
    name: 'Phase 2 Owner',
    role: 'owner',
    tenantId: 'tenant-apex',
    passwordHash: await hashPasswordAsync(ownerPassword),
    isPlatformStaff: false,
  });

  const existingPolicy = await compliancePolicyRepoMod.compliancePolicyRepository.getEffectivePolicy('tenant-apex');
  await compliancePolicyRepoMod.compliancePolicyRepository.upsert(
    'tenant-apex',
    {
      quietHoursEnabled: false,
      smsCapMaxAttempts: 2,
      smsCapDays: 14,
      whatsAppCapMaxAttempts: 2,
      whatsAppCapDays: 30,
    },
    ownerId
  );

  try {
    const { token } = await loginAs(ownerEmail, ownerPassword);
    const createdLead = await apiJson('/api/leads', {
      method: 'POST',
      token,
      body: {
        name: 'SMS Isolation Test Lead',
        phone: '+919888877776',
        email: `sms-iso-${randomUUID()}@example.test`,
        source: 'Website',
      },
    });
    assert.equal(createdLead.status, 200, `Lead creation failed: ${JSON.stringify(createdLead.data)}`);
    const leadId = createdLead.data.id as string;

    // 1. Send 2 outbound SMS messages -> allowed
    const sms1 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'First SMS', channel: 'sms' },
    });
    assert.equal(sms1.status, 200);
    const sms2 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'Second SMS', channel: 'sms' },
    });
    assert.equal(sms2.status, 200);

    // 2. SMS compliance check must now deny with FREQUENCY_CAP using DB count = 2
    const smsCheck = await apiJson(`/api/compliance/check?leadId=${encodeURIComponent(leadId)}&channel=SMS`, { token });
    assert.equal(smsCheck.status, 200);
    assert.equal(smsCheck.data.allowed, false);
    assert.equal(smsCheck.data.code, 'FREQUENCY_CAP');
    assert.equal(smsCheck.data.details.attemptCount, 2);
    assert.equal(smsCheck.data.details.capLimit, 2);
    assert.equal(smsCheck.data.details.timeWindowDays, 14);

    // 3. Third SMS send must be rejected with 429 FREQUENCY_CAP
    const sms3 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'Third SMS should block', channel: 'sms' },
    });
    assert.equal(sms3.status, 429);
    assert.equal(sms3.data.code, 'FREQUENCY_CAP');

    // 4. WhatsApp capacity must remain completely unpolluted
    const waCheckBefore = await apiJson(`/api/compliance/check?leadId=${encodeURIComponent(leadId)}&channel=WhatsApp`, { token });
    assert.equal(waCheckBefore.status, 200);
    assert.equal(waCheckBefore.data.allowed, true);

    // 5. Send 2 WhatsApp messages -> allowed, 3rd -> 429 FREQUENCY_CAP
    const wa1 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'First WA', channel: 'whatsapp' },
    });
    assert.equal(wa1.status, 200);
    const wa2 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'Second WA', channel: 'whatsapp' },
    });
    assert.equal(wa2.status, 200);
    const wa3 = await apiJson('/api/messages', {
      method: 'POST',
      token,
      body: { leadId, text: 'Third WA should block', channel: 'whatsapp' },
    });
    assert.equal(wa3.status, 429);
    assert.equal(wa3.data.code, 'FREQUENCY_CAP');

    // 6. Verify legacy checkCompliance wrapper and uppercase channel normalization match
    const [dbLead] = await clientMod.db
      .select()
      .from(schemaMod.leads)
      .where(eq(schemaMod.leads.id, leadId))
      .limit(1);
    const secCtx: SecurityContext = {
      requestId: `req-${randomUUID()}`,
      actorUserId: ownerId,
      actorRole: 'owner',
      actorTenantId: 'tenant-apex',
      tenantId: 'tenant-apex',
      isPlatformStaff: false,
      impersonating: false,
      ipAddress: '127.0.0.1',
    };
    const svcSmsCheck = await complianceServiceMod.complianceService.checkLeadCompliance(
      dbLead as unknown as Lead,
      'SMS',
      secCtx,
      'tenant-apex'
    );
    assert.equal(svcSmsCheck.allowed, false);
    assert.equal(svcSmsCheck.details?.attemptCount, 2);

    const legacySmsCheck = await complianceMod.checkCompliance(dbLead as unknown as Lead, 'SMS');
    assert.equal(legacySmsCheck.allowed, false);
    assert.equal(legacySmsCheck.details?.attemptCount, 2);

    const legacyWaCheck = await complianceMod.checkCompliance(dbLead as unknown as Lead, 'WhatsApp');
    assert.equal(legacyWaCheck.allowed, false);
    assert.equal(legacyWaCheck.details?.attemptCount, 2);

    // Confirm mixed-case 'SMS' row is also counted accurately by lower(channel)
    await clientMod.db.insert(schemaMod.messages).values({
      id: `msg-upper-${randomUUID()}`,
      tenantId: 'tenant-apex',
      leadId,
      direction: 'outbound',
      repId: ownerId,
      channel: 'SMS',
      text: 'Mixed-case SMS row',
      timestamp: new Date().toISOString(),
      status: 'Sent',
    });
    const svcSmsAfterUpper = await complianceServiceMod.complianceService.checkLeadCompliance(
      dbLead as unknown as Lead,
      'SMS',
      secCtx,
      'tenant-apex'
    );
    assert.equal(svcSmsAfterUpper.details?.attemptCount, 3);
  } finally {
    await compliancePolicyRepoMod.compliancePolicyRepository.upsert(
      'tenant-apex',
      {
        quietHoursEnabled: existingPolicy.quietHoursEnabled,
        smsCapMaxAttempts: existingPolicy.smsCapMaxAttempts,
        smsCapDays: existingPolicy.smsCapDays,
        whatsAppCapMaxAttempts: existingPolicy.whatsAppCapMaxAttempts,
        whatsAppCapDays: existingPolicy.whatsAppCapDays,
      },
      ownerId
    );
  }
});

test('Task 2B: Prometheus escaping, series cardinality cap, unmatched route normalization, and BoundedExpiryMap', async () => {
  // 1. Escaping & key sanitization
  assert.equal(escapePrometheusLabelValue('a\\b"c\nd\re'), 'a\\\\b\\"c\\nd\\re');

  const counter = new Counter('test_counter_total', 'Test counter', 3);
  counter.inc({ 'bad-key': 'line1\nline2"\\end' });
  counter.inc({ route: '/a' });
  counter.inc({ route: '/b' });
  counter.inc({ route: '/c' }); // overflow
  counter.inc({ route: '/d' }); // overflow
  assert.equal(counter.seriesCount(), 4); // 3 normal + 1 overflow bucket
  const counterText = counter.toString();
  assert.match(counterText, /bad_key="line1\\nline2\\"\\\\end"\} 1/);
  assert.match(counterText, /__overflow__="true"\} 2/);
  assert.doesNotMatch(counterText, /route="\/c"/);
  assert.doesNotMatch(counterText, /route="\/d"/);

  const hist = new Histogram('test_hist_ms', 'Test histogram', [10, 50], 2);
  hist.observe({ route: '/x"1' }, 5);
  hist.observe({ route: '/y' }, 20);
  hist.observe({ route: '/z' }, 30); // overflow
  assert.equal(hist.seriesCount(), 3); // 2 normal + 1 overflow bucket
  const histText = hist.toString();
  assert.match(histText, /route="\/x\\"1"/);
  assert.match(histText, /__overflow__="true",le="\+Inf"\} 1/);

  // 2. Live HTTP unmatched/rejected paths must normalize to /_unmatched
  const probePaths = [
    `/api/leads/unauth-probe-${randomUUID()}`,
    `/api/unauth-probe-${randomUUID()}`,
    `/api/unauth-probe-${randomUUID()}`,
    `/definitely-missing-${randomUUID()}`,
  ];
  for (const p of probePaths) {
    const res = await fetch(`${baseUrl}${p}`);
    assert.ok(res.status === 401 || res.status === 404, `Unexpected status ${res.status} for ${p}`);
  }
  const metricsText = metricsRegistry.metrics();
  for (const p of probePaths) {
    assert.equal(metricsText.includes(p), false, `Arbitrary path leaked into metrics: ${p}`);
  }
  assert.match(metricsText, /route="\/_unmatched"/);

  // 3. BoundedExpiryMap expiry sweeping & oldest-entry eviction
  const map = new BoundedExpiryMap(3);
  assert.equal(map.acquire('k1', 1000, 500), true);
  assert.equal(map.acquire('k1', 1200, 500), false); // active duplicate
  assert.equal(map.acquire('k2', 1200, 5000), true);
  assert.equal(map.acquire('k3', 1200, 5000), true);
  assert.equal(map.size, 3);
  // Adding k4 after k1 expired should prune k1 (size remains 3)
  assert.equal(map.acquire('k4', 1600, 5000), true);
  assert.equal(map.size, 3);
  // Adding k5 while k2,k3,k4 are all live must evict oldest (k2)
  assert.equal(map.acquire('k5', 1700, 5000), true);
  assert.equal(map.size, 3);
  assert.equal(map.acquire('k2', 1750, 5000), true); // evicted earlier, so now acquirable
  assert.equal(map.size, 3);
});

test('Task 2C: POST /api/security/events requires auth, validates payload, and deterrence avoids new Function', async () => {
  // 1. Source check & runtime behavior for CSP-compliant deterrence (strip comments before scanning)
  const deterrenceSource = fs.readFileSync(path.join(process.cwd(), 'src/utils/deterrence.ts'), 'utf8');
  const deterrenceCodeOnly = deterrenceSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.equal(/new\s+Function\s*\(/.test(deterrenceCodeOnly), false, 'deterrence.ts must not call new Function()');
  assert.equal(/\beval\s*\(/.test(deterrenceCodeOnly), false, 'deterrence.ts must not call eval()');
  assert.equal(detectDebuggerTimingAnomaly(), false);

  // 2. Unauthenticated -> 401
  const validEvent = {
    eventType: 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED',
    detectionCategory: 'devtools_restriction',
    metadata: { timestamp: '2026-06-15T12:00:00.000Z', count: 1 },
  };
  const unauth = await apiJson('/api/security/events', { method: 'POST', body: validEvent });
  assert.equal(unauth.status, 401);

  // 3. Authenticated -> 202
  const userId = `sec-evt-${randomUUID()}`;
  const email = `sec-evt-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString('hex');
  await clientMod.db.insert(schemaMod.users).values({
    id: userId,
    email,
    name: 'Telemetry User',
    role: 'telecaller',
    tenantId: 'tenant-apex',
    passwordHash: await hashPasswordAsync(password),
    isPlatformStaff: false,
  });
  const { token } = await loginAs(email, password);

  const accepted = await apiJson('/api/security/events', { method: 'POST', token, body: validEvent });
  assert.equal(accepted.status, 202);
  assert.deepEqual(accepted.data, { received: true, event: 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED' });

  // 4. Invalid eventType / unexpected query param / invalid metadata -> 400
  const badType = await apiJson('/api/security/events', {
    method: 'POST',
    token,
    body: { eventType: 'ARBITRARY_EVENT' },
  });
  assert.equal(badType.status, 400);

  const badQuery = await apiJson('/api/security/events?debug=1', {
    method: 'POST',
    token,
    body: validEvent,
  });
  assert.equal(badQuery.status, 400);

  const badMeta = await apiJson('/api/security/events', {
    method: 'POST',
    token,
    body: { eventType: 'CLIENT_DEVTOOLS_RESTRICTION_TRIGGERED', metadata: { nested: { bad: true } } },
  });
  assert.equal(badMeta.status, 400);
});

test('Task 2D: Unified compliance-admin check, lead :id query/bounds validation, and strict production call timestamp guard', async () => {
  const password = randomBytes(18).toString('hex');
  const pwHash = await hashPasswordAsync(password);
  const ownerEmail = `d2-owner-${randomUUID()}@example.test`;
  const ctoEmail = `d2-cto-${randomUUID()}@example.test`;
  const itEmail = `d2-it-${randomUUID()}@example.test`;

  await clientMod.db.insert(schemaMod.users).values([
    {
      id: `d2-owner-${randomUUID()}`,
      email: ownerEmail,
      name: 'D2 Owner',
      role: 'owner',
      tenantId: 'tenant-apex',
      passwordHash: pwHash,
      isPlatformStaff: false,
    },
    {
      id: `d2-cto-${randomUUID()}`,
      email: ctoEmail,
      name: 'D2 CTO',
      role: 'cto',
      tenantId: 'tenant-apex',
      passwordHash: pwHash,
      isPlatformStaff: false,
    },
    {
      id: `d2-it-${randomUUID()}`,
      email: itEmail,
      name: 'D2 IT',
      role: 'it',
      tenantId: 'tenant-apex',
      passwordHash: pwHash,
      isPlatformStaff: false,
    },
  ]);

  const ownerAuth = await loginAs(ownerEmail, password);
  const ctoAuth = await loginAs(ctoEmail, password);
  const itAuth = await loginAs(itEmail, password);

  // Create base lead as owner with compliance field -> allowed
  const ownerLead = await apiJson('/api/leads', {
    method: 'POST',
    token: ownerAuth.token,
    body: {
      name: 'Compliance Admin Owner Lead',
      phone: '+919777766661',
      source: 'Website',
      blockedReason: 'Initial owner compliance flag',
    },
  });
  assert.equal(ownerLead.status, 200);
  const leadId = ownerLead.data.id as string;

  // By default neither CTO nor IT has EDIT (leads:create), so both receive 403 on lead creation
  const defaultCtoCreate = await apiJson('/api/leads', {
    method: 'POST',
    token: ctoAuth.token,
    body: { name: 'CTO Default Denied', phone: '+919777766662', source: 'Website' },
  });
  assert.equal(defaultCtoCreate.status, 403);
  const defaultItCreate = await apiJson('/api/leads', {
    method: 'POST',
    token: itAuth.token,
    body: { name: 'IT Default Denied', phone: '+919777766663', source: 'Website' },
  });
  assert.equal(defaultItCreate.status, 403);

  // Temporarily grant EDIT to cto and it in the isolated test PGlite DB to isolate the compliance-admin check itself
  const roleRows = await clientMod.db.select().from(schemaMod.rolePermissions);
  const origCto = roleRows.find((r) => r.role === 'cto');
  const origIt = roleRows.find((r) => r.role === 'it');
  assert.ok(origCto && origIt, 'Expected seeded cto and it role permissions');

  const setRoleActions = async (role: string, actions: string[]) => {
    await clientMod.db
      .update(schemaMod.rolePermissions)
      .set({ actions })
      .where(eq(schemaMod.rolePermissions.role, role));
  };

  try {
    await setRoleActions('cto', ['VIEW', 'EDIT', 'MANAGE_USERS', 'MANAGE_POLICY', 'MANAGE_COMPLIANCE_RULES']);
    await setRoleActions('it', ['VIEW', 'EDIT', 'MANAGE_USERS']);

    // CTO (with EDIT + MANAGE_COMPLIANCE_RULES) -> allowed on POST and PUT
    const ctoLead = await apiJson('/api/leads', {
      method: 'POST',
      token: ctoAuth.token,
      body: {
        name: 'Compliance Admin CTO Lead',
        phone: '+919777766662',
        source: 'Website',
        blockedReason: 'CTO compliance flag',
      },
    });
    assert.equal(ctoLead.status, 200);

    const ctoUpdate = await apiJson(`/api/leads/${leadId}`, {
      method: 'PUT',
      token: ctoAuth.token,
      body: { version: ownerLead.data.version, blockedReason: 'Updated by CTO' },
    });
    assert.equal(ctoUpdate.status, 200);

    // IT (with EDIT, NO MANAGE_COMPLIANCE_RULES) -> rejected consistently on BOTH POST and PUT
    const itCreateCompliance = await apiJson('/api/leads', {
      method: 'POST',
      token: itAuth.token,
      body: {
        name: 'IT Should Be Denied',
        phone: '+919777766663',
        source: 'Website',
        blockedReason: 'Unauthorized IT override',
      },
    });
    assert.equal(itCreateCompliance.status, 403);
    assert.equal(itCreateCompliance.data.code, 'COMPLIANCE_FIELD_FORBIDDEN');

    const itUpdateCompliance = await apiJson(`/api/leads/${leadId}`, {
      method: 'PUT',
      token: itAuth.token,
      body: { version: ctoUpdate.data.version, blockedReason: 'Unauthorized IT edit' },
    });
    assert.equal(itUpdateCompliance.status, 403);
    assert.equal(itUpdateCompliance.data.code, 'COMPLIANCE_FIELD_FORBIDDEN');

    // Revoking MANAGE_COMPLIANCE_RULES from CTO also denies BOTH POST and PUT (no hardcoded CTO bypass)
    await setRoleActions('cto', ['VIEW', 'EDIT', 'MANAGE_USERS', 'MANAGE_POLICY']);
    const ctoRevokedPost = await apiJson('/api/leads', {
      method: 'POST',
      token: ctoAuth.token,
      body: {
        name: 'CTO Revoked Compliance',
        phone: '+919777766664',
        source: 'Website',
        blockedReason: 'Should now be forbidden',
      },
    });
    assert.equal(ctoRevokedPost.status, 403);
    assert.equal(ctoRevokedPost.data.code, 'COMPLIANCE_FIELD_FORBIDDEN');

    const ctoRevokedPut = await apiJson(`/api/leads/${leadId}`, {
      method: 'PUT',
      token: ctoAuth.token,
      body: { version: ctoUpdate.data.version, blockedReason: 'Should now be forbidden' },
    });
    assert.equal(ctoRevokedPut.status, 403);
    assert.equal(ctoRevokedPut.data.code, 'COMPLIANCE_FIELD_FORBIDDEN');
  } finally {
    await setRoleActions('cto', origCto.actions as string[]);
    await setRoleActions('it', origIt.actions as string[]);
  }

  // Query param & oversized ID validation on GET/PUT/DELETE /api/leads/:id
  const longId = 'a'.repeat(201);
  for (const method of ['GET', 'PUT', 'DELETE'] as const) {
    const queryRes = await apiJson(`/api/leads/${leadId}?unexpected=1`, {
      method,
      token: ownerAuth.token,
      ...(method === 'PUT' ? { body: { version: 1 } } : {}),
    });
    assert.equal(queryRes.status, 400, `${method} /api/leads/:id?unexpected=1 expected 400, got ${queryRes.status}`);

    const longIdRes = await apiJson(`/api/leads/${longId}`, {
      method,
      token: ownerAuth.token,
      ...(method === 'PUT' ? { body: { version: 1 } } : {}),
    });
    assert.equal(longIdRes.status, 400, `${method} /api/leads/<201 chars> expected 400, got ${longIdRes.status}`);
    assert.equal(longIdRes.data.code, 'VALIDATION_ERROR');
  }

  // POST /api/calls uses isStrictProductionRuntime() (so APP_ENV=production enforces guard even when NODE_ENV != 'production')
  // Use a non-privileged telecaller session so privileged MFA enforcement doesn't short-circuit before payload validation
  const tcEmail = `d2-tc-${randomUUID()}@example.test`;
  const tcId = `d2-tc-${randomUUID()}`;
  await clientMod.db.insert(schemaMod.users).values({
    id: tcId,
    email: tcEmail,
    name: 'D2 Telecaller',
    role: 'telecaller',
    tenantId: 'tenant-apex',
    passwordHash: pwHash,
    isPlatformStaff: false,
  });
  const tcAuth = await loginAs(tcEmail, password);
  const tcLead = await apiJson('/api/leads', {
    method: 'POST',
    token: tcAuth.token,
    body: {
      name: 'TC Call Guard Lead',
      phone: '+919777766669',
      source: 'Website',
    },
  });
  assert.equal(tcLead.status, 200);

  // POST /api/calls uses isStrictProductionRuntime() (so APP_ENV=production enforces guard even when NODE_ENV != 'production')
  const { isStrictProductionRuntime } = await import('../server/security/runtimeEnvironment');
  const { validateCallCreatePayload } = await import('../server/security/requestValidation');
  const serverSource = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert.match(
    serverSource,
    /validateCallCreatePayload\(\s*req\.body\s*,\s*\{\s*isProduction:\s*isStrictProductionRuntime\(\)\s*\}\s*\)/
  );
  assert.equal(
    /validateCallCreatePayload\(\s*req\.body\s*,\s*\{\s*isProduction:\s*process\.env\.NODE_ENV/.test(serverSource),
    false
  );

  const prevAppEnv = process.env.APP_ENV;
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'development';
    process.env.APP_ENV = 'production';
    assert.equal(isStrictProductionRuntime(), true);
    assert.throws(
      () =>
        validateCallCreatePayload(
          {
            leadId: tcLead.data.id,
            outcome: 'Connected',
            duration: 60,
            notes: 'Synthetic call',
            timestamp: '2026-06-15T12:00:00.000Z',
          },
          { isProduction: isStrictProductionRuntime() }
        ),
      /timestamp/i
    );
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});
