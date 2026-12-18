import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { and, desc, eq } from 'drizzle-orm';

import { normalizeUtcTimestampString, parseUtcDate, parseUtcTimestampMs } from '../server/security/utcTimestamp';
import { freshMfa, totpAt } from '../server/security/totp';
import { isLeadRevisionTimestamp } from '../server/security/requestValidation';
import { aiConfig } from '../server/services/ai/aiConfig';
import { AIService } from '../server/services/ai/aiService';
import type { AIProvider } from '../server/services/ai/aiProvider';
import { hashPasswordAsync } from '../server/security/passwords';
import { loadRateLimitConfig } from '../server/middleware/rateLimits';

function decodeBase32(secretB32: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of secretB32) {
    const idx = alphabet.indexOf(ch);
    assert.ok(idx >= 0, `Invalid base32 character: ${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

async function runMigrationSqlStatements(pglite: PGlite, sqlText: string): Promise<void> {
  const chunks = sqlText
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    await pglite.exec(chunk);
  }
}

let appTempDir = '';
let httpServer: ReturnType<typeof createServer> | null = null;
let baseUrl = '';
let savedEnv: Record<string, string | undefined> = {};

// Dynamic server/db module handles initialized after env vars are configured
let serverMod: typeof import('../server');
let clientMod: typeof import('../server/db/client');
let initMod: typeof import('../server/db/init');
let schemaMod: typeof import('../server/db/schema');
let sessionMod: typeof import('../server/services/sessionService');
let mfaMod: typeof import('../server/services/mfaService');

let providerShouldFail = false;
let providerEnteredResolve: (() => void) | null = null;
let providerReleaseResolve: (() => void) | null = null;
const eventTimeline: string[] = [];

function resetProviderGate() {
  providerShouldFail = false;
  providerEnteredResolve = null;
  providerReleaseResolve = null;
  eventTimeline.length = 0;
}

const gatedMockProvider: AIProvider = {
  async transcribeAudio(_audioBase64, _mimeType, options) {
    assert.equal(options.model, aiConfig.models.transcription);
    assert.notEqual(options.model, 'gemini-3.5-transcribe');
    eventTimeline.push('provider-entered');
    if (providerEnteredResolve) {
      providerEnteredResolve();
    }
    if (providerReleaseResolve) {
      await new Promise<void>((resolve) => {
        const currentRelease = providerReleaseResolve!;
        providerReleaseResolve = () => {
          currentRelease();
          resolve();
        };
      });
    }
    if (providerShouldFail) {
      throw new Error('Upstream provider synthetic failure');
    }
    return {
      text: 'Customer asked for next week callback',
      estimatedTokens: 24,
      estimatedCost: 0.0005,
    };
  },
};

before(async () => {
  appTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-phase1-app-'));
  savedEnv = {
    DIALPULSE_NO_AUTOSTART: process.env.DIALPULSE_NO_AUTOSTART,
    USE_EMBEDDED_POSTGRES: process.env.USE_EMBEDDED_POSTGRES,
    PGLITE_DATA_DIR: process.env.PGLITE_DATA_DIR,
    K_SERVICE: process.env.K_SERVICE,
    NODE_ENV: process.env.NODE_ENV,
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
  process.env.NODE_ENV = 'development';
  process.env.ENABLE_DEV_PROVISIONING = 'true';
  process.env.SKIP_DEV_PROVISIONING = 'false';
  process.env.MFA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  process.env.RATE_LIMIT_STORE = 'memory';
  process.env.RATE_LIMIT_REQUIRE_REDIS = 'false';

  clientMod = await import('../server/db/client');
  initMod = await import('../server/db/init');
  schemaMod = await import('../server/db/schema');
  sessionMod = await import('../server/services/sessionService');
  mfaMod = await import('../server/services/mfaService');
  serverMod = await import('../server');

  await initMod.initializeDatabase();

  const testApp = express();
  const isolatedAiService = new AIService(gatedMockProvider, true);
  await serverMod.configureApp(testApp, {
    skipDatabaseInit: true,
    aiService: isolatedAiService,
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
  assert.ok(addr && typeof addr !== 'string');
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  try {
    if (httpServer) {
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    }
    if (clientMod) {
      await clientMod.closeDatabaseConnections();
    }
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (appTempDir) {
      fs.rmSync(appTempDir, { recursive: true, force: true });
    }
  }
});

test('Phase 1A unit: UTC timestamp normalization, freshMfa, and lead revision validation work identically in any TZ', () => {
  const expectedMs = Date.UTC(2026, 11, 17, 10, 0, 0, 123);

  assert.equal(normalizeUtcTimestampString('2026-12-17 10:00:00.123'), '2026-12-17T10:00:00.123Z');
  assert.equal(normalizeUtcTimestampString('2026-12-17 10:00:00.123+00'), '2026-12-17T10:00:00.123+00:00');
  assert.equal(normalizeUtcTimestampString('2026-12-17 15:30:00.123+05:30'), '2026-12-17T15:30:00.123+05:30');
  assert.equal(normalizeUtcTimestampString('2026-12-17'), '2026-12-17T00:00:00.000Z');

  assert.equal(parseUtcTimestampMs('2026-12-17T10:00:00.123Z'), expectedMs);
  assert.equal(parseUtcTimestampMs('2026-12-17 10:00:00.123'), expectedMs);
  assert.equal(parseUtcTimestampMs('2026-12-17 10:00:00.123+00'), expectedMs);
  assert.equal(parseUtcTimestampMs('2026-12-17 15:30:00.123+05:30'), expectedMs);
  assert.equal(parseUtcDate('2026-12-17 10:00:00.123')?.toISOString(), '2026-12-17T10:00:00.123Z');

  // Previously under TZ=Asia/Kolkata, an offset-less string was parsed +05:30 ahead of `now`, failing `age >= 0`
  const now = Date.UTC(2026, 11, 17, 10, 1, 0, 0);
  assert.equal(freshMfa('2026-12-17 10:00:00', now), true);
  assert.equal(freshMfa('2026-12-17 10:00:00+00', now), true);
  assert.equal(freshMfa('2026-12-17 09:54:59+00', now), false);

  // Postgres timestamptz::text (`+00`) must pass lead revision timestamp validation
  assert.equal(isLeadRevisionTimestamp('2026-12-17T10:00:00.123Z'), true);
  assert.equal(isLeadRevisionTimestamp('2026-12-17 10:00:00.123+00'), true);
  assert.equal(isLeadRevisionTimestamp('2026-12-17 15:30:00.123+05:30'), true);
  assert.equal(isLeadRevisionTimestamp('2026-12-17 10:00:00'), true);
  assert.equal(isLeadRevisionTimestamp('not-a-timestamp'), false);
});

test('Phase 1A migration 0014: converts naive timestamps to TIMESTAMPTZ interpreting existing values as UTC', async () => {
  const migTempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dp-phase1-mig0014-'));
  const pglite = await PGlite.create({ dataDir: migTempDir });
  try {
    await pglite.exec("SET TIME ZONE 'UTC';");
    const migDir = path.resolve(process.cwd(), 'server', 'db', 'migrations');
    const files = fs
      .readdirSync(migDir)
      .filter((f) => /^\d{4}_.*\.sql$/.test(f))
      .sort();
    const pre0014 = files.filter((f) => !f.startsWith('0014_'));
    assert.ok(pre0014.length === 14, `Expected migrations 0000..0013, found ${pre0014.length}`);

    for (const file of pre0014) {
      await runMigrationSqlStatements(pglite, fs.readFileSync(path.join(migDir, file), 'utf8'));
    }

    await pglite.exec(`
      INSERT INTO tenants (id, name, slug, status, created_at)
      VALUES ('tenant-mig', 'Migration Co', 'migco', 'active', '2026-12-17 09:00:00');
      INSERT INTO users (id, tenant_id, email, name, role, is_platform_staff, password_hash)
      VALUES ('user-mig', 'tenant-mig', 'mig@example.test', 'Mig User', 'owner', false, 'hash');
      INSERT INTO sessions (id, user_id, tenant_id, token_family_id, refresh_token_hash, created_at, expires_at, last_used_at, mfa_verified_at)
      VALUES ('sess-mig', 'user-mig', 'tenant-mig', 'fam-mig', 'tokhash', '2026-12-17 09:50:00', '2026-12-17 10:00:00', '2026-12-17 09:50:00', '2026-12-17 09:55:00');
      INSERT INTO mfa_factors (user_id, encrypted_secret, enabled_at, pending_expires_at)
      VALUES ('user-mig', 'enc', '2026-12-17 09:55:00', '2026-12-17 10:10:00');
    `);

    await runMigrationSqlStatements(pglite, fs.readFileSync(path.join(migDir, '0014_timestamptz_utc.sql'), 'utf8'));

    const colCheck = await pglite.query<{
      col_type: string;
      utc_expires: string;
      utc_mfa: string;
      raw_expires: string;
    }>(`
      SELECT
        pg_typeof(s.expires_at)::text AS col_type,
        to_char(s.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS utc_expires,
        to_char(m.pending_expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS utc_mfa,
        s.expires_at::text AS raw_expires
      FROM sessions s
      JOIN mfa_factors m ON m.user_id = s.user_id
      WHERE s.id = 'sess-mig';
    `);

    assert.equal(colCheck.rows.length, 1);
    assert.equal(colCheck.rows[0].col_type, 'timestamp with time zone');
    assert.equal(colCheck.rows[0].utc_expires, '2026-12-17T10:00:00Z');
    assert.equal(colCheck.rows[0].utc_mfa, '2026-12-17T10:10:00Z');
    assert.equal(parseUtcTimestampMs(colCheck.rows[0].raw_expires), Date.UTC(2026, 11, 17, 10, 0, 0));
  } finally {
    await pglite.close();
    fs.rmSync(migTempDir, { recursive: true, force: true });
  }
});

test('Phase 1A DB & auth integration: PGlite UTC TimeZone, MFA setup TTL, step-up freshness, and refresh rotation remain accurate', async () => {
  const tzRes: any = await clientMod.db.execute(
    (await import('drizzle-orm')).sql`SHOW TimeZone`
  );
  const tzRows = Array.isArray(tzRes) ? tzRes : (tzRes?.rows ?? []);
  const tzVal = String(tzRows[0]?.TimeZone || tzRows[0]?.timezone || '').toUpperCase();
  assert.equal(tzVal, 'UTC', `Expected PostgreSQL/PGlite session TimeZone=UTC, got ${tzVal}`);

  const id = randomUUID();
  const email = `phase1-mfa-${id}@example.test`;
  const password = randomBytes(20).toString('hex');

  const postJson = async (urlPath: string, body: object, token?: string, cookie?: string) => {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: JSON.stringify(body),
    });
    return {
      status: res.status,
      data: await res.json(),
      setCookie: res.headers.get('set-cookie') || '',
    };
  };

  try {
    await clientMod.db.insert(schemaMod.users).values({
      id,
      email,
      name: 'Phase 1 TZ Test Owner',
      role: 'owner',
      tenantId: 'tenant-apex',
      passwordHash: await hashPasswordAsync(password),
      isPlatformStaff: false,
    });

    const loginRes = await postJson('/api/auth/login', { email, password, rememberMe: false });
    assert.equal(loginRes.status, 200);
    const loginSessionRows = await clientMod.db
      .select()
      .from(schemaMod.sessions)
      .where(eq(schemaMod.sessions.userId, id));
    assert.equal(loginSessionRows.length, 1);
    const expected12hMs = 12 * 60 * 60 * 1000;
    const actualSessionRemainingMs = parseUtcTimestampMs(loginSessionRows[0].expiresAt) - Date.now();
    assert.ok(
      Math.abs(actualSessionRemainingMs - expected12hMs) < 60_000,
      `Session TTL drifted (process TZ=${process.env.TZ}): remainingMs=${actualSessionRemainingMs}`
    );

    const startRes = await postJson('/api/auth/mfa/start', { password }, loginRes.data.token);
    assert.equal(startRes.status, 200);

    const [factorRow] = await clientMod.db
      .select()
      .from(schemaMod.mfaFactors)
      .where(eq(schemaMod.mfaFactors.userId, id));
    assert.ok(factorRow?.pendingExpiresAt);
    const pendingRemainingMs = parseUtcTimestampMs(factorRow.pendingExpiresAt) - Date.now();
    assert.ok(
      pendingRemainingMs > 9 * 60_000 && pendingRemainingMs <= 10 * 60_000 + 5_000,
      `MFA pendingExpiresAt drifted (process TZ=${process.env.TZ}): remainingMs=${pendingRemainingMs}`
    );

    const secret = decodeBase32(startRes.data.secret);
    const counter = Math.floor(Date.now() / 30000);
    const confirmRes = await postJson(
      '/api/auth/mfa/confirm',
      { password, code: totpAt(secret, counter - 1) },
      loginRes.data.token
    );
    assert.equal(confirmRes.status, 200, `MFA confirm must not fail due to TZ drift: ${JSON.stringify(confirmRes.data)}`);

    const mfaLoginRes = await postJson('/api/auth/login', {
      email,
      password,
      mfaCode: totpAt(secret, counter),
      rememberMe: false,
    });
    assert.equal(mfaLoginRes.status, 200);
    const refreshCookiePair = mfaLoginRes.setCookie.split(';')[0];
    assert.ok(refreshCookiePair.startsWith('refreshToken='));
    const rawRefreshToken = decodeURIComponent(refreshCookiePair.slice('refreshToken='.length));

    const stepUpRes = await postJson(
      '/api/auth/mfa/step-up',
      { password, code: totpAt(secret, counter + 1) },
      mfaLoginRes.data.token
    );
    assert.equal(stepUpRes.status, 200);

    const [activeSess] = await clientMod.db
      .select()
      .from(schemaMod.sessions)
      .where(and(eq(schemaMod.sessions.userId, id), eq(schemaMod.sessions.id, mfaLoginRes.data.securityContext.sessionId)));
    assert.ok(activeSess?.mfaVerifiedAt);
    assert.equal(freshMfa(activeSess.mfaVerifiedAt), true);

    // Confirm requireFreshMfa succeeds directly via service
    let fakeStatus = 200;
    const reqObj: any = {
      user: { id },
      securityContext: { sessionId: activeSess.id },
    };
    const resObj: any = {
      status(code: number) {
        fakeStatus = code;
        return { json: () => resObj };
      },
    };
    const freshOk = await mfaMod.requireFreshMfa(reqObj, resObj);
    assert.equal(freshOk, true);
    assert.equal(fakeStatus, 200);

    // Confirm refresh rotation preserves absolute deadline across TZ
    const origDeadlineMs = parseUtcTimestampMs(activeSess.expiresAt);
    const rotated = await sessionMod.rotateRefreshSession(rawRefreshToken, { ip: '127.0.0.1' }, id);
    assert.equal(rotated.ok, true);
    if (rotated.ok) {
      assert.equal(parseUtcTimestampMs(rotated.expiresAt), origDeadlineMs);
    }
  } finally {
    await clientMod.db.delete(schemaMod.mfaFactors).where(eq(schemaMod.mfaFactors.userId, id));
    await clientMod.db.delete(schemaMod.sessions).where(eq(schemaMod.sessions.userId, id));
    await clientMod.db.delete(schemaMod.users).where(eq(schemaMod.users.id, id));
  }
});

test('Phase 1B: invalid transcription model default replaced and POST /api/transcribe does not block same-tenant GET/POST requests during AI I/O', async () => {
  assert.equal(aiConfig.models.transcription, 'gemini-2.5-flash');
  assert.notEqual(aiConfig.models.transcription, 'gemini-3.5-transcribe');

  const demoPassword = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';
  const loginAccount = async (email: string) => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: demoPassword }),
    });
    assert.equal(res.status, 200);
    return (await res.json()) as { token: string; user: { id: string; tenantId: string } };
  };

  const [apexOwner, apexRep] = await Promise.all([
    loginAccount('rahul@telecrm.in'),
    loginAccount('amit@telecrm.in'),
  ]);

  resetProviderGate();
  const providerEntered = new Promise<void>((resolve) => {
    providerEnteredResolve = resolve;
  });
  let releaseGate!: () => void;
  providerReleaseResolve = () => {};
  const gatePromise = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  providerReleaseResolve = () => gatePromise;
  // Rebind cleanly: gatedMockProvider awaits when providerReleaseResolve is set.
  // Replace with explicit deferred resolution trigger:
  let resolveDeferred!: () => void;
  const deferred = new Promise<void>((resolve) => {
    resolveDeferred = resolve;
  });
  // Override gatedMockProvider gate hook directly
  providerReleaseResolve = null;

  // Wire a second isolated test server with deterministic deferred promise
  const testApp2 = express();
  let enteredResolve!: () => void;
  const enteredPromise = new Promise<void>((resolve) => {
    enteredResolve = resolve;
  });
  const timeline: string[] = [];
  let failNext = false;

  const deterministicProvider: AIProvider = {
    async transcribeAudio(_b64, _mime, opts) {
      assert.equal(opts.model, 'gemini-2.5-flash');
      timeline.push('provider-entered');
      enteredResolve();
      await deferred;
      if (failNext) {
        throw new Error('Provider timeout');
      }
      return {
        text: 'Confirmed test transcription',
        estimatedTokens: 12,
        estimatedCost: 0.0002,
      };
    },
  };

  await serverMod.configureApp(testApp2, {
    skipDatabaseInit: true,
    aiService: new AIService(deterministicProvider, true),
    rateLimiterOptions: {
      config: loadRateLimitConfig({
        NODE_ENV: 'test',
        RATE_LIMIT_STORE: 'memory',
        RATE_LIMIT_REQUIRE_REDIS: 'false',
      }),
    },
  });
  const server2 = createServer(testApp2);
  await new Promise<void>((resolve, reject) => {
    server2.once('listening', resolve);
    server2.once('error', reject);
    server2.listen(0, '127.0.0.1');
  });
  const addr2 = server2.address();
  assert.ok(addr2 && typeof addr2 !== 'string');
  const url2 = `http://127.0.0.1:${addr2.port}`;

  const createdLeadIds: string[] = [];
  try {
    const validWebm = Buffer.from('1a45dfa300000000', 'hex').toString('base64');

    // Start long-running external AI transcription for tenant-apex owner
    const transcribePromise = fetch(`${url2}/api/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apexOwner.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ audioBase64: validWebm, mimeType: 'audio/webm' }),
    }).then(async (res) => {
      timeline.push('transcribe-done');
      return { status: res.status, body: await res.json() };
    });

    // Wait until /api/transcribe is actively executing inside the external AI provider
    await enteredPromise;

    // While /api/transcribe is STILL waiting on external AI I/O, issue same-tenant GET + POST requests
    const getLeadsRes = await fetch(`${url2}/api/leads`, {
      headers: { Authorization: `Bearer ${apexRep.token}` },
    });
    assert.equal(getLeadsRes.status, 200);
    timeline.push('concurrent-get-done');

    const postLeadRes = await fetch(`${url2}/api/leads`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apexRep.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Concurrent Unblocked Lead',
        phone: '9988776655',
        source: 'Phase1Test',
      }),
    });
    assert.equal(postLeadRes.status, 200);
    const createdLead = await postLeadRes.json();
    if (createdLead?.id) createdLeadIds.push(createdLead.id);
    timeline.push('concurrent-post-done');

    // Only NOW allow the AI provider call to finish
    timeline.push('provider-released');
    resolveDeferred();

    const transcribeResult = await transcribePromise;
    assert.equal(transcribeResult.status, 200);
    assert.equal(transcribeResult.body.text, 'Confirmed test transcription');
    assert.equal(transcribeResult.body.model, 'gemini-2.5-flash');

    assert.deepEqual(timeline, [
      'provider-entered',
      'concurrent-get-done',
      'concurrent-post-done',
      'provider-released',
      'transcribe-done',
    ]);

    const usageRows = await clientMod.db
      .select()
      .from(schemaMod.aiUsage)
      .where(and(eq(schemaMod.aiUsage.tenantId, 'tenant-apex'), eq(schemaMod.aiUsage.userId, apexOwner.user.id)))
      .orderBy(desc(schemaMod.aiUsage.occurredAt))
      .limit(1);
    assert.equal(usageRows.length, 1);
    assert.equal(usageRows[0].model, 'gemini-2.5-flash');

    const completedLogs = await clientMod.db
      .select()
      .from(schemaMod.auditLogs)
      .where(and(eq(schemaMod.auditLogs.tenantId, 'tenant-apex'), eq(schemaMod.auditLogs.eventType, 'AI_COMPLETED')))
      .orderBy(desc(schemaMod.auditLogs.occurredAt))
      .limit(1);
    assert.equal(completedLogs.length, 1);

    // Also verify provider failure returns 503 and logs AI_FAILED cleanly
    const testAppFail = express();
    const failProvider: AIProvider = {
      async transcribeAudio() {
        throw new Error('Upstream unavailable');
      },
    };
    await serverMod.configureApp(testAppFail, {
      skipDatabaseInit: true,
      aiService: new AIService(failProvider, true),
      rateLimiterOptions: {
        config: loadRateLimitConfig({
          NODE_ENV: 'test',
          RATE_LIMIT_STORE: 'memory',
          RATE_LIMIT_REQUIRE_REDIS: 'false',
        }),
      },
    });
    const serverFail = createServer(testAppFail);
    await new Promise<void>((resolve, reject) => {
      serverFail.once('listening', resolve);
      serverFail.once('error', reject);
      serverFail.listen(0, '127.0.0.1');
    });
    try {
      const addrFail = serverFail.address();
      assert.ok(addrFail && typeof addrFail !== 'string');
      const failRes = await fetch(`http://127.0.0.1:${addrFail.port}/api/transcribe`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apexOwner.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ audioBase64: validWebm, mimeType: 'audio/webm' }),
      });
      assert.equal(failRes.status, 503);
      const failBody = await failRes.json();
      assert.equal(failBody.code, 'TRANSCRIPTION_FAILED');

      const failedLogs = await clientMod.db
        .select()
        .from(schemaMod.auditLogs)
        .where(and(eq(schemaMod.auditLogs.tenantId, 'tenant-apex'), eq(schemaMod.auditLogs.eventType, 'AI_FAILED')))
        .orderBy(desc(schemaMod.auditLogs.occurredAt))
        .limit(1);
      assert.equal(failedLogs.length, 1);
    } finally {
      serverFail.closeAllConnections();
      await new Promise<void>((resolve) => serverFail.close(() => resolve()));
    }
  } finally {
    // Clean up unused gate promises from outer helper if unused
    void providerEntered;
    void releaseGate;
    for (const lid of createdLeadIds) {
      await clientMod.db.delete(schemaMod.leads).where(eq(schemaMod.leads.id, lid)).catch(() => {});
    }
    server2.closeAllConnections();
    await new Promise<void>((resolve) => server2.close(() => resolve()));
  }
});
